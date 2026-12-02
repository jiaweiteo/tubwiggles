"use client";

import {
  Ban,
  Flag,
  Lock,
  MapPin,
  MessageCircle,
  Settings,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useApp } from "@/components/providers/AppProviders";
import { RunCard } from "@/components/runs/RunCard";
import { ReportModal } from "@/components/safety/ReportModal";
import type { RunnerProfileDetail } from "@/lib/types";
import { formatDistance, formatPace } from "@/lib/units";

interface RunnerProfileClientProps {
  initialDetail: RunnerProfileDetail | null;
  handle: string;
}

export function RunnerProfileClient({ initialDetail, handle }: RunnerProfileClientProps) {
  const router = useRouter();
  const { repo, user, unit, resumeTick } = useApp();

  const [detail, setDetail] = useState<RunnerProfileDetail | null>(initialDetail);
  const [loading, setLoading] = useState(!initialDetail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);

  const loadDetail = useCallback(async () => {
    try {
      const next = await repo.auth.getProfileByHandle(handle);
      setDetail(next);
    } finally {
      setLoading(false);
    }
  }, [repo, handle]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail, user?.id, resumeTick]);

  if (loading && !detail) {
    return (
      <div className="card card--padded">
        <p className="muted">Loading runner profile...</p>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="empty-state">
        <strong>Runner not found</strong>
        <p className="muted">No runner profile exists for @{handle}.</p>
        <Link href="/" className="btn btn--primary">
          Discover Runs
        </Link>
      </div>
    );
  }

  const {
    profile,
    isFollowing,
    isFollowedBy,
    isRunningBuddy,
    isBlockedByViewer,
    dmEligibility,
    clubs,
    upcomingRuns,
    pastRuns,
  } = detail;

  const isSelf = Boolean(user && user.id === profile.id);

  async function handleToggleFollow() {
    setError(null);
    setBusy(true);
    try {
      await repo.social.toggleFollow(profile.id);
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update follow status.");
    } finally {
      setBusy(false);
    }
  }

  async function handleMessage() {
    setError(null);
    setBusy(true);
    try {
      const thread = await repo.messaging.getOrCreateDmThread(profile.id);
      router.push(`/messages/${thread.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to start conversation.");
      setBusy(false);
    }
  }

  async function handleToggleBlock() {
    setError(null);
    if (
      !isBlockedByViewer &&
      !window.confirm(
        `Block @${profile.handle}? This removes mutual follows, cancels shared upcoming casual runs, and prevents direct messages.`
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      if (isBlockedByViewer) {
        await repo.social.unblockUser(profile.id);
      } else {
        await repo.social.blockUser(profile.id);
      }
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update block status.");
    } finally {
      setBusy(false);
    }
  }

  const dmLockedHint =
    dmEligibility === "blocked_by_viewer"
      ? "Unblock this runner to send direct messages."
      : dmEligibility === "privacy_restricted"
      ? "Direct messages are restricted by this runner's privacy settings."
      : null;

  return (
    <div className="stack-lg">
      {error && <div className="banner banner--danger">{error}</div>}

      <section className="card card--padded stack-md">
        <div className="row-between" style={{ flexWrap: "wrap", alignItems: "flex-start" }}>
          <div className="row" style={{ gap: 16 }}>
            <span className="avatar avatar--lg">
              {profile.avatarUrl ? (
                <img src={profile.avatarUrl} alt={profile.displayName} />
              ) : (
                profile.displayName.slice(0, 2).toUpperCase()
              )}
            </span>
            <div className="stack-xs">
              <div className="row-wrap">
                <h1 className="page-title" style={{ fontSize: 26 }}>
                  {profile.displayName}
                </h1>
                {isRunningBuddy && (
                  <span className="badge badge--success">
                    <Users size={12} /> Running Buddy
                  </span>
                )}
                {!isRunningBuddy && isFollowedBy && (
                  <span className="badge badge--neutral">Follows you</span>
                )}
                {isBlockedByViewer && <span className="badge badge--danger">Blocked</span>}
              </div>
              <div className="row-wrap muted" style={{ fontSize: 14 }}>
                <span className="mono">@{profile.handle}</span>
                {profile.homeArea && (
                  <>
                    <span>·</span>
                    <span className="row" style={{ gap: 4 }}>
                      <MapPin size={14} /> {profile.homeArea}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="row-wrap">
            {isSelf ? (
              <Link href="/settings" className="btn btn--outline">
                <Settings size={15} /> Edit Profile
              </Link>
            ) : !user ? (
              <Link href={`/auth?next=/runners/${profile.handle}`} className="btn btn--primary">
                Sign in to Connect
              </Link>
            ) : (
              <>
                {!isBlockedByViewer && (
                  <button
                    type="button"
                    className={`btn ${isFollowing ? "btn--outline" : "btn--primary"}`}
                    disabled={busy}
                    onClick={() => void handleToggleFollow()}
                  >
                    {isFollowing ? (
                      <>
                        <UserCheck size={15} /> Following
                      </>
                    ) : (
                      <>
                        <UserPlus size={15} /> Follow
                      </>
                    )}
                  </button>
                )}

                {dmEligibility === "ok" ? (
                  <button
                    type="button"
                    className="btn btn--secondary"
                    disabled={busy}
                    onClick={() => void handleMessage()}
                  >
                    <MessageCircle size={15} /> Message
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn--outline"
                    disabled
                    title={dmLockedHint ?? "Messaging unavailable"}
                  >
                    <Lock size={14} /> Message Locked
                  </button>
                )}

                <button
                  type="button"
                  className="btn btn--outline btn--sm"
                  disabled={busy}
                  onClick={() => void handleToggleBlock()}
                >
                  <Ban size={14} /> {isBlockedByViewer ? "Unblock" : "Block"}
                </button>

                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => setReportOpen(true)}
                >
                  <Flag size={14} /> Report
                </button>
              </>
            )}
          </div>
        </div>

        {dmLockedHint && user && !isSelf && (
          <p className="muted" style={{ fontSize: 13 }}>
            {dmLockedHint}
          </p>
        )}

        {profile.bio && <p style={{ fontSize: 15 }}>{profile.bio}</p>}

        <div className="run-card__metrics" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))" }}>
          <div>
            <div className="metric-label">Preferred Pace</div>
            <div className="metric-value mono">
              {profile.preferredPaceSecPerKm
                ? formatPace(profile.preferredPaceSecPerKm, unit)
                : "Any pace"}
            </div>
          </div>
          <div>
            <div className="metric-label">Typical Distance</div>
            <div className="metric-value mono">
              {profile.preferredDistanceKm
                ? formatDistance(profile.preferredDistanceKm, unit)
                : "Flexible"}
            </div>
          </div>
          <div>
            <div className="metric-label">Followers</div>
            <div className="metric-value mono">{profile.followerCount}</div>
          </div>
          <div>
            <div className="metric-label">Following</div>
            <div className="metric-value mono">{profile.followingCount}</div>
          </div>
        </div>
      </section>

      {/* Clubs */}
      <section className="stack-sm">
        <h2 className="section-title">Run Clubs ({clubs.length})</h2>
        {clubs.length === 0 ? (
          <div className="subtle-panel muted" style={{ fontSize: 14 }}>
            Not an active member of any clubs yet.
          </div>
        ) : (
          <div className="runs-grid">
            {clubs.map(({ club, role }) => (
              <Link
                key={club.id}
                href={`/clubs/${club.slug}`}
                className="card card--interactive card--padded row-between"
              >
                <div>
                  <div style={{ fontWeight: 700 }}>{club.name}</div>
                  <div className="muted" style={{ fontSize: 13 }}>
                    {club.homeArea}
                  </div>
                </div>
                <span className="badge badge--club" style={{ textTransform: "capitalize" }}>
                  {role}
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Upcoming Runs */}
      <section className="stack-sm">
        <h2 className="section-title">Upcoming Open Runs ({upcomingRuns.length})</h2>
        {upcomingRuns.length === 0 ? (
          <div className="subtle-panel muted" style={{ fontSize: 14 }}>
            No public upcoming runs listed.
          </div>
        ) : (
          <div className="runs-grid">
            {upcomingRuns.map((run) => (
              <RunCard key={run.id} run={run} unit={unit} />
            ))}
          </div>
        )}
      </section>

      {/* Past Runs */}
      {pastRuns.length > 0 && (
        <section className="stack-sm">
          <h2 className="section-title">Recent Completed Runs ({pastRuns.length})</h2>
          <div className="runs-grid">
            {pastRuns.map((run) => (
              <RunCard key={run.id} run={run} unit={unit} />
            ))}
          </div>
        </section>
      )}

      <ReportModal
        open={reportOpen}
        targetType="user"
        targetId={profile.id}
        targetLabel={`${profile.displayName} (@${profile.handle})`}
        onClose={() => setReportOpen(false)}
      />
    </div>
  );
}
