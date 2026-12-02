import type { SupabaseClient } from "@supabase/supabase-js";
import { disableWebPushForSignOut } from "@/lib/pwa/pushClient";
import { slugify } from "@/lib/recurrence";
import type {
  ClientDmEligibilityReason,
  Club,
  ClubDetail,
  ClubFilters,
  ClubMember,
  ClubRole,
  DmThread,
  LatLngTuple,
  MyRunItem,
  NotificationItem,
  PaceGroupTemplate,
  PublicProfile,
  Run,
  RunFilters,
  RunMessage,
  RunPaceGroup,
  RunRecap,
  RunRsvp,
  RunSeries,
  RunTag,
  RunnerProfileDetail,
  UserProfile,
} from "@/lib/types";
import type {
  ClubPatch,
  CreateCasualRunInput,
  CreateClubInput,
  CreateClubRunOrSeriesInput,
  DataRepository,
  MediaUploadResult,
  PostRecapInput,
  ProfilePatch,
  RealtimeChannelKey,
  RunOccurrencePatch,
  RunSeriesPatch,
  SubmitReportInput,
} from "./repository";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IN_CHUNK_SIZE = 100;

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export function mapPublicProfileRow(row: Record<string, unknown>): PublicProfile {
  return {
    id: String(row.id),
    handle: String(row.handle),
    displayName: String(row.display_name),
    avatarUrl: (row.avatar_url as string | null) ?? null,
    bio: String(row.bio ?? ""),
    homeArea: String(row.home_area ?? "Marina Bay"),
    preferredPaceSecPerKm:
      row.preferred_pace_sec_per_km != null ? Number(row.preferred_pace_sec_per_km) : null,
    preferredDistanceKm:
      row.preferred_distance_km != null ? Number(row.preferred_distance_km) : null,
    createdAt: String(row.created_at),
    followerCount: Number(row.follower_count ?? 0),
    followingCount: Number(row.following_count ?? 0),
  };
}

export function mapClubRow(row: Record<string, unknown>): Club {
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    tagline: String(row.tagline ?? ""),
    description: String(row.description ?? ""),
    homeArea: String(row.home_area ?? ""),
    city: String(row.city ?? "Singapore"),
    coverImageUrl: (row.cover_image_url as string | null) ?? null,
    joinPolicy: (row.join_policy as Club["joinPolicy"]) ?? "open",
    createdBy: String(row.created_by),
    createdAt: String(row.created_at),
    memberCount: Number(row.member_count ?? 0),
  };
}

export function mapSeriesRow(row: Record<string, unknown>): RunSeries {
  const rawPgs = Array.isArray(row.default_pace_groups) ? row.default_pace_groups : [];
  return {
    id: String(row.id),
    clubId: String(row.club_id),
    createdBy: String(row.created_by),
    title: String(row.title),
    description: String(row.description ?? ""),
    recurrenceFreq: (row.recurrence_freq as RunSeries["recurrenceFreq"]) ?? "weekly",
    dayOfWeek: Number(row.day_of_week ?? 0),
    startTimeLocal: String(row.start_time_local ?? "07:00"),
    timezone: String(row.timezone ?? "Asia/Singapore"),
    anchorDate: String(row.anchor_date),
    durationEstMin: Number(row.duration_est_min ?? 60),
    distanceKm: Number(row.distance_km ?? 5),
    targetPaceSecPerKm: Number(row.target_pace_sec_per_km ?? 330),
    meetingPointName: String(row.meeting_point_name ?? ""),
    meetingPointNotes: String(row.meeting_point_notes ?? ""),
    area: String(row.area ?? ""),
    lat: Number(row.lat ?? 1.2876),
    lng: Number(row.lng ?? 103.8607),
    routePolyline: Array.isArray(row.route_polyline)
      ? (row.route_polyline as LatLngTuple[])
      : null,
    elevationGainM: Number(row.elevation_gain_m ?? 0),
    maxCapacity: row.max_capacity != null ? Number(row.max_capacity) : null,
    tags: Array.isArray(row.tags) ? (row.tags as RunTag[]) : [],
    defaultPaceGroups: rawPgs.map((pg: Record<string, unknown>, idx: number) => ({
      label: String(pg.label ?? ""),
      paceSecPerKm: Number(pg.pace_sec_per_km ?? 330),
      paceRangeLabel: String(pg.pace_range_label ?? ""),
      pacerId: (pg.pacer_id as string | null) ?? null,
      maxCapacity: pg.max_capacity != null ? Number(pg.max_capacity) : null,
      sortOrder: Number(pg.sort_order ?? idx),
    })),
    isPaused: Boolean(row.is_paused),
    materializedThrough: (row.materialized_through as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapRunRow(
  row: Record<string, unknown>,
  profileMap: Map<string, PublicProfile>,
  clubMap: Map<string, Club>
): Run {
  const clubId = (row.club_id as string | null) ?? null;
  const club = clubId ? clubMap.get(clubId) ?? null : null;
  const hostId = String(row.host_id);
  const meetingName = String(row.meeting_point_name ?? "");
  return {
    id: String(row.id),
    slug: String(row.slug),
    runType: (row.run_type as Run["runType"]) ?? "casual",
    clubId,
    club: club
      ? {
          id: club.id,
          slug: club.slug,
          name: club.name,
          coverImageUrl: club.coverImageUrl,
        }
      : null,
    seriesId: (row.series_id as string | null) ?? null,
    seriesOccurrenceDate: (row.series_occurrence_date as string | null) ?? null,
    isSeriesOverride: Boolean(row.is_series_override),
    hostId,
    host: profileMap.get(hostId) ?? null,
    title: String(row.title),
    description: String(row.description ?? ""),
    startsAt: String(row.starts_at),
    durationEstMin: Number(row.duration_est_min ?? 60),
    distanceKm: Number(row.distance_km ?? 5),
    targetPaceSecPerKm: Number(row.target_pace_sec_per_km ?? 330),
    meetingPointName: meetingName,
    meetingPointNotes: String(row.meeting_point_notes ?? ""),
    area: String(row.area ?? ""),
    lat: Number(row.lat ?? 1.2876),
    lng: Number(row.lng ?? 103.8607),
    routePolyline: Array.isArray(row.route_polyline)
      ? (row.route_polyline as LatLngTuple[])
      : null,
    elevationGainM: Number(row.elevation_gain_m ?? 0),
    maxCapacity: row.max_capacity != null ? Number(row.max_capacity) : null,
    requiresHostApproval: Boolean(row.requires_host_approval),
    tags: Array.isArray(row.tags) ? (row.tags as RunTag[]) : [],
    status: (row.status as Run["status"]) ?? "scheduled",
    cancellationReason: (row.cancellation_reason as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    goingCount: Number(row.going_count ?? 0),
    waitlistCount: Number(row.waitlist_count ?? 0),
    locationMasked:
      Boolean(row.requires_host_approval) && meetingName === "Location shared upon approval",
  };
}

export function resolveRecapPhotoUrl(supabase: SupabaseClient, pathOrUrl: string): string {
  if (pathOrUrl.startsWith("/images/") || pathOrUrl.startsWith("http://") || pathOrUrl.startsWith("https://")) {
    return pathOrUrl;
  }
  return supabase.storage.from("run-recaps").getPublicUrl(pathOrUrl).data.publicUrl;
}

export async function fetchProfilesByIds(
  supabase: SupabaseClient,
  ids: Iterable<string>
): Promise<Map<string, PublicProfile>> {
  const unique = Array.from(new Set(Array.from(ids).filter(Boolean)));
  const map = new Map<string, PublicProfile>();
  if (unique.length === 0) return map;

  const chunks = chunkArray(unique, IN_CHUNK_SIZE);
  const results = await Promise.all(
    chunks.map((chunk) => supabase.from("public_profiles").select("*").in("id", chunk))
  );
  for (const res of results) {
    if (res.data) {
      for (const row of res.data) {
        const prof = mapPublicProfileRow(row as Record<string, unknown>);
        map.set(prof.id, prof);
      }
    }
  }
  return map;
}

export async function fetchClubsByIds(
  supabase: SupabaseClient,
  ids: Iterable<string>
): Promise<Map<string, Club>> {
  const unique = Array.from(new Set(Array.from(ids).filter(Boolean)));
  const map = new Map<string, Club>();
  if (unique.length === 0) return map;

  const chunks = chunkArray(unique, IN_CHUNK_SIZE);
  const results = await Promise.all(
    chunks.map((chunk) => supabase.from("public_clubs").select("*").in("id", chunk))
  );
  for (const res of results) {
    if (res.data) {
      for (const row of res.data) {
        const club = mapClubRow(row as Record<string, unknown>);
        map.set(club.id, club);
      }
    }
  }
  return map;
}

function serializePaceGroupsForRpc(pgs: PaceGroupTemplate[]) {
  return pgs.map((pg, idx) => ({
    ...(pg.id ? { id: pg.id } : {}),
    label: pg.label,
    pace_sec_per_km: pg.paceSecPerKm,
    pace_range_label: pg.paceRangeLabel,
    pacer_id: pg.pacerId,
    max_capacity: pg.maxCapacity,
    sort_order: pg.sortOrder ?? idx,
  }));
}

export function createSupabaseRepository(supabase: SupabaseClient): DataRepository {
  async function getAuthUserId(): Promise<string | null> {
    const { data } = await supabase.auth.getUser();
    return data.user?.id ?? null;
  }

  async function requireAuthUserId(): Promise<string> {
    const uid = await getAuthUserId();
    if (!uid) throw new Error("Please sign in to continue.");
    return uid;
  }

  return {
    auth: {
      async getCurrentUser(): Promise<UserProfile | null> {
        const { data: authData } = await supabase.auth.getUser();
        const authUser = authData.user;
        if (!authUser) return null;

        const [{ data: priv }, { data: pub }] = await Promise.all([
          supabase.from("profiles").select("*").eq("id", authUser.id).maybeSingle(),
          supabase.from("public_profiles").select("*").eq("id", authUser.id).maybeSingle(),
        ]);
        if (!priv) return null;
        return {
          ...mapPublicProfileRow((pub ?? priv) as Record<string, unknown>),
          unitPreference: priv.unit_preference ?? "km",
          dmPrivacy: priv.dm_privacy ?? "connections",
          themePreference: priv.theme_preference ?? "system",
          email: authUser.email ?? null,
        };
      },

      async signInWithPassword(email, password) {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw new Error(error.message);
        const user = await this.getCurrentUser();
        if (!user) throw new Error("Unable to load profile after sign in.");
        return user;
      },

      async signUpWithPassword(email, password, displayName) {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { display_name: displayName },
            emailRedirectTo:
              typeof window !== "undefined" ? `${window.location.origin}/auth/callback` : undefined,
          },
        });
        if (error) throw new Error(error.message);
        if (!data.session) {
          return { user: null, confirmationRequired: true };
        }
        const user = await this.getCurrentUser();
        return { user, confirmationRequired: false };
      },

      async signInWithMagicLink(email, next = "/") {
        const origin = typeof window !== "undefined" ? window.location.origin : "";
        const { error } = await supabase.auth.signInWithOtp({
          email,
          options: {
            emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}`,
          },
        });
        if (error) throw new Error(error.message);
      },

      async signInWithGoogle(next = "/") {
        const origin = typeof window !== "undefined" ? window.location.origin : "";
        const { error } = await supabase.auth.signInWithOAuth({
          provider: "google",
          options: {
            redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}`,
          },
        });
        if (error) throw new Error(error.message);
      },

      async signOut() {
        await disableWebPushForSignOut();
        const { error } = await supabase.auth.signOut();
        if (error) throw new Error(error.message);
      },

      async getProfileByHandle(handle): Promise<RunnerProfileDetail | null> {
        const { data: pubRow } = await supabase
          .from("public_profiles")
          .select("*")
          .eq("handle", handle.trim().toLowerCase())
          .maybeSingle();
        if (!pubRow) return null;
        const profile = mapPublicProfileRow(pubRow as Record<string, unknown>);
        const viewerId = await getAuthUserId();

        let isFollowing = false;
        let isFollowedBy = false;
        let isBlockedByViewer = false;
        let dmEligibility: ClientDmEligibilityReason = "privacy_restricted";

        if (viewerId) {
          const [f1, f2, blk, elig] = await Promise.all([
            supabase
              .from("user_follows")
              .select("follower_id")
              .eq("follower_id", viewerId)
              .eq("following_id", profile.id)
              .maybeSingle(),
            supabase
              .from("user_follows")
              .select("follower_id")
              .eq("follower_id", profile.id)
              .eq("following_id", viewerId)
              .maybeSingle(),
            supabase
              .from("user_blocks")
              .select("blocker_id")
              .eq("blocker_id", viewerId)
              .eq("blocked_id", profile.id)
              .maybeSingle(),
            supabase.rpc("check_dm_eligibility", { p_target_user_id: profile.id }),
          ]);
          isFollowing = Boolean(f1.data);
          isFollowedBy = Boolean(f2.data);
          isBlockedByViewer = Boolean(blk.data);
          dmEligibility = (elig.data as ClientDmEligibilityReason) ?? "privacy_restricted";
        }

        const { data: memberships } = await supabase
          .from("club_members")
          .select("club_id, role")
          .eq("user_id", profile.id)
          .eq("status", "active");
        const clubIds = (memberships ?? []).map((m) => String(m.club_id));
        const clubMap = await fetchClubsByIds(supabase, clubIds);
        const clubs = (memberships ?? [])
          .map((m) => {
            const club = clubMap.get(String(m.club_id));
            return club ? { club, role: m.role as ClubRole } : null;
          })
          .filter((x): x is { club: Club; role: ClubRole } => x !== null);

        const { data: hostedRuns } = await supabase
          .from("public_runs")
          .select(
            "id,slug,run_type,club_id,series_id,series_occurrence_date,is_series_override,host_id,title,description,starts_at,duration_est_min,distance_km,target_pace_sec_per_km,meeting_point_name,meeting_point_notes,area,lat,lng,elevation_gain_m,max_capacity,requires_host_approval,tags,status,cancellation_reason,created_at,updated_at,going_count,waitlist_count"
          )
          .eq("host_id", profile.id)
          .order("starts_at", { ascending: true })
          .limit(20);

        const runRows = (hostedRuns ?? []) as Record<string, unknown>[];
        const runClubMap = await fetchClubsByIds(
          supabase,
          runRows.map((r) => String(r.club_id ?? "")).filter(Boolean)
        );
        const profMap = new Map([[profile.id, profile]]);
        const mappedRuns = runRows.map((r) => mapRunRow(r, profMap, runClubMap));
        const nowMs = Date.now();

        return {
          profile,
          isFollowing,
          isFollowedBy,
          isRunningBuddy: isFollowing && isFollowedBy,
          isBlockedByViewer,
          dmEligibility,
          clubs,
          upcomingRuns: mappedRuns.filter(
            (r) => r.status === "scheduled" && new Date(r.startsAt).getTime() > nowMs
          ),
          pastRuns: mappedRuns.filter((r) => new Date(r.startsAt).getTime() <= nowMs),
        };
      },

      async updateProfile(patch: ProfilePatch) {
        const uid = await requireAuthUserId();
        const updatePayload: Record<string, unknown> = { updated_at: new Date().toISOString() };
        if (patch.handle !== undefined) updatePayload.handle = patch.handle.trim().toLowerCase();
        if (patch.displayName !== undefined) updatePayload.display_name = patch.displayName.trim();
        if (patch.avatarUrl !== undefined) updatePayload.avatar_url = patch.avatarUrl;
        if (patch.bio !== undefined) updatePayload.bio = patch.bio;
        if (patch.homeArea !== undefined) updatePayload.home_area = patch.homeArea;
        if (patch.preferredPaceSecPerKm !== undefined) {
          updatePayload.preferred_pace_sec_per_km = patch.preferredPaceSecPerKm;
        }
        if (patch.preferredDistanceKm !== undefined) {
          updatePayload.preferred_distance_km = patch.preferredDistanceKm;
        }
        if (patch.unitPreference !== undefined) updatePayload.unit_preference = patch.unitPreference;
        if (patch.dmPrivacy !== undefined) updatePayload.dm_privacy = patch.dmPrivacy;
        if (patch.themePreference !== undefined) updatePayload.theme_preference = patch.themePreference;

        const { error } = await supabase.from("profiles").update(updatePayload).eq("id", uid);
        if (error) throw new Error(error.message);
        const refreshed = await this.getCurrentUser();
        if (!refreshed) throw new Error("Unable to reload profile.");
        return refreshed;
      },

      async listBlockedUsers() {
        const uid = await requireAuthUserId();
        const { data } = await supabase
          .from("user_blocks")
          .select("blocked_id")
          .eq("blocker_id", uid);
        const ids = (data ?? []).map((r) => String(r.blocked_id));
        const map = await fetchProfilesByIds(supabase, ids);
        return ids.map((id) => map.get(id)).filter((p): p is PublicProfile => Boolean(p));
      },
    },

    runs: {
      async listRuns(filters?: RunFilters) {
        const cols =
          "id,slug,run_type,club_id,series_id,series_occurrence_date,is_series_override,host_id,title,description,starts_at,duration_est_min,distance_km,target_pace_sec_per_km,meeting_point_name,meeting_point_notes,area,lat,lng,elevation_gain_m,max_capacity,requires_host_approval,tags,status,cancellation_reason,created_at,updated_at,going_count,waitlist_count";
        let q = supabase.from("public_runs").select(cols).order("starts_at", { ascending: true });
        const nowIso = new Date().toISOString();

        if (!filters?.includePast) {
          q = q.eq("status", "scheduled").gt("starts_at", nowIso);
        }
        if (filters?.type && filters.type !== "all") {
          q = q.eq("run_type", filters.type);
        }
        if (filters?.area) {
          q = q.eq("area", filters.area);
        }
        if (filters?.minPaceSecPerKm) {
          q = q.gte("target_pace_sec_per_km", filters.minPaceSecPerKm);
        }
        if (filters?.maxPaceSecPerKm) {
          q = q.lte("target_pace_sec_per_km", filters.maxPaceSecPerKm);
        }
        if (filters?.tag) {
          q = q.contains("tags", [filters.tag]);
        }
        if (filters?.dateWindow && filters.dateWindow !== "all") {
          const ms =
            filters.dateWindow === "today"
              ? 24 * 3600_000
              : filters.dateWindow === "week"
              ? 7 * 24 * 3600_000
              : 30 * 24 * 3600_000;
          q = q.lte("starts_at", new Date(Date.now() + ms).toISOString());
        }

        const { data, error } = await q.limit(200);
        if (error) throw new Error(error.message);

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

        let mapped = rows.map((r) => mapRunRow(r, profileMap, clubMap));
        if (filters?.distanceBucket && filters.distanceBucket !== "all") {
          mapped = mapped.filter((r) => {
            if (filters.distanceBucket === "lt5") return r.distanceKm < 5;
            if (filters.distanceBucket === "5to10") return r.distanceKm >= 5 && r.distanceKm < 10;
            if (filters.distanceBucket === "10to21") return r.distanceKm >= 10 && r.distanceKm < 21;
            return r.distanceKm >= 21;
          });
        }
        if (filters?.query?.trim()) {
          const needle = filters.query.trim().toLowerCase();
          mapped = mapped.filter(
            (r) =>
              r.title.toLowerCase().includes(needle) ||
              r.area.toLowerCase().includes(needle) ||
              r.meetingPointName.toLowerCase().includes(needle) ||
              (r.club?.name.toLowerCase().includes(needle) ?? false)
          );
        }
        return mapped;
      },

      async listMyRuns() {
        const uid = await requireAuthUserId();
        const [{ data: myRsvps }, { data: myHosted }, { data: myPaced }, { data: myCaptainClubs }] =
          await Promise.all([
            supabase
              .from("run_rsvps")
              .select("*")
              .eq("user_id", uid)
              .neq("status", "cancelled"),
            supabase.from("public_runs").select("id").eq("host_id", uid),
            supabase.from("run_pace_groups").select("run_id").eq("pacer_id", uid),
            supabase
              .from("club_members")
              .select("club_id")
              .eq("user_id", uid)
              .eq("status", "active")
              .in("role", ["owner", "admin"]),
          ]);

        const captainClubIds = (myCaptainClubs ?? []).map((c) => String(c.club_id));
        const captainClubSet = new Set(captainClubIds);
        let clubRunIds: string[] = [];
        if (captainClubIds.length > 0) {
          const { data: cRuns } = await supabase
            .from("public_runs")
            .select("id")
            .in("club_id", captainClubIds);
          clubRunIds = (cRuns ?? []).map((r) => String(r.id));
        }

        const rsvpMap = new Map<string, RunRsvp>();
        for (const r of (myRsvps ?? []) as Record<string, unknown>[]) {
          rsvpMap.set(String(r.run_id), {
            id: String(r.id),
            runId: String(r.run_id),
            userId: String(r.user_id),
            paceGroupId: (r.pace_group_id as string | null) ?? null,
            status: r.status as RunRsvp["status"],
            waitlistedAt: (r.waitlisted_at as string | null) ?? null,
            joinedAt: String(r.joined_at),
            updatedAt: String(r.updated_at),
          });
        }
        const pacedRunIds = new Set((myPaced ?? []).map((p) => String(p.run_id)));

        const allRunIds = Array.from(
          new Set([
            ...Array.from(rsvpMap.keys()),
            ...(myHosted ?? []).map((r) => String(r.id)),
            ...Array.from(pacedRunIds),
            ...clubRunIds,
          ])
        );
        if (allRunIds.length === 0) {
          return { runs: [], fromOfflineCache: false, lastSyncedAt: null };
        }

        const runChunks = chunkArray(allRunIds, IN_CHUNK_SIZE);
        const runResults = await Promise.all(
          runChunks.map((chunk) => supabase.from("public_runs").select("*").in("id", chunk))
        );
        const runRows = runResults.flatMap((res) => (res.data ?? []) as Record<string, unknown>[]);

        const pgIds = Array.from(
          new Set(
            Array.from(rsvpMap.values())
              .map((r) => r.paceGroupId)
              .filter((x): x is string => Boolean(x))
          )
        );
        const pgLabelMap = new Map<string, string>();
        if (pgIds.length > 0) {
          for (const chunk of chunkArray(pgIds, IN_CHUNK_SIZE)) {
            const { data: pgRows } = await supabase
              .from("public_pace_groups")
              .select("id,label")
              .in("id", chunk);
            for (const p of pgRows ?? []) {
              pgLabelMap.set(String(p.id), String(p.label));
            }
          }
        }

        const [profileMap, clubMap] = await Promise.all([
          fetchProfilesByIds(
            supabase,
            runRows.map((r) => String(r.host_id))
          ),
          fetchClubsByIds(
            supabase,
            runRows.map((r) => String(r.club_id ?? "")).filter(Boolean)
          ),
        ]);

        const items: MyRunItem[] = runRows
          .map((row) => {
            const run = mapRunRow(row, profileMap, clubMap);
            const myRsvp = rsvpMap.get(run.id) ?? null;
            const isHosting =
              (run.runType === "casual" && run.hostId === uid) ||
              (run.runType === "club" && Boolean(run.clubId && captainClubSet.has(run.clubId)));
            return {
              run,
              myRsvp,
              paceGroupLabel: myRsvp?.paceGroupId
                ? pgLabelMap.get(myRsvp.paceGroupId) ?? null
                : null,
              isHosting,
              isPacing: pacedRunIds.has(run.id),
            };
          })
          .sort((a, b) => a.run.startsAt.localeCompare(b.run.startsAt));

        return { runs: items, fromOfflineCache: false, lastSyncedAt: null };
      },

      async getRunDetail(idOrSlug: string) {
        const isUuid = UUID_REGEX.test(idOrSlug);
        const { data: runRow, error } = await supabase
          .from("public_runs")
          .select("*")
          .eq(isUuid ? "id" : "slug", idOrSlug)
          .maybeSingle();
        if (error) throw new Error(error.message);
        if (!runRow) {
          return { detail: null, fromOfflineCache: false, lastSyncedAt: null };
        }

        const runId = String(runRow.id);
        const viewerId = await getAuthUserId();

        const [pgRes, rsvpRes, msgRes, recapRes, blockRes, captainRes] = await Promise.all([
          supabase
            .from("public_pace_groups")
            .select("*")
            .eq("run_id", runId)
            .order("sort_order", { ascending: true }),
          viewerId
            ? supabase.from("run_rsvps").select("*").eq("run_id", runId)
            : Promise.resolve({ data: [] }),
          supabase
            .from("run_messages")
            .select("*")
            .eq("run_id", runId)
            .order("is_pinned", { ascending: false })
            .order("created_at", { ascending: true }),
          supabase
            .from("run_recaps")
            .select("*")
            .eq("run_id", runId)
            .order("created_at", { ascending: false }),
          viewerId
            ? supabase.from("user_blocks").select("blocked_id").eq("blocker_id", viewerId)
            : Promise.resolve({ data: [] }),
          viewerId && runRow.club_id
            ? supabase
                .from("club_members")
                .select("role")
                .eq("club_id", runRow.club_id)
                .eq("user_id", viewerId)
                .eq("status", "active")
                .maybeSingle()
            : Promise.resolve({ data: null }),
        ]);

        const pgRows = (pgRes.data ?? []) as Record<string, unknown>[];
        const rsvpRows = (rsvpRes.data ?? []) as Record<string, unknown>[];
        const msgRows = (msgRes.data ?? []) as Record<string, unknown>[];
        const recapRows = (recapRes.data ?? []) as Record<string, unknown>[];
        const blockedSet = new Set(
          ((blockRes.data ?? []) as Record<string, unknown>[]).map((b) => String(b.blocked_id))
        );

        const recapIds = recapRows.map((r) => String(r.id));
        const kudosRows: Array<{ recap_id: string; user_id: string }> = [];
        if (recapIds.length > 0) {
          for (const chunk of chunkArray(recapIds, IN_CHUNK_SIZE)) {
            const { data } = await supabase
              .from("recap_kudos")
              .select("recap_id,user_id")
              .in("recap_id", chunk);
            if (data) kudosRows.push(...(data as Array<{ recap_id: string; user_id: string }>));
          }
        }

        const profileIds = [
          String(runRow.host_id),
          ...pgRows.map((p) => String(p.pacer_id ?? "")).filter(Boolean),
          ...rsvpRows.map((r) => String(r.user_id)),
          ...msgRows.map((m) => String(m.author_id)),
          ...recapRows.map((rec) => String(rec.author_id)),
        ];
        const [profileMap, clubMap] = await Promise.all([
          fetchProfilesByIds(supabase, profileIds),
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

        const mappedRsvps: RunRsvp[] = rsvpRows.map((r) => ({
          id: String(r.id),
          runId,
          userId: String(r.user_id),
          paceGroupId: (r.pace_group_id as string | null) ?? null,
          status: r.status as RunRsvp["status"],
          waitlistedAt: (r.waitlisted_at as string | null) ?? null,
          joinedAt: String(r.joined_at),
          updatedAt: String(r.updated_at),
          profile: profileMap.get(String(r.user_id)),
        }));

        const myRsvp = viewerId
          ? mappedRsvps.find((r) => r.userId === viewerId) ?? null
          : null;
        const attendees = mappedRsvps.filter((r) => r.status === "going");
        const pendingRequests = mappedRsvps.filter((r) => r.status === "pending_approval");

        const clubRole = (captainRes.data as { role?: string } | null)?.role ?? null;
        const canManageRun = Boolean(
          viewerId &&
            ((run.runType === "casual" && run.hostId === viewerId) ||
              (run.runType === "club" && (clubRole === "owner" || clubRole === "admin")))
        );
        const isAssignedPacer = Boolean(
          viewerId &&
            clubRole &&
            ["owner", "admin", "pacer"].includes(clubRole) &&
            paceGroups.some((pg) => pg.pacerId === viewerId)
        );

        const messages: RunMessage[] = msgRows
          .filter((m) => !blockedSet.has(String(m.author_id)))
          .map((m) => ({
            id: String(m.id),
            runId,
            authorId: String(m.author_id),
            author: profileMap.get(String(m.author_id)) ?? null,
            body: String(m.body),
            isAnnouncement: Boolean(m.is_announcement),
            isPinned: Boolean(m.is_pinned),
            createdAt: String(m.created_at),
          }));

        const recaps: RunRecap[] = recapRows
          .filter((rec) => !blockedSet.has(String(rec.author_id)))
          .map((rec) => {
            const id = String(rec.id);
            const rawPaths = Array.isArray(rec.photo_urls)
              ? (rec.photo_urls as string[])
              : [];
            const recKudos = kudosRows.filter((k) => k.recap_id === id);
            return {
              id,
              runId,
              authorId: String(rec.author_id),
              author: profileMap.get(String(rec.author_id)) ?? null,
              caption: String(rec.caption ?? ""),
              storagePaths: rawPaths,
              photoUrls: rawPaths.map((p) => resolveRecapPhotoUrl(supabase, p)),
              actualDistanceKm:
                rec.actual_distance_km != null ? Number(rec.actual_distance_km) : null,
              createdAt: String(rec.created_at),
              kudosCount: recKudos.length,
              viewerHasKudoed: Boolean(viewerId && recKudos.some((k) => k.user_id === viewerId)),
            };
          });

        return {
          detail: {
            run,
            paceGroups,
            myRsvp,
            attendees,
            pendingRequests,
            messages,
            recaps,
            canManageRun,
            canPostAnnouncement: canManageRun || isAssignedPacer,
          },
          fromOfflineCache: false,
          lastSyncedAt: null,
        };
      },

      async createCasualRun(input: CreateCasualRunInput) {
        const shortId = crypto.randomUUID().slice(0, 6);
        const { data, error } = await supabase.rpc("create_run_occurrence", {
          p_input: {
            slug: `${slugify(input.title)}-${shortId}`,
            run_type: "casual",
            title: input.title,
            description: input.description,
            starts_at: input.startsAt,
            duration_est_min: input.durationEstMin,
            distance_km: input.distanceKm,
            target_pace_sec_per_km: input.targetPaceSecPerKm,
            meeting_point_name: input.meetingPointName,
            meeting_point_notes: input.meetingPointNotes,
            area: input.area,
            lat: input.lat,
            lng: input.lng,
            route_polyline: input.routePolyline,
            elevation_gain_m: input.elevationGainM,
            max_capacity: input.maxCapacity,
            requires_host_approval: input.requiresHostApproval,
            tags: input.tags,
          },
          p_pace_groups: null,
        });
        if (error) throw new Error(error.message);
        const row = data as Record<string, unknown>;
        return mapRunRow({ ...row, going_count: 1, waitlist_count: 0 }, new Map(), new Map());
      },

      async createClubRunOrSeries(input: CreateClubRunOrSeriesInput) {
        if (input.mode === "single") {
          const shortId = crypto.randomUUID().slice(0, 6);
          const { data, error } = await supabase.rpc("create_run_occurrence", {
            p_input: {
              slug: `${slugify(input.title)}-${shortId}`,
              run_type: "club",
              club_id: input.clubId,
              title: input.title,
              description: input.description,
              starts_at: input.startsAt,
              duration_est_min: input.durationEstMin,
              distance_km: input.distanceKm,
              target_pace_sec_per_km: input.targetPaceSecPerKm,
              meeting_point_name: input.meetingPointName,
              meeting_point_notes: input.meetingPointNotes,
              area: input.area,
              lat: input.lat,
              lng: input.lng,
              route_polyline: input.routePolyline,
              elevation_gain_m: input.elevationGainM,
              max_capacity: input.maxCapacity,
              requires_host_approval: false,
              tags: input.tags,
            },
            p_pace_groups: serializePaceGroupsForRpc(input.paceGroups),
          });
          if (error) throw new Error(error.message);
          return {
            run: mapRunRow(
              { ...(data as Record<string, unknown>), going_count: 0, waitlist_count: 0 },
              new Map(),
              new Map()
            ),
            createdCount: 1,
          };
        }

        const { data, error } = await supabase.rpc("create_run_series", {
          p_input: {
            club_id: input.clubId,
            title: input.title,
            description: input.description,
            recurrence_freq: input.recurrenceFreq ?? "weekly",
            day_of_week: input.dayOfWeek ?? 3,
            start_time_local: input.startTimeLocal ?? "19:00",
            timezone: input.timezone ?? "Asia/Singapore",
            anchor_date: input.anchorDate ?? new Date().toISOString().slice(0, 10),
            duration_est_min: input.durationEstMin,
            distance_km: input.distanceKm,
            target_pace_sec_per_km: input.targetPaceSecPerKm,
            meeting_point_name: input.meetingPointName,
            meeting_point_notes: input.meetingPointNotes,
            area: input.area,
            lat: input.lat,
            lng: input.lng,
            route_polyline: input.routePolyline,
            elevation_gain_m: input.elevationGainM,
            max_capacity: input.maxCapacity,
            tags: input.tags,
            default_pace_groups: serializePaceGroupsForRpc(input.paceGroups),
          },
        });
        if (error) throw new Error(error.message);
        const series = mapSeriesRow(data as Record<string, unknown>);
        const mat = await this.materializeClubSeries(series.id, 6);
        return { series, createdCount: mat.created };
      },

      async updateRunOccurrence(runId, patch: RunOccurrencePatch) {
        const rpcPatch: Record<string, unknown> = {};
        if (patch.title !== undefined) rpcPatch.title = patch.title;
        if (patch.description !== undefined) rpcPatch.description = patch.description;
        if (patch.startsAt !== undefined) rpcPatch.starts_at = patch.startsAt;
        if (patch.durationEstMin !== undefined) rpcPatch.duration_est_min = patch.durationEstMin;
        if (patch.distanceKm !== undefined) rpcPatch.distance_km = patch.distanceKm;
        if (patch.targetPaceSecPerKm !== undefined) {
          rpcPatch.target_pace_sec_per_km = patch.targetPaceSecPerKm;
        }
        if (patch.meetingPointName !== undefined) rpcPatch.meeting_point_name = patch.meetingPointName;
        if (patch.meetingPointNotes !== undefined) {
          rpcPatch.meeting_point_notes = patch.meetingPointNotes;
        }
        if (patch.area !== undefined) rpcPatch.area = patch.area;
        if (patch.lat !== undefined) rpcPatch.lat = patch.lat;
        if (patch.lng !== undefined) rpcPatch.lng = patch.lng;
        if (patch.routePolyline !== undefined) rpcPatch.route_polyline = patch.routePolyline;
        if (patch.elevationGainM !== undefined) rpcPatch.elevation_gain_m = patch.elevationGainM;
        if (patch.maxCapacity !== undefined) rpcPatch.max_capacity = patch.maxCapacity;
        if (patch.tags !== undefined) rpcPatch.tags = patch.tags;

        const { data, error } = await supabase.rpc("update_run_occurrence_and_promote", {
          p_run_id: runId,
          p_patch: rpcPatch,
          p_pace_groups: patch.paceGroups ? serializePaceGroupsForRpc(patch.paceGroups) : null,
        });
        if (error) throw new Error(error.message);
        return mapRunRow(data as Record<string, unknown>, new Map(), new Map());
      },

      async cancelRunOccurrence(runId, reason = "") {
        const { data, error } = await supabase.rpc("cancel_run_occurrence", {
          p_run_id: runId,
          p_reason: reason,
        });
        if (error) throw new Error(error.message);
        return mapRunRow(data as Record<string, unknown>, new Map(), new Map());
      },

      async updateRunSeries(seriesId, patch: RunSeriesPatch) {
        const rpcPatch: Record<string, unknown> = {};
        if (patch.isPaused !== undefined) rpcPatch.is_paused = patch.isPaused;
        if (patch.title !== undefined) rpcPatch.title = patch.title;
        if (patch.description !== undefined) rpcPatch.description = patch.description;
        if (patch.startTimeLocal !== undefined) rpcPatch.start_time_local = patch.startTimeLocal;
        if (patch.timezone !== undefined) rpcPatch.timezone = patch.timezone;
        if (patch.durationEstMin !== undefined) rpcPatch.duration_est_min = patch.durationEstMin;
        if (patch.distanceKm !== undefined) rpcPatch.distance_km = patch.distanceKm;
        if (patch.targetPaceSecPerKm !== undefined) {
          rpcPatch.target_pace_sec_per_km = patch.targetPaceSecPerKm;
        }
        if (patch.meetingPointName !== undefined) rpcPatch.meeting_point_name = patch.meetingPointName;
        if (patch.meetingPointNotes !== undefined) {
          rpcPatch.meeting_point_notes = patch.meetingPointNotes;
        }
        if (patch.area !== undefined) rpcPatch.area = patch.area;
        if (patch.lat !== undefined) rpcPatch.lat = patch.lat;
        if (patch.lng !== undefined) rpcPatch.lng = patch.lng;
        if (patch.routePolyline !== undefined) rpcPatch.route_polyline = patch.routePolyline;
        if (patch.elevationGainM !== undefined) rpcPatch.elevation_gain_m = patch.elevationGainM;
        if (patch.maxCapacity !== undefined) rpcPatch.max_capacity = patch.maxCapacity;
        if (patch.tags !== undefined) rpcPatch.tags = patch.tags;
        if (patch.defaultPaceGroups !== undefined) {
          rpcPatch.default_pace_groups = serializePaceGroupsForRpc(patch.defaultPaceGroups);
        }

        const { data, error } = await supabase.rpc("propagate_run_series_metadata", {
          p_series_id: seriesId,
          p_patch: rpcPatch,
        });
        if (error) throw new Error(error.message);
        return mapSeriesRow(data as Record<string, unknown>);
      },

      async materializeClubSeries(seriesId, horizonWeeks = 6) {
        const res = await fetch("/api/series/materialize", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ seriesId, horizonWeeks }),
        });
        const body = (await res.json().catch(() => ({}))) as { created?: number; error?: string };
        if (!res.ok) throw new Error(body.error || "Failed to extend schedule.");
        return { created: body.created ?? 0 };
      },

      async rsvpToRun(runId, paceGroupId = null) {
        const { data, error } = await supabase.rpc("rsvp_to_run", {
          p_run_id: runId,
          p_pace_group_id: paceGroupId,
        });
        if (error) throw new Error(error.message);
        const r = data as Record<string, unknown>;
        return {
          id: String(r.id),
          runId: String(r.run_id),
          userId: String(r.user_id),
          paceGroupId: (r.pace_group_id as string | null) ?? null,
          status: r.status as RunRsvp["status"],
          waitlistedAt: (r.waitlisted_at as string | null) ?? null,
          joinedAt: String(r.joined_at),
          updatedAt: String(r.updated_at),
        };
      },

      async cancelRsvp(runId) {
        const { data, error } = await supabase.rpc("cancel_rsvp_and_promote", {
          p_run_id: runId,
        });
        if (error) throw new Error(error.message);
        const r = data as Record<string, unknown>;
        return {
          id: String(r.id),
          runId: String(r.run_id),
          userId: String(r.user_id),
          paceGroupId: (r.pace_group_id as string | null) ?? null,
          status: r.status as RunRsvp["status"],
          waitlistedAt: (r.waitlisted_at as string | null) ?? null,
          joinedAt: String(r.joined_at),
          updatedAt: String(r.updated_at),
        };
      },

      async decideRsvpRequest(rsvpId, approve) {
        const { data, error } = await supabase.rpc("decide_rsvp_request", {
          p_rsvp_id: rsvpId,
          p_approve: approve,
        });
        if (error) throw new Error(error.message);
        const r = data as Record<string, unknown>;
        return {
          id: String(r.id),
          runId: String(r.run_id),
          userId: String(r.user_id),
          paceGroupId: (r.pace_group_id as string | null) ?? null,
          status: r.status as RunRsvp["status"],
          waitlistedAt: (r.waitlisted_at as string | null) ?? null,
          joinedAt: String(r.joined_at),
          updatedAt: String(r.updated_at),
        };
      },
    },

    clubs: {
      async listClubs(filters?: ClubFilters) {
        let q = supabase.from("public_clubs").select("*").order("member_count", { ascending: false });
        if (filters?.area) q = q.eq("home_area", filters.area);
        if (filters?.joinPolicy && filters.joinPolicy !== "all") {
          q = q.eq("join_policy", filters.joinPolicy);
        }
        const { data, error } = await q.limit(100);
        if (error) throw new Error(error.message);
        let mapped = (data ?? []).map((row) => mapClubRow(row as Record<string, unknown>));
        if (filters?.query?.trim()) {
          const needle = filters.query.trim().toLowerCase();
          mapped = mapped.filter(
            (c) =>
              c.name.toLowerCase().includes(needle) ||
              c.tagline.toLowerCase().includes(needle) ||
              c.homeArea.toLowerCase().includes(needle)
          );
        }
        return mapped;
      },

      async getClubBySlug(slug): Promise<ClubDetail | null> {
        const { data: clubRow, error } = await supabase
          .from("public_clubs")
          .select("*")
          .eq("slug", slug)
          .maybeSingle();
        if (error) throw new Error(error.message);
        if (!clubRow) return null;

        const club = mapClubRow(clubRow as Record<string, unknown>);
        const viewerId = await getAuthUserId();
        const nowIso = new Date().toISOString();

        const [memRes, serRes, runRes] = await Promise.all([
          supabase.from("club_members").select("*").eq("club_id", club.id),
          supabase.from("run_series").select("*").eq("club_id", club.id).order("day_of_week"),
          supabase
            .from("public_runs")
            .select(
              "id,slug,run_type,club_id,series_id,series_occurrence_date,is_series_override,host_id,title,description,starts_at,duration_est_min,distance_km,target_pace_sec_per_km,meeting_point_name,meeting_point_notes,area,lat,lng,elevation_gain_m,max_capacity,requires_host_approval,tags,status,cancellation_reason,created_at,updated_at,going_count,waitlist_count"
            )
            .eq("club_id", club.id)
            .eq("status", "scheduled")
            .gt("starts_at", nowIso)
            .order("starts_at", { ascending: true }),
        ]);

        const memRows = (memRes.data ?? []) as Record<string, unknown>[];
        const runRows = (runRes.data ?? []) as Record<string, unknown>[];
        const profileMap = await fetchProfilesByIds(supabase, [
          ...memRows.map((m) => String(m.user_id)),
          ...runRows.map((r) => String(r.host_id)),
        ]);

        const allMembers: ClubMember[] = memRows.map((m) => ({
          clubId: club.id,
          userId: String(m.user_id),
          role: m.role as ClubRole,
          status: m.status as ClubMember["status"],
          joinedAt: String(m.joined_at),
          profile: profileMap.get(String(m.user_id)),
        }));

        const myMembership = viewerId
          ? allMembers.find((m) => m.userId === viewerId) ?? null
          : null;
        const canManageClub = Boolean(
          myMembership?.status === "active" &&
            (myMembership.role === "owner" || myMembership.role === "admin")
        );
        const isOwner = Boolean(myMembership?.status === "active" && myMembership.role === "owner");

        const clubMap = new Map([[club.id, club]]);
        return {
          club,
          myMembership,
          members: allMembers.filter((m) => m.status === "active"),
          pendingMembers: allMembers.filter((m) => m.status === "pending"),
          series: (serRes.data ?? []).map((s) => mapSeriesRow(s as Record<string, unknown>)),
          upcomingRuns: runRows.map((r) => mapRunRow(r, profileMap, clubMap)),
          canManageClub,
          isOwner,
        };
      },

      async createClub(input: CreateClubInput) {
        const uid = await requireAuthUserId();
        const rawSlug = slugify(input.slug || input.name);
        const slug = rawSlug.length >= 3 ? rawSlug : `${rawSlug}-club`;
        const { data, error } = await supabase
          .from("clubs")
          .insert({
            slug,
            name: input.name.trim(),
            tagline: input.tagline.trim(),
            description: input.description.trim(),
            home_area: input.homeArea,
            city: input.city ?? "Singapore",
            cover_image_url: input.coverImageUrl ?? null,
            join_policy: input.joinPolicy,
            created_by: uid,
          })
          .select("*")
          .single();
        if (error) throw new Error(error.message);
        return mapClubRow({ ...(data as Record<string, unknown>), member_count: 1 });
      },

      async updateClub(clubId, patch: ClubPatch) {
        const payload: Record<string, unknown> = {};
        if (patch.name !== undefined) payload.name = patch.name.trim();
        if (patch.tagline !== undefined) payload.tagline = patch.tagline.trim();
        if (patch.description !== undefined) payload.description = patch.description.trim();
        if (patch.homeArea !== undefined) payload.home_area = patch.homeArea;
        if (patch.coverImageUrl !== undefined) payload.cover_image_url = patch.coverImageUrl;
        if (patch.joinPolicy !== undefined) payload.join_policy = patch.joinPolicy;
        const { data, error } = await supabase
          .from("clubs")
          .update(payload)
          .eq("id", clubId)
          .select("*")
          .single();
        if (error) throw new Error(error.message);
        return mapClubRow(data as Record<string, unknown>);
      },

      async deleteClub(clubId) {
        const { error } = await supabase.from("clubs").delete().eq("id", clubId);
        if (error) throw new Error(error.message);
      },

      async joinOrRequestClub(clubId) {
        const uid = await requireAuthUserId();
        const { data: club } = await supabase
          .from("public_clubs")
          .select("join_policy")
          .eq("id", clubId)
          .single();
        const status = club?.join_policy === "approval" ? "pending" : "active";
        const { data, error } = await supabase
          .from("club_members")
          .insert({ club_id: clubId, user_id: uid, role: "member", status })
          .select("*")
          .single();
        if (error) throw new Error(error.message);
        return {
          clubId,
          userId: uid,
          role: data.role as ClubRole,
          status: data.status as ClubMember["status"],
          joinedAt: String(data.joined_at),
        };
      },

      async leaveClub(clubId) {
        const uid = await requireAuthUserId();
        const { error } = await supabase
          .from("club_members")
          .delete()
          .eq("club_id", clubId)
          .eq("user_id", uid);
        if (error) throw new Error(error.message);
      },

      async removeClubMember(clubId, userId) {
        const { error } = await supabase
          .from("club_members")
          .delete()
          .eq("club_id", clubId)
          .eq("user_id", userId);
        if (error) throw new Error(error.message);
      },

      async decideClubMember(clubId, userId, approve) {
        if (!approve) {
          const { error } = await supabase
            .from("club_members")
            .delete()
            .eq("club_id", clubId)
            .eq("user_id", userId);
          if (error) throw new Error(error.message);
          return;
        }
        const { error } = await supabase
          .from("club_members")
          .update({ status: "active" })
          .eq("club_id", clubId)
          .eq("user_id", userId);
        if (error) throw new Error(error.message);
      },

      async updateClubMemberRole(clubId, userId, role) {
        const { data, error } = await supabase
          .from("club_members")
          .update({ role, status: "active" })
          .eq("club_id", clubId)
          .eq("user_id", userId)
          .select("*")
          .single();
        if (error) throw new Error(error.message);
        return {
          clubId,
          userId,
          role: data.role as ClubRole,
          status: data.status as ClubMember["status"],
          joinedAt: String(data.joined_at),
        };
      },

      async transferClubOwnership(clubId, targetUserId) {
        const { error } = await supabase.rpc("transfer_club_ownership", {
          p_club_id: clubId,
          p_target_user_id: targetUserId,
        });
        if (error) throw new Error(error.message);
      },
    },

    social: {
      async postRunMessage(runId, body, opts) {
        const uid = await requireAuthUserId();
        const isAnnouncement = Boolean(opts?.isAnnouncement);
        const isPinned = Boolean(isAnnouncement && opts?.isPinned);
        const { data, error } = await supabase
          .from("run_messages")
          .insert({
            run_id: runId,
            author_id: uid,
            body: body.trim(),
            is_announcement: isAnnouncement,
            is_pinned: isPinned,
          })
          .select("*")
          .single();
        if (error) throw new Error(error.message);
        const profMap = await fetchProfilesByIds(supabase, [uid]);
        return {
          id: String(data.id),
          runId,
          authorId: uid,
          author: profMap.get(uid) ?? null,
          body: String(data.body),
          isAnnouncement: Boolean(data.is_announcement),
          isPinned: Boolean(data.is_pinned),
          createdAt: String(data.created_at),
        };
      },

      async togglePinMessage(messageId, pinned) {
        const { data, error } = await supabase.rpc("set_run_message_pinned", {
          p_message_id: messageId,
          p_pinned: pinned,
        });
        if (error) throw new Error(error.message);
        const row = data as Record<string, unknown>;
        return {
          id: String(row.id),
          runId: String(row.run_id),
          authorId: String(row.author_id),
          body: String(row.body),
          isAnnouncement: Boolean(row.is_announcement),
          isPinned: Boolean(row.is_pinned),
          createdAt: String(row.created_at),
        };
      },

      async deleteRunMessage(messageId) {
        const { error } = await supabase.from("run_messages").delete().eq("id", messageId);
        if (error) throw new Error(error.message);
      },

      async postRecap(runId, input: PostRecapInput) {
        const uid = await requireAuthUserId();
        const { data, error } = await supabase
          .from("run_recaps")
          .insert({
            run_id: runId,
            author_id: uid,
            caption: input.caption.trim(),
            photo_urls: input.photoPaths.slice(0, 4),
            actual_distance_km: input.actualDistanceKm,
          })
          .select("*")
          .single();
        if (error) throw new Error(error.message);
        const rawPaths = Array.isArray(data.photo_urls) ? (data.photo_urls as string[]) : [];
        const profMap = await fetchProfilesByIds(supabase, [uid]);
        return {
          id: String(data.id),
          runId,
          authorId: uid,
          author: profMap.get(uid) ?? null,
          caption: String(data.caption ?? ""),
          storagePaths: rawPaths,
          photoUrls: rawPaths.map((p) => resolveRecapPhotoUrl(supabase, p)),
          actualDistanceKm:
            data.actual_distance_km != null ? Number(data.actual_distance_km) : null,
          createdAt: String(data.created_at),
          kudosCount: 0,
          viewerHasKudoed: false,
        };
      },

      async deleteRecap(recapId) {
        // Delete relative Storage objects BEFORE deleting the run_recaps row so moderation RLS can verify ownership
        const { data: rec } = await supabase
          .from("run_recaps")
          .select("photo_urls")
          .eq("id", recapId)
          .maybeSingle();
        const paths = Array.isArray(rec?.photo_urls)
          ? (rec.photo_urls as string[]).filter((p) => !p.startsWith("/images/") && !p.startsWith("http"))
          : [];
        if (paths.length > 0) {
          await supabase.storage.from("run-recaps").remove(paths).catch(() => undefined);
        }
        const { error } = await supabase.from("run_recaps").delete().eq("id", recapId);
        if (error) throw new Error(error.message);
      },

      async toggleRecapKudo(recapId) {
        const uid = await requireAuthUserId();
        const { data: existing } = await supabase
          .from("recap_kudos")
          .select("recap_id")
          .eq("recap_id", recapId)
          .eq("user_id", uid)
          .maybeSingle();
        if (existing) {
          const { error } = await supabase
            .from("recap_kudos")
            .delete()
            .eq("recap_id", recapId)
            .eq("user_id", uid);
          if (error) throw new Error(error.message);
        } else {
          const { error } = await supabase
            .from("recap_kudos")
            .insert({ recap_id: recapId, user_id: uid });
          if (error) throw new Error(error.message);
        }
        const { count } = await supabase
          .from("recap_kudos")
          .select("*", { count: "exact", head: true })
          .eq("recap_id", recapId);
        return {
          viewerHasKudoed: !existing,
          kudosCount: count ?? 0,
        };
      },

      async toggleFollow(targetUserId) {
        const uid = await requireAuthUserId();
        const { data: existing } = await supabase
          .from("user_follows")
          .select("follower_id")
          .eq("follower_id", uid)
          .eq("following_id", targetUserId)
          .maybeSingle();
        if (existing) {
          const { error } = await supabase
            .from("user_follows")
            .delete()
            .eq("follower_id", uid)
            .eq("following_id", targetUserId);
          if (error) throw new Error(error.message);
          return { isFollowing: false };
        }
        const { error } = await supabase
          .from("user_follows")
          .insert({ follower_id: uid, following_id: targetUserId });
        if (error) throw new Error(error.message);
        return { isFollowing: true };
      },

      async blockUser(targetUserId) {
        const uid = await requireAuthUserId();
        const { error } = await supabase
          .from("user_blocks")
          .insert({ blocker_id: uid, blocked_id: targetUserId });
        if (error && !error.message.includes("duplicate")) throw new Error(error.message);
      },

      async unblockUser(targetUserId) {
        const uid = await requireAuthUserId();
        const { error } = await supabase
          .from("user_blocks")
          .delete()
          .eq("blocker_id", uid)
          .eq("blocked_id", targetUserId);
        if (error) throw new Error(error.message);
      },

      async submitReport(input: SubmitReportInput) {
        const uid = await requireAuthUserId();
        const { error } = await supabase.from("reports").insert({
          reporter_id: uid,
          target_type: input.targetType,
          target_id: input.targetId,
          reason: input.reason,
          details: input.details.trim(),
          status: "open",
        });
        if (error) throw new Error(error.message);
      },
    },

    messaging: {
      async listDmCandidates(query = "", limit = 30) {
        const { data, error } = await supabase.rpc("list_dm_candidates", {
          p_query: query,
          p_limit: limit,
        });
        if (error) throw new Error(error.message);
        return ((data ?? []) as Record<string, unknown>[]).map(mapPublicProfileRow);
      },

      async getDmEligibility(targetUserId) {
        const { data, error } = await supabase.rpc("check_dm_eligibility", {
          p_target_user_id: targetUserId,
        });
        if (error) return "privacy_restricted";
        return (data as ClientDmEligibilityReason) ?? "privacy_restricted";
      },

      async listDmThreads(): Promise<DmThread[]> {
        const uid = await requireAuthUserId();
        const { data: threads, error } = await supabase
          .from("dm_threads")
          .select("*")
          .order("last_message_at", { ascending: false });
        if (error) throw new Error(error.message);
        const rows = (threads ?? []) as Record<string, unknown>[];
        if (rows.length === 0) return [];

        const peerIds = rows.map((t) =>
          String(t.participant_a) === uid ? String(t.participant_b) : String(t.participant_a)
        );
        const threadIds = rows.map((t) => String(t.id));

        const [profileMap, msgRes] = await Promise.all([
          fetchProfilesByIds(supabase, peerIds),
          supabase
            .from("dm_messages")
            .select("thread_id,sender_id,body,read_at,created_at")
            .in("thread_id", threadIds.slice(0, IN_CHUNK_SIZE))
            .order("created_at", { ascending: false }),
        ]);

        const msgsByThread = new Map<string, Record<string, unknown>[]>();
        for (const m of (msgRes.data ?? []) as Record<string, unknown>[]) {
          const tid = String(m.thread_id);
          const list = msgsByThread.get(tid) ?? [];
          list.push(m);
          msgsByThread.set(tid, list);
        }

        return rows
          .map((t) => {
            const tid = String(t.id);
            const peerId =
              String(t.participant_a) === uid ? String(t.participant_b) : String(t.participant_a);
            const peer = profileMap.get(peerId);
            if (!peer) return null;
            const tMsgs = msgsByThread.get(tid) ?? [];
            const unreadCount = tMsgs.filter(
              (m) => String(m.sender_id) !== uid && m.read_at === null
            ).length;
            return {
              id: tid,
              participantA: String(t.participant_a),
              participantB: String(t.participant_b),
              peer,
              lastMessageAt: String(t.last_message_at),
              lastMessagePreview: tMsgs[0] ? String(tMsgs[0].body) : null,
              unreadCount,
              createdAt: String(t.created_at),
            };
          })
          .filter((x): x is DmThread => x !== null);
      },

      async getOrCreateDmThread(targetUserId) {
        await requireAuthUserId();
        const { data, error } = await supabase.rpc("create_or_get_dm_thread", {
          p_target_user_id: targetUserId,
        });
        if (error) throw new Error(error.message);
        const t = data as Record<string, unknown>;
        const peerMap = await fetchProfilesByIds(supabase, [targetUserId]);
        const peer = peerMap.get(targetUserId);
        if (!peer) throw new Error("Recipient profile not found.");
        return {
          id: String(t.id),
          participantA: String(t.participant_a),
          participantB: String(t.participant_b),
          peer,
          lastMessageAt: String(t.last_message_at),
          lastMessagePreview: null,
          unreadCount: 0,
          createdAt: String(t.created_at),
        };
      },

      async listDmMessages(threadId) {
        const { data, error } = await supabase
          .from("dm_messages")
          .select("*")
          .eq("thread_id", threadId)
          .order("created_at", { ascending: true });
        if (error) throw new Error(error.message);
        return ((data ?? []) as Record<string, unknown>[]).map((m) => ({
          id: String(m.id),
          threadId: String(m.thread_id),
          senderId: String(m.sender_id),
          body: String(m.body),
          readAt: (m.read_at as string | null) ?? null,
          createdAt: String(m.created_at),
        }));
      },

      async sendDmMessage(threadId, body) {
        const uid = await requireAuthUserId();
        const { data, error } = await supabase
          .from("dm_messages")
          .insert({
            thread_id: threadId,
            sender_id: uid,
            body: body.trim(),
          })
          .select("*")
          .single();
        if (error) throw new Error(error.message);
        return {
          id: String(data.id),
          threadId: String(data.thread_id),
          senderId: String(data.sender_id),
          body: String(data.body),
          readAt: (data.read_at as string | null) ?? null,
          createdAt: String(data.created_at),
        };
      },

      async markThreadRead(threadId) {
        const { data, error } = await supabase.rpc("mark_dm_thread_read", {
          p_thread_id: threadId,
        });
        if (error) throw new Error(error.message);
        return Number(data ?? 0);
      },
    },

    notifications: {
      async listNotifications() {
        const uid = await getAuthUserId();
        if (!uid) return [];
        const { data, error } = await supabase
          .from("notifications")
          .select("*")
          .eq("user_id", uid)
          .order("created_at", { ascending: false })
          .limit(50);
        if (error) throw new Error(error.message);
        return ((data ?? []) as Record<string, unknown>[]).map((n) => ({
          id: String(n.id),
          userId: String(n.user_id),
          actorId: (n.actor_id as string | null) ?? null,
          type: n.type as NotificationItem["type"],
          title: String(n.title),
          body: String(n.body),
          linkUrl: String(n.link_url ?? "/"),
          read: Boolean(n.read),
          createdAt: String(n.created_at),
        }));
      },

      async markNotificationRead(id) {
        const { error } = await supabase
          .from("notifications")
          .update({ read: true })
          .eq("id", id);
        if (error) throw new Error(error.message);
      },

      async markAllNotificationsRead() {
        const uid = await requireAuthUserId();
        const { error } = await supabase
          .from("notifications")
          .update({ read: true })
          .eq("user_id", uid)
          .eq("read", false);
        if (error) throw new Error(error.message);
      },
    },

    async uploadMedia(bucket, file, opts): Promise<MediaUploadResult> {
      const uid = await requireAuthUserId();
      const folder = bucket === "club-covers" ? opts?.clubId : uid;
      if (!folder) {
        throw new Error("clubId is required when uploading club cover images.");
      }
      const ext =
        file.type === "image/png" ? "png" : file.type === "image/jpeg" ? "jpg" : "webp";
      const path = `${folder}/${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage.from(bucket).upload(path, file, {
        contentType: file.type || "image/webp",
        upsert: false,
      });
      if (error) throw new Error(error.message);
      const { data } = supabase.storage.from(bucket).getPublicUrl(path);
      return { path, url: data.publicUrl };
    },

    subscribe(channelKey: RealtimeChannelKey, onEvent: () => void) {
      const ch = supabase.channel(`tw:${channelKey}:${crypto.randomUUID().slice(0, 6)}`);
      if (channelKey === "notifications") {
        ch.on(
          "postgres_changes",
          { event: "*", schema: "public", table: "notifications" },
          onEvent
        );
      } else if (channelKey === "dm-inbox") {
        ch.on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "dm_messages" },
          onEvent
        );
      } else if (channelKey.startsWith("run:")) {
        const runId = channelKey.slice(4);
        ch.on(
          "postgres_changes",
          { event: "*", schema: "public", table: "run_messages", filter: `run_id=eq.${runId}` },
          onEvent
        ).on(
          "postgres_changes",
          { event: "*", schema: "public", table: "run_rsvps", filter: `run_id=eq.${runId}` },
          onEvent
        );
      } else if (channelKey.startsWith("dm:")) {
        const threadId = channelKey.slice(3);
        ch.on(
          "postgres_changes",
          { event: "*", schema: "public", table: "dm_messages", filter: `thread_id=eq.${threadId}` },
          onEvent
        );
      }
      ch.subscribe();
      return () => {
        void supabase.removeChannel(ch);
      };
    },
  };
}
