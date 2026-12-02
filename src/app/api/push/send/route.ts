import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { sendNotification, setVapidDetails, WebPushError } from "web-push";
import { isDemoMode, isVapidConfigured } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const maxDuration = 30;

const SELF_TEST_WINDOW_MS = 60_000;
const SELF_TEST_MAX_PER_MIN = 5;
const WORKER_POOL_SIZE = 50;
const PUSH_SOCKET_TIMEOUT_MS = 3000;

const selfTestBuckets = new Map<string, number[]>();

export function _resetPushSendRateLimitForTests() {
  selfTestBuckets.clear();
}

function checkSelfTestThrottle(userId: string): boolean {
  const now = Date.now();
  const stamps = (selfTestBuckets.get(userId) ?? []).filter(
    (ts) => now - ts < SELF_TEST_WINDOW_MS
  );
  if (stamps.length >= SELF_TEST_MAX_PER_MIN) {
    selfTestBuckets.set(userId, stamps);
    return false;
  }
  stamps.push(now);
  selfTestBuckets.set(userId, stamps);
  return true;
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

interface SubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

async function dispatchWithPool(
  subs: SubscriptionRow[],
  payloadJson: string
): Promise<{ delivered: number; failed: number; expiredIds: string[] }> {
  let delivered = 0;
  let failed = 0;
  const expiredIds: string[] = [];
  let cursor = 0;

  async function worker() {
    while (cursor < subs.length) {
      const idx = cursor++;
      const sub = subs[idx];
      try {
        await sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          payloadJson,
          { timeout: PUSH_SOCKET_TIMEOUT_MS }
        );
        delivered++;
      } catch (err) {
        const statusCode =
          err instanceof WebPushError
            ? err.statusCode
            : typeof (err as { statusCode?: unknown })?.statusCode === "number"
            ? (err as { statusCode: number }).statusCode
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          expiredIds.push(sub.id);
        } else {
          failed++;
        }
      }
    }
  }

  const concurrency = Math.min(WORKER_POOL_SIZE, subs.length);
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return { delivered, failed, expiredIds };
}

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  if (isDemoMode()) {
    return NextResponse.json({ delivered: 0, disabled: true, reason: "demo_mode" });
  }

  let targetUserIds: string[] = [];
  let payload = {
    title: "Tubwiggles Test Push",
    body: "Notifications are active on this device.",
    url: "/settings",
    tag: "self-test",
  };

  if (body.mode === "self_test") {
    const supabase = await createServerSupabaseClient();
    const { data: authData } = await supabase.auth.getUser();
    const user = authData.user;
    if (!user) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    if (!checkSelfTestThrottle(user.id)) {
      return NextResponse.json({ error: "Too many test push requests. Wait a minute." }, { status: 429 });
    }
    targetUserIds = [user.id];
  } else {
    // Mode B: Supabase Database Webhook on public.push_outbox INSERT
    const webhookSecret = process.env.PUSH_WEBHOOK_SECRET?.trim();
    if (!webhookSecret) {
      return NextResponse.json({ error: "PUSH_WEBHOOK_SECRET is not configured" }, { status: 503 });
    }

    const authHeader = request.headers.get("authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token || !constantTimeEquals(token, webhookSecret)) {
      return NextResponse.json({ error: "Unauthorized webhook caller" }, { status: 401 });
    }

    const record = body.record as Record<string, unknown> | undefined;
    const outboxId = typeof record?.id === "string" ? record.id : null;
    if (body.type !== "INSERT" || body.table !== "push_outbox" || !outboxId) {
      return NextResponse.json({ error: "Malformed push_outbox webhook payload" }, { status: 400 });
    }

    const admin = createAdminClient();
    const { data: claimed, error: claimErr } = await admin
      .rpc("claim_push_outbox_row", { p_id: outboxId })
      .maybeSingle();

    if (claimErr) {
      return NextResponse.json({ error: claimErr.message }, { status: 500 });
    }

    const row = claimed as Record<string, unknown> | null;
    if (!row?.id) {
      return NextResponse.json({ delivered: 0, skipped: true });
    }

    targetUserIds = Array.isArray(row.target_user_ids)
      ? (row.target_user_ids as string[]).filter(Boolean)
      : [];
    payload = {
      title: String(row.title ?? "Tubwiggles"),
      body: String(row.body ?? ""),
      url: String(row.link_url ?? "/"),
      tag: String(row.type ?? "update"),
    };
  }

  if (!isVapidConfigured()) {
    return NextResponse.json({
      delivered: 0,
      disabled: true,
      reason: "vapid_unconfigured",
    });
  }

  if (targetUserIds.length === 0) {
    return NextResponse.json({ delivered: 0, pruned: 0, failed: 0 });
  }

  setVapidDetails(
    process.env.VAPID_SUBJECT!.trim(),
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!.trim(),
    process.env.VAPID_PRIVATE_KEY!.trim()
  );

  const admin = createAdminClient();
  const { data: subRows, error: subErr } = await admin
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .in("user_id", targetUserIds);

  if (subErr) {
    return NextResponse.json({ error: subErr.message }, { status: 500 });
  }

  const subs = (subRows ?? []) as SubscriptionRow[];
  if (subs.length === 0) {
    return NextResponse.json({ delivered: 0, pruned: 0, failed: 0 });
  }

  const result = await dispatchWithPool(subs, JSON.stringify(payload));
  if (result.expiredIds.length > 0) {
    await admin.from("push_subscriptions").delete().in("id", result.expiredIds);
  }

  return NextResponse.json({
    delivered: result.delivered,
    pruned: result.expiredIds.length,
    failed: result.failed,
  });
}
