import { isDemoMode } from "@/lib/env";
import { createAnonServerSupabaseClient } from "@/lib/supabase/server";
import type {
  Club,
  ClubDetail,
  ClubMember,
  ClubRole,
  PublicProfile,
  Run,
  RunDetail,
  RunMessage,
  RunPaceGroup,
  RunRecap,
  RunnerProfileDetail,
} from "@/lib/types";
import { createDemoRepository } from "./demoRepository";
import { createInMemoryDemoStore } from "./demoStore";
import { createSeedData } from "./seedData";
import {
  fetchClubsByIds,
  fetchProfilesByIds,
  mapClubRow,
  mapPublicProfileRow,
  mapRunRow,
  mapSeriesRow,
  resolveRecapPhotoUrl,
} from "./supabaseRepository";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function createAnonDemoRepo() {
  // Always bootstrap public SSR as Guest (activeUserId = null) so private details are masked
  const seed = createSeedData();
  seed.activeUserId = null;
  return createDemoRepository(createInMemoryDemoStore(seed));
}

export async function loadPublicDiscoverRuns(): Promise<Run[]> {
  if (isDemoMode()) {
    return createAnonDemoRepo().runs.listRuns();
  }
  const supabase = createAnonServerSupabaseClient();
  const cols =
    "id,slug,run_type,club_id,series_id,series_occurrence_date,is_series_override,host_id,title,description,starts_at,duration_est_min,distance_km,target_pace_sec_per_km,meeting_point_name,meeting_point_notes,area,lat,lng,elevation_gain_m,max_capacity,requires_host_approval,tags,status,cancellation_reason,created_at,updated_at,going_count,waitlist_count";
  const { data } = await supabase
    .from("public_runs")
    .select(cols)
    .eq("status", "scheduled")
    .gt("starts_at", new Date().toISOString())
    .order("starts_at", { ascending: true })
    .limit(120);

  const rows = (data ?? []) as Record<string, unknown>[];
  const [profileMap, clubMap] = await Promise.all([
    fetchProfilesByIds(
      supabase,
      rows.map((r) => String(r.host_id))
    ),
    fetchClubsByIds(
      supabase,
      rows.map((r) => String(r.club_id ?? "")).filter(Boolean)
    ),
  ]);
  return rows.map((r) => mapRunRow(r, profileMap, clubMap));
}

export async function loadPublicRunDetail(idOrSlug: string): Promise<RunDetail | null> {
  if (isDemoMode()) {
    const res = await createAnonDemoRepo().runs.getRunDetail(idOrSlug);
    return res.detail;
  }
  const supabase = createAnonServerSupabaseClient();
  const isUuid = UUID_REGEX.test(idOrSlug);
  const { data: runRow } = await supabase
    .from("public_runs")
    .select("*")
    .eq(isUuid ? "id" : "slug", idOrSlug)
    .maybeSingle();
  if (!runRow) return null;

  const runId = String(runRow.id);
  const isOpen = runRow.run_type === "club" || !runRow.requires_host_approval;

  const [pgRes, msgRes, recapRes] = await Promise.all([
    supabase
      .from("public_pace_groups")
      .select("*")
      .eq("run_id", runId)
      .order("sort_order", { ascending: true }),
    isOpen
      ? supabase
          .from("run_messages")
          .select("*")
          .eq("run_id", runId)
          .eq("is_pinned", true)
          .eq("is_announcement", true)
          .order("created_at", { ascending: true })
      : Promise.resolve({ data: [] }),
    isOpen
      ? supabase
          .from("run_recaps")
          .select("*")
          .eq("run_id", runId)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
  ]);

  const pgRows = (pgRes.data ?? []) as Record<string, unknown>[];
  const msgRows = (msgRes.data ?? []) as Record<string, unknown>[];
  const recapRows = (recapRes.data ?? []) as Record<string, unknown>[];

  const recapIds = recapRows.map((r) => String(r.id));
  const kudosRows: Array<{ recap_id: string }> = [];
  if (recapIds.length > 0) {
    const { data } = await supabase
      .from("recap_kudos")
      .select("recap_id")
      .in("recap_id", recapIds.slice(0, 100));
    if (data) kudosRows.push(...(data as Array<{ recap_id: string }>));
  }

  const [profileMap, clubMap] = await Promise.all([
    fetchProfilesByIds(supabase, [
      String(runRow.host_id),
      ...pgRows.map((p) => String(p.pacer_id ?? "")).filter(Boolean),
      ...msgRows.map((m) => String(m.author_id)),
      ...recapRows.map((rec) => String(rec.author_id)),
    ]),
    runRow.club_id
      ? fetchClubsByIds(supabase, [String(runRow.club_id)])
      : Promise.resolve(new Map<string, Club>()),
  ]);

  const run = mapRunRow(runRow as Record<string, unknown>, profileMap, clubMap);
  const paceGroups: RunPaceGroup[] = pgRows.map((pg) => {
    const pacerId = (pg.pacer_id as string | null) ?? null;
    return {
      id: String(pg.id),
      runId,
      label: String(pg.label),
      paceSecPerKm: Number(pg.pace_sec_per_km),
      paceRangeLabel: String(pg.pace_range_label),
      pacerId,
      pacer: pacerId ? profileMap.get(pacerId) ?? null : null,
      maxCapacity: pg.max_capacity != null ? Number(pg.max_capacity) : null,
      sortOrder: Number(pg.sort_order ?? 0),
      goingCount: Number(pg.going_count ?? 0),
      waitlistCount: Number(pg.waitlist_count ?? 0),
    };
  });

  const messages: RunMessage[] = msgRows.map((m) => ({
    id: String(m.id),
    runId,
    authorId: String(m.author_id),
    author: profileMap.get(String(m.author_id)) ?? null,
    body: String(m.body),
    isAnnouncement: Boolean(m.is_announcement),
    isPinned: Boolean(m.is_pinned),
    createdAt: String(m.created_at),
  }));

  const recaps: RunRecap[] = recapRows.map((rec) => {
    const id = String(rec.id);
    const rawPaths = Array.isArray(rec.photo_urls) ? (rec.photo_urls as string[]) : [];
    return {
      id,
      runId,
      authorId: String(rec.author_id),
      author: profileMap.get(String(rec.author_id)) ?? null,
      caption: String(rec.caption ?? ""),
      photoUrls: rawPaths.map((p) => resolveRecapPhotoUrl(supabase, p)),
      actualDistanceKm: rec.actual_distance_km != null ? Number(rec.actual_distance_km) : null,
      createdAt: String(rec.created_at),
      kudosCount: kudosRows.filter((k) => k.recap_id === id).length,
      viewerHasKudoed: false,
    };
  });

  return {
    run,
    paceGroups,
    myRsvp: null,
    attendees: [],
    pendingRequests: [],
    messages,
    recaps,
    canManageRun: false,
    canPostAnnouncement: false,
  };
}

export async function loadPublicClubs(): Promise<Club[]> {
  if (isDemoMode()) {
    return createAnonDemoRepo().clubs.listClubs();
  }
  const supabase = createAnonServerSupabaseClient();
  const { data } = await supabase
    .from("public_clubs")
    .select("*")
    .order("member_count", { ascending: false })
    .limit(100);
  return (data ?? []).map((r) => mapClubRow(r as Record<string, unknown>));
}

export async function loadPublicClubDetail(slug: string): Promise<ClubDetail | null> {
  if (isDemoMode()) {
    return createAnonDemoRepo().clubs.getClubBySlug(slug);
  }
  const supabase = createAnonServerSupabaseClient();
  const { data: clubRow } = await supabase
    .from("public_clubs")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();
  if (!clubRow) return null;

  const club = mapClubRow(clubRow as Record<string, unknown>);
  const [memRes, serRes, runRes] = await Promise.all([
    club.joinPolicy === "open"
      ? supabase.from("club_members").select("*").eq("club_id", club.id).eq("status", "active")
      : Promise.resolve({ data: [] }),
    supabase.from("run_series").select("*").eq("club_id", club.id).order("day_of_week"),
    supabase
      .from("public_runs")
      .select(
        "id,slug,run_type,club_id,series_id,series_occurrence_date,is_series_override,host_id,title,description,starts_at,duration_est_min,distance_km,target_pace_sec_per_km,meeting_point_name,meeting_point_notes,area,lat,lng,elevation_gain_m,max_capacity,requires_host_approval,tags,status,cancellation_reason,created_at,updated_at,going_count,waitlist_count"
      )
      .eq("club_id", club.id)
      .eq("status", "scheduled")
      .gt("starts_at", new Date().toISOString())
      .order("starts_at", { ascending: true }),
  ]);

  const memRows = (memRes.data ?? []) as Record<string, unknown>[];
  const runRows = (runRes.data ?? []) as Record<string, unknown>[];
  const profileMap = await fetchProfilesByIds(supabase, [
    ...memRows.map((m) => String(m.user_id)),
    ...runRows.map((r) => String(r.host_id)),
  ]);
  const clubMap = new Map([[club.id, club]]);

  const members: ClubMember[] = memRows.map((m) => ({
    clubId: club.id,
    userId: String(m.user_id),
    role: m.role as ClubRole,
    status: "active",
    joinedAt: String(m.joined_at),
    profile: profileMap.get(String(m.user_id)),
  }));

  return {
    club,
    myMembership: null,
    members,
    pendingMembers: [],
    series: (serRes.data ?? []).map((s) => mapSeriesRow(s as Record<string, unknown>)),
    upcomingRuns: runRows.map((r) => mapRunRow(r, profileMap, clubMap)),
    canManageClub: false,
    isOwner: false,
  };
}

export async function loadPublicRunnerProfile(handle: string): Promise<RunnerProfileDetail | null> {
  if (isDemoMode()) {
    return createAnonDemoRepo().auth.getProfileByHandle(handle);
  }
  const supabase = createAnonServerSupabaseClient();
  const { data: pubRow } = await supabase
    .from("public_profiles")
    .select("*")
    .eq("handle", handle.trim().toLowerCase())
    .maybeSingle();
  if (!pubRow) return null;

  const profile: PublicProfile = mapPublicProfileRow(pubRow as Record<string, unknown>);
  const { data: memberships } = await supabase
    .from("club_members")
    .select("club_id, role")
    .eq("user_id", profile.id)
    .eq("status", "active");
  const clubMap = await fetchClubsByIds(
    supabase,
    (memberships ?? []).map((m) => String(m.club_id))
  );
  const clubs = (memberships ?? [])
    .map((m) => {
      const club = clubMap.get(String(m.club_id));
      return club ? { club, role: m.role as ClubRole } : null;
    })
    .filter((x): x is { club: Club; role: ClubRole } => x !== null);

  return {
    profile,
    isFollowing: false,
    isFollowedBy: false,
    isRunningBuddy: false,
    isBlockedByViewer: false,
    dmEligibility: "privacy_restricted",
    clubs,
    upcomingRuns: [],
    pastRuns: [],
  };
}
