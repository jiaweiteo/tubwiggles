"use client";

import {
  CalendarPlus,
  Check,
  Crown,
  Flag,
  Lock,
  MapPin,
  Pause,
  Pencil,
  Play,
  Repeat,
  Shield,
  Trash2,
  UserMinus,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { SeriesEditModal } from "@/components/clubs/SeriesEditModal";
import { useApp } from "@/components/providers/AppProviders";
import { RunCard } from "@/components/runs/RunCard";
import { ReportModal } from "@/components/safety/ReportModal";
import { compressImage } from "@/lib/imageCompress";
import { SINGAPORE_AREAS } from "@/lib/singaporePresets";
import type { ClubDetail, ClubJoinPolicy, ClubRole, RunSeries } from "@/lib/types";
import { formatDistance, formatPace } from "@/lib/units";

const WEEKDAYS = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];

interface ClubDetailClientProps {
  initialDetail: ClubDetail | null;
  slug: string;
}

export function ClubDetailClient({ initialDetail, slug }: ClubDetailClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editSeriesParam = searchParams.get("editSeries");

  const { repo, user, unit, resumeTick } = useApp();
  const [detail, setDetail] = useState<ClubDetail | null>(initialDetail);
  const [loading, setLoading] = useState(!initialDetail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [editingSeries, setEditingSeries] = useState<RunSeries | null>(null);
  const [dismissedEditParam, setDismissedEditParam] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [showCaptainPanel, setShowCaptainPanel] = useState(false);

  // Captain club settings edit state
  const [editName, setEditName] = useState(initialDetail?.club.name ?? "");
  const [editTagline, setEditTagline] = useState(initialDetail?.club.tagline ?? "");
  const [editDescription, setEditDescription] = useState(initialDetail?.club.description ?? "");
  const [editArea, setEditArea] = useState(initialDetail?.club.homeArea ?? SINGAPORE_AREAS[0]);
  const [editJoinPolicy, setEditJoinPolicy] = useState<ClubJoinPolicy>(
    initialDetail?.club.joinPolicy ?? "open"
  );
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const loadDetail = useCallback(async () => {
    try {
      const next = await repo.clubs.getClubBySlug(slug);
      setDetail(next);
      if (next) {
        setEditName(next.club.name);
        setEditTagline(next.club.tagline);
        setEditDescription(next.club.description);
        setEditArea(next.club.homeArea);
        setEditJoinPolicy(next.club.joinPolicy);
      }
    } finally {
      setLoading(false);
    }
  }, [repo, slug]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail, user?.id, resumeTick]);

  const activeEditingSeries =
    editingSeries ??
    (editSeriesParam &&
    dismissedEditParam !== editSeriesParam &&
    detail?.canManageClub
      ? detail.series.find((s) => s.id === editSeriesParam) ?? null
      : null);

  if (loading && !detail) {
    return (
      <div className="card card--padded">
        <p className="muted">Loading club...</p>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="empty-state">
        <strong>Club not found</strong>
        <p className="muted">We could not find a club at this address.</p>
        <Link href="/clubs" className="btn btn--primary">
          Browse Clubs
        </Link>
      </div>
    );
  }

  const { club, myMembership, members, pendingMembers, series, upcomingRuns, canManageClub, isOwner } =
    detail;

  async function runAction(fn: () => Promise<void>, successMsg?: string) {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await fn();
      if (successMsg) setNotice(successMsg);
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveClubSettings(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      let coverUrl: string | undefined;
      if (coverFile) {
        const compressed = await compressImage(coverFile);
        const uploaded = await repo.uploadMedia("club-covers", compressed.blob, {
          clubId: club.id,
        });
        coverUrl = uploaded.url;
      }
      await repo.clubs.updateClub(club.id, {
        name: editName.trim(),
        tagline: editTagline.trim(),
        description: editDescription.trim(),
        homeArea: editArea,
        joinPolicy: editJoinPolicy,
        ...(coverUrl ? { coverImageUrl: coverUrl } : {}),
      });
      setCoverFile(null);
      setNotice("Club settings updated.");
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save club settings.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteClub() {
    setError(null);
    setBusy(true);
    try {
      await repo.clubs.deleteClub(club.id);
      router.push("/clubs");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete club.");
      setConfirmDelete(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack-lg">
      {error && <div className="banner banner--danger">{error}</div>}
      {notice && <div className="banner banner--success">{notice}</div>}

      {/* Hero Card */}
      <section className="card club-card">
        <div className="club-card__media" style={{ maxHeight: 300 }}>
          {club.coverImageUrl ? (
            <img src={club.coverImageUrl} alt={`${club.name} banner`} />
          ) : (
            <div
              className="row"
              style={{
                width: "100%",
                height: "100%",
                justifyContent: "center",
                fontWeight: 700,
                color: "var(--text-muted)",
              }}
            >
              {club.name}
            </div>
          )}
        </div>
        <div className="card--padded stack-md">
          <div className="row-between" style={{ flexWrap: "wrap", alignItems: "flex-start" }}>
            <div className="stack-xs">
              <div className="row-wrap">
                <span
                  className={`badge ${
                    club.joinPolicy === "open" ? "badge--success" : "badge--warning"
                  }`}
                >
                  {club.joinPolicy === "approval" && <Lock size={11} />}
                  {club.joinPolicy === "open" ? "Open Membership" : "Approval Required"}
                </span>
                <span className="badge badge--neutral">
                  <MapPin size={12} /> {club.homeArea}
                </span>
                <span className="badge badge--neutral mono">
                  <Users size={12} /> {club.memberCount} member{club.memberCount === 1 ? "" : "s"}
                </span>
              </div>
              <h1 className="page-title">{club.name}</h1>
              {club.tagline && <p className="page-subtitle">{club.tagline}</p>}
            </div>

            <div className="row-wrap">
              {!user ? (
                <Link href={`/auth?next=/clubs/${club.slug}`} className="btn btn--primary">
                  Sign in to Join
                </Link>
              ) : myMembership?.status === "pending" ? (
                <>
                  <span className="badge badge--warning">Pending Approval</span>
                  <button
                    type="button"
                    className="btn btn--outline btn--sm"
                    disabled={busy}
                    onClick={() =>
                      void runAction(() => repo.clubs.leaveClub(club.id), "Join request withdrawn.")
                    }
                  >
                    Withdraw Request
                  </button>
                </>
              ) : myMembership?.status === "active" ? (
                <>
                  <span className="badge badge--club" style={{ textTransform: "capitalize" }}>
                    {myMembership.role}
                  </span>
                  {canManageClub && (
                    <>
                      <Link
                        href={`/runs/new?mode=club&clubId=${club.id}`}
                        className="btn btn--primary btn--sm"
                      >
                        <CalendarPlus size={14} /> Schedule Run
                      </Link>
                      <button
                        type="button"
                        className="btn btn--outline btn--sm"
                        onClick={() => setShowCaptainPanel((v) => !v)}
                      >
                        <Shield size={14} /> {showCaptainPanel ? "Hide Captain Tools" : "Captain Panel"}
                        {pendingMembers.length > 0 ? ` (${pendingMembers.length})` : ""}
                      </button>
                    </>
                  )}
                  {!isOwner && (
                    <button
                      type="button"
                      className="btn btn--outline btn--sm"
                      disabled={busy}
                      onClick={() =>
                        void runAction(() => repo.clubs.leaveClub(club.id), "You left the club.")
                      }
                    >
                      Leave Club
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={busy}
                  onClick={() =>
                    void runAction(
                      async () => {
                        await repo.clubs.joinOrRequestClub(club.id);
                      },
                      club.joinPolicy === "open"
                        ? "Welcome to the club!"
                        : "Membership request sent to club captains."
                    )
                  }
                >
                  {club.joinPolicy === "open" ? "Join Club" : "Request to Join"}
                </button>
              )}

              {user && (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => setReportOpen(true)}
                >
                  <Flag size={14} /> Report
                </button>
              )}
            </div>
          </div>

          {club.description && <p style={{ fontSize: 15 }}>{club.description}</p>}
        </div>
      </section>

      {/* Captain Management Panel */}
      {canManageClub && showCaptainPanel && (
        <section className="card card--padded stack-lg" aria-label="Captain Management Panel">
          <div className="row-between">
            <h2 className="section-title">Captain Management Panel</h2>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => setShowCaptainPanel(false)}
            >
              Close
            </button>
          </div>

          {/* Pending Requests */}
          <div className="stack-sm">
            <h3 style={{ fontSize: 15 }}>Pending Membership Requests ({pendingMembers.length})</h3>
            {pendingMembers.length === 0 ? (
              <p className="muted" style={{ fontSize: 13 }}>
                No pending requests right now.
              </p>
            ) : (
              pendingMembers.map((pm) => (
                <div key={pm.userId} className="subtle-panel row-between">
                  <div>
                    {pm.profile ? (
                      <Link href={`/runners/${pm.profile.handle}`} style={{ fontWeight: 600 }}>
                        {pm.profile.displayName} (@{pm.profile.handle})
                      </Link>
                    ) : (
                      <span>Runner</span>
                    )}
                  </div>
                  <div className="row">
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          () => repo.clubs.decideClubMember(club.id, pm.userId, true),
                          "Member approved."
                        )
                      }
                    >
                      <Check size={14} /> Approve
                    </button>
                    <button
                      type="button"
                      className="btn btn--outline btn--sm"
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          () => repo.clubs.decideClubMember(club.id, pm.userId, false),
                          "Request declined."
                        )
                      }
                    >
                      <X size={14} /> Decline
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <hr className="divider" />

          {/* Role & Governance */}
          <div className="stack-sm">
            <h3 style={{ fontSize: 15 }}>Member Roles & Governance</h3>
            {members.map((m) => {
              const isSelf = user?.id === m.userId;
              const canEditRole =
                !isSelf && m.role !== "owner" && (isOwner || m.role === "member" || m.role === "pacer");
              const canRemove =
                !isSelf && m.role !== "owner" && (isOwner || m.role === "member" || m.role === "pacer");
              return (
                <div key={m.userId} className="subtle-panel row-between" style={{ flexWrap: "wrap" }}>
                  <div className="row">
                    <span className="avatar">
                      {(m.profile?.displayName ?? "R").slice(0, 2).toUpperCase()}
                    </span>
                    <div>
                      <div style={{ fontWeight: 600 }}>
                        {m.profile?.displayName ?? m.userId} {isSelf ? "(You)" : ""}
                      </div>
                      <div className="muted" style={{ fontSize: 12 }}>
                        @{m.profile?.handle ?? "runner"} · {m.role}
                      </div>
                    </div>
                  </div>
                  <div className="row-wrap">
                    {canEditRole && (
                      <select
                        className="select"
                        style={{ width: "auto", padding: "5px 10px", fontSize: 13 }}
                        aria-label={`Role for ${m.profile?.displayName ?? m.userId}`}
                        value={m.role}
                        disabled={busy}
                        onChange={(e) =>
                          void runAction(
                            async () => {
                              await repo.clubs.updateClubMemberRole(
                                club.id,
                                m.userId,
                                e.target.value as ClubRole
                              );
                            },
                            "Member role updated."
                          )
                        }
                      >
                        <option value="member">Member</option>
                        <option value="pacer">Pacer</option>
                        {isOwner && <option value="admin">Admin</option>}
                      </select>
                    )}
                    {isOwner && !isSelf && (
                      <button
                        type="button"
                        className="btn btn--outline btn--sm"
                        disabled={busy}
                        onClick={() => {
                          if (
                            window.confirm(
                              `Transfer club ownership to ${m.profile?.displayName ?? "this member"}? You will become an Admin.`
                            )
                          ) {
                            void runAction(
                              () => repo.clubs.transferClubOwnership(club.id, m.userId),
                              "Club ownership transferred."
                            );
                          }
                        }}
                      >
                        <Crown size={13} /> Make Owner
                      </button>
                    )}
                    {canRemove && (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            () => repo.clubs.removeClubMember(club.id, m.userId),
                            "Member removed."
                          )
                        }
                      >
                        <UserMinus size={13} /> Remove
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <hr className="divider" />

          {/* Club Profile Settings */}
          <form className="stack-md" onSubmit={(e) => void handleSaveClubSettings(e)}>
            <h3 style={{ fontSize: 15 }}>Edit Club Details</h3>
            <div className="form-grid-2">
              <label className="field">
                <span className="field__label">Club Name</span>
                <input
                  className="input"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                />
              </label>
              <label className="field">
                <span className="field__label">Home Area</span>
                <select
                  className="select"
                  value={editArea}
                  onChange={(e) => setEditArea(e.target.value)}
                >
                  {SINGAPORE_AREAS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="field">
              <span className="field__label">Tagline</span>
              <input
                className="input"
                maxLength={140}
                value={editTagline}
                onChange={(e) => setEditTagline(e.target.value)}
              />
            </label>
            <label className="field">
              <span className="field__label">Description</span>
              <textarea
                className="textarea"
                maxLength={2000}
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
              />
            </label>
            <div className="form-grid-2">
              <label className="field">
                <span className="field__label">Join Policy</span>
                <select
                  className="select"
                  value={editJoinPolicy}
                  onChange={(e) => setEditJoinPolicy(e.target.value as ClubJoinPolicy)}
                >
                  <option value="open">Open — anyone can join immediately</option>
                  <option value="approval">Approval — captains approve requests</option>
                </select>
              </label>
              <label className="field">
                <span className="field__label">Update Cover Image (optional)</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="input"
                  onChange={(e) => setCoverFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>
            <div className="row-between" style={{ flexWrap: "wrap" }}>
              <button type="submit" className="btn btn--primary" disabled={busy}>
                {busy ? "Saving..." : "Save Club Details"}
              </button>

              {isOwner && (
                <div className="row">
                  {confirmDelete ? (
                    <>
                      <span className="muted" style={{ fontSize: 13 }}>
                        Delete club permanently?
                      </span>
                      <button
                        type="button"
                        className="btn btn--outline btn--sm"
                        onClick={() => setConfirmDelete(false)}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="btn btn--danger btn--sm"
                        disabled={busy}
                        onClick={() => void handleDeleteClub()}
                      >
                        Confirm Delete
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn--danger btn--sm"
                      onClick={() => setConfirmDelete(true)}
                    >
                      <Trash2 size={14} /> Delete Club
                    </button>
                  )}
                </div>
              )}
            </div>
          </form>
        </section>
      )}

      {/* Recurring Schedules */}
      <section className="stack-sm">
        <div className="row-between">
          <h2 className="section-title">Recurring Mass Run Schedules</h2>
          {canManageClub && (
            <Link href={`/runs/new?mode=club&clubId=${club.id}`} className="btn btn--outline btn--sm">
              <Repeat size={14} /> New Recurring Series
            </Link>
          )}
        </div>

        {series.length === 0 ? (
          <div className="subtle-panel muted" style={{ fontSize: 14 }}>
            No recurring weekly or biweekly schedules configured yet.
          </div>
        ) : (
          <div className="clubs-grid">
            {series.map((s) => (
              <div key={s.id} className="card card--padded stack-sm">
                <div className="row-between">
                  <div className="row-wrap">
                    <span className="badge badge--club">
                      {s.recurrenceFreq === "weekly" ? "Weekly" : "Biweekly"} ·{" "}
                      {WEEKDAYS[s.dayOfWeek]} {s.startTimeLocal}
                    </span>
                    {s.isPaused && <span className="badge badge--warning">Paused</span>}
                  </div>
                  <span className="muted mono" style={{ fontSize: 12 }}>
                    {s.timezone}
                  </span>
                </div>
                <strong style={{ fontSize: 17 }}>{s.title}</strong>
                <div className="row-wrap muted mono" style={{ fontSize: 13 }}>
                  <span>{formatDistance(s.distanceKm, unit)}</span>
                  <span>·</span>
                  <span>{formatPace(s.targetPaceSecPerKm, unit)}</span>
                  <span>·</span>
                  <span>{s.meetingPointName}</span>
                </div>
                {s.defaultPaceGroups.length > 0 && (
                  <div className="row-wrap">
                    {s.defaultPaceGroups.map((pg, idx) => (
                      <span key={idx} className="badge badge--neutral">
                        {pg.label} ({formatPace(pg.paceSecPerKm, unit)})
                      </span>
                    ))}
                  </div>
                )}
                {canManageClub && (
                  <div className="row-wrap" style={{ paddingTop: 6 }}>
                    <button
                      type="button"
                      className="btn btn--outline btn--sm"
                      onClick={() => setEditingSeries(s)}
                    >
                      <Pencil size={13} /> Edit Series
                    </button>
                    <button
                      type="button"
                      className="btn btn--outline btn--sm"
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          async () => {
                            await repo.runs.updateRunSeries(s.id, { isPaused: !s.isPaused });
                          },
                          s.isPaused ? "Series resumed." : "Series paused."
                        )
                      }
                    >
                      {s.isPaused ? (
                        <>
                          <Play size={13} /> Resume
                        </>
                      ) : (
                        <>
                          <Pause size={13} /> Pause
                        </>
                      )}
                    </button>
                    {!s.isPaused && (
                      <button
                        type="button"
                        className="btn btn--secondary btn--sm"
                        disabled={busy}
                        onClick={() =>
                          void runAction(async () => {
                            const res = await repo.runs.materializeClubSeries(s.id, 6);
                            setNotice(
                              res.created > 0
                                ? `Extended schedule: generated ${res.created} upcoming run occurrence${
                                    res.created === 1 ? "" : "s"
                                  }.`
                                : "Schedule is already materialized through the next 6 weeks."
                            );
                          })
                        }
                      >
                        <Repeat size={13} /> Extend Schedule
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Upcoming Club Runs */}
      <section className="stack-sm">
        <h2 className="section-title">Upcoming Scheduled Runs ({upcomingRuns.length})</h2>
        {upcomingRuns.length === 0 ? (
          <div className="empty-state">
            <strong>No upcoming runs scheduled</strong>
            <p className="muted" style={{ fontSize: 14 }}>
              {canManageClub
                ? "Schedule a single mass run or extend a recurring series above."
                : "Check back soon for the club's next group run."}
            </p>
          </div>
        ) : (
          <div className="runs-grid">
            {upcomingRuns.map((run) => (
              <RunCard key={run.id} run={run} unit={unit} />
            ))}
          </div>
        )}
      </section>

      {/* Members Roster */}
      <section className="card card--padded stack-md">
        <h2 className="section-title">Club Roster ({club.memberCount})</h2>
        {members.length === 0 ? (
          <p className="muted" style={{ fontSize: 14 }}>
            {club.joinPolicy === "approval"
              ? "Member directory is visible to approved club members."
              : "No active members yet."}
          </p>
        ) : (
          <div className="runs-grid">
            {members.map((m) => (
              <Link
                key={m.userId}
                href={m.profile ? `/runners/${m.profile.handle}` : "#"}
                className="subtle-panel row-between"
              >
                <div className="row">
                  <span className="avatar">
                    {m.profile?.avatarUrl ? (
                      <img src={m.profile.avatarUrl} alt={m.profile.displayName} />
                    ) : (
                      (m.profile?.displayName ?? "R").slice(0, 2).toUpperCase()
                    )}
                  </span>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>
                      {m.profile?.displayName ?? "Runner"}
                    </div>
                    {m.profile && (
                      <div className="muted" style={{ fontSize: 12 }}>
                        @{m.profile.handle}
                      </div>
                    )}
                  </div>
                </div>
                <span
                  className={`badge ${
                    m.role === "owner" || m.role === "admin"
                      ? "badge--club"
                      : m.role === "pacer"
                      ? "badge--casual"
                      : "badge--neutral"
                  }`}
                  style={{ textTransform: "capitalize" }}
                >
                  {m.role}
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>

      {activeEditingSeries && (
        <SeriesEditModal
          open={true}
          series={activeEditingSeries}
          members={members}
          onClose={() => {
            setEditingSeries(null);
            if (editSeriesParam) setDismissedEditParam(editSeriesParam);
          }}
          onSaved={loadDetail}
        />
      )}

      <ReportModal
        open={reportOpen}
        targetType="club"
        targetId={club.id}
        targetLabel={club.name}
        onClose={() => setReportOpen(false)}
      />
    </div>
  );
}
