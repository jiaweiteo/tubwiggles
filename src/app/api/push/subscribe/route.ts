import { NextResponse, type NextRequest } from "next/server";
import { isDemoMode, isVapidConfigured } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const EXACT_ALLOWED_HOSTS = new Set([
  "fcm.googleapis.com",
  "android.googleapis.com",
  "updates.push.services.mozilla.com",
]);

const WILDCARD_HOST_PATTERNS = [
  /^[a-z0-9-]+\.push\.apple\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
];

const MAX_SUBSCRIPTIONS_PER_USER = 5;

export function validateAndNormalizePushEndpoint(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  if (parsed.port !== "") return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.pathname.length <= 1) return null;

  const host = parsed.hostname.toLowerCase();
  const hostAllowed =
    EXACT_ALLOWED_HOSTS.has(host) ||
    WILDCARD_HOST_PATTERNS.some((re) => re.test(host));
  if (!hostAllowed) return null;

  return parsed.toString();
}

export async function POST(request: NextRequest) {
  if (isDemoMode()) {
    return NextResponse.json({ mode: "demo", stored: false });
  }

  const supabase = await createServerSupabaseClient();
  const { data: authData } = await supabase.auth.getUser();
  const user = authData.user;
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  if (!isVapidConfigured()) {
    return NextResponse.json({ error: "vapid_unconfigured" }, { status: 503 });
  }

  let body: {
    endpoint?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown };
    userAgent?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const normalizedEndpoint = validateAndNormalizePushEndpoint(body.endpoint);
  const p256dh = typeof body.keys?.p256dh === "string" ? body.keys.p256dh.trim() : "";
  const auth = typeof body.keys?.auth === "string" ? body.keys.auth.trim() : "";
  const userAgent =
    typeof body.userAgent === "string" ? body.userAgent.slice(0, 300) : null;

  if (!normalizedEndpoint || !p256dh || !auth) {
    return NextResponse.json(
      { error: "Invalid push subscription endpoint or encryption keys" },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { error: upsertErr } = await admin.from("push_subscriptions").upsert(
    {
      user_id: user.id,
      endpoint: normalizedEndpoint,
      p256dh,
      auth,
      user_agent: userAgent,
      created_at: new Date().toISOString(),
    },
    { onConflict: "endpoint" }
  );

  if (upsertErr) {
    return NextResponse.json({ error: upsertErr.message }, { status: 500 });
  }

  // Enforce 5-subscription cap per user (keep newest 5)
  const { data: existingRows } = await admin
    .from("push_subscriptions")
    .select("id")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (existingRows && existingRows.length > MAX_SUBSCRIPTIONS_PER_USER) {
    const excessIds = existingRows
      .slice(MAX_SUBSCRIPTIONS_PER_USER)
      .map((r) => String(r.id));
    if (excessIds.length > 0) {
      await admin.from("push_subscriptions").delete().in("id", excessIds);
    }
  }

  return NextResponse.json({ stored: true, endpoint: normalizedEndpoint });
}

export async function DELETE(request: NextRequest) {
  if (isDemoMode()) {
    return NextResponse.json({ mode: "demo", stored: false });
  }

  const supabase = await createServerSupabaseClient();
  const { data: authData } = await supabase.auth.getUser();
  const user = authData.user;
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let body: { endpoint?: unknown };
  try {
    body = (await request.json()) as { endpoint?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const normalizedEndpoint = validateAndNormalizePushEndpoint(body.endpoint);
  if (!normalizedEndpoint) {
    return NextResponse.json({ error: "Invalid push endpoint" }, { status: 400 });
  }

  const admin = createAdminClient();
  await admin
    .from("push_subscriptions")
    .delete()
    .eq("endpoint", normalizedEndpoint)
    .eq("user_id", user.id);

  return NextResponse.json({ removed: true });
}
