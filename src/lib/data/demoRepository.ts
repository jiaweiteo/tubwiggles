import { canMessageUser, collapseDmReasonForClient } from "@/lib/privacy";
import {
  materializeSeriesOccurrences,
  slugify,
  zonedWallClockToUtc,
} from "@/lib/recurrence";
import {
  computeApprovalDecision,
  computeCancelAndPromote,
  computeCapacityEditPromotion,
  computeRsvpTransition,
} from "@/lib/rsvpRules";
import type {
  ClientDmEligibilityReason,
  Club,
  ClubDetail,
  ClubFilters,
  ClubMember,
  ClubRole,
  DmMessage,
  DmThread,
  MyRunItem,
  NotificationItem,
  PublicProfile,
  Run,
  RunFilters,
  RunMessage,
  RunPaceGroup,
  RunRecap,
  RunRsvp,
  RunSeries,
  RunnerProfileDetail,
  UserProfile,
} from "@/lib/types";
import type { DemoStore } from "./demoStore";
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
import type { DemoDatabaseState } from "./seedData";

function genUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function roundCoord(n: number): number {
  return Math.round(n * 100) / 100;
}

function toPublicProfile(state: DemoDatabaseState, user: UserProfile): PublicProfile {
  const followerCount = state.follows.filter((f) => f.followingId === user.id).length;
  const followingCount = state.follows.filter((f) => f.followerId === user.id).length;
  return {
    id: user.id,
    handle: user.handle,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    bio: user.bio,
    homeArea: user.homeArea,
    preferredPaceSecPerKm: user.preferredPaceSecPerKm,
    preferredDistanceKm: user.preferredDistanceKm,
    createdAt: user.createdAt,
    followerCount,
    followingCount,
  };
}

function hasBlock(state: DemoDatabaseState, a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  return state.blocks.some(
    (bl) =>
      (bl.blockerId === a && bl.blockedId === b) ||
      (bl.blockerId === b && bl.blockedId === a)
  );
}

function isClubOwner(state: DemoDatabaseState, clubId: string | null, userId: string | null): boolean {
  if (!clubId || !userId) return false;
  return state.clubMembers.some(
    (m) => m.clubId === clubId && m.userId === userId && m.status === "active" && m.role === "owner"
  );
}

function isClubCaptain(state: DemoDatabaseState, clubId: string | null, userId: string | null): boolean {
  if (!clubId || !userId) return false;
  return state.clubMembers.some(
    (m) =>
      m.clubId === clubId &&
      m.userId === userId &&
      m.status === "active" &&
      (m.role === "owner" || m.role === "admin")
  );
}

function isActiveRunPacer(state: DemoDatabaseState, run: Run, userId: string | null): boolean {
  if (!userId || !run.clubId) return false;
  const member = state.clubMembers.find(
    (m) =>
      m.clubId === run.clubId &&
      m.userId === userId &&
      m.status === "active" &&
      (m.role === "owner" || m.role === "admin" || m.role === "pacer")
  );
  if (!member) return false;
  return state.paceGroups.some((pg) => pg.runId === run.id && pg.pacerId === userId);
}

function isGoingOnRun(state: DemoDatabaseState, runId: string, userId: string | null): boolean {
  if (!userId) return false;
  return state.rsvps.some(
    (r) => r.runId === runId && r.userId === userId && r.status === "going"
  );
}

function isOpenRun(run: Run): boolean {
  return run.runType === "club" || !run.requiresHostApproval;
}

function canViewRunDetails(state: DemoDatabaseState, run: Run, viewerId: string | null): boolean {
  if (isOpenRun(run)) return true;
  if (!viewerId) return false;
  return (
    run.hostId === viewerId ||
    isGoingOnRun(state, run.id, viewerId) ||
    isClubCaptain(state, run.clubId, viewerId)
  );
}

function projectRun(
  state: DemoDatabaseState,
  run: Run,
  viewerId: string | null,
  omitPolyline = false
): Run {
  const goingCount = state.rsvps.filter((r) => r.runId === run.id && r.status === "going").length;
  const waitlistCount = state.rsvps.filter(
    (r) => r.runId === run.id && r.status === "waitlisted"
  ).length;
  const hostProf = state.profiles.find((p) => p.id === run.hostId);
  const club = run.clubId ? state.clubs.find((c) => c.id === run.clubId) : null;
  const masked =
    run.runType === "casual" &&
    run.requiresHostApproval &&
    !(viewerId && (run.hostId === viewerId || isGoingOnRun(state, run.id, viewerId)));

  return {
    ...run,
    meetingPointName: masked ? "Location shared upon approval" : run.meetingPointName,
    meetingPointNotes: masked ? "" : run.meetingPointNotes,
    lat: masked ? roundCoord(run.lat) : run.lat,
    lng: masked ? roundCoord(run.lng) : run.lng,
    routePolyline: masked || omitPolyline ? null : run.routePolyline,
    goingCount,
    waitlistCount,
    locationMasked: masked,
    host: hostProf ? toPublicProfile(state, hostProf) : null,
    club: club
      ? {
          id: club.id,
          slug: club.slug,
          name: club.name,
          coverImageUrl: club.coverImageUrl,
        }
      : null,
  };
}

function evaluateDmEligibility(
  state: DemoDatabaseState,
  senderId: string,
  recipientId: string
): { allowed: boolean; reason: ClientDmEligibilityReason } {
  const recipient = state.profiles.find((p) => p.id === recipientId);
  const a = senderId < recipientId ? senderId : recipientId;
  const b = senderId < recipientId ? recipientId : senderId;

  const res = canMessageUser({
    senderId,
    recipientId,
    recipientDmPrivacy: recipient?.dmPrivacy ?? "nobody",
    senderBlockedRecipient: state.blocks.some(
      (bl) => bl.blockerId === senderId && bl.blockedId === recipientId
    ),
    recipientBlockedSender: state.blocks.some(
      (bl) => bl.blockerId === recipientId && bl.blockedId === senderId
    ),
    hasExistingThread: state.dmThreads.some(
      (t) => t.participantA === a && t.participantB === b
    ),
    isMutualFollow:
      state.follows.some((f) => f.followerId === senderId && f.followingId === recipientId) &&
      state.follows.some((f) => f.followerId === recipientId && f.followingId === senderId),
    sharesActiveClub: state.clubMembers.some(
      (m1) =>
        m1.userId === senderId &&
        m1.status === "active" &&
        state.clubMembers.some(
          (m2) => m2.clubId === m1.clubId && m2.userId === recipientId && m2.status === "active"
        )
    ),
    sharesGoingRun: state.rsvps.some(
      (r1) =>
        r1.userId === senderId &&
        r1.status === "going" &&
        state.rsvps.some(
          (r2) => r2.runId === r1.runId && r2.userId === recipientId && r2.status === "going"
        )
    ),
  });

  return { allowed: res.allowed, reason: collapseDmReasonForClient(res.reason) };
}

function pushNotification(
  state: DemoDatabaseState,
  item: Omit<NotificationItem, "id" | "read" | "createdAt">,
  dedupMinutes = 0
): void {
  const now = new Date();
  if (dedupMinutes > 0) {
    const cutoff = now.getTime() - dedupMinutes * 60_000;
    const dup = state.notifications.some(
      (n) =>
        n.userId === item.userId &&
        n.actorId === item.actorId &&
        n.type === item.type &&
        n.linkUrl === item.linkUrl &&
        new Date(n.createdAt).getTime() > cutoff
    );
    if (dup) return;
  }
  state.notifications.unshift({
    ...item,
    id: genUuid(),
    read: false,
    createdAt: now.toISOString(),
  });
}

function requireUser(state: DemoDatabaseState): UserProfile {
  if (!state.activeUserId) {
    throw new Error("Please sign in to continue.");
  }
  const user = state.profiles.find((p) => p.id === state.activeUserId);
  if (!user) {
    throw new Error("Active profile not found.");
  }
  return user;
}

function fileToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    if (typeof FileReader !== "undefined") {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("Failed to read file."));
      reader.readAsDataURL(blob);
      return;
    }
    blob
      .arrayBuffer()
      .then((buf) => {
        const b64 = Buffer.from(buf).toString("base64");
        resolve(`data:${blob.type || "image/png"};base64,${b64}`);
      })
      .catch(reject);
  });
}

export function createDemoRepository(store: DemoStore): DataRepository {
  return {
    auth: {
      async getCurrentUser() {
        const state = await store.load();
        if (!state.activeUserId) return null;
        const user = state.profiles.find((p) => p.id === state.activeUserId);
        if (!user) return null;
        const pub = toPublicProfile(state, user);
        return { ...user, followerCount: pub.followerCount, followingCount: pub.followingCount };
      },

      async signInWithPassword(email: string) {
        return store.mutate((state) => {
          const normalized = email.trim().toLowerCase();
          let user = state.profiles.find(
            (p) => p.email?.toLowerCase() === normalized || p.handle === normalized
          );
          if (!user) {
            user = state.profiles[0];
          }
          state.activeUserId = user.id;
          const pub = toPublicProfile(state, user);
          return { ...user, followerCount: pub.followerCount, followingCount: pub.followingCount };
        });
      },

      async signUpWithPassword(email: string, _password: string, displayName: string) {
        const user = await store.mutate((state) => {
          const id = genUuid();
          const base =
            (email.split("@")[0] || displayName || "runner")
              .toLowerCase()
              .replace(/[^a-z0-9_]/g, "")
              .slice(0, 20) || "runner";
          const handle = `${base}_${id.slice(0, 6)}`;
          const now = new Date().toISOString();
          const profile: UserProfile = {
            id,
            handle,
            displayName: displayName.trim() || "Runner",
            avatarUrl: null,
            bio: "",
            homeArea: "Marina Bay",
            preferredPaceSecPerKm: 345,
            preferredDistanceKm: 8,
            unitPreference: "km",
            dmPrivacy: "connections",
            themePreference: "system",
            email,
            createdAt: now,
            followerCount: 0,
            followingCount: 0,
          };
          state.profiles.push(profile);
          state.activeUserId = id;
          return profile;
        });
        return { user, confirmationRequired: false };
      },

      async signInWithMagicLink(email: string) {
        await store.mutate((state) => {
          const found = state.profiles.find(
            (p) => p.email?.toLowerCase() === email.trim().toLowerCase()
          );
          state.activeUserId = (found ?? state.profiles[0]).id;
        });
      },

      async signInWithGoogle() {
        await store.mutate((state) => {
          state.activeUserId = state.profiles[0].id;
        });
      },

      async signOut() {
        await store.setActivePersona(null);
      },

      async getProfileByHandle(handle: string): Promise<RunnerProfileDetail | null> {
        const state = await store.load();
        const target = state.profiles.find(
          (p) => p.handle.toLowerCase() === handle.trim().toLowerCase()
        );
        if (!target) return null;

        const viewerId = state.activeUserId;
        const isFollowing = Boolean(
          viewerId &&
            state.follows.some((f) => f.followerId === viewerId && f.followingId === target.id)
        );
        const isFollowedBy = Boolean(
          viewerId &&
            state.follows.some((f) => f.followerId === target.id && f.followingId === viewerId)
        );
        const isBlockedByViewer = Boolean(
          viewerId &&
            state.blocks.some((b) => b.blockerId === viewerId && b.blockedId === target.id)
        );
        const dmEligibility: ClientDmEligibilityReason = viewerId
          ? evaluateDmEligibility(state, viewerId, target.id).reason
          : "privacy_restricted";

        const clubs = state.clubMembers
          .filter((m) => m.userId === target.id && m.status === "active")
          .map((m) => {
            const club = state.clubs.find((c) => c.id === m.clubId);
            if (!club) return null;
            const memberCount = state.clubMembers.filter(
              (cm) => cm.clubId === club.id && cm.status === "active"
            ).length;
            return { club: { ...club, memberCount }, role: m.role };
          })
          .filter((x): x is { club: Club; role: ClubRole } => x !== null);

        const nowMs = Date.now();
        const attendedIds = new Set(
          state.rsvps
            .filter((r) => r.userId === target.id && r.status === "going")
            .map((r) => r.runId)
        );
        const targetRuns = state.runs
          .filter((r) => attendedIds.has(r.id) || r.hostId === target.id)
          .map((r) => projectRun(state, r, viewerId, true));

        return {
          profile: toPublicProfile(state, target),
          isFollowing,
          isFollowedBy,
          isRunningBuddy: isFollowing && isFollowedBy,
          isBlockedByViewer,
          dmEligibility,
          clubs,
          upcomingRuns: targetRuns
            .filter((r) => r.status === "scheduled" && new Date(r.startsAt).getTime() > nowMs)
            .sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
          pastRuns: targetRuns
            .filter((r) => new Date(r.startsAt).getTime() <= nowMs)
            .sort((a, b) => b.startsAt.localeCompare(a.startsAt)),
        };
      },

      async updateProfile(patch: ProfilePatch) {
        return store.mutate((state) => {
          const user = requireUser(state);
          if (patch.handle !== undefined) {
            const h = patch.handle.trim().toLowerCase();
            if (!/^[a-z0-9_]{3,30}$/.test(h)) {
              throw new Error("Handle must be 3–30 lowercase letters, numbers, or underscores.");
            }
            if (state.profiles.some((p) => p.handle === h && p.id !== user.id)) {
              throw new Error("That handle is already taken.");
            }
            user.handle = h;
          }
          if (patch.displayName !== undefined) {
            if (!patch.displayName.trim()) throw new Error("Display name is required.");
            user.displayName = patch.displayName.trim();
          }
          if (patch.avatarUrl !== undefined) user.avatarUrl = patch.avatarUrl;
          if (patch.bio !== undefined) user.bio = patch.bio.slice(0, 500);
          if (patch.homeArea !== undefined) user.homeArea = patch.homeArea;
          if (patch.preferredPaceSecPerKm !== undefined) {
            user.preferredPaceSecPerKm = patch.preferredPaceSecPerKm;
          }
          if (patch.preferredDistanceKm !== undefined) {
            user.preferredDistanceKm = patch.preferredDistanceKm;
          }
          if (patch.unitPreference !== undefined) user.unitPreference = patch.unitPreference;
          if (patch.dmPrivacy !== undefined) user.dmPrivacy = patch.dmPrivacy;
          if (patch.themePreference !== undefined) user.themePreference = patch.themePreference;

          const pub = toPublicProfile(state, user);
          return { ...user, followerCount: pub.followerCount, followingCount: pub.followingCount };
        });
      },

      async listBlockedUsers() {
        const state = await store.load();
        const user = requireUser(state);
        return state.blocks
          .filter((b) => b.blockerId === user.id)
          .map((b) => state.profiles.find((p) => p.id === b.blockedId))
          .filter((p): p is UserProfile => Boolean(p))
          .map((p) => toPublicProfile(state, p));
      },
    },

    runs: {
      async listRuns(filters?: RunFilters) {
        const state = await store.load();
        const viewerId = state.activeUserId;
        const nowMs = Date.now();
        let list = state.runs.map((r) => projectRun(state, r, viewerId, true));

        if (!filters?.includePast) {
          list = list.filter(
            (r) => r.status === "scheduled" && new Date(r.startsAt).getTime() > nowMs
          );
        }
        if (filters?.type && filters.type !== "all") {
          list = list.filter((r) => r.runType === filters.type);
        }
        if (filters?.area) {
          list = list.filter((r) => r.area === filters.area);
        }
        if (filters?.minPaceSecPerKm) {
          list = list.filter((r) => r.targetPaceSecPerKm >= filters.minPaceSecPerKm!);
        }
        if (filters?.maxPaceSecPerKm) {
          list = list.filter((r) => r.targetPaceSecPerKm <= filters.maxPaceSecPerKm!);
        }
        if (filters?.distanceBucket && filters.distanceBucket !== "all") {
          list = list.filter((r) => {
            if (filters.distanceBucket === "lt5") return r.distanceKm < 5;
            if (filters.distanceBucket === "5to10") return r.distanceKm >= 5 && r.distanceKm < 10;
            if (filters.distanceBucket === "10to21") return r.distanceKm >= 10 && r.distanceKm < 21;
            return r.distanceKm >= 21;
          });
        }
        const filterTag = filters?.tag;
        if (filterTag) {
          list = list.filter((r) => r.tags.includes(filterTag));
        }
        if (filters?.dateWindow && filters.dateWindow !== "all") {
          const endMs =
            filters.dateWindow === "today"
              ? nowMs + 24 * 3600_000
              : filters.dateWindow === "week"
              ? nowMs + 7 * 24 * 3600_000
              : nowMs + 30 * 24 * 3600_000;
          list = list.filter((r) => new Date(r.startsAt).getTime() <= endMs);
        }
        if (filters?.query?.trim()) {
          const q = filters.query.trim().toLowerCase();
          list = list.filter(
            (r) =>
              r.title.toLowerCase().includes(q) ||
              r.area.toLowerCase().includes(q) ||
              r.meetingPointName.toLowerCase().includes(q) ||
              (r.club?.name.toLowerCase().includes(q) ?? false)
          );
        }

        return list.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      },

      async listMyRuns() {
        const state = await store.load();
        const user = requireUser(state);
        const myRsvpMap = new Map(
          state.rsvps
            .filter((r) => r.userId === user.id && r.status !== "cancelled")
            .map((r) => [r.runId, r])
        );

        const items: MyRunItem[] = [];
        for (const run of state.runs) {
          const myRsvp = myRsvpMap.get(run.id) ?? null;
          const isHosting =
            (run.runType === "casual" && run.hostId === user.id) ||
            (run.runType === "club" && isClubCaptain(state, run.clubId, user.id));
          const isPacing = isActiveRunPacer(state, run, user.id);

          if (!myRsvp && !isHosting && !isPacing) continue;
          const pg = myRsvp?.paceGroupId
            ? state.paceGroups.find((p) => p.id === myRsvp.paceGroupId)
            : null;

          items.push({
            run: projectRun(state, run, user.id, false),
            myRsvp,
            paceGroupLabel: pg?.label ?? null,
            isHosting,
            isPacing,
          });
        }

        items.sort((a, b) => a.run.startsAt.localeCompare(b.run.startsAt));
        return { runs: items, fromOfflineCache: false, lastSyncedAt: null };
      },

      async getRunDetail(idOrSlug: string) {
        const state = await store.load();
        const viewerId = state.activeUserId;
        const rawRun = state.runs.find((r) => r.id === idOrSlug || r.slug === idOrSlug);
        if (!rawRun) {
          return { detail: null, fromOfflineCache: false, lastSyncedAt: null };
        }

        const run = projectRun(state, rawRun, viewerId, false);
        const canViewDetails = canViewRunDetails(state, rawRun, viewerId);
        const canManageRun = Boolean(
          viewerId &&
            ((rawRun.runType === "casual" && rawRun.hostId === viewerId) ||
              (rawRun.runType === "club" && isClubCaptain(state, rawRun.clubId, viewerId)))
        );
        const canPostAnnouncement = Boolean(
          canManageRun || (viewerId && isActiveRunPacer(state, rawRun, viewerId))
        );

        const paceGroups: RunPaceGroup[] = state.paceGroups
          .filter((pg) => pg.runId === rawRun.id)
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((pg) => {
            const pacerProf = pg.pacerId
              ? state.profiles.find((p) => p.id === pg.pacerId)
              : null;
            return {
              ...pg,
              pacer: pacerProf ? toPublicProfile(state, pacerProf) : null,
              goingCount: state.rsvps.filter(
                (r) => r.runId === rawRun.id && r.paceGroupId === pg.id && r.status === "going"
              ).length,
              waitlistCount: state.rsvps.filter(
                (r) => r.runId === rawRun.id && r.paceGroupId === pg.id && r.status === "waitlisted"
              ).length,
            };
          });

        const myRsvp = viewerId
          ? state.rsvps.find((r) => r.runId === rawRun.id && r.userId === viewerId) ?? null
          : null;

        const attendees: RunRsvp[] =
          viewerId && canViewDetails
            ? state.rsvps
                .filter((r) => r.runId === rawRun.id && r.status === "going")
                .map((r) => {
                  const prof = state.profiles.find((p) => p.id === r.userId);
                  return { ...r, profile: prof ? toPublicProfile(state, prof) : undefined };
                })
            : [];

        const pendingRequests: RunRsvp[] = canManageRun
          ? state.rsvps
              .filter((r) => r.runId === rawRun.id && r.status === "pending_approval")
              .map((r) => {
                const prof = state.profiles.find((p) => p.id === r.userId);
                return { ...r, profile: prof ? toPublicProfile(state, prof) : undefined };
              })
          : [];

        const messages: RunMessage[] = state.messages
          .filter((m) => m.runId === rawRun.id)
          .filter((m) => {
            if (!viewerId) return m.isPinned && m.isAnnouncement && isOpenRun(rawRun);
            if (!canViewDetails) return false;
            return !hasBlock(state, viewerId, m.authorId);
          })
          .sort((a, b) => {
            if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
            return a.createdAt.localeCompare(b.createdAt);
          })
          .map((m) => {
            const prof = state.profiles.find((p) => p.id === m.authorId);
            return { ...m, author: prof ? toPublicProfile(state, prof) : null };
          });

        const recaps: RunRecap[] = canViewDetails
          ? state.recaps
              .filter((rec) => rec.runId === rawRun.id)
              .filter((rec) => !viewerId || !hasBlock(state, viewerId, rec.authorId))
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
              .map((rec) => {
                const prof = state.profiles.find((p) => p.id === rec.authorId);
                const kudos = state.recapKudos.filter((k) => k.recapId === rec.id);
                return {
                  ...rec,
                  author: prof ? toPublicProfile(state, prof) : null,
                  kudosCount: kudos.length,
                  viewerHasKudoed: Boolean(viewerId && kudos.some((k) => k.userId === viewerId)),
                };
              })
          : [];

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
            canPostAnnouncement,
          },
          fromOfflineCache: false,
          lastSyncedAt: null,
        };
      },

      async createCasualRun(input: CreateCasualRunInput) {
        return store.mutate((state) => {
          const user = requireUser(state);
          const nowIso = new Date().toISOString();
          if (new Date(input.startsAt).getTime() <= Date.now()) {
            throw new Error("Start time must be in the future.");
          }
          if (input.distanceKm <= 0) throw new Error("Distance must be positive.");
          if (input.maxCapacity !== null && input.maxCapacity <= 0) {
            throw new Error("Max capacity must be positive.");
          }
          const id = genUuid();
          const slug = `${slugify(input.title)}-${id.slice(0, 6)}`;
          const run: Run = {
            id,
            slug,
            runType: "casual",
            clubId: null,
            seriesId: null,
            seriesOccurrenceDate: null,
            isSeriesOverride: false,
            hostId: user.id,
            title: input.title.trim(),
            description: input.description.trim(),
            startsAt: input.startsAt,
            durationEstMin: input.durationEstMin,
            distanceKm: input.distanceKm,
            targetPaceSecPerKm: input.targetPaceSecPerKm,
            meetingPointName: input.meetingPointName.trim(),
            meetingPointNotes: input.meetingPointNotes.trim(),
            area: input.area,
            lat: input.lat,
            lng: input.lng,
            routePolyline: input.routePolyline,
            elevationGainM: input.elevationGainM,
            maxCapacity: input.maxCapacity,
            requiresHostApproval: input.requiresHostApproval,
            tags: input.tags,
            status: "scheduled",
            cancellationReason: null,
            createdAt: nowIso,
            updatedAt: nowIso,
            goingCount: 1,
            waitlistCount: 0,
          };
          state.runs.push(run);
          state.rsvps.push({
            id: genUuid(),
            runId: id,
            userId: user.id,
            paceGroupId: null,
            status: "going",
            waitlistedAt: null,
            joinedAt: nowIso,
            updatedAt: nowIso,
          });
          return projectRun(state, run, user.id, false);
        });
      },

      async createClubRunOrSeries(input: CreateClubRunOrSeriesInput) {
        return store.mutate((state) => {
          const user = requireUser(state);
          if (!isClubCaptain(state, input.clubId, user.id)) {
            throw new Error("Only active Club Captains can create club runs or schedules.");
          }
          const club = state.clubs.find((c) => c.id === input.clubId);
          if (!club) throw new Error("Club not found.");

          for (const pg of input.paceGroups) {
            if (pg.maxCapacity !== null && input.maxCapacity !== null && pg.maxCapacity > input.maxCapacity) {
              throw new Error("Pace group capacity cannot exceed run max capacity.");
            }
          }

          const nowIso = new Date().toISOString();

          if (input.mode === "single") {
            if (!input.startsAt || new Date(input.startsAt).getTime() <= Date.now()) {
              throw new Error("Start time must be in the future.");
            }
            const id = genUuid();
            const slug = `${slugify(input.title)}-${id.slice(0, 6)}`;
            const run: Run = {
              id,
              slug,
              runType: "club",
              clubId: input.clubId,
              seriesId: null,
              seriesOccurrenceDate: null,
              isSeriesOverride: false,
              hostId: user.id,
              title: input.title.trim(),
              description: input.description.trim(),
              startsAt: input.startsAt,
              durationEstMin: input.durationEstMin,
              distanceKm: input.distanceKm,
              targetPaceSecPerKm: input.targetPaceSecPerKm,
              meetingPointName: input.meetingPointName.trim(),
              meetingPointNotes: input.meetingPointNotes.trim(),
              area: input.area,
              lat: input.lat,
              lng: input.lng,
              routePolyline: input.routePolyline,
              elevationGainM: input.elevationGainM,
              maxCapacity: input.maxCapacity,
              requiresHostApproval: false,
              tags: input.tags,
              status: "scheduled",
              cancellationReason: null,
              createdAt: nowIso,
              updatedAt: nowIso,
              goingCount: 0,
              waitlistCount: 0,
            };
            state.runs.push(run);
            input.paceGroups.forEach((pg, idx) => {
              state.paceGroups.push({
                id: genUuid(),
                runId: id,
                label: pg.label,
                paceSecPerKm: pg.paceSecPerKm,
                paceRangeLabel: pg.paceRangeLabel,
                pacerId: pg.pacerId,
                maxCapacity: pg.maxCapacity,
                sortOrder: pg.sortOrder ?? idx,
                goingCount: 0,
                waitlistCount: 0,
              });
            });
            return { run: projectRun(state, run, user.id, false), createdCount: 1 };
          }

          // Recurring series
          const activeCount = state.runSeries.filter(
            (s) => s.clubId === input.clubId && !s.isPaused
          ).length;
          if (activeCount >= 20) {
            throw new Error("A club may maintain at most 20 active recurring schedules.");
          }

          const seriesId = genUuid();
          const series: RunSeries = {
            id: seriesId,
            clubId: input.clubId,
            createdBy: user.id,
            title: input.title.trim(),
            description: input.description.trim(),
            recurrenceFreq: input.recurrenceFreq ?? "weekly",
            dayOfWeek: input.dayOfWeek ?? 3,
            startTimeLocal: input.startTimeLocal ?? "19:00",
            timezone: input.timezone ?? "Asia/Singapore",
            anchorDate: input.anchorDate ?? new Date().toISOString().slice(0, 10),
            durationEstMin: input.durationEstMin,
            distanceKm: input.distanceKm,
            targetPaceSecPerKm: input.targetPaceSecPerKm,
            meetingPointName: input.meetingPointName.trim(),
            meetingPointNotes: input.meetingPointNotes.trim(),
            area: input.area,
            lat: input.lat,
            lng: input.lng,
            routePolyline: input.routePolyline,
            elevationGainM: input.elevationGainM,
            maxCapacity: input.maxCapacity,
            tags: input.tags,
            defaultPaceGroups: input.paceGroups,
            isPaused: false,
            materializedThrough: null,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          state.runSeries.push(series);

          const occs = materializeSeriesOccurrences(series, state.runs, {
            clubSlug: club.slug,
            horizonWeeks: 6,
          });
          let createdCount = 0;
          for (const occ of occs) {
            const runId = genUuid();
            state.runs.push({
              id: runId,
              slug: occ.slug,
              runType: "club",
              clubId: series.clubId,
              seriesId: series.id,
              seriesOccurrenceDate: occ.occurrenceDate,
              isSeriesOverride: false,
              hostId: series.createdBy,
              title: series.title,
              description: series.description,
              startsAt: occ.startsAt,
              durationEstMin: series.durationEstMin,
              distanceKm: series.distanceKm,
              targetPaceSecPerKm: series.targetPaceSecPerKm,
              meetingPointName: series.meetingPointName,
              meetingPointNotes: series.meetingPointNotes,
              area: series.area,
              lat: series.lat,
              lng: series.lng,
              routePolyline: series.routePolyline,
              elevationGainM: series.elevationGainM,
              maxCapacity: series.maxCapacity,
              requiresHostApproval: false,
              tags: [...series.tags],
              status: "scheduled",
              cancellationReason: null,
              createdAt: nowIso,
              updatedAt: nowIso,
              goingCount: 0,
              waitlistCount: 0,
            });
            series.defaultPaceGroups.forEach((pg, idx) => {
              state.paceGroups.push({
                id: genUuid(),
                runId,
                label: pg.label,
                paceSecPerKm: pg.paceSecPerKm,
                paceRangeLabel: pg.paceRangeLabel,
                pacerId: pg.pacerId,
                maxCapacity: pg.maxCapacity,
                sortOrder: pg.sortOrder ?? idx,
                goingCount: 0,
                waitlistCount: 0,
              });
            });
            series.materializedThrough = occ.occurrenceDate;
            createdCount++;
          }
          return { series, createdCount };
        });
      },

      async updateRunOccurrence(runId: string, patch: RunOccurrencePatch) {
        return store.mutate((state) => {
          const user = requireUser(state);
          const run = state.runs.find((r) => r.id === runId);
          if (!run) throw new Error("Run not found.");
          const canManage =
            (run.runType === "casual" && run.hostId === user.id) ||
            (run.runType === "club" && isClubCaptain(state, run.clubId, user.id));
          if (!canManage) throw new Error("Not authorized to edit this run.");

          const nowIso = new Date().toISOString();
          if (run.status !== "scheduled" || new Date(run.startsAt).getTime() <= Date.now()) {
            throw new Error("Only upcoming scheduled runs can be edited.");
          }
          if (patch.startsAt !== undefined && new Date(patch.startsAt).getTime() <= Date.now()) {
            throw new Error("starts_at must be in the future.");
          }

          const oldStartsAt = run.startsAt;
          const oldMeeting = run.meetingPointName;
          const oldLat = run.lat;
          const oldLng = run.lng;

          const nextRun: Run = {
            ...run,
            title: patch.title !== undefined ? patch.title.trim() : run.title,
            description: patch.description !== undefined ? patch.description.trim() : run.description,
            startsAt: patch.startsAt ?? run.startsAt,
            durationEstMin: patch.durationEstMin ?? run.durationEstMin,
            distanceKm: patch.distanceKm ?? run.distanceKm,
            targetPaceSecPerKm: patch.targetPaceSecPerKm ?? run.targetPaceSecPerKm,
            meetingPointName:
              patch.meetingPointName !== undefined ? patch.meetingPointName.trim() : run.meetingPointName,
            meetingPointNotes:
              patch.meetingPointNotes !== undefined ? patch.meetingPointNotes.trim() : run.meetingPointNotes,
            area: patch.area ?? run.area,
            lat: patch.lat ?? run.lat,
            lng: patch.lng ?? run.lng,
            routePolyline: patch.routePolyline !== undefined ? patch.routePolyline : run.routePolyline,
            elevationGainM: patch.elevationGainM ?? run.elevationGainM,
            maxCapacity: patch.maxCapacity !== undefined ? patch.maxCapacity : run.maxCapacity,
            tags: patch.tags ?? run.tags,
            isSeriesOverride: run.seriesId ? true : run.isSeriesOverride,
            updatedAt: nowIso,
          };

          const existingPgs = state.paceGroups.filter((pg) => pg.runId === runId);
          const runRsvps = state.rsvps.filter((r) => r.runId === runId);
          let nextPgs = existingPgs;

          if (patch.paceGroups !== undefined) {
            if (run.runType === "casual" && patch.paceGroups.length > 0) {
              throw new Error("Casual runs cannot define pace groups.");
            }
            if (
              existingPgs.length === 0 &&
              patch.paceGroups.length > 0 &&
              runRsvps.some((r) => r.status !== "cancelled" && !r.paceGroupId)
            ) {
              throw new Error("Cannot add pace groups while ungrouped active RSVPs exist.");
            }
            const keepIds = new Set<string>();
            const built: RunPaceGroup[] = patch.paceGroups.map((tpl, idx) => {
              if (tpl.id) {
                if (!existingPgs.some((ep) => ep.id === tpl.id)) {
                  throw new Error("Pace group does not belong to this run.");
                }
                keepIds.add(tpl.id);
              }
              return {
                id: tpl.id ?? genUuid(),
                runId,
                label: tpl.label,
                paceSecPerKm: tpl.paceSecPerKm,
                paceRangeLabel: tpl.paceRangeLabel,
                pacerId: tpl.pacerId,
                maxCapacity: tpl.maxCapacity,
                sortOrder: tpl.sortOrder ?? idx,
                goingCount: 0,
                waitlistCount: 0,
              };
            });
            for (const oldPg of existingPgs) {
              if (!keepIds.has(oldPg.id)) {
                const referenced = runRsvps.some(
                  (r) => r.paceGroupId === oldPg.id && r.status !== "cancelled"
                );
                if (referenced) {
                  throw new Error("Cannot remove a pace group referenced by active RSVPs.");
                }
              }
            }
            nextPgs = built;
          }

          const capOutcome = computeCapacityEditPromotion({
            run: nextRun,
            paceGroups: nextPgs,
            rsvps: runRsvps,
            nowIso,
            isBlockedWithHost: (uid) => hasBlock(state, nextRun.hostId, uid),
          });
          if (!capOutcome.ok) throw new Error(capOutcome.error);

          Object.assign(run, nextRun);
          state.paceGroups = state.paceGroups.filter((pg) => pg.runId !== runId).concat(nextPgs);
          state.rsvps = state.rsvps.filter((r) => r.runId !== runId).concat(capOutcome.updatedRsvps);

          for (const promoted of capOutcome.promotedRsvps) {
            pushNotification(state, {
              userId: promoted.userId,
              actorId: null,
              type: "waitlist_promoted",
              title: "You're off the waitlist!",
              body: `A spot opened up for ${run.title}. You are now confirmed.`,
              linkUrl: `/runs/${run.slug}`,
            });
          }

          const scheduleChanged =
            run.startsAt !== oldStartsAt ||
            run.meetingPointName !== oldMeeting ||
            run.lat !== oldLat ||
            run.lng !== oldLng;
          const earliestMs = Math.min(
            new Date(oldStartsAt).getTime(),
            new Date(run.startsAt).getTime()
          );
          if (scheduleChanged && earliestMs <= Date.now() + 7 * 86400_000) {
            for (const r of capOutcome.updatedRsvps) {
              if (r.status === "going" && r.userId !== user.id) {
                pushNotification(state, {
                  userId: r.userId,
                  actorId: user.id,
                  type: "run_schedule_changed",
                  title: `Run details updated: ${run.title}`,
                  body: "Start time or meeting point changed. Check the updated meetup details.",
                  linkUrl: `/runs/${run.slug}`,
                });
              }
            }
          }

          return projectRun(state, run, user.id, false);
        });
      },

      async cancelRunOccurrence(runId: string, reason = "") {
        return store.mutate((state) => {
          const user = requireUser(state);
          const run = state.runs.find((r) => r.id === runId);
          if (!run) throw new Error("Run not found.");
          const canManage =
            (run.runType === "casual" && run.hostId === user.id) ||
            (run.runType === "club" && isClubCaptain(state, run.clubId, user.id));
          if (!canManage) throw new Error("Not authorized to cancel this run.");
          if (run.status !== "scheduled" || new Date(run.startsAt).getTime() <= Date.now()) {
            throw new Error("Only upcoming scheduled runs can be cancelled.");
          }

          run.status = "cancelled";
          run.cancellationReason = reason.trim() || null;
          if (run.seriesId) run.isSeriesOverride = true;
          run.updatedAt = new Date().toISOString();

          for (const r of state.rsvps) {
            if (
              r.runId === run.id &&
              r.status !== "cancelled" &&
              r.userId !== user.id
            ) {
              pushNotification(state, {
                userId: r.userId,
                actorId: user.id,
                type: "run_cancelled",
                title: `Run cancelled: ${run.title}`,
                body: run.cancellationReason || "The organizer cancelled this run.",
                linkUrl: `/runs/${run.slug}`,
              });
            }
          }

          return projectRun(state, run, user.id, false);
        });
      },

      async updateRunSeries(seriesId: string, patch: RunSeriesPatch) {
        return store.mutate((state) => {
          const user = requireUser(state);
          const series = state.runSeries.find((s) => s.id === seriesId);
          if (!series) throw new Error("Run series not found.");
          if (!isClubCaptain(state, series.clubId, user.id)) {
            throw new Error("Only active Club Captains can edit recurring schedules.");
          }
          if (series.isPaused && patch.isPaused === false) {
            const activeCount = state.runSeries.filter(
              (s) => s.clubId === series.clubId && !s.isPaused
            ).length;
            if (activeCount >= 20) {
              throw new Error("A club may maintain at most 20 active recurring schedules.");
            }
          }

          const prevTime = series.startTimeLocal;
          const prevTz = series.timezone;
          const prevMeeting = series.meetingPointName;
          const prevLat = series.lat;
          const prevLng = series.lng;

          const nextMaxCap = patch.maxCapacity !== undefined ? patch.maxCapacity : series.maxCapacity;
          const nextPgs = patch.defaultPaceGroups ?? series.defaultPaceGroups;
          for (const pg of nextPgs) {
            if (pg.maxCapacity !== null && nextMaxCap !== null && pg.maxCapacity > nextMaxCap) {
              throw new Error("Pace group capacity cannot exceed series max capacity.");
            }
          }

          const nowIso = new Date().toISOString();
          Object.assign(series, {
            isPaused: patch.isPaused ?? series.isPaused,
            maxCapacity: nextMaxCap,
            defaultPaceGroups: nextPgs,
            title: patch.title !== undefined ? patch.title.trim() : series.title,
            description: patch.description !== undefined ? patch.description.trim() : series.description,
            startTimeLocal: patch.startTimeLocal ?? series.startTimeLocal,
            timezone: patch.timezone ?? series.timezone,
            durationEstMin: patch.durationEstMin ?? series.durationEstMin,
            distanceKm: patch.distanceKm ?? series.distanceKm,
            targetPaceSecPerKm: patch.targetPaceSecPerKm ?? series.targetPaceSecPerKm,
            meetingPointName:
              patch.meetingPointName !== undefined ? patch.meetingPointName.trim() : series.meetingPointName,
            meetingPointNotes:
              patch.meetingPointNotes !== undefined ? patch.meetingPointNotes.trim() : series.meetingPointNotes,
            area: patch.area ?? series.area,
            lat: patch.lat ?? series.lat,
            lng: patch.lng ?? series.lng,
            routePolyline: patch.routePolyline !== undefined ? patch.routePolyline : series.routePolyline,
            elevationGainM: patch.elevationGainM ?? series.elevationGainM,
            tags: patch.tags ?? series.tags,
            updatedAt: nowIso,
          });

          const timeOrLocChanged =
            series.startTimeLocal !== prevTime ||
            series.timezone !== prevTz ||
            series.meetingPointName !== prevMeeting ||
            series.lat !== prevLat ||
            series.lng !== prevLng;

          const notifiedUsers = new Set<string>();
          const club = state.clubs.find((c) => c.id === series.clubId);

          for (const r of state.runs) {
            if (
              r.seriesId === series.id &&
              r.status === "scheduled" &&
              new Date(r.startsAt).getTime() > Date.now() &&
              !r.isSeriesOverride &&
              r.seriesOccurrenceDate
            ) {
              const recomputed = zonedWallClockToUtc(
                r.seriesOccurrenceDate,
                series.startTimeLocal,
                series.timezone
              );
              if (recomputed.getTime() <= Date.now()) {
                throw new Error(
                  "Updated start time falls in the past for an upcoming occurrence; override or cancel that date first."
                );
              }
              const oldStartsMs = new Date(r.startsAt).getTime();
              r.title = series.title;
              r.description = series.description;
              r.startsAt = recomputed.toISOString();
              r.durationEstMin = series.durationEstMin;
              r.distanceKm = series.distanceKm;
              r.targetPaceSecPerKm = series.targetPaceSecPerKm;
              r.meetingPointName = series.meetingPointName;
              r.meetingPointNotes = series.meetingPointNotes;
              r.area = series.area;
              r.lat = series.lat;
              r.lng = series.lng;
              r.routePolyline = series.routePolyline;
              r.elevationGainM = series.elevationGainM;
              r.tags = [...series.tags];
              r.updatedAt = nowIso;

              if (
                timeOrLocChanged &&
                Math.min(oldStartsMs, recomputed.getTime()) <= Date.now() + 7 * 86400_000
              ) {
                for (const rsvp of state.rsvps) {
                  if (rsvp.runId === r.id && rsvp.status === "going" && rsvp.userId !== user.id) {
                    notifiedUsers.add(rsvp.userId);
                  }
                }
              }
            }
          }

          for (const uid of notifiedUsers) {
            pushNotification(state, {
              userId: uid,
              actorId: user.id,
              type: "run_schedule_changed",
              title: `Schedule updated: ${series.title}`,
              body: "Time or meeting point changed for an upcoming club run.",
              linkUrl: `/clubs/${club?.slug ?? ""}`,
            });
          }

          return { ...series };
        });
      },

      async materializeClubSeries(seriesId: string, horizonWeeks = 6) {
        return store.mutate((state) => {
          const user = requireUser(state);
          const series = state.runSeries.find((s) => s.id === seriesId);
          if (!series) throw new Error("Run series not found.");
          if (!isClubCaptain(state, series.clubId, user.id)) {
            throw new Error("Only active Club Captains can extend schedules.");
          }
          if (series.isPaused) return { created: 0 };
          const club = state.clubs.find((c) => c.id === series.clubId)!;
          const occs = materializeSeriesOccurrences(series, state.runs, {
            clubSlug: club.slug,
            horizonWeeks,
          });
          const nowIso = new Date().toISOString();
          let created = 0;
          for (const occ of occs) {
            const runId = genUuid();
            state.runs.push({
              id: runId,
              slug: occ.slug,
              runType: "club",
              clubId: series.clubId,
              seriesId: series.id,
              seriesOccurrenceDate: occ.occurrenceDate,
              isSeriesOverride: false,
              hostId: series.createdBy,
              title: series.title,
              description: series.description,
              startsAt: occ.startsAt,
              durationEstMin: series.durationEstMin,
              distanceKm: series.distanceKm,
              targetPaceSecPerKm: series.targetPaceSecPerKm,
              meetingPointName: series.meetingPointName,
              meetingPointNotes: series.meetingPointNotes,
              area: series.area,
              lat: series.lat,
              lng: series.lng,
              routePolyline: series.routePolyline,
              elevationGainM: series.elevationGainM,
              maxCapacity: series.maxCapacity,
              requiresHostApproval: false,
              tags: [...series.tags],
              status: "scheduled",
              cancellationReason: null,
              createdAt: nowIso,
              updatedAt: nowIso,
              goingCount: 0,
              waitlistCount: 0,
            });
            series.defaultPaceGroups.forEach((pg, idx) => {
              state.paceGroups.push({
                id: genUuid(),
                runId,
                label: pg.label,
                paceSecPerKm: pg.paceSecPerKm,
                paceRangeLabel: pg.paceRangeLabel,
                pacerId: pg.pacerId,
                maxCapacity: pg.maxCapacity,
                sortOrder: pg.sortOrder ?? idx,
                goingCount: 0,
                waitlistCount: 0,
              });
            });
            if (!series.materializedThrough || occ.occurrenceDate > series.materializedThrough) {
              series.materializedThrough = occ.occurrenceDate;
            }
            created++;
          }
          return { created };
        });
      },

      async rsvpToRun(runId: string, paceGroupId: string | null = null) {
        return store.mutate((state) => {
          const user = requireUser(state);
          const run = state.runs.find((r) => r.id === runId);
          if (!run) throw new Error("Run not found.");
          const nowIso = new Date().toISOString();
          const paceGroups = state.paceGroups.filter((pg) => pg.runId === runId);
          const runRsvps = state.rsvps.filter((r) => r.runId === runId);

          const outcome = computeRsvpTransition({
            run,
            paceGroups,
            rsvps: runRsvps,
            userId: user.id,
            paceGroupId,
            nowIso,
            newRsvpId: genUuid(),
            isBlockedWithHost: (uid) => hasBlock(state, run.hostId, uid),
          });
          if (!outcome.ok) throw new Error(outcome.error);

          state.rsvps = state.rsvps.filter((r) => r.runId !== runId).concat(outcome.updatedRsvps);

          if (outcome.emittedEvent === "rsvp_request") {
            pushNotification(
              state,
              {
                userId: run.hostId,
                actorId: user.id,
                type: "rsvp_request",
                title: `New RSVP request for ${run.title}`,
                body: `@${user.handle} requested to join your run.`,
                linkUrl: `/runs/${run.slug}`,
              },
              10
            );
          } else if (outcome.emittedEvent === "rsvp_waitlisted") {
            pushNotification(state, {
              userId: user.id,
              actorId: null,
              type: "rsvp_waitlisted",
              title: "Added to waitlist",
              body: `You are on the waitlist for ${run.title}.`,
              linkUrl: `/runs/${run.slug}`,
            });
          }

          for (const promoted of outcome.promotedRsvps) {
            pushNotification(state, {
              userId: promoted.userId,
              actorId: null,
              type: "waitlist_promoted",
              title: "You're off the waitlist!",
              body: `A spot opened up for ${run.title}. You are now confirmed.`,
              linkUrl: `/runs/${run.slug}`,
            });
          }

          return outcome.affectedRsvp;
        });
      },

      async cancelRsvp(runId: string) {
        return store.mutate((state) => {
          const user = requireUser(state);
          const run = state.runs.find((r) => r.id === runId);
          if (!run) throw new Error("Run not found.");
          const nowIso = new Date().toISOString();
          const paceGroups = state.paceGroups.filter((pg) => pg.runId === runId);
          const runRsvps = state.rsvps.filter((r) => r.runId === runId);

          const outcome = computeCancelAndPromote({
            run,
            paceGroups,
            rsvps: runRsvps,
            userId: user.id,
            nowIso,
            isBlockedWithHost: (uid) => hasBlock(state, run.hostId, uid),
          });
          if (!outcome.ok) throw new Error(outcome.error);

          state.rsvps = state.rsvps.filter((r) => r.runId !== runId).concat(outcome.updatedRsvps);
          for (const promoted of outcome.promotedRsvps) {
            pushNotification(state, {
              userId: promoted.userId,
              actorId: null,
              type: "waitlist_promoted",
              title: "You're off the waitlist!",
              body: `A spot opened up for ${run.title}. You are now confirmed.`,
              linkUrl: `/runs/${run.slug}`,
            });
          }
          return outcome.affectedRsvp;
        });
      },

      async decideRsvpRequest(rsvpId: string, approve: boolean) {
        return store.mutate((state) => {
          const user = requireUser(state);
          const target = state.rsvps.find((r) => r.id === rsvpId);
          if (!target) throw new Error("RSVP request not found.");
          const run = state.runs.find((r) => r.id === target.runId);
          if (!run) throw new Error("Run not found.");
          const nowIso = new Date().toISOString();
          const runRsvps = state.rsvps.filter((r) => r.runId === run.id);

          const outcome = computeApprovalDecision({
            run,
            rsvps: runRsvps,
            rsvpId,
            actorUserId: user.id,
            approve,
            nowIso,
            isBlockedWithHost: (uid) => hasBlock(state, run.hostId, uid),
          });
          if (!outcome.ok) throw new Error(outcome.error);

          state.rsvps = state.rsvps.filter((r) => r.runId !== run.id).concat(outcome.updatedRsvps);
          if (outcome.emittedEvent === "rsvp_approved") {
            pushNotification(state, {
              userId: outcome.affectedRsvp.userId,
              actorId: user.id,
              type: "rsvp_approved",
              title: "RSVP approved!",
              body: `You're confirmed for ${run.title}. Exact meetup details are now unlocked.`,
              linkUrl: `/runs/${run.slug}`,
            });
          } else if (outcome.emittedEvent === "rsvp_waitlisted") {
            pushNotification(state, {
              userId: outcome.affectedRsvp.userId,
              actorId: user.id,
              type: "rsvp_waitlisted",
              title: "Approved onto waitlist",
              body: `${run.title} is full, so you were approved onto the waitlist.`,
              linkUrl: `/runs/${run.slug}`,
            });
          }
          return outcome.affectedRsvp;
        });
      },
    },

    clubs: {
      async listClubs(filters?: ClubFilters) {
        const state = await store.load();
        let list = state.clubs.map((c) => ({
          ...c,
          memberCount: state.clubMembers.filter(
            (m) => m.clubId === c.id && m.status === "active"
          ).length,
        }));
        if (filters?.area) list = list.filter((c) => c.homeArea === filters.area);
        if (filters?.joinPolicy && filters.joinPolicy !== "all") {
          list = list.filter((c) => c.joinPolicy === filters.joinPolicy);
        }
        if (filters?.query?.trim()) {
          const q = filters.query.trim().toLowerCase();
          list = list.filter(
            (c) =>
              c.name.toLowerCase().includes(q) ||
              c.tagline.toLowerCase().includes(q) ||
              c.homeArea.toLowerCase().includes(q)
          );
        }
        return list.sort((a, b) => b.memberCount - a.memberCount);
      },

      async getClubBySlug(slug: string): Promise<ClubDetail | null> {
        const state = await store.load();
        const viewerId = state.activeUserId;
        const rawClub = state.clubs.find((c) => c.slug === slug);
        if (!rawClub) return null;

        const memberCount = state.clubMembers.filter(
          (m) => m.clubId === rawClub.id && m.status === "active"
        ).length;
        const club: Club = { ...rawClub, memberCount };

        const myMembership = viewerId
          ? state.clubMembers.find((m) => m.clubId === club.id && m.userId === viewerId) ?? null
          : null;
        const canManageClub = isClubCaptain(state, club.id, viewerId);
        const isOwner = isClubOwner(state, club.id, viewerId);
        const canSeeRoster =
          club.joinPolicy === "open" ||
          canManageClub ||
          (myMembership?.status === "active");

        const hydrateMember = (m: ClubMember): ClubMember => {
          const prof = state.profiles.find((p) => p.id === m.userId);
          return { ...m, profile: prof ? toPublicProfile(state, prof) : undefined };
        };

        const members = canSeeRoster
          ? state.clubMembers
              .filter((m) => m.clubId === club.id && m.status === "active")
              .map(hydrateMember)
          : [];
        const pendingMembers = canManageClub
          ? state.clubMembers
              .filter((m) => m.clubId === club.id && m.status === "pending")
              .map(hydrateMember)
          : [];

        const series = state.runSeries.filter((s) => s.clubId === club.id);
        const nowMs = Date.now();
        const upcomingRuns = state.runs
          .filter(
            (r) =>
              r.clubId === club.id &&
              r.status === "scheduled" &&
              new Date(r.startsAt).getTime() > nowMs
          )
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
          .map((r) => projectRun(state, r, viewerId, true));

        return {
          club,
          myMembership,
          members,
          pendingMembers,
          series,
          upcomingRuns,
          canManageClub,
          isOwner,
        };
      },

      async createClub(input: CreateClubInput) {
        return store.mutate((state) => {
          const user = requireUser(state);
          const ownedCount = state.clubMembers.filter(
            (m) => m.userId === user.id && m.role === "owner" && m.status === "active"
          ).length;
          if (ownedCount >= 10) {
            throw new Error("Each runner may own at most 10 clubs.");
          }
          const id = genUuid();
          const baseSlug = slugify(input.slug || input.name);
          const slug = state.clubs.some((c) => c.slug === baseSlug)
            ? `${baseSlug}-${id.slice(0, 4)}`
            : baseSlug;
          const nowIso = new Date().toISOString();
          const club: Club = {
            id,
            slug,
            name: input.name.trim(),
            tagline: input.tagline.trim(),
            description: input.description.trim(),
            homeArea: input.homeArea,
            city: input.city ?? "Singapore",
            coverImageUrl: input.coverImageUrl ?? null,
            joinPolicy: input.joinPolicy,
            createdBy: user.id,
            createdAt: nowIso,
            memberCount: 1,
          };
          state.clubs.push(club);
          state.clubMembers.push({
            clubId: id,
            userId: user.id,
            role: "owner",
            status: "active",
            joinedAt: nowIso,
          });
          return club;
        });
      },

      async updateClub(clubId: string, patch: ClubPatch) {
        return store.mutate((state) => {
          const user = requireUser(state);
          if (!isClubCaptain(state, clubId, user.id)) {
            throw new Error("Only active Club Captains can update club settings.");
          }
          const club = state.clubs.find((c) => c.id === clubId);
          if (!club) throw new Error("Club not found.");
          if (patch.name !== undefined) club.name = patch.name.trim();
          if (patch.tagline !== undefined) club.tagline = patch.tagline.trim();
          if (patch.description !== undefined) club.description = patch.description.trim();
          if (patch.homeArea !== undefined) club.homeArea = patch.homeArea;
          if (patch.coverImageUrl !== undefined) club.coverImageUrl = patch.coverImageUrl;
          if (patch.joinPolicy !== undefined) club.joinPolicy = patch.joinPolicy;
          return { ...club };
        });
      },

      async deleteClub(clubId: string) {
        await store.mutate((state) => {
          const user = requireUser(state);
          if (!isClubOwner(state, clubId, user.id)) {
            throw new Error("Only an active club owner can delete a club.");
          }
          const hasUpcoming = state.runs.some(
            (r) =>
              r.clubId === clubId &&
              r.status === "scheduled" &&
              new Date(r.startsAt).getTime() > Date.now()
          );
          if (hasUpcoming) {
            throw new Error("Cancel all upcoming scheduled club runs before deleting the club.");
          }
          state.runSeries = state.runSeries.filter((s) => s.clubId !== clubId);
          state.clubMembers = state.clubMembers.filter((m) => m.clubId !== clubId);
          state.runs.forEach((r) => {
            if (r.clubId === clubId) {
              r.clubId = null;
              r.seriesId = null;
            }
          });
          state.clubs = state.clubs.filter((c) => c.id !== clubId);
        });
      },

      async joinOrRequestClub(clubId: string) {
        return store.mutate((state) => {
          const user = requireUser(state);
          const club = state.clubs.find((c) => c.id === clubId);
          if (!club) throw new Error("Club not found.");
          const existing = state.clubMembers.find(
            (m) => m.clubId === clubId && m.userId === user.id
          );
          if (existing) return existing;

          const status = club.joinPolicy === "open" ? "active" : "pending";
          const member: ClubMember = {
            clubId,
            userId: user.id,
            role: "member",
            status,
            joinedAt: new Date().toISOString(),
          };
          state.clubMembers.push(member);

          if (status === "pending") {
            const captains = state.clubMembers.filter(
              (m) =>
                m.clubId === clubId &&
                m.status === "active" &&
                (m.role === "owner" || m.role === "admin") &&
                m.userId !== user.id
            );
            for (const cap of captains) {
              pushNotification(
                state,
                {
                  userId: cap.userId,
                  actorId: user.id,
                  type: "club_join_request",
                  title: `New join request for ${club.name}`,
                  body: `@${user.handle} requested to join ${club.name}.`,
                  linkUrl: `/clubs/${club.slug}`,
                },
                10
              );
            }
          }
          return member;
        });
      },

      async leaveClub(clubId: string) {
        await store.mutate((state) => {
          const user = requireUser(state);
          const existing = state.clubMembers.find(
            (m) => m.clubId === clubId && m.userId === user.id
          );
          if (!existing) return;
          if (existing.role === "owner" && existing.status === "active") {
            const otherOwners = state.clubMembers.filter(
              (m) =>
                m.clubId === clubId &&
                m.userId !== user.id &&
                m.role === "owner" &&
                m.status === "active"
            ).length;
            if (otherOwners === 0) {
              throw new Error("Transfer club ownership before leaving as the sole owner.");
            }
          }
          state.clubMembers = state.clubMembers.filter(
            (m) => !(m.clubId === clubId && m.userId === user.id)
          );
          scrubPacerAssignments(state, clubId, user.id);
        });
      },

      async removeClubMember(clubId: string, userId: string) {
        await store.mutate((state) => {
          const actor = requireUser(state);
          const target = state.clubMembers.find(
            (m) => m.clubId === clubId && m.userId === userId
          );
          if (!target) return;
          const actorOwner = isClubOwner(state, clubId, actor.id);
          const actorCaptain = isClubCaptain(state, clubId, actor.id);
          const allowed =
            actor.id === userId ||
            actorOwner ||
            (actorCaptain && (target.role === "member" || target.role === "pacer"));
          if (!allowed) throw new Error("Not authorized to remove this club member.");

          if (target.role === "owner" && target.status === "active") {
            const otherOwners = state.clubMembers.filter(
              (m) =>
                m.clubId === clubId &&
                m.userId !== userId &&
                m.role === "owner" &&
                m.status === "active"
            ).length;
            if (otherOwners === 0) {
              throw new Error("A club must retain at least one active owner.");
            }
          }

          state.clubMembers = state.clubMembers.filter(
            (m) => !(m.clubId === clubId && m.userId === userId)
          );
          scrubPacerAssignments(state, clubId, userId);
        });
      },

      async decideClubMember(clubId: string, userId: string, approve: boolean) {
        await store.mutate((state) => {
          const actor = requireUser(state);
          if (!isClubCaptain(state, clubId, actor.id)) {
            throw new Error("Only active Club Captains can decide membership requests.");
          }
          const target = state.clubMembers.find(
            (m) => m.clubId === clubId && m.userId === userId && m.status === "pending"
          );
          if (!target) return;
          if (!approve) {
            state.clubMembers = state.clubMembers.filter(
              (m) => !(m.clubId === clubId && m.userId === userId)
            );
            return;
          }
          target.status = "active";
          const club = state.clubs.find((c) => c.id === clubId);
          if (club) {
            pushNotification(state, {
              userId,
              actorId: actor.id,
              type: "club_approved",
              title: `Welcome to ${club.name}`,
              body: `Your membership request for ${club.name} was approved.`,
              linkUrl: `/clubs/${club.slug}`,
            });
          }
        });
      },

      async updateClubMemberRole(clubId: string, userId: string, role: ClubRole) {
        return store.mutate((state) => {
          const actor = requireUser(state);
          const target = state.clubMembers.find(
            (m) => m.clubId === clubId && m.userId === userId
          );
          if (!target) throw new Error("Club member not found.");
          if (role === "owner") {
            throw new Error("Use Transfer Ownership to assign the owner role.");
          }
          const actorOwner = isClubOwner(state, clubId, actor.id);
          const actorCaptain = isClubCaptain(state, clubId, actor.id);
          const canEdit =
            (actorOwner && target.role !== "owner") ||
            (actorCaptain &&
              (target.role === "member" || target.role === "pacer") &&
              (role === "member" || role === "pacer"));
          if (!canEdit) {
            throw new Error("Not authorized to update this member's role.");
          }
          if (target.role === "owner") {
            throw new Error("A club must retain at least one active owner.");
          }
          const prevRole = target.role;
          target.role = role;
          target.status = "active";
          if (prevRole !== "member" && role === "member") {
            scrubPacerAssignments(state, clubId, userId);
          }
          return { ...target };
        });
      },

      async transferClubOwnership(clubId: string, targetUserId: string) {
        await store.mutate((state) => {
          const actor = requireUser(state);
          if (!isClubOwner(state, clubId, actor.id)) {
            throw new Error("Only an active club owner can transfer ownership.");
          }
          if (targetUserId === actor.id) {
            throw new Error("Target runner must be another active club member.");
          }
          const target = state.clubMembers.find(
            (m) => m.clubId === clubId && m.userId === targetUserId && m.status === "active"
          );
          if (!target) throw new Error("Target runner must be an active member of this club.");
          const targetOwned = state.clubMembers.filter(
            (m) => m.userId === targetUserId && m.role === "owner" && m.status === "active"
          ).length;
          if (targetOwned >= 10) {
            throw new Error("Target runner already owns 10 clubs.");
          }
          const caller = state.clubMembers.find(
            (m) => m.clubId === clubId && m.userId === actor.id
          )!;
          target.role = "owner";
          caller.role = "admin";
        });
      },
    },

    social: {
      async postRunMessage(runId, body, opts) {
        return store.mutate((state) => {
          const user = requireUser(state);
          const run = state.runs.find((r) => r.id === runId);
          if (!run) throw new Error("Run not found.");
          if (!canViewRunDetails(state, run, user.id)) {
            throw new Error("Not authorized to post in this run chat.");
          }
          if (run.runType === "casual" && hasBlock(state, user.id, run.hostId)) {
            throw new Error("Unable to post to this run chat.");
          }
          const isAnnouncement = Boolean(opts?.isAnnouncement);
          const isPinned = Boolean(opts?.isPinned);
          const canAnnounce =
            (run.runType === "casual" && run.hostId === user.id) ||
            (run.clubId && isClubCaptain(state, run.clubId, user.id)) ||
            isActiveRunPacer(state, run, user.id);
          if ((isAnnouncement || isPinned) && !canAnnounce) {
            throw new Error("Only hosts, captains, or assigned pacers can post announcements.");
          }
          const msg: RunMessage = {
            id: genUuid(),
            runId,
            authorId: user.id,
            body: body.trim().slice(0, 1000),
            isAnnouncement,
            isPinned: isAnnouncement && isPinned,
            createdAt: new Date().toISOString(),
          };
          state.messages.push(msg);

          if (isAnnouncement) {
            for (const r of state.rsvps) {
              if (r.runId === run.id && r.status === "going" && r.userId !== user.id) {
                pushNotification(state, {
                  userId: r.userId,
                  actorId: user.id,
                  type: "announcement",
                  title: `Announcement: ${run.title}`,
                  body: msg.body.slice(0, 160),
                  linkUrl: `/runs/${run.slug}`,
                });
              }
            }
          }
          return { ...msg, author: toPublicProfile(state, user) };
        });
      },

      async togglePinMessage(messageId: string, pinned: boolean) {
        return store.mutate((state) => {
          const user = requireUser(state);
          const msg = state.messages.find((m) => m.id === messageId);
          if (!msg) throw new Error("Message not found.");
          const run = state.runs.find((r) => r.id === msg.runId);
          if (!run) throw new Error("Run not found.");
          const canPin =
            (run.runType === "casual" && run.hostId === user.id) ||
            (run.clubId && isClubCaptain(state, run.clubId, user.id)) ||
            isActiveRunPacer(state, run, user.id);
          if (!canPin) throw new Error("Not authorized to pin messages on this run.");
          if (pinned && !msg.isAnnouncement) {
            throw new Error("Only announcements can be pinned.");
          }
          msg.isPinned = pinned;
          const prof = state.profiles.find((p) => p.id === msg.authorId);
          return { ...msg, author: prof ? toPublicProfile(state, prof) : null };
        });
      },

      async deleteRunMessage(messageId: string) {
        await store.mutate((state) => {
          const user = requireUser(state);
          const msg = state.messages.find((m) => m.id === messageId);
          if (!msg) return;
          const run = state.runs.find((r) => r.id === msg.runId);
          const canDelete =
            msg.authorId === user.id ||
            (run &&
              ((run.runType === "casual" && run.hostId === user.id) ||
                (run.clubId && isClubCaptain(state, run.clubId, user.id))));
          if (!canDelete) throw new Error("Not authorized to delete this message.");
          state.messages = state.messages.filter((m) => m.id !== messageId);
        });
      },

      async postRecap(runId: string, input: PostRecapInput) {
        return store.mutate((state) => {
          const user = requireUser(state);
          const run = state.runs.find((r) => r.id === runId);
          if (!run) throw new Error("Run not found.");
          if (run.status === "cancelled" || new Date(run.startsAt).getTime() > Date.now()) {
            throw new Error("Recaps can only be posted for completed, non-cancelled runs.");
          }
          const eligible =
            isGoingOnRun(state, run.id, user.id) ||
            (run.runType === "casual" && run.hostId === user.id) ||
            (run.clubId && isClubCaptain(state, run.clubId, user.id));
          if (!eligible) throw new Error("Only attendees or hosts can post a run recap.");

          const photos = (input.photoUrls ?? input.photoPaths).slice(0, 4);
          if (photos.length > 0 && !isOpenRun(run)) {
            throw new Error("Approval-gated casual runs support text-only recaps.");
          }
          const rec = {
            id: genUuid(),
            runId,
            authorId: user.id,
            caption: input.caption.trim().slice(0, 1000),
            photoUrls: photos,
            actualDistanceKm: input.actualDistanceKm,
            createdAt: new Date().toISOString(),
          };
          state.recaps.unshift(rec);
          return {
            ...rec,
            author: toPublicProfile(state, user),
            kudosCount: 0,
            viewerHasKudoed: false,
          };
        });
      },

      async deleteRecap(recapId: string) {
        await store.mutate((state) => {
          const user = requireUser(state);
          const rec = state.recaps.find((r) => r.id === recapId);
          if (!rec) return;
          const run = state.runs.find((r) => r.id === rec.runId);
          const canDelete =
            rec.authorId === user.id ||
            (run &&
              ((run.runType === "casual" && run.hostId === user.id) ||
                (run.clubId && isClubCaptain(state, run.clubId, user.id))));
          if (!canDelete) throw new Error("Not authorized to delete this recap.");
          state.recaps = state.recaps.filter((r) => r.id !== recapId);
          state.recapKudos = state.recapKudos.filter((k) => k.recapId !== recapId);
        });
      },

      async toggleRecapKudo(recapId: string) {
        return store.mutate((state) => {
          const user = requireUser(state);
          const rec = state.recaps.find((r) => r.id === recapId);
          if (!rec) throw new Error("Recap not found.");
          const run = state.runs.find((r) => r.id === rec.runId);
          if (!run || !canViewRunDetails(state, run, user.id)) {
            throw new Error("Recap not accessible.");
          }
          const existingIdx = state.recapKudos.findIndex(
            (k) => k.recapId === recapId && k.userId === user.id
          );
          if (existingIdx >= 0) {
            state.recapKudos.splice(existingIdx, 1);
            return {
              viewerHasKudoed: false,
              kudosCount: state.recapKudos.filter((k) => k.recapId === recapId).length,
            };
          }
          if (hasBlock(state, user.id, rec.authorId)) {
            throw new Error("Cannot kudo this recap.");
          }
          state.recapKudos.push({
            recapId,
            userId: user.id,
            createdAt: new Date().toISOString(),
          });
          if (rec.authorId !== user.id) {
            pushNotification(
              state,
              {
                userId: rec.authorId,
                actorId: user.id,
                type: "recap_kudos",
                title: "Recap kudos",
                body: `@${user.handle} gave kudos to your run recap.`,
                linkUrl: `/runs/${run.slug}`,
              },
              10
            );
          }
          return {
            viewerHasKudoed: true,
            kudosCount: state.recapKudos.filter((k) => k.recapId === recapId).length,
          };
        });
      },

      async toggleFollow(targetUserId: string) {
        return store.mutate((state) => {
          const user = requireUser(state);
          if (user.id === targetUserId) throw new Error("Cannot follow yourself.");
          const idx = state.follows.findIndex(
            (f) => f.followerId === user.id && f.followingId === targetUserId
          );
          if (idx >= 0) {
            state.follows.splice(idx, 1);
            return { isFollowing: false };
          }
          if (hasBlock(state, user.id, targetUserId)) {
            throw new Error("Cannot follow this runner.");
          }
          state.follows.push({
            followerId: user.id,
            followingId: targetUserId,
            createdAt: new Date().toISOString(),
          });
          pushNotification(
            state,
            {
              userId: targetUserId,
              actorId: user.id,
              type: "new_follower",
              title: "New follower",
              body: `@${user.handle} started following you.`,
              linkUrl: `/runners/${user.handle}`,
            },
            10
          );
          return { isFollowing: true };
        });
      },

      async blockUser(targetUserId: string) {
        await store.mutate((state) => {
          const user = requireUser(state);
          if (user.id === targetUserId) throw new Error("Cannot block yourself.");
          const nowIso = new Date().toISOString();
          if (!state.blocks.some((b) => b.blockerId === user.id && b.blockedId === targetUserId)) {
            state.blocks.push({ blockerId: user.id, blockedId: targetUserId, createdAt: nowIso });
          }

          // Sever follows in either direction
          state.follows = state.follows.filter(
            (f) =>
              !(
                (f.followerId === user.id && f.followingId === targetUserId) ||
                (f.followerId === targetUserId && f.followingId === user.id)
              )
          );

          // Bidirectionally cancel upcoming scheduled casual RSVPs where either user is host
          const casualRuns = state.runs
            .filter(
              (r) =>
                r.runType === "casual" &&
                r.status === "scheduled" &&
                new Date(r.startsAt).getTime() > Date.now() &&
                (r.hostId === user.id || r.hostId === targetUserId)
            )
            .sort((a, b) => a.id.localeCompare(b.id));

          for (const run of casualRuns) {
            const attendeeId = run.hostId === user.id ? targetUserId : user.id;
            const rsvp = state.rsvps.find(
              (rr) => rr.runId === run.id && rr.userId === attendeeId && rr.status !== "cancelled"
            );
            if (!rsvp) continue;
            const outcome = computeCancelAndPromote({
              run,
              paceGroups: [],
              rsvps: state.rsvps.filter((rr) => rr.runId === run.id),
              userId: attendeeId,
              nowIso,
              isBlockedWithHost: (uid) => hasBlock(state, run.hostId, uid),
            });
            if (outcome.ok) {
              state.rsvps = state.rsvps
                .filter((rr) => rr.runId !== run.id)
                .concat(outcome.updatedRsvps);
              for (const promoted of outcome.promotedRsvps) {
                pushNotification(state, {
                  userId: promoted.userId,
                  actorId: null,
                  type: "waitlist_promoted",
                  title: "You're off the waitlist!",
                  body: `A spot opened up for ${run.title}. You are now confirmed.`,
                  linkUrl: `/runs/${run.slug}`,
                });
              }
            }
          }
        });
      },

      async unblockUser(targetUserId: string) {
        await store.mutate((state) => {
          const user = requireUser(state);
          state.blocks = state.blocks.filter(
            (b) => !(b.blockerId === user.id && b.blockedId === targetUserId)
          );
        });
      },

      async submitReport(input: SubmitReportInput) {
        await store.mutate((state) => {
          const user = requireUser(state);
          state.reports.push({
            id: genUuid(),
            reporterId: user.id,
            targetType: input.targetType,
            targetId: input.targetId,
            reason: input.reason,
            details: input.details.trim().slice(0, 1000),
            status: "open",
            createdAt: new Date().toISOString(),
          });
        });
      },
    },

    messaging: {
      async listDmCandidates(query = "", limit = 30) {
        const state = await store.load();
        const user = requireUser(state);
        const q = query.trim().toLowerCase();
        const capped = Math.min(Math.max(limit, 1), 50);

        return state.profiles
          .filter((p) => p.id !== user.id)
          .filter((p) => evaluateDmEligibility(state, user.id, p.id).allowed)
          .filter(
            (p) =>
              !q ||
              p.handle.toLowerCase().includes(q) ||
              p.displayName.toLowerCase().includes(q)
          )
          .sort((a, b) => a.displayName.localeCompare(b.displayName))
          .slice(0, capped)
          .map((p) => toPublicProfile(state, p));
      },

      async getDmEligibility(targetUserId: string) {
        const state = await store.load();
        if (!state.activeUserId) return "privacy_restricted";
        return evaluateDmEligibility(state, state.activeUserId, targetUserId).reason;
      },

      async listDmThreads(): Promise<DmThread[]> {
        const state = await store.load();
        const user = requireUser(state);
        return state.dmThreads
          .filter((t) => t.participantA === user.id || t.participantB === user.id)
          .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt))
          .map((t) => {
            const peerId = t.participantA === user.id ? t.participantB : t.participantA;
            const peerProf = state.profiles.find((p) => p.id === peerId)!;
            const msgs = state.dmMessages
              .filter((m) => m.threadId === t.id)
              .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
            const last = msgs[msgs.length - 1];
            const unreadCount = msgs.filter(
              (m) => m.senderId !== user.id && m.readAt === null
            ).length;
            return {
              id: t.id,
              participantA: t.participantA,
              participantB: t.participantB,
              peer: toPublicProfile(state, peerProf),
              lastMessageAt: t.lastMessageAt,
              lastMessagePreview: last?.body ?? null,
              unreadCount,
              createdAt: t.createdAt,
            };
          });
      },

      async getOrCreateDmThread(targetUserId: string): Promise<DmThread> {
        return store.mutate((state) => {
          const user = requireUser(state);
          const elig = evaluateDmEligibility(state, user.id, targetUserId);
          if (!elig.allowed) {
            throw new Error(`DM not allowed: ${elig.reason}`);
          }
          const a = user.id < targetUserId ? user.id : targetUserId;
          const b = user.id < targetUserId ? targetUserId : user.id;
          let thread = state.dmThreads.find(
            (t) => t.participantA === a && t.participantB === b
          );
          if (!thread) {
            const nowIso = new Date().toISOString();
            thread = {
              id: genUuid(),
              participantA: a,
              participantB: b,
              lastMessageAt: nowIso,
              createdAt: nowIso,
            };
            state.dmThreads.push(thread);
          }
          const peerProf = state.profiles.find((p) => p.id === targetUserId)!;
          const msgs = state.dmMessages.filter((m) => m.threadId === thread!.id);
          return {
            id: thread.id,
            participantA: thread.participantA,
            participantB: thread.participantB,
            peer: toPublicProfile(state, peerProf),
            lastMessageAt: thread.lastMessageAt,
            lastMessagePreview: msgs[msgs.length - 1]?.body ?? null,
            unreadCount: msgs.filter((m) => m.senderId !== user.id && !m.readAt).length,
            createdAt: thread.createdAt,
          };
        });
      },

      async listDmMessages(threadId: string) {
        const state = await store.load();
        const user = requireUser(state);
        const thread = state.dmThreads.find(
          (t) =>
            t.id === threadId && (t.participantA === user.id || t.participantB === user.id)
        );
        if (!thread) throw new Error("Conversation not found.");
        return state.dmMessages
          .filter((m) => m.threadId === threadId)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      },

      async sendDmMessage(threadId: string, body: string) {
        return store.mutate((state) => {
          const user = requireUser(state);
          const thread = state.dmThreads.find(
            (t) =>
              t.id === threadId && (t.participantA === user.id || t.participantB === user.id)
          );
          if (!thread) throw new Error("Conversation not found.");
          if (hasBlock(state, thread.participantA, thread.participantB)) {
            throw new Error("You can no longer send messages in this conversation.");
          }
          const nowIso = new Date().toISOString();
          const msg: DmMessage = {
            id: genUuid(),
            threadId,
            senderId: user.id,
            body: body.trim().slice(0, 2000),
            readAt: null,
            createdAt: nowIso,
          };
          state.dmMessages.push(msg);
          thread.lastMessageAt = nowIso;

          const recipientId =
            thread.participantA === user.id ? thread.participantB : thread.participantA;
          pushNotification(state, {
            userId: recipientId,
            actorId: user.id,
            type: "new_dm",
            title: "Direct Message",
            body: `New message from @${user.handle}`,
            linkUrl: `/messages/${threadId}`,
          });
          return msg;
        });
      },

      async markThreadRead(threadId: string) {
        return store.mutate((state) => {
          const user = requireUser(state);
          const thread = state.dmThreads.find(
            (t) =>
              t.id === threadId && (t.participantA === user.id || t.participantB === user.id)
          );
          if (!thread) throw new Error("Not authorized");
          const nowIso = new Date().toISOString();
          let updated = 0;
          for (const m of state.dmMessages) {
            if (m.threadId === threadId && m.senderId !== user.id && m.readAt === null) {
              m.readAt = nowIso;
              updated++;
            }
          }
          return updated;
        });
      },
    },

    notifications: {
      async listNotifications() {
        const state = await store.load();
        if (!state.activeUserId) return [];
        return state.notifications
          .filter((n) => n.userId === state.activeUserId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      },

      async markNotificationRead(id: string) {
        await store.mutate((state) => {
          const user = requireUser(state);
          const n = state.notifications.find((x) => x.id === id && x.userId === user.id);
          if (n) n.read = true;
        });
      },

      async markAllNotificationsRead() {
        await store.mutate((state) => {
          const user = requireUser(state);
          state.notifications.forEach((n) => {
            if (n.userId === user.id) n.read = true;
          });
        });
      },
    },

    async uploadMedia(
      bucket: "avatars" | "club-covers" | "run-recaps",
      file: File | Blob,
      opts?: { clubId?: string }
    ): Promise<MediaUploadResult> {
      const state = await store.load();
      const user = requireUser(state);
      const dataUrl = await fileToDataUrl(file);
      const folder = bucket === "club-covers" ? opts?.clubId ?? "club" : user.id;
      const path = `${folder}/${genUuid()}.webp`;
      return { path, url: dataUrl };
    },

    subscribe(_channel: RealtimeChannelKey, onEvent: () => void) {
      return store.subscribe(onEvent);
    },
  };
}

function scrubPacerAssignments(state: DemoDatabaseState, clubId: string, userId: string): void {
  const nowMs = Date.now();
  const futureRunIds = new Set(
    state.runs
      .filter(
        (r) =>
          r.clubId === clubId &&
          r.status === "scheduled" &&
          new Date(r.startsAt).getTime() > nowMs
      )
      .map((r) => r.id)
  );
  for (const pg of state.paceGroups) {
    if (futureRunIds.has(pg.runId) && pg.pacerId === userId) {
      pg.pacerId = null;
    }
  }
  for (const s of state.runSeries) {
    if (s.clubId === clubId) {
      s.defaultPaceGroups = s.defaultPaceGroups.map((pg) =>
        pg.pacerId === userId ? { ...pg, pacerId: null } : pg
      );
    }
  }
}
