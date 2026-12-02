import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { isDemoMode } from "@/lib/env";
import { mapSeriesRow } from "@/lib/data/supabaseRepository";
import { materializeSeriesOccurrences } from "@/lib/recurrence";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const maxDuration = 30;

const SERIES_CONCURRENCY = 10;

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export async function POST(request: NextRequest) {
  let body: { seriesId?: unknown; horizonWeeks?: unknown } = {};
  try {
    const raw = await request.text();
    if (raw.trim()) body = JSON.parse(raw) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const horizonWeeks =
    body.horizonWeeks === undefined ? 6 : Number(body.horizonWeeks);
  if (!Number.isInteger(horizonWeeks) || horizonWeeks < 1 || horizonWeeks > 26) {
    return NextResponse.json(
      { error: "horizonWeeks must be an integer between 1 and 26" },
      { status: 400 }
    );
  }

  if (isDemoMode()) {
    return NextResponse.json({ mode: "demo", created: 0 });
  }

  const authHeader = request.headers.get("authorization") ?? "";
  const isBearerProvided = authHeader.startsWith("Bearer ");
  let isCron = false;

  if (isBearerProvided) {
    const cronSecret = process.env.CRON_SECRET?.trim();
    if (!cronSecret) {
      return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 503 });
    }
    const token = authHeader.slice(7).trim();
    if (!token || !constantTimeEquals(token, cronSecret)) {
      return NextResponse.json({ error: "Unauthorized cron token" }, { status: 401 });
    }
    isCron = true;
  }

  const seriesId = typeof body.seriesId === "string" ? body.seriesId.trim() : null;
  const admin = createAdminClient();

  if (!isCron) {
    if (!seriesId) {
      return NextResponse.json(
        { error: "seriesId is required for non-cron requests" },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const { data: authData } = await supabase.auth.getUser();
    const user = authData.user;
    if (!user) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const { data: seriesRow } = await admin
      .from("run_series")
      .select("id, club_id")
      .eq("id", seriesId)
      .maybeSingle();

    if (!seriesRow) {
      return NextResponse.json({ error: "Series not found" }, { status: 404 });
    }

    const { data: membership } = await admin
      .from("club_members")
      .select("role")
      .eq("club_id", seriesRow.club_id)
      .eq("user_id", user.id)
      .eq("status", "active")
      .in("role", ["owner", "admin"])
      .maybeSingle();

    if (!membership) {
      return NextResponse.json(
        { error: "Only active Club Captains can materialize schedules" },
        { status: 403 }
      );
    }
  } else {
    // Prune stale push_outbox rows (> 24h) FIRST so cleanup is never starved by a series backlog
    const cutoffIso = new Date(Date.now() - 24 * 3600_000).toISOString();
    await admin.from("push_outbox").delete().lt("created_at", cutoffIso);
  }

  const seriesQuery = seriesId
    ? admin.from("run_series").select("*").eq("id", seriesId).eq("is_paused", false)
    : admin.from("run_series").select("*").eq("is_paused", false);

  const { data: seriesRows, error: serErr } = await seriesQuery;
  if (serErr) {
    return NextResponse.json({ error: serErr.message }, { status: 500 });
  }

  const rows = (seriesRows ?? []) as Record<string, unknown>[];
  if (rows.length === 0) {
    return NextResponse.json({ created: 0, processedSeries: 0 });
  }

  const clubIds = Array.from(new Set(rows.map((r) => String(r.club_id))));
  const { data: clubRows } = await admin
    .from("clubs")
    .select("id, slug")
    .in("id", clubIds);
  const clubSlugMap = new Map(
    ((clubRows ?? []) as Array<{ id: string; slug: string }>).map((c) => [c.id, c.slug])
  );

  let totalCreated = 0;
  let cursor = 0;

  async function processSeriesWorker() {
    while (cursor < rows.length) {
      const idx = cursor++;
      const series = mapSeriesRow(rows[idx]);
      const clubSlug = clubSlugMap.get(series.clubId) ?? "club";
      const candidates = materializeSeriesOccurrences(series, [], {
        clubSlug,
        horizonWeeks,
      });

      const filtered = series.materializedThrough
        ? candidates.filter((c) => c.occurrenceDate > series.materializedThrough!)
        : candidates;

      for (const occ of filtered) {
        const { data: createdId } = await admin.rpc("materialize_run_occurrence", {
          p_series_id: series.id,
          p_occurrence_date: occ.occurrenceDate,
          p_slug: occ.slug,
        });
        if (createdId) {
          totalCreated++;
        }
      }
    }
  }

  const workerCount = Math.min(SERIES_CONCURRENCY, rows.length);
  await Promise.all(Array.from({ length: workerCount }, () => processSeriesWorker()));

  return NextResponse.json({
    created: totalCreated,
    processedSeries: rows.length,
  });
}
