import type { Run, RunPaceGroup, RunRsvp } from "./types";

export interface RsvpRuleResult {
  ok: true;
  updatedRsvps: RunRsvp[];
  affectedRsvp: RunRsvp;
  promotedRsvps: RunRsvp[];
  emittedEvent?: "rsvp_request" | "rsvp_waitlisted" | "rsvp_approved";
}

export interface RsvpRuleError {
  ok: false;
  error: string;
}

export type RsvpTransitionOutcome = RsvpRuleResult | RsvpRuleError;

function countGoingTotal(rsvps: RunRsvp[], excludeUserId?: string): number {
  return rsvps.filter(
    (r) => r.status === "going" && (excludeUserId ? r.userId !== excludeUserId : true)
  ).length;
}

function countGoingInGroup(rsvps: RunRsvp[], paceGroupId: string): number {
  return rsvps.filter((r) => r.status === "going" && r.paceGroupId === paceGroupId).length;
}

function promoteWaitlisted(
  run: Run,
  paceGroups: RunPaceGroup[],
  rsvps: RunRsvp[],
  opts: {
    nowIso: string;
    preferredPaceGroupId: string | null;
    maxPromotions: number | null;
    isBlockedWithHost: (userId: string) => boolean;
  }
): { rsvps: RunRsvp[]; promoted: RunRsvp[] } {
  if (run.status !== "scheduled" || new Date(run.startsAt).getTime() <= new Date(opts.nowIso).getTime()) {
    return { rsvps, promoted: [] };
  }

  const next = rsvps.map((r) => ({ ...r }));
  const promoted: RunRsvp[] = [];
  const pgMap = new Map(paceGroups.map((pg) => [pg.id, pg]));

  while (opts.maxPromotions === null || promoted.length < opts.maxPromotions) {
    const totalGoing = countGoingTotal(next);
    if (run.maxCapacity !== null && totalGoing >= run.maxCapacity) {
      break;
    }

    const candidates = next
      .filter((r) => r.status === "waitlisted")
      .sort((a, b) => {
        const tierA =
          opts.preferredPaceGroupId && a.paceGroupId === opts.preferredPaceGroupId ? 0 : 1;
        const tierB =
          opts.preferredPaceGroupId && b.paceGroupId === opts.preferredPaceGroupId ? 0 : 1;
        if (tierA !== tierB) return tierA - tierB;
        const timeA = a.waitlistedAt ?? "9999-12-31T23:59:59.999Z";
        const timeB = b.waitlistedAt ?? "9999-12-31T23:59:59.999Z";
        if (timeA !== timeB) return timeA < timeB ? -1 : 1;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });

    let picked: RunRsvp | null = null;
    for (const cand of candidates) {
      if (run.runType === "casual" && opts.isBlockedWithHost(cand.userId)) {
        continue;
      }
      if (cand.paceGroupId) {
        const pg = pgMap.get(cand.paceGroupId);
        if (pg && pg.maxCapacity !== null) {
          if (countGoingInGroup(next, pg.id) >= pg.maxCapacity) {
            continue;
          }
        }
      }
      picked = cand;
      break;
    }

    if (!picked) break;
    picked.status = "going";
    picked.waitlistedAt = null;
    picked.updatedAt = opts.nowIso;
    promoted.push({ ...picked });
  }

  return { rsvps: next, promoted };
}

export function computeRsvpTransition(params: {
  run: Run;
  paceGroups: RunPaceGroup[];
  rsvps: RunRsvp[];
  userId: string;
  paceGroupId: string | null;
  nowIso: string;
  newRsvpId: string;
  isBlockedWithHost: (userId: string) => boolean;
}): RsvpTransitionOutcome {
  const { run, paceGroups, userId, paceGroupId, nowIso, newRsvpId, isBlockedWithHost } = params;
  if (run.status !== "scheduled" || new Date(run.startsAt).getTime() <= new Date(nowIso).getTime()) {
    return { ok: false, error: "Run is not open for RSVP." };
  }
  if (run.runType === "casual" && isBlockedWithHost(userId)) {
    return { ok: false, error: "Unable to RSVP to this run." };
  }

  let targetPg: RunPaceGroup | null = null;
  if (paceGroups.length > 0) {
    if (!paceGroupId) {
      return { ok: false, error: "Please select a pace group for this club run." };
    }
    targetPg = paceGroups.find((pg) => pg.id === paceGroupId) ?? null;
    if (!targetPg) {
      return { ok: false, error: "Selected pace group does not belong to this run." };
    }
  } else if (paceGroupId !== null) {
    return { ok: false, error: "This run does not define pace groups." };
  }

  const next = params.rsvps.map((r) => ({ ...r }));
  const existingIdx = next.findIndex((r) => r.userId === userId);
  const existing = existingIdx >= 0 ? next[existingIdx] : null;

  // Pace-group switch while already going
  if (existing && existing.status === "going") {
    if (existing.paceGroupId === paceGroupId) {
      return { ok: true, updatedRsvps: next, affectedRsvp: { ...existing }, promotedRsvps: [] };
    }
    if (targetPg && targetPg.maxCapacity !== null) {
      if (countGoingInGroup(next, targetPg.id) >= targetPg.maxCapacity) {
        return { ok: false, error: "Selected pace group is full" };
      }
    }
    const oldPgId = existing.paceGroupId;
    existing.paceGroupId = paceGroupId;
    existing.updatedAt = nowIso;

    const promo = oldPgId
      ? promoteWaitlisted(run, paceGroups, next, {
          nowIso,
          preferredPaceGroupId: oldPgId,
          maxPromotions: 1,
          isBlockedWithHost,
        })
      : { rsvps: next, promoted: [] };

    const updatedMine = promo.rsvps.find((r) => r.id === existing.id) ?? existing;
    return {
      ok: true,
      updatedRsvps: promo.rsvps,
      affectedRsvp: { ...updatedMine },
      promotedRsvps: promo.promoted,
    };
  }

  // Approval-required casual run
  if (run.runType === "casual" && run.requiresHostApproval && userId !== run.hostId) {
    if (existing && existing.status === "pending_approval") {
      return { ok: true, updatedRsvps: next, affectedRsvp: { ...existing }, promotedRsvps: [] };
    }
    const row: RunRsvp = existing
      ? {
          ...existing,
          paceGroupId: null,
          status: "pending_approval",
          waitlistedAt: null,
          updatedAt: nowIso,
        }
      : {
          id: newRsvpId,
          runId: run.id,
          userId,
          paceGroupId: null,
          status: "pending_approval",
          waitlistedAt: null,
          joinedAt: nowIso,
          updatedAt: nowIso,
        };
    if (existingIdx >= 0) next[existingIdx] = row;
    else next.push(row);

    return {
      ok: true,
      updatedRsvps: next,
      affectedRsvp: { ...row },
      promotedRsvps: [],
      emittedEvent: "rsvp_request",
    };
  }

  // Open Run join, re-join, or waitlisted pace switch
  const totalGoing = countGoingTotal(next);
  const pgGoing = targetPg ? countGoingInGroup(next, targetPg.id) : 0;
  const hasOverallRoom = run.maxCapacity === null || totalGoing < run.maxCapacity;
  const hasPgRoom = !targetPg || targetPg.maxCapacity === null || pgGoing < targetPg.maxCapacity;

  const newStatus = hasOverallRoom && hasPgRoom ? "going" : "waitlisted";
  const waitlistedAt =
    newStatus === "waitlisted"
      ? existing?.status === "waitlisted" && existing.waitlistedAt
        ? existing.waitlistedAt
        : nowIso
      : null;

  const row: RunRsvp = existing
    ? {
        ...existing,
        paceGroupId,
        status: newStatus,
        waitlistedAt,
        updatedAt: nowIso,
      }
    : {
        id: newRsvpId,
        runId: run.id,
        userId,
        paceGroupId,
        status: newStatus,
        waitlistedAt,
        joinedAt: nowIso,
        updatedAt: nowIso,
      };
  if (existingIdx >= 0) next[existingIdx] = row;
  else next.push(row);

  const newlyWaitlisted = newStatus === "waitlisted" && existing?.status !== "waitlisted";
  return {
    ok: true,
    updatedRsvps: next,
    affectedRsvp: { ...row },
    promotedRsvps: [],
    emittedEvent: newlyWaitlisted ? "rsvp_waitlisted" : undefined,
  };
}

export function computeCancelAndPromote(params: {
  run: Run;
  paceGroups: RunPaceGroup[];
  rsvps: RunRsvp[];
  userId: string;
  nowIso: string;
  isBlockedWithHost: (userId: string) => boolean;
}): RsvpTransitionOutcome {
  const { run, paceGroups, userId, nowIso, isBlockedWithHost } = params;
  if (run.status !== "scheduled" || new Date(run.startsAt).getTime() <= new Date(nowIso).getTime()) {
    return { ok: false, error: "Run is not open for RSVP changes." };
  }
  if (run.runType === "casual" && run.hostId === userId) {
    return {
      ok: false,
      error: "Casual run hosts cannot leave their own run; cancel the run instead.",
    };
  }

  const next = params.rsvps.map((r) => ({ ...r }));
  const existing = next.find((r) => r.userId === userId);
  if (!existing) {
    return { ok: false, error: "RSVP not found." };
  }
  if (existing.status === "cancelled") {
    return { ok: true, updatedRsvps: next, affectedRsvp: { ...existing }, promotedRsvps: [] };
  }

  const wasGoing = existing.status === "going";
  const oldPg = existing.paceGroupId;
  existing.status = "cancelled";
  existing.waitlistedAt = null;
  existing.updatedAt = nowIso;

  const promo = wasGoing
    ? promoteWaitlisted(run, paceGroups, next, {
        nowIso,
        preferredPaceGroupId: oldPg,
        maxPromotions: 1,
        isBlockedWithHost,
      })
    : { rsvps: next, promoted: [] };

  const affected = promo.rsvps.find((r) => r.id === existing.id) ?? existing;
  return {
    ok: true,
    updatedRsvps: promo.rsvps,
    affectedRsvp: { ...affected },
    promotedRsvps: promo.promoted,
  };
}

export function computeApprovalDecision(params: {
  run: Run;
  rsvps: RunRsvp[];
  rsvpId: string;
  actorUserId: string;
  approve: boolean;
  nowIso: string;
  isBlockedWithHost: (userId: string) => boolean;
}): RsvpTransitionOutcome {
  const { run, rsvpId, actorUserId, approve, nowIso, isBlockedWithHost } = params;
  if (run.runType !== "casual" || run.hostId !== actorUserId) {
    return { ok: false, error: "Only the casual run host can decide RSVP requests." };
  }
  if (run.status !== "scheduled" || new Date(run.startsAt).getTime() <= new Date(nowIso).getTime()) {
    return { ok: false, error: "Run is no longer upcoming." };
  }

  const next = params.rsvps.map((r) => ({ ...r }));
  const target = next.find((r) => r.id === rsvpId);
  if (!target || target.status !== "pending_approval") {
    return { ok: false, error: "RSVP is not pending approval." };
  }

  if (!approve) {
    target.status = "cancelled";
    target.waitlistedAt = null;
    target.updatedAt = nowIso;
    return { ok: true, updatedRsvps: next, affectedRsvp: { ...target }, promotedRsvps: [] };
  }

  if (isBlockedWithHost(target.userId)) {
    return { ok: false, error: "Cannot approve a blocked user." };
  }

  const totalGoing = countGoingTotal(next);
  if (run.maxCapacity === null || totalGoing < run.maxCapacity) {
    target.status = "going";
    target.waitlistedAt = null;
    target.updatedAt = nowIso;
    return {
      ok: true,
      updatedRsvps: next,
      affectedRsvp: { ...target },
      promotedRsvps: [],
      emittedEvent: "rsvp_approved",
    };
  }

  target.status = "waitlisted";
  target.waitlistedAt = nowIso;
  target.updatedAt = nowIso;
  return {
    ok: true,
    updatedRsvps: next,
    affectedRsvp: { ...target },
    promotedRsvps: [],
    emittedEvent: "rsvp_waitlisted",
  };
}

export function computeCapacityEditPromotion(params: {
  run: Run;
  paceGroups: RunPaceGroup[];
  rsvps: RunRsvp[];
  nowIso: string;
  isBlockedWithHost: (userId: string) => boolean;
}): { ok: true; updatedRsvps: RunRsvp[]; promotedRsvps: RunRsvp[] } | RsvpRuleError {
  const { run, paceGroups, rsvps, nowIso, isBlockedWithHost } = params;
  const totalGoing = countGoingTotal(rsvps);
  if (run.maxCapacity !== null && run.maxCapacity < totalGoing) {
    return { ok: false, error: `Cannot reduce capacity below current going count (${totalGoing}).` };
  }
  for (const pg of paceGroups) {
    if (pg.maxCapacity !== null) {
      if (run.maxCapacity !== null && pg.maxCapacity > run.maxCapacity) {
        return { ok: false, error: "Pace group capacity cannot exceed run max capacity." };
      }
      const pgGoing = countGoingInGroup(rsvps, pg.id);
      if (pg.maxCapacity < pgGoing) {
        return {
          ok: false,
          error: `Cannot reduce "${pg.label}" capacity below current going count (${pgGoing}).`,
        };
      }
    }
  }

  const promo = promoteWaitlisted(run, paceGroups, rsvps, {
    nowIso,
    preferredPaceGroupId: null,
    maxPromotions: null,
    isBlockedWithHost,
  });

  return {
    ok: true,
    updatedRsvps: promo.rsvps,
    promotedRsvps: promo.promoted,
  };
}
