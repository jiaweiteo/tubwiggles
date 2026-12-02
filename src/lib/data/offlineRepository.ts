import type { OfflineStore } from "@/lib/pwa/offlineStore";
import type { MyRunItem, OfflineRunRecord, Run, RunDetail } from "@/lib/types";
import type { DataRepository } from "./repository";

function isUpcomingGoing(run: Run, status?: string | null): boolean {
  return (
    status === "going" &&
    run.status === "scheduled" &&
    new Date(run.startsAt).getTime() > Date.now()
  );
}

function toOfflineRecord(
  namespace: string,
  run: Run,
  paceGroupLabel: string | null,
  lastSyncedAt: string
): OfflineRunRecord {
  return {
    key: `${namespace}:${run.id}`,
    namespace,
    id: run.id,
    slug: run.slug,
    runType: run.runType,
    title: run.title,
    startsAt: run.startsAt,
    durationEstMin: run.durationEstMin,
    distanceKm: run.distanceKm,
    targetPaceSecPerKm: run.targetPaceSecPerKm,
    elevationGainM: run.elevationGainM,
    tags: run.tags,
    status: run.status,
    meetingPointName: run.meetingPointName,
    meetingPointNotes: run.meetingPointNotes,
    area: run.area,
    lat: run.lat,
    lng: run.lng,
    paceGroupLabel,
    routePolyline: run.routePolyline,
    lastSyncedAt,
  };
}

function synthesizeRunFromOffline(rec: OfflineRunRecord): Run {
  return {
    id: rec.id,
    slug: rec.slug,
    runType: rec.runType,
    clubId: null,
    seriesId: null,
    seriesOccurrenceDate: null,
    isSeriesOverride: false,
    hostId: "",
    title: rec.title,
    description: "",
    startsAt: rec.startsAt,
    durationEstMin: rec.durationEstMin,
    distanceKm: rec.distanceKm,
    targetPaceSecPerKm: rec.targetPaceSecPerKm,
    meetingPointName: rec.meetingPointName,
    meetingPointNotes: rec.meetingPointNotes,
    area: rec.area,
    lat: rec.lat,
    lng: rec.lng,
    routePolyline: rec.routePolyline,
    elevationGainM: rec.elevationGainM,
    maxCapacity: null,
    requiresHostApproval: false,
    tags: rec.tags,
    status: rec.status,
    cancellationReason: null,
    createdAt: rec.lastSyncedAt,
    updatedAt: rec.lastSyncedAt,
    goingCount: 1,
    waitlistCount: 0,
    locationMasked: false,
  };
}

function synthesizeRunDetailFromOffline(rec: OfflineRunRecord): RunDetail {
  const run = synthesizeRunFromOffline(rec);
  const pgId = rec.paceGroupLabel ? `offline-pg-${rec.id}` : null;
  return {
    run,
    paceGroups: rec.paceGroupLabel
      ? [
          {
            id: pgId!,
            runId: rec.id,
            label: rec.paceGroupLabel,
            paceSecPerKm: rec.targetPaceSecPerKm,
            paceRangeLabel: "",
            pacerId: null,
            pacer: null,
            maxCapacity: null,
            sortOrder: 0,
            goingCount: 1,
            waitlistCount: 0,
          },
        ]
      : [],
    myRsvp: {
      id: `offline-rsvp-${rec.id}`,
      runId: rec.id,
      userId: "",
      paceGroupId: pgId,
      status: "going",
      waitlistedAt: null,
      joinedAt: rec.lastSyncedAt,
      updatedAt: rec.lastSyncedAt,
    },
    attendees: [],
    pendingRequests: [],
    messages: [],
    recaps: [],
    canManageRun: false,
    canPostAnnouncement: false,
  };
}

/**
 * Decorates ONLY the `runs` slice and `auth.signOut`, keeping all unrelated club,
 * social, messaging, notification, media, and realtime operations passing directly to `inner`.
 */
export function createOfflineCachingRepository(
  inner: DataRepository,
  store: OfflineStore,
  modePrefix: "demo" | "supabase"
): DataRepository {
  let lastKnownNamespace: string | null = null;

  async function resolveNamespace(): Promise<string | null> {
    try {
      const user = await inner.auth.getCurrentUser();
      if (user) {
        lastKnownNamespace = `${modePrefix}:${user.id}`;
        return lastKnownNamespace;
      }
      return null;
    } catch {
      return lastKnownNamespace;
    }
  }

  return {
    auth: {
      ...inner.auth,
      async getCurrentUser() {
        const user = await inner.auth.getCurrentUser();
        if (user) {
          lastKnownNamespace = `${modePrefix}:${user.id}`;
        }
        return user;
      },
      async signOut() {
        lastKnownNamespace = null;
        await store.clearOfflineCache();
        await inner.auth.signOut();
      },
    },

    runs: {
      ...inner.runs,

      async createCasualRun(input) {
        const run = await inner.runs.createCasualRun(input);
        const ns = await resolveNamespace();
        if (ns && isUpcomingGoing(run, "going")) {
          const nowIso = new Date().toISOString();
          await store.upsertOfflineRun(ns, toOfflineRecord(ns, run, null, nowIso));
        }
        return run;
      },

      async listMyRuns() {
        const ns = await resolveNamespace();
        try {
          const res = await inner.runs.listMyRuns();
          if (ns) {
            const nowIso = new Date().toISOString();
            const upcomingGoing = res.runs
              .filter((item) => isUpcomingGoing(item.run, item.myRsvp?.status))
              .map((item) => toOfflineRecord(ns, item.run, item.paceGroupLabel, nowIso));
            await store.reconcileOfflineRuns(ns, upcomingGoing);
            return {
              runs: res.runs,
              fromOfflineCache: false,
              lastSyncedAt: nowIso,
            };
          }
          return res;
        } catch (err) {
          if (!ns) throw err;
          const cached = await store.readOfflineRuns(ns);
          const fallbackItems: MyRunItem[] = cached.runs.map((rec) => ({
            run: synthesizeRunFromOffline(rec),
            myRsvp: {
              id: `offline-rsvp-${rec.id}`,
              runId: rec.id,
              userId: "",
              paceGroupId: null,
              status: "going",
              waitlistedAt: null,
              joinedAt: rec.lastSyncedAt,
              updatedAt: rec.lastSyncedAt,
            },
            paceGroupLabel: rec.paceGroupLabel,
            isHosting: false,
            isPacing: false,
          }));
          return {
            runs: fallbackItems,
            fromOfflineCache: true,
            lastSyncedAt: cached.lastSyncedAt,
          };
        }
      },

      async getRunDetail(idOrSlug) {
        const ns = await resolveNamespace();
        try {
          const res = await inner.runs.getRunDetail(idOrSlug);
          if (ns && res.detail) {
            const { run, myRsvp, paceGroups } = res.detail;
            if (isUpcomingGoing(run, myRsvp?.status)) {
              const pgLabel = myRsvp?.paceGroupId
                ? paceGroups.find((p) => p.id === myRsvp.paceGroupId)?.label ?? null
                : null;
              await store.upsertOfflineRun(
                ns,
                toOfflineRecord(ns, run, pgLabel, new Date().toISOString())
              );
            } else {
              await store.removeOfflineRun(ns, run.id);
            }
          }
          return res;
        } catch (err) {
          if (!ns) throw err;
          const cached = await store.readOfflineRuns(ns);
          const hit = cached.runs.find((r) => r.id === idOrSlug || r.slug === idOrSlug);
          return {
            detail: hit ? synthesizeRunDetailFromOffline(hit) : null,
            fromOfflineCache: true,
            lastSyncedAt: hit?.lastSyncedAt ?? cached.lastSyncedAt,
          };
        }
      },

      async rsvpToRun(runId, paceGroupId) {
        const rsvp = await inner.runs.rsvpToRun(runId, paceGroupId);
        const ns = await resolveNamespace();
        if (ns) {
          if (rsvp.status === "going") {
            const res = await inner.runs.getRunDetail(runId);
            if (res.detail && isUpcomingGoing(res.detail.run, "going")) {
              const pgLabel = rsvp.paceGroupId
                ? res.detail.paceGroups.find((p) => p.id === rsvp.paceGroupId)?.label ?? null
                : null;
              await store.upsertOfflineRun(
                ns,
                toOfflineRecord(ns, res.detail.run, pgLabel, new Date().toISOString())
              );
            }
          } else {
            await store.removeOfflineRun(ns, runId);
          }
        }
        return rsvp;
      },

      async cancelRsvp(runId) {
        const rsvp = await inner.runs.cancelRsvp(runId);
        const ns = await resolveNamespace();
        if (ns) {
          await store.removeOfflineRun(ns, runId);
        }
        return rsvp;
      },

      async cancelRunOccurrence(runId, reason) {
        const run = await inner.runs.cancelRunOccurrence(runId, reason);
        const ns = await resolveNamespace();
        if (ns) {
          await store.removeOfflineRun(ns, runId);
        }
        return run;
      },

      async updateRunOccurrence(runId, patch) {
        const run = await inner.runs.updateRunOccurrence(runId, patch);
        const ns = await resolveNamespace();
        if (ns) {
          const detailRes = await inner.runs.getRunDetail(runId);
          if (detailRes.detail && isUpcomingGoing(detailRes.detail.run, detailRes.detail.myRsvp?.status)) {
            const pgLabel = detailRes.detail.myRsvp?.paceGroupId
              ? detailRes.detail.paceGroups.find(
                  (p) => p.id === detailRes.detail!.myRsvp!.paceGroupId
                )?.label ?? null
              : null;
            await store.upsertOfflineRun(
              ns,
              toOfflineRecord(ns, detailRes.detail.run, pgLabel, new Date().toISOString())
            );
          }
        }
        return run;
      },
    },

    clubs: inner.clubs,
    social: inner.social,
    messaging: inner.messaging,
    notifications: inner.notifications,
    uploadMedia: inner.uploadMedia,
    subscribe: inner.subscribe,
  };
}
