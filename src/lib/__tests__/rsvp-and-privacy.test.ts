import { afterEach, describe, expect, it } from "vitest";
import { DemoController } from "../data/demoController";
import { createDemoRepository } from "../data/demoRepository";
import { createInMemoryDemoStore } from "../data/demoStore";
import { createOfflineCachingRepository } from "../data/offlineRepository";
import { createSeedData, DEMO_IDS } from "../data/seedData";
import { isDemoMode } from "../env";
import { canMessageUser, collapseDmReasonForClient } from "../privacy";
import { createInMemoryOfflineStore } from "../pwa/offlineStore";
import {
  computeApprovalDecision,
  computeCancelAndPromote,
  computeCapacityEditPromotion,
  computeRsvpTransition,
} from "../rsvpRules";
import type { Run, RunPaceGroup, RunRsvp } from "../types";

const FUTURE_ISO = "2099-06-15T11:00:00.000Z";
const NOW_ISO = "2099-06-10T10:00:00.000Z";

function makeRun(overrides: Partial<Run> = {}): Run {
  return {
    id: "run-1",
    slug: "run-1",
    runType: "club",
    clubId: "club-1",
    seriesId: null,
    seriesOccurrenceDate: null,
    isSeriesOverride: false,
    hostId: "host-1",
    title: "Test Run",
    description: "",
    startsAt: FUTURE_ISO,
    durationEstMin: 60,
    distanceKm: 8,
    targetPaceSecPerKm: 330,
    meetingPointName: "Helix Bridge",
    meetingPointNotes: "",
    area: "Marina Bay",
    lat: 1.2876,
    lng: 103.8607,
    routePolyline: null,
    elevationGainM: 10,
    maxCapacity: 2,
    requiresHostApproval: false,
    tags: [],
    status: "scheduled",
    cancellationReason: null,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    goingCount: 0,
    waitlistCount: 0,
    ...overrides,
  };
}

function makePg(overrides: Partial<RunPaceGroup> = {}): RunPaceGroup {
  return {
    id: "pg-1",
    runId: "run-1",
    label: "5:00 Pace",
    paceSecPerKm: 300,
    paceRangeLabel: "4:55–5:05 /km",
    pacerId: null,
    maxCapacity: 1,
    sortOrder: 0,
    goingCount: 0,
    waitlistCount: 0,
    ...overrides,
  };
}

describe("env.isDemoMode fail-closed production guard", () => {
  const originalEnv = { ...process.env };
  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("throws in production when Supabase vars and NEXT_PUBLIC_DEMO_MODE are unset", () => {
    delete process.env.NEXT_PUBLIC_DEMO_MODE;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    expect(() => isDemoMode()).toThrow();
  });

  it("returns true when NEXT_PUBLIC_DEMO_MODE=true even in production", () => {
    process.env.NEXT_PUBLIC_DEMO_MODE = "true";
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    expect(isDemoMode()).toBe(true);
  });
});

describe("rsvpRules pure state machine", () => {
  it("enforces dual pace-group and overall capacity, FIFO waitlist promotion, and pace-group switching", () => {
    const run = makeRun({ maxCapacity: 2 });
    const pgA = makePg({ id: "pg-a", label: "Fast", maxCapacity: 1 });
    const pgB = makePg({ id: "pg-b", label: "Easy", maxCapacity: 2 });
    const noBlocks = () => false;

    let rsvps: RunRsvp[] = [];
    let res = computeRsvpTransition({
      run,
      paceGroups: [pgA, pgB],
      rsvps,
      userId: "u1",
      paceGroupId: "pg-a",
      nowIso: "2099-06-10T10:01:00.000Z",
      newRsvpId: "r-1",
      isBlockedWithHost: noBlocks,
    });
    expect(res.ok && res.affectedRsvp.status).toBe("going");
    if (!res.ok) return;
    rsvps = res.updatedRsvps;

    res = computeRsvpTransition({
      run,
      paceGroups: [pgA, pgB],
      rsvps,
      userId: "u2",
      paceGroupId: "pg-a",
      nowIso: "2099-06-10T10:02:00.000Z",
      newRsvpId: "r-2",
      isBlockedWithHost: noBlocks,
    });
    expect(res.ok && res.affectedRsvp.status).toBe("waitlisted");
    if (!res.ok) return;
    rsvps = res.updatedRsvps;

    res = computeRsvpTransition({
      run,
      paceGroups: [pgA, pgB],
      rsvps,
      userId: "u3",
      paceGroupId: "pg-b",
      nowIso: "2099-06-10T10:03:00.000Z",
      newRsvpId: "r-3",
      isBlockedWithHost: noBlocks,
    });
    expect(res.ok && res.affectedRsvp.status).toBe("going");
    if (!res.ok) return;
    rsvps = res.updatedRsvps;

    // Switching pace group while overall run is full never overbooks by promoting waitlisted runner
    res = computeRsvpTransition({
      run,
      paceGroups: [pgA, pgB],
      rsvps,
      userId: "u1",
      paceGroupId: "pg-b",
      nowIso: "2099-06-10T10:04:00.000Z",
      newRsvpId: "r-unused",
      isBlockedWithHost: noBlocks,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.affectedRsvp.paceGroupId).toBe("pg-b");
    expect(res.promotedRsvps).toHaveLength(0);
    rsvps = res.updatedRsvps;

    // u3 cancels -> total drops to 1/2 -> u2 promoted on pgA
    const cancelRes = computeCancelAndPromote({
      run,
      paceGroups: [pgA, pgB],
      rsvps,
      userId: "u3",
      nowIso: "2099-06-10T10:05:00.000Z",
      isBlockedWithHost: noBlocks,
    });
    expect(cancelRes.ok).toBe(true);
    if (!cancelRes.ok) return;
    expect(cancelRes.promotedRsvps.map((r) => r.userId)).toEqual(["u2"]);
    rsvps = cancelRes.updatedRsvps;

    // Repeated cancel is idempotent
    const repeatCancel = computeCancelAndPromote({
      run,
      paceGroups: [pgA, pgB],
      rsvps,
      userId: "u3",
      nowIso: "2099-06-10T10:06:00.000Z",
      isBlockedWithHost: noBlocks,
    });
    expect(repeatCancel.ok && repeatCancel.promotedRsvps.length === 0).toBe(true);
  });

  it("handles casual host approval, host self-cancel rejection, and capacity edits", () => {
    const casual = makeRun({
      runType: "casual",
      clubId: null,
      maxCapacity: 2,
      requiresHostApproval: true,
    });
    const hostRsvp: RunRsvp = {
      id: "r-host",
      runId: casual.id,
      userId: casual.hostId,
      paceGroupId: null,
      status: "going",
      waitlistedAt: null,
      joinedAt: NOW_ISO,
      updatedAt: NOW_ISO,
    };

    expect(
      computeCancelAndPromote({
        run: casual,
        paceGroups: [],
        rsvps: [hostRsvp],
        userId: casual.hostId,
        nowIso: NOW_ISO,
        isBlockedWithHost: () => false,
      }).ok
    ).toBe(false);

    const req1 = computeRsvpTransition({
      run: casual,
      paceGroups: [],
      rsvps: [hostRsvp],
      userId: "u2",
      paceGroupId: null,
      nowIso: "2099-06-10T10:01:00.000Z",
      newRsvpId: "r-u2",
      isBlockedWithHost: () => false,
    });
    expect(req1.ok && req1.affectedRsvp.status === "pending_approval").toBe(true);
    if (!req1.ok) return;

    const req2 = computeRsvpTransition({
      run: casual,
      paceGroups: [],
      rsvps: req1.updatedRsvps,
      userId: "u3",
      paceGroupId: null,
      nowIso: "2099-06-10T10:02:00.000Z",
      newRsvpId: "r-u3",
      isBlockedWithHost: () => false,
    });
    expect(req2.ok && req2.affectedRsvp.status === "pending_approval").toBe(true);
    if (!req2.ok) return;

    const app1 = computeApprovalDecision({
      run: casual,
      rsvps: req2.updatedRsvps,
      rsvpId: "r-u2",
      actorUserId: casual.hostId,
      approve: true,
      nowIso: "2099-06-10T10:03:00.000Z",
      isBlockedWithHost: () => false,
    });
    expect(app1.ok && app1.affectedRsvp.status === "going" && app1.emittedEvent === "rsvp_approved").toBe(true);
    if (!app1.ok) return;

    const app2 = computeApprovalDecision({
      run: casual,
      rsvps: app1.updatedRsvps,
      rsvpId: "r-u3",
      actorUserId: casual.hostId,
      approve: true,
      nowIso: "2099-06-10T10:04:00.000Z",
      isBlockedWithHost: () => false,
    });
    expect(app2.ok && app2.affectedRsvp.status === "waitlisted" && app2.emittedEvent === "rsvp_waitlisted").toBe(true);
    if (!app2.ok) return;

    const shrink = computeCapacityEditPromotion({
      run: { ...casual, maxCapacity: 1 },
      paceGroups: [],
      rsvps: app2.updatedRsvps,
      nowIso: "2099-06-10T10:05:00.000Z",
      isBlockedWithHost: () => false,
    });
    expect(shrink.ok).toBe(false);

    const grow = computeCapacityEditPromotion({
      run: { ...casual, maxCapacity: 3 },
      paceGroups: [],
      rsvps: app2.updatedRsvps,
      nowIso: "2099-06-10T10:05:00.000Z",
      isBlockedWithHost: () => false,
    });
    expect(grow.ok && grow.promotedRsvps.map((r) => r.userId).join(",") === "u3").toBe(true);
  });
});

describe("privacy.canMessageUser", () => {
  const base = {
    senderId: "u1",
    recipientId: "u2",
    recipientDmPrivacy: "connections" as const,
    senderBlockedRecipient: false,
    recipientBlockedSender: false,
    hasExistingThread: false,
    isMutualFollow: false,
    sharesActiveClub: false,
    sharesGoingRun: false,
  };

  it("enforces all 4 dm_privacy levels, existing-thread override, and block collapsing", () => {
    expect(canMessageUser({ ...base, recipientId: "u1" }).reason).toBe("self");
    expect(canMessageUser({ ...base, recipientDmPrivacy: "anyone" }).allowed).toBe(true);
    expect(canMessageUser({ ...base, recipientDmPrivacy: "nobody" }).allowed).toBe(false);
    expect(
      canMessageUser({ ...base, recipientDmPrivacy: "nobody", hasExistingThread: true }).allowed
    ).toBe(true);
    expect(
      canMessageUser({ ...base, recipientDmPrivacy: "mutual_follows", sharesActiveClub: true }).allowed
    ).toBe(false);
    expect(
      canMessageUser({ ...base, recipientDmPrivacy: "mutual_follows", isMutualFollow: true }).allowed
    ).toBe(true);
    expect(
      canMessageUser({ ...base, recipientDmPrivacy: "connections", sharesGoingRun: true }).allowed
    ).toBe(true);

    const blocked = canMessageUser({ ...base, recipientBlockedSender: true, hasExistingThread: true });
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe("blocked_by_target");
    expect(collapseDmReasonForClient(blocked.reason)).toBe("privacy_restricted");
  });
});

describe("DemoRepository + OfflineCachingRepository + DemoController contract suite", () => {
  it("enforces club governance (sole owner, deleteClub with scheduled runs, transferClubOwnership)", async () => {
    const demoStore = createInMemoryDemoStore(createSeedData());
    const offlineStore = createInMemoryOfflineStore();
    const repo = createOfflineCachingRepository(createDemoRepository(demoStore), offlineStore, "demo");
    const ctrl = new DemoController(demoStore, offlineStore);

    await ctrl.switchDemoPersona("weilin");

    // Sole owner of east-coast-sunrise-crew cannot leave or delete while upcoming scheduled runs exist
    await expect(repo.clubs.leaveClub(DEMO_IDS.clubs.ecp)).rejects.toThrow(/owner/i);
    await expect(repo.clubs.deleteClub(DEMO_IDS.clubs.ecp)).rejects.toThrow(/Cancel all upcoming/i);

    // Cancel all upcoming scheduled runs for ECP, then deleteClub succeeds
    const ecpDetail = await repo.clubs.getClubBySlug("east-coast-sunrise-crew");
    expect(ecpDetail).not.toBeNull();
    for (const run of ecpDetail!.upcomingRuns) {
      await repo.runs.cancelRunOccurrence(run.id, "Closing club");
    }
    await repo.clubs.deleteClub(DEMO_IDS.clubs.ecp);
    expect(await repo.clubs.getClubBySlug("east-coast-sunrise-crew")).toBeNull();

    // Transfer ownership on Marina Bay Striders: target becomes owner, caller becomes admin
    await repo.clubs.transferClubOwnership(DEMO_IDS.clubs.marina, DEMO_IDS.users.marcus);
    const mb = await repo.clubs.getClubBySlug("marina-bay-striders");
    expect(mb?.members.find((m) => m.userId === DEMO_IDS.users.marcus)?.role).toBe("owner");
    expect(mb?.members.find((m) => m.userId === DEMO_IDS.users.weilin)?.role).toBe("admin");
  });

  it("enforces DM privacy in listDmCandidates and bidirectional casual RSVP cancellation on blockUser", async () => {
    const demoStore = createInMemoryDemoStore(createSeedData());
    const offlineStore = createInMemoryOfflineStore();
    const repo = createOfflineCachingRepository(createDemoRepository(demoStore), offlineStore, "demo");
    const ctrl = new DemoController(demoStore, offlineStore);

    // Priya has dm_privacy='mutual_follows'. Marcus follows Priya, but Priya does NOT follow Marcus;
    // they share an open club (Marina Bay Striders) and going run, yet Priya must NOT appear in Marcus's DM candidates!
    await ctrl.switchDemoPersona("marcus");
    const marcusCandidates = await repo.messaging.listDmCandidates();
    expect(marcusCandidates.some((c) => c.id === DEMO_IDS.users.priya)).toBe(false);
    expect(await repo.messaging.getDmEligibility(DEMO_IDS.users.priya)).toBe("privacy_restricted");

    // Set Daniel to dm_privacy='nobody' -> excluded from candidates even though sharing Marina Bay Striders
    await ctrl.switchDemoPersona("weilin");
    await demoStore.mutate((s) => {
      const daniel = s.profiles.find((p) => p.id === DEMO_IDS.users.daniel)!;
      daniel.dmPrivacy = "nobody";
    });
    const weilinCandidates = await repo.messaging.listDmCandidates();
    expect(weilinCandidates.some((c) => c.id === DEMO_IDS.users.daniel)).toBe(false);
    // Existing thread with Marcus stays open even if Marcus sets dm_privacy='nobody'
    await demoStore.mutate((s) => {
      const marcus = s.profiles.find((p) => p.id === DEMO_IDS.users.marcus)!;
      marcus.dmPrivacy = "nobody";
    });
    expect(await repo.messaging.getDmEligibility(DEMO_IDS.users.marcus)).toBe("ok");

    // Bidirectional blockUser: Wei Lin joins Marcus's casual run fort-canning-hills-1 (2/2),
    // Priya joins (waitlisted), then Wei Lin blocks Marcus -> Wei Lin's casual RSVP on Marcus's run
    // is cancelled automatically AND Priya is promoted to going!
    await repo.runs.rsvpToRun(DEMO_IDS.runs.fcCasual);
    await ctrl.switchDemoPersona("priya");
    const priyaRsvp = await repo.runs.rsvpToRun(DEMO_IDS.runs.fcCasual);
    expect(priyaRsvp.status).toBe("waitlisted");

    await ctrl.switchDemoPersona("weilin");
    await repo.social.blockUser(DEMO_IDS.users.marcus);

    const fcAfterBlock = await repo.runs.getRunDetail(DEMO_IDS.runs.fcCasual);
    expect(fcAfterBlock.detail?.myRsvp?.status).toBe("cancelled");
    expect(
      fcAfterBlock.detail?.attendees.some((a) => a.userId === DEMO_IDS.users.priya && a.status === "going")
    ).toBe(true);
    // Blocked pair cannot RSVP to each other's casual runs
    await expect(repo.runs.rsvpToRun(DEMO_IDS.runs.fcCasual)).rejects.toThrow();
  });

  it("caches going runs in OfflineCachingRepository, serves offline fallbacks, and clears on signOut/persona switch/reset", async () => {
    const demoStore = createInMemoryDemoStore(createSeedData());
    const offlineStore = createInMemoryOfflineStore();
    const inner = createDemoRepository(demoStore);
    let simulateOffline = false;

    const flakyInner = {
      ...inner,
      runs: {
        ...inner.runs,
        async listMyRuns() {
          if (simulateOffline) throw new TypeError("Failed to fetch");
          return inner.runs.listMyRuns();
        },
        async getRunDetail(idOrSlug: string) {
          if (simulateOffline) throw new TypeError("Failed to fetch");
          return inner.runs.getRunDetail(idOrSlug);
        },
      },
    };

    const repo = createOfflineCachingRepository(flakyInner, offlineStore, "demo");
    const ctrl = new DemoController(demoStore, offlineStore);

    await ctrl.switchDemoPersona("weilin");
    await repo.runs.rsvpToRun(DEMO_IDS.runs.fcCasual);

    // Go offline -> both listMyRuns and getRunDetail serve cached going run with fromOfflineCache: true
    simulateOffline = true;
    const offlineMyRuns = await repo.runs.listMyRuns();
    expect(offlineMyRuns.fromOfflineCache).toBe(true);
    expect(offlineMyRuns.runs.some((r) => r.run.id === DEMO_IDS.runs.fcCasual)).toBe(true);

    const offlineDetail = await repo.runs.getRunDetail("fort-canning-hills-1");
    expect(offlineDetail.fromOfflineCache).toBe(true);
    expect(offlineDetail.detail?.run.id).toBe(DEMO_IDS.runs.fcCasual);
    expect(offlineDetail.detail?.myRsvp?.status).toBe("going");

    // Go back online -> cancel RSVP evicts it from offline store
    simulateOffline = false;
    await repo.runs.cancelRsvp(DEMO_IDS.runs.fcCasual);
    const cachedAfterCancel = await offlineStore.readOfflineRuns(`demo:${DEMO_IDS.users.weilin}`);
    expect(cachedAfterCancel.runs.some((r) => r.id === DEMO_IDS.runs.fcCasual)).toBe(false);

    // Re-cache via listMyRuns, then switch persona / signOut / resetDemoData clears offline cache
    await repo.runs.listMyRuns();
    const cachedBeforeSwitch = await offlineStore.readOfflineRuns(`demo:${DEMO_IDS.users.weilin}`);
    expect(cachedBeforeSwitch.runs.length).toBeGreaterThan(0);

    await ctrl.switchDemoPersona("priya");
    expect((await offlineStore.readOfflineRuns(`demo:${DEMO_IDS.users.weilin}`)).runs).toHaveLength(0);

    await repo.runs.listMyRuns();
    await repo.auth.signOut();
    expect((await offlineStore.readOfflineRuns(`demo:${DEMO_IDS.users.priya}`)).runs).toHaveLength(0);
  });
});
