import type {
  ClientDmEligibilityReason,
  DmEligibilityReason,
  DmPrivacy,
} from "./types";

export interface DmEligibilityContext {
  senderId: string;
  recipientId: string;
  recipientDmPrivacy: DmPrivacy;
  senderBlockedRecipient: boolean;
  recipientBlockedSender: boolean;
  hasExistingThread: boolean;
  isMutualFollow: boolean;
  sharesActiveClub: boolean;
  sharesGoingRun: boolean;
}

/**
 * Mirrors PostgreSQL `private.can_dm_user(p_sender, p_recipient)` evaluation order:
 * 1. Self-DM rejected
 * 2. Viewer blocked target -> 'blocked_by_viewer'
 * 3. Target blocked viewer -> 'blocked_by_target' (collapsed for client UI)
 * 4. Existing DM thread -> 'ok' (preserves existing threads even if dm_privacy tightens)
 * 5. Otherwise target's dm_privacy setting
 */
export function canMessageUser(ctx: DmEligibilityContext): {
  allowed: boolean;
  reason: DmEligibilityReason;
} {
  if (!ctx.senderId || !ctx.recipientId) {
    return { allowed: false, reason: "privacy_restricted" };
  }
  if (ctx.senderId === ctx.recipientId) {
    return { allowed: false, reason: "self" };
  }
  if (ctx.senderBlockedRecipient) {
    return { allowed: false, reason: "blocked_by_viewer" };
  }
  if (ctx.recipientBlockedSender) {
    return { allowed: false, reason: "blocked_by_target" };
  }
  if (ctx.hasExistingThread) {
    return { allowed: true, reason: "ok" };
  }
  switch (ctx.recipientDmPrivacy) {
    case "anyone":
      return { allowed: true, reason: "ok" };
    case "mutual_follows":
      return ctx.isMutualFollow
        ? { allowed: true, reason: "ok" }
        : { allowed: false, reason: "privacy_restricted" };
    case "connections":
      return ctx.isMutualFollow || ctx.sharesActiveClub || ctx.sharesGoingRun
        ? { allowed: true, reason: "ok" }
        : { allowed: false, reason: "privacy_restricted" };
    case "nobody":
    default:
      return { allowed: false, reason: "privacy_restricted" };
  }
}

export function collapseDmReasonForClient(
  reason: DmEligibilityReason
): ClientDmEligibilityReason {
  return reason === "blocked_by_target" ? "privacy_restricted" : reason;
}
