"use client";

import {
  AlertTriangle,
  Calendar,
  Camera,
  Check,
  Clock,
  ExternalLink,
  Flag,
  Heart,
  Lock,
  Map as MapIcon,
  MapPin,
  MessageSquare,
  Pencil,
  Pin,
  Repeat,
  Send,
  ShieldCheck,
  Trash2,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { RoutePreviewMapDynamic } from "@/components/maps/DynamicMaps";
import { OfflineRouteSvg } from "@/components/maps/OfflineRouteSvg";
import { useApp } from "@/components/providers/AppProviders";
import { formatRunDateTime } from "@/components/runs/RunCard";
import { RunEditModal } from "@/components/runs/RunEditModal";
import { ReportModal } from "@/components/safety/ReportModal";
import { compressImage } from "@/lib/imageCompress";
import { RUN_TAGS, type ReportTargetType, type RunDetail } from "@/lib/types";
import { KM_PER_MILE, formatDistance, formatElevation, formatPace } from "@/lib/units";

const TAG_LABELS = new Map(RUN_TAGS.map((t) => [t.value, t.label]));

interface RunDetailClientProps {
  initialDetail: RunDetail | null;
  idOrSlug: string;
}

export function RunDetailClient({ initialDetail, idOrSlug }: RunDetailClientProps) {
  const { repo, user, unit, resolvedTheme, isTabVisible, resumeTick, isOnline } = useApp();

  const [detail, setDetail] = useState<RunDetail | null>(initialDetail);
  const [fromOfflineCache, setFromOfflineCache] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(!initialDetail);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [activeTab, setActiveTab] = useState<"roster" | "chat" | "recaps">("roster");
  const [showInteractiveMap, setShowInteractiveMap] = useState(false);
  const [selectedPaceGroupId, setSelectedPaceGroupId] = useState<string | null>(
    initialDetail?.myRsvp?.paceGroupId ?? initialDetail?.paceGroups[0]?.id ?? null
  );

  const [busyAction, setBusyAction] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");

  // Chat state
  const [msgBody, setMsgBody] = useState("");
  const [asAnnouncement, setAsAnnouncement] = useState(false);
  const [asPinned, setAsPinned] = useState(false);

  // Recap state
  const [recapCaption, setRecapCaption] = useState("");
  const [recapDistanceInput, setRecapDistanceInput] = useState("");
  const [recapFiles, setRecapFiles] = useState<File[]>([]);
  const [postingRecap, setPostingRecap] = useState(false);

  // Report modal state
  const [reportTarget, setReportTarget] = useState<{
    type: ReportTargetType;
    id: string;
    label: string;
  } | null>(null);

  const loadDetail = useCallback(async () => {
    try {
      const res = await repo.runs.getRunDetail(idOrSlug);
      setNowMs(Date.now());
      setDetail(res.detail);
      setFromOfflineCache(res.fromOfflineCache);
      setLastSyncedAt(res.lastSyncedAt);
      if (res.detail) {
        setSelectedPaceGroupId((prev) => {
          if (res.detail?.myRsvp?.paceGroupId) return res.detail.myRsvp.paceGroupId;
          if (prev && res.detail?.paceGroups.some((pg) => pg.id === prev)) return prev;
          return res.detail?.paceGroups[0]?.id ?? null;
        });
      }
    } finally {
      setLoading(false);
    }
  }, [repo, idOrSlug]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail, user?.id, resumeTick]);

  // Realtime updates while visible and online
  useEffect(() => {
    if (!user || !isTabVisible || !detail || fromOfflineCache) return;
    return repo.subscribe(`run:${detail.run.id}`, () => {
      void loadDetail();
    });
  }, [user, isTabVisible, detail, fromOfflineCache, repo, loadDetail]);

  const sortedMessages = useMemo(() => {
    if (!detail) return [];
    const pinned = detail.messages.filter((m) => m.isPinned);
    const regular = detail.messages.filter((m) => !m.isPinned);
    return [...pinned, ...regular];
  }, [detail]);

  if (loading && !detail) {
    return (
      <div className="card card--padded">
        <p className="muted">Loading run details...</p>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="empty-state">
        <strong>Run not found</strong>
        <p className="muted">This run may have been removed or is unavailable offline.</p>
        <Link href="/" className="btn btn--primary">
          Back to Discover
        </Link>
      </div>
    );
  }

  const { run, paceGroups, myRsvp, attendees, pendingRequests, recaps, canManageRun, canPostAnnouncement } =
    detail;
  const isPast = new Date(run.startsAt).getTime() <= nowMs;
  const isCancelled = run.status === "cancelled";
  const isCasualHost = Boolean(user && run.runType === "casual" && run.hostId === user.id);
  const mutationsDisabled = fromOfflineCache || !isOnline;
  const canPostRecap =
    Boolean(user) &&
    !mutationsDisabled &&
    !isCancelled &&
    isPast &&
    (myRsvp?.status === "going" || canManageRun);
  const allowRecapPhotos = run.runType === "club" || !run.requiresHostApproval;

  const selectedPaceGroup = paceGroups.find((pg) => pg.id === selectedPaceGroupId) ?? null;
  const isOverallFull = run.maxCapacity !== null && run.goingCount >= run.maxCapacity;
  const isSelectedPgFull =
    selectedPaceGroup != null &&
    selectedPaceGroup.maxCapacity !== null &&
    selectedPaceGroup.goingCount >= selectedPaceGroup.maxCapacity;

  const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${run.lat},${run.lng}`
  )}`;
  const appleMapsUrl = `https://maps.apple.com/?ll=${encodeURIComponent(
    `${run.lat},${run.lng}`
  )}&q=${encodeURIComponent(run.meetingPointName)}`;

  async function handleRsvp() {
    setActionError(null);
    setActionNotice(null);
    setBusyAction(true);
    try {
      const rsvp = await repo.runs.rsvpToRun(
        run.id,
        run.runType === "club" ? selectedPaceGroupId : null
      );
      if (rsvp.status === "going") {
        setActionNotice("You're in! Run details have been saved for offline access.");
      } else if (rsvp.status === "waitlisted") {
        setActionNotice("Added to the waitlist. We'll auto-promote you if a spot opens.");
      } else if (rsvp.status === "pending_approval") {
        setActionNotice("Request sent to the host. Exact meetup details unlock once approved.");
      }
      await loadDetail();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not complete RSVP.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleCancelRsvp() {
    setActionError(null);
    setActionNotice(null);
    setBusyAction(true);
    try {
      await repo.runs.cancelRsvp(run.id);
      setActionNotice("Your RSVP has been cancelled.");
      await loadDetail();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not cancel RSVP.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleDecision(rsvpId: string, approve: boolean) {
    setActionError(null);
    setBusyAction(true);
    try {
      await repo.runs.decideRsvpRequest(rsvpId, approve);
      await loadDetail();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to update request.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleCancelRun(e: FormEvent) {
    e.preventDefault();
    setActionError(null);
    setBusyAction(true);
    try {
      await repo.runs.cancelRunOccurrence(run.id, cancelReason.trim() || undefined);
      setCancelOpen(false);
      setCancelReason("");
      await loadDetail();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to cancel run.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handlePostMessage(e: FormEvent) {
    e.preventDefault();
    if (!msgBody.trim()) return;
    setActionError(null);
    setBusyAction(true);
    try {
      await repo.social.postRunMessage(run.id, msgBody.trim(), {
        isAnnouncement: canPostAnnouncement ? asAnnouncement : false,
        isPinned: canPostAnnouncement ? asPinned : false,
      });
      setMsgBody("");
      setAsAnnouncement(false);
      setAsPinned(false);
      await loadDetail();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not send message.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleTogglePin(messageId: string, pinned: boolean) {
    try {
      await repo.social.togglePinMessage(messageId, pinned);
      await loadDetail();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not update pin state.");
    }
  }

  async function handleDeleteMessage(messageId: string) {
    try {
      await repo.social.deleteRunMessage(messageId);
      await loadDetail();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not delete message.");
    }
  }

  async function handlePostRecap(e: FormEvent) {
    e.preventDefault();
    if (!recapCaption.trim() && recapFiles.length === 0) return;
    setActionError(null);
    setPostingRecap(true);
    try {
      const uploadedPaths: string[] = [];
      const uploadedUrls: string[] = [];
      if (allowRecapPhotos && recapFiles.length > 0) {
        for (const file of recapFiles.slice(0, 3)) {
          const compressed = await compressImage(file);
          const uploaded = await repo.uploadMedia("run-recaps", compressed.blob);
          uploadedPaths.push(uploaded.path);
          uploadedUrls.push(uploaded.url);
        }
      }
      let actualDistanceKm: number | null = null;
      if (recapDistanceInput.trim() !== "") {
        const val = Number(recapDistanceInput);
        if (Number.isFinite(val) && val > 0) {
          actualDistanceKm = Number((unit === "mi" ? val * KM_PER_MILE : val).toFixed(2));
        }
      }
      await repo.social.postRecap(run.id, {
        caption: recapCaption.trim(),
        photoPaths: uploadedPaths,
        photoUrls: uploadedUrls,
        actualDistanceKm,
      });
      setRecapCaption("");
      setRecapDistanceInput("");
      setRecapFiles([]);
      await loadDetail();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not post recap.");
    } finally {
      setPostingRecap(false);
    }
  }

  async function handleToggleKudo(recapId: string) {
    if (!user || mutationsDisabled) return;
    try {
      await repo.social.toggleRecapKudo(recapId);
      await loadDetail();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not toggle kudos.");
    }
  }

  async function handleDeleteRecap(recapId: string) {
    try {
      await repo.social.deleteRecap(recapId);
      await loadDetail();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not delete recap.");
    }
  }

  return (
    <div className="stack-md">
      {fromOfflineCache && (
        <div className="banner banner--warning" role="status">
          <div className="row">
            <WifiOff size={16} />
            <span>
              Viewing offline cached run details
              {lastSyncedAt ? ` (synced ${formatRunDateTime(lastSyncedAt)})` : ""}. Mutations are disabled until online.
            </span>
          </div>
        </div>
      )}

      {isCancelled && (
        <div className="banner banner--danger" role="alert">
          <div className="row">
            <AlertTriangle size={16} />
            <span>
              <strong>This run was cancelled.</strong>{" "}
              {run.cancellationReason ? `Reason: ${run.cancellationReason}` : ""}
            </span>
          </div>
        </div>
      )}

      {actionError && <div className="banner banner--danger">{actionError}</div>}
      {actionNotice && <div className="banner banner--success">{actionNotice}</div>}

      <section className="page-header" style={{ marginBottom: 4 }}>
        <div className="stack-xs">
          <div className="row-wrap">
            <span className={`badge ${run.runType === "club" ? "badge--club" : "badge--casual"}`}>
              {run.runType === "club" ? "Club Mass Run" : "Casual Social Run"}
            </span>
            {run.isSeriesOverride && (
              <span className="badge badge--neutral">Single-Date Override</span>
            )}
            {run.requiresHostApproval && (
              <span className="badge badge--warning">
                <Lock size={12} /> Host Approval Required
              </span>
            )}
            {myRsvp?.status === "going" && !isPast && !isCancelled && (
              <span className="badge badge--success">
                <ShieldCheck size={12} /> Saved Offline
              </span>
            )}
          </div>
          <h1 className="page-title">{run.title}</h1>
          <div className="row-wrap muted" style={{ fontSize: 14 }}>
            {run.club ? (
              <Link
                href={`/clubs/${run.club.slug}`}
                style={{ fontWeight: 600, color: "var(--accent-primary)" }}
              >
                {run.club.name}
              </Link>
            ) : run.host ? (
              <span>
                Hosted by{" "}
                <Link href={`/runners/${run.host.handle}`} style={{ fontWeight: 600 }}>
                  {run.host.displayName} (@{run.host.handle})
                </Link>
              </span>
            ) : null}
            <span>·</span>
            <span className="row" style={{ gap: 5 }}>
              <Calendar size={14} /> {formatRunDateTime(run.startsAt)}
            </span>
            <span>·</span>
            <span className="row" style={{ gap: 5 }}>
              <Clock size={14} /> ~{run.durationEstMin} min
            </span>
          </div>
        </div>

        <div className="row-wrap">
          {canManageRun && !mutationsDisabled && !isPast && !isCancelled && (
            <>
              <button type="button" className="btn btn--outline btn--sm" onClick={() => setEditOpen(true)}>
                <Pencil size={14} /> Edit Run
              </button>
              {run.seriesId && run.club && (
                <Link
                  href={`/clubs/${run.club.slug}?editSeries=${run.seriesId}`}
                  className="btn btn--outline btn--sm"
                >
                  <Repeat size={14} /> Edit Series
                </Link>
              )}
              <button type="button" className="btn btn--danger btn--sm" onClick={() => setCancelOpen(true)}>
                Cancel Run
              </button>
            </>
          )}
          {user && !mutationsDisabled && (
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() =>
                setReportTarget({ type: "run", id: run.id, label: run.title })
              }
            >
              <Flag size={14} /> Report
            </button>
          )}
        </div>
      </section>

      <div className="detail-layout">
        {/* Main left column */}
        <div className="stack-md">
          <div className="card card--padded stack-md">
            <div className="run-card__metrics">
              <div>
                <div className="metric-label">Distance</div>
                <div className="metric-value mono">{formatDistance(run.distanceKm, unit)}</div>
              </div>
              <div>
                <div className="metric-label">Target Pace</div>
                <div className="metric-value mono">{formatPace(run.targetPaceSecPerKm, unit)}</div>
              </div>
              <div>
                <div className="metric-label">Elevation</div>
                <div className="metric-value mono">{formatElevation(run.elevationGainM, unit)}</div>
              </div>
            </div>

            {run.description && <p style={{ fontSize: 15 }}>{run.description}</p>}

            <div className="subtle-panel stack-xs">
              <div className="row" style={{ fontWeight: 600 }}>
                <MapPin size={16} color="var(--accent-primary)" />
                <span>
                  {run.locationMasked
                    ? `Approximate Area: ${run.area}`
                    : `${run.meetingPointName} (${run.area})`}
                </span>
              </div>
              <p className="muted" style={{ fontSize: 13 }}>
                {run.locationMasked
                  ? "Exact meeting point pin, meetup notes, and GPX route are hidden until the host approves your request."
                  : run.meetingPointNotes || "Meet 10 minutes before start time for warm-up and pace group intros."}
              </p>
              {!run.locationMasked && (
                <div className="row-wrap" style={{ marginTop: 4 }}>
                  <a
                    href={googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn--outline btn--sm"
                  >
                    Google Maps <ExternalLink size={13} />
                  </a>
                  <a
                    href={appleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn--outline btn--sm"
                  >
                    Apple Maps <ExternalLink size={13} />
                  </a>
                </div>
              )}
            </div>

            {run.tags.length > 0 && (
              <div className="row-wrap">
                {run.tags.map((t) => (
                  <span key={t} className="badge badge--neutral">
                    {TAG_LABELS.get(t) ?? t}
                  </span>
                ))}
              </div>
            )}

            <div className="stack-sm">
              <div className="row-between">
                <h2 className="section-title" style={{ fontSize: 16 }}>
                  Route & Meetup Map
                </h2>
                <button
                  type="button"
                  className="btn btn--outline btn--sm"
                  disabled={!isOnline || fromOfflineCache}
                  onClick={() => setShowInteractiveMap((v) => !v)}
                >
                  <MapIcon size={14} />
                  {showInteractiveMap ? "Hide Interactive Map" : "Open Interactive Map"}
                </button>
              </div>
              {showInteractiveMap && isOnline && !fromOfflineCache ? (
                <RoutePreviewMapDynamic
                  lat={run.lat}
                  lng={run.lng}
                  polyline={run.locationMasked ? null : run.routePolyline}
                  runType={run.runType}
                  meetingPointName={run.meetingPointName}
                  masked={Boolean(run.locationMasked)}
                  theme={resolvedTheme}
                />
              ) : (
                <OfflineRouteSvg
                  polyline={run.routePolyline}
                  meetingPointName={run.meetingPointName}
                  area={run.area}
                  masked={Boolean(run.locationMasked)}
                />
              )}
            </div>
          </div>

          {/* Tabs: Roster, Chat, Recaps */}
          <div className="card card--padded stack-md">
            <div className="tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "roster"}
                className={`tab-btn ${activeTab === "roster" ? "tab-btn--active" : ""}`}
                onClick={() => setActiveTab("roster")}
              >
                <Users size={14} style={{ verticalAlign: "-2px", marginRight: 5 }} />
                Roster ({run.goingCount})
                {canManageRun && pendingRequests.length > 0 ? ` · ${pendingRequests.length} pending` : ""}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "chat"}
                className={`tab-btn ${activeTab === "chat" ? "tab-btn--active" : ""}`}
                onClick={() => setActiveTab("chat")}
              >
                <MessageSquare size={14} style={{ verticalAlign: "-2px", marginRight: 5 }} />
                Live Chat ({detail.messages.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "recaps"}
                className={`tab-btn ${activeTab === "recaps" ? "tab-btn--active" : ""}`}
                onClick={() => setActiveTab("recaps")}
              >
                <Camera size={14} style={{ verticalAlign: "-2px", marginRight: 5 }} />
                Recaps ({recaps.length})
              </button>
            </div>

            {activeTab === "roster" && (
              <div className="stack-md">
                {canManageRun && pendingRequests.length > 0 && (
                  <div className="subtle-panel stack-sm">
                    <strong style={{ fontSize: 14 }}>
                      Pending Join Requests ({pendingRequests.length})
                    </strong>
                    {pendingRequests.map((req) => (
                      <div key={req.id} className="row-between">
                        <div>
                          {req.profile ? (
                            <Link href={`/runners/${req.profile.handle}`} style={{ fontWeight: 600 }}>
                              {req.profile.displayName} (@{req.profile.handle})
                            </Link>
                          ) : (
                            <span>Runner</span>
                          )}
                          <div className="muted" style={{ fontSize: 12 }}>
                            Requested {formatRunDateTime(req.joinedAt)}
                          </div>
                        </div>
                        <div className="row">
                          <button
                            type="button"
                            className="btn btn--secondary btn--sm"
                            disabled={busyAction || mutationsDisabled}
                            onClick={() => void handleDecision(req.id, true)}
                          >
                            <Check size={14} /> Approve
                          </button>
                          <button
                            type="button"
                            className="btn btn--outline btn--sm"
                            disabled={busyAction || mutationsDisabled}
                            onClick={() => void handleDecision(req.id, false)}
                          >
                            <X size={14} /> Reject
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {!user ? (
                  <p className="muted" style={{ fontSize: 14 }}>
                    {run.goingCount} runner{run.goingCount === 1 ? "" : "s"} confirmed.{" "}
                    <Link href={`/auth?next=/runs/${run.slug}`} style={{ color: "var(--accent-primary)", fontWeight: 600 }}>
                      Sign in
                    </Link>{" "}
                    to view the attendee roster.
                  </p>
                ) : run.locationMasked ? (
                  <p className="muted" style={{ fontSize: 14 }}>
                    Attendee list unlocks once the host approves your request.
                  </p>
                ) : attendees.length === 0 ? (
                  <p className="muted" style={{ fontSize: 14 }}>
                    No runners confirmed yet. Be the first to join!
                  </p>
                ) : (
                  <div className="stack-sm">
                    {attendees.map((att) => {
                      const pg = paceGroups.find((g) => g.id === att.paceGroupId);
                      return (
                        <div
                          key={att.id}
                          className="row-between"
                          style={{ padding: "8px 0", borderBottom: "1px solid var(--border-default)" }}
                        >
                          <div className="row">
                            <span className="avatar">
                              {att.profile?.avatarUrl ? (
                                <img src={att.profile.avatarUrl} alt={att.profile.displayName} />
                              ) : (
                                (att.profile?.displayName ?? "R").slice(0, 2).toUpperCase()
                              )}
                            </span>
                            <div>
                              {att.profile ? (
                                <Link href={`/runners/${att.profile.handle}`} style={{ fontWeight: 600 }}>
                                  {att.profile.displayName}
                                </Link>
                              ) : (
                                <span>Runner</span>
                              )}
                              {att.profile && (
                                <div className="muted" style={{ fontSize: 12 }}>
                                  @{att.profile.handle}
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="row-wrap">
                            {att.userId === run.hostId && (
                              <span className="badge badge--club">Host</span>
                            )}
                            {pg && <span className="badge badge--neutral">{pg.label}</span>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeTab === "chat" && (
              <div className="stack-md">
                {run.locationMasked ? (
                  <p className="muted" style={{ fontSize: 14 }}>
                    Run chat unlocks once your request to join is approved.
                  </p>
                ) : (
                  <>
                    {sortedMessages.length === 0 ? (
                      <p className="muted" style={{ fontSize: 14 }}>
                        No messages yet. Coordinate warm-ups, hydration stops, or weather updates here.
                      </p>
                    ) : (
                      <div className="chat-list">
                        {sortedMessages.map((msg) => {
                          const canDelete = Boolean(
                            user && (msg.authorId === user.id || canManageRun)
                          );
                          return (
                            <div
                              key={msg.id}
                              className={`chat-item ${msg.isPinned ? "chat-item--pinned" : ""}`}
                            >
                              <div className="row-between" style={{ marginBottom: 6 }}>
                                <div className="row-wrap" style={{ fontSize: 13 }}>
                                  {msg.author ? (
                                    <Link
                                      href={`/runners/${msg.author.handle}`}
                                      style={{ fontWeight: 700 }}
                                    >
                                      {msg.author.displayName}
                                    </Link>
                                  ) : (
                                    <strong>Runner</strong>
                                  )}
                                  {msg.isAnnouncement && (
                                    <span className="badge badge--club">Announcement</span>
                                  )}
                                  {msg.isPinned && (
                                    <span className="badge badge--warning">
                                      <Pin size={11} /> Pinned
                                    </span>
                                  )}
                                  <span className="muted">{formatRunDateTime(msg.createdAt)}</span>
                                </div>
                                {user && !mutationsDisabled && (
                                  <div className="row" style={{ gap: 4 }}>
                                    {canPostAnnouncement && (
                                      <button
                                        type="button"
                                        className="btn btn--ghost btn--sm"
                                        onClick={() =>
                                          void handleTogglePin(msg.id, !msg.isPinned)
                                        }
                                        title={msg.isPinned ? "Unpin" : "Pin"}
                                      >
                                        <Pin size={13} />
                                      </button>
                                    )}
                                    {canDelete && (
                                      <button
                                        type="button"
                                        className="btn btn--ghost btn--sm"
                                        onClick={() => void handleDeleteMessage(msg.id)}
                                        title="Delete message"
                                      >
                                        <Trash2 size={13} />
                                      </button>
                                    )}
                                    {msg.authorId !== user.id && (
                                      <button
                                        type="button"
                                        className="btn btn--ghost btn--sm"
                                        onClick={() =>
                                          setReportTarget({
                                            type: "message",
                                            id: msg.id,
                                            label: `Message by ${msg.author?.displayName ?? "runner"}`,
                                          })
                                        }
                                        title="Report message"
                                      >
                                        <Flag size={13} />
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                              <p style={{ fontSize: 14, whiteSpace: "pre-wrap" }}>{msg.body}</p>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {user ? (
                      <form className="stack-sm" onSubmit={(e) => void handlePostMessage(e)}>
                        <textarea
                          className="textarea"
                          style={{ minHeight: 74 }}
                          placeholder="Share pacing updates, bag-drop notes, or questions..."
                          maxLength={2000}
                          disabled={mutationsDisabled || busyAction}
                          value={msgBody}
                          onChange={(e) => setMsgBody(e.target.value)}
                        />
                        <div className="row-between" style={{ flexWrap: "wrap" }}>
                          {canPostAnnouncement ? (
                            <div className="row-wrap" style={{ fontSize: 13 }}>
                              <label className="row" style={{ gap: 6 }}>
                                <input
                                  type="checkbox"
                                  checked={asAnnouncement}
                                  onChange={(e) => setAsAnnouncement(e.target.checked)}
                                />
                                Announcement (notifies attendees)
                              </label>
                              <label className="row" style={{ gap: 6 }}>
                                <input
                                  type="checkbox"
                                  checked={asPinned}
                                  onChange={(e) => setAsPinned(e.target.checked)}
                                />
                                Pin to top
                              </label>
                            </div>
                          ) : (
                            <span />
                          )}
                          <button
                            type="submit"
                            className="btn btn--primary btn--sm"
                            disabled={mutationsDisabled || busyAction || !msgBody.trim()}
                          >
                            <Send size={14} /> Send
                          </button>
                        </div>
                      </form>
                    ) : (
                      <p className="muted" style={{ fontSize: 13 }}>
                        <Link href={`/auth?next=/runs/${run.slug}`} style={{ color: "var(--accent-primary)", fontWeight: 600 }}>
                          Sign in
                        </Link>{" "}
                        to join the run chat.
                      </p>
                    )}
                  </>
                )}
              </div>
            )}

            {activeTab === "recaps" && (
              <div className="stack-md">
                {run.locationMasked ? (
                  <p className="muted" style={{ fontSize: 14 }}>
                    Recaps for approval-gated runs are visible only to approved participants.
                  </p>
                ) : (
                  <>
                    {canPostRecap ? (
                      <form className="subtle-panel stack-sm" onSubmit={(e) => void handlePostRecap(e)}>
                        <strong style={{ fontSize: 14 }}>Share Your Post-Run Recap</strong>
                        <textarea
                          className="textarea"
                          placeholder="How were the legs, splits, or post-run kopi?"
                          maxLength={2000}
                          value={recapCaption}
                          onChange={(e) => setRecapCaption(e.target.value)}
                        />
                        <div className="form-grid-2">
                          <label className="field">
                            <span className="field__label">Actual Distance ({unit}, optional)</span>
                            <input
                              type="number"
                              step="0.1"
                              min={0.1}
                              max={300}
                              className="input"
                              value={recapDistanceInput}
                              onChange={(e) => setRecapDistanceInput(e.target.value)}
                              placeholder={unit === "mi" ? "6.2" : "10.0"}
                            />
                          </label>
                          {allowRecapPhotos ? (
                            <label className="field">
                              <span className="field__label">Photos (up to 3, EXIF stripped)</span>
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                multiple
                                className="input"
                                onChange={(e) =>
                                  setRecapFiles(Array.from(e.target.files ?? []).slice(0, 3))
                                }
                              />
                            </label>
                          ) : (
                            <div className="field">
                              <span className="field__label">Photos</span>
                              <span className="field__hint">
                                Text-only recaps are enabled on approval-gated casual runs for meetup privacy.
                              </span>
                            </div>
                          )}
                        </div>
                        <div className="row" style={{ justifyContent: "flex-end" }}>
                          <button
                            type="submit"
                            className="btn btn--primary btn--sm"
                            disabled={postingRecap || (!recapCaption.trim() && recapFiles.length === 0)}
                          >
                            {postingRecap ? "Posting..." : "Post Recap"}
                          </button>
                        </div>
                      </form>
                    ) : !isPast ? (
                      <p className="muted" style={{ fontSize: 13 }}>
                        Post-run recaps open once this run starts.
                      </p>
                    ) : null}

                    {recaps.length === 0 ? (
                      <p className="muted" style={{ fontSize: 14 }}>
                        No recaps posted yet.
                      </p>
                    ) : (
                      <div className="stack-md">
                        {recaps.map((recap) => {
                          const canDelete = Boolean(
                            user && (recap.authorId === user.id || canManageRun)
                          );
                          return (
                            <article key={recap.id} className="subtle-panel stack-sm">
                              <div className="row-between">
                                <div className="row-wrap" style={{ fontSize: 13 }}>
                                  {recap.author ? (
                                    <Link
                                      href={`/runners/${recap.author.handle}`}
                                      style={{ fontWeight: 700 }}
                                    >
                                      {recap.author.displayName}
                                    </Link>
                                  ) : (
                                    <strong>Runner</strong>
                                  )}
                                  {recap.actualDistanceKm != null && (
                                    <span className="badge badge--success mono">
                                      {formatDistance(recap.actualDistanceKm, unit)}
                                    </span>
                                  )}
                                  <span className="muted">{formatRunDateTime(recap.createdAt)}</span>
                                </div>
                                {user && !mutationsDisabled && (
                                  <div className="row" style={{ gap: 4 }}>
                                    {canDelete && (
                                      <button
                                        type="button"
                                        className="btn btn--ghost btn--sm"
                                        onClick={() => void handleDeleteRecap(recap.id)}
                                        title="Delete recap"
                                      >
                                        <Trash2 size={13} />
                                      </button>
                                    )}
                                    {recap.authorId !== user.id && (
                                      <button
                                        type="button"
                                        className="btn btn--ghost btn--sm"
                                        onClick={() =>
                                          setReportTarget({
                                            type: "recap",
                                            id: recap.id,
                                            label: `Recap by ${recap.author?.displayName ?? "runner"}`,
                                          })
                                        }
                                        title="Report recap"
                                      >
                                        <Flag size={13} />
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                              {recap.caption && <p style={{ fontSize: 14 }}>{recap.caption}</p>}
                              {recap.photoUrls.length > 0 && (
                                <div className="recap-photos">
                                  {recap.photoUrls.map((url, i) => (
                                    <img
                                      key={`${recap.id}-img-${i}`}
                                      src={url}
                                      alt={`Run recap photo ${i + 1}`}
                                      loading="lazy"
                                    />
                                  ))}
                                </div>
                              )}
                              <div className="row">
                                <button
                                  type="button"
                                  className={`btn btn--sm ${
                                    recap.viewerHasKudoed ? "btn--primary" : "btn--outline"
                                  }`}
                                  disabled={!user || mutationsDisabled}
                                  onClick={() => void handleToggleKudo(recap.id)}
                                >
                                  <Heart size={14} /> Kudos ({recap.kudosCount})
                                </button>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right sticky RSVP column */}
        <aside className="card card--padded stack-md">
          <div className="row-between">
            <h2 className="section-title" style={{ fontSize: 17 }}>
              RSVP & Pace Group
            </h2>
            <span className="badge badge--neutral mono">
              {run.maxCapacity != null
                ? `${run.goingCount}/${run.maxCapacity}`
                : `${run.goingCount} going`}
            </span>
          </div>

          {run.waitlistCount > 0 && (
            <div className="muted" style={{ fontSize: 13 }}>
              {run.waitlistCount} runner{run.waitlistCount === 1 ? "" : "s"} on waitlist (auto-promoted FIFO).
            </div>
          )}

          {run.runType === "club" && paceGroups.length > 0 && (
            <div className="stack-xs">
              <span className="field__label">Select Pace Group</span>
              {paceGroups.map((pg) => {
                const selected = selectedPaceGroupId === pg.id;
                const pgFull = pg.maxCapacity !== null && pg.goingCount >= pg.maxCapacity;
                return (
                  <button
                    key={pg.id}
                    type="button"
                    className={`pace-group-card ${selected ? "pace-group-card--selected" : ""}`}
                    onClick={() => setSelectedPaceGroupId(pg.id)}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14 }}>{pg.label}</div>
                      <div className="muted mono" style={{ fontSize: 12 }}>
                        {formatPace(pg.paceSecPerKm, unit)} · {pg.paceRangeLabel}
                      </div>
                      {pg.pacer && (
                        <div className="muted" style={{ fontSize: 12 }}>
                          Pacer: {pg.pacer.displayName}
                        </div>
                      )}
                    </div>
                    <div className="stack-xs" style={{ alignItems: "flex-end" }}>
                      <span className="mono" style={{ fontSize: 13, fontWeight: 600 }}>
                        {pg.maxCapacity != null
                          ? `${pg.goingCount}/${pg.maxCapacity}`
                          : `${pg.goingCount} going`}
                      </span>
                      {pgFull && <span className="badge badge--warning">Full</span>}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {myRsvp && (
            <div
              className={`banner ${
                myRsvp.status === "going"
                  ? "banner--success"
                  : myRsvp.status === "waitlisted" || myRsvp.status === "pending_approval"
                  ? "banner--warning"
                  : "banner--info"
              }`}
            >
              <strong>
                Status:{" "}
                {myRsvp.status === "going"
                  ? "Going"
                  : myRsvp.status === "waitlisted"
                  ? "On Waitlist"
                  : myRsvp.status === "pending_approval"
                  ? "Pending Host Approval"
                  : "Cancelled"}
              </strong>
            </div>
          )}

          {isCancelled ? (
            <button type="button" className="btn btn--outline" disabled>
              Run Cancelled
            </button>
          ) : isPast ? (
            <button type="button" className="btn btn--outline" disabled>
              Run Completed
            </button>
          ) : !user ? (
            <Link href={`/auth?next=/runs/${run.slug}`} className="btn btn--primary">
              Sign In to Join Run
            </Link>
          ) : isCasualHost ? (
            <div className="subtle-panel muted" style={{ fontSize: 13 }}>
              You are hosting this casual run and are automatically on the roster.
            </div>
          ) : myRsvp?.status === "going" ? (
            <div className="stack-xs">
              {run.runType === "club" &&
                selectedPaceGroupId &&
                selectedPaceGroupId !== myRsvp.paceGroupId && (
                  <button
                    type="button"
                    className="btn btn--secondary"
                    disabled={busyAction || mutationsDisabled || isSelectedPgFull}
                    onClick={() => void handleRsvp()}
                  >
                    {isSelectedPgFull
                      ? "Selected Pace Group Full"
                      : `Switch to ${selectedPaceGroup?.label ?? "Pace Group"}`}
                  </button>
                )}
              <button
                type="button"
                className="btn btn--outline"
                disabled={busyAction || mutationsDisabled}
                onClick={() => void handleCancelRsvp()}
              >
                {busyAction ? "Updating..." : "Cancel RSVP"}
              </button>
            </div>
          ) : myRsvp?.status === "waitlisted" ? (
            <button
              type="button"
              className="btn btn--outline"
              disabled={busyAction || mutationsDisabled}
              onClick={() => void handleCancelRsvp()}
            >
              Leave Waitlist
            </button>
          ) : myRsvp?.status === "pending_approval" ? (
            <button
              type="button"
              className="btn btn--outline"
              disabled={busyAction || mutationsDisabled}
              onClick={() => void handleCancelRsvp()}
            >
              Withdraw Request
            </button>
          ) : (
            <button
              type="button"
              className="btn btn--primary"
              disabled={
                busyAction ||
                mutationsDisabled ||
                (run.runType === "club" && !selectedPaceGroupId)
              }
              onClick={() => void handleRsvp()}
            >
              {busyAction
                ? "Submitting..."
                : run.requiresHostApproval && run.runType === "casual"
                ? "Request to Join"
                : isOverallFull || isSelectedPgFull
                ? "Join Waitlist"
                : "Join Run"}
            </button>
          )}
        </aside>
      </div>

      {/* Edit Run Modal */}
      {editOpen && (
        <RunEditModal
          open={editOpen}
          detail={detail}
          onClose={() => setEditOpen(false)}
          onUpdated={loadDetail}
        />
      )}

      {/* Cancel Run Confirmation Modal */}
      {cancelOpen && (
        <div
          className="modal-backdrop"
          onClick={() => setCancelOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Cancel run"
        >
          <div className="modal-panel stack-md" onClick={(e) => e.stopPropagation()}>
            <div className="row-between">
              <h2 style={{ fontSize: 18 }}>Cancel Run Occurrence</h2>
              <button
                type="button"
                className="btn btn--ghost btn--icon"
                onClick={() => setCancelOpen(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
            <p className="muted" style={{ fontSize: 14 }}>
              All confirmed, waitlisted, and pending runners will be notified of the cancellation.
            </p>
            <form className="stack-md" onSubmit={(e) => void handleCancelRun(e)}>
              <label className="field">
                <span className="field__label">Reason (optional)</span>
                <input
                  className="input"
                  maxLength={300}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="e.g. Heavy lightning alert at Marina Bay"
                />
              </label>
              <div className="row" style={{ justifyContent: "flex-end" }}>
                <button
                  type="button"
                  className="btn btn--outline"
                  onClick={() => setCancelOpen(false)}
                >
                  Keep Run
                </button>
                <button type="submit" className="btn btn--danger" disabled={busyAction}>
                  {busyAction ? "Cancelling..." : "Confirm Cancel"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {reportTarget && (
        <ReportModal
          open={true}
          targetType={reportTarget.type}
          targetId={reportTarget.id}
          targetLabel={reportTarget.label}
          onClose={() => setReportTarget(null)}
        />
      )}
    </div>
  );
}
