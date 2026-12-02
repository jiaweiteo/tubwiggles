"use client";

import { Calendar, Clock, Lock, MapPin, Users } from "lucide-react";
import Link from "next/link";
import { RUN_TAGS, type Run, type UnitPreference } from "@/lib/types";
import { formatDistance, formatElevation, formatPace } from "@/lib/units";

const TAG_LABELS = new Map(RUN_TAGS.map((t) => [t.value, t.label]));

export function formatRunDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-SG", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

interface RunCardProps {
  run: Run;
  unit: UnitPreference;
  paceGroupLabel?: string | null;
  statusBadge?: { label: string; tone: "success" | "warning" | "danger" | "neutral" } | null;
  actionSlot?: React.ReactNode;
}

export function RunCard({
  run,
  unit,
  paceGroupLabel,
  statusBadge,
  actionSlot,
}: RunCardProps) {
  const capacityText =
    run.maxCapacity != null
      ? `${run.goingCount}/${run.maxCapacity} going`
      : `${run.goingCount} going`;

  return (
    <article className="card card--interactive run-card">
      <div className="stack-sm">
        <div className="row-between" style={{ alignItems: "flex-start" }}>
          <div className="row-wrap">
            <span className={`badge ${run.runType === "club" ? "badge--club" : "badge--casual"}`}>
              {run.runType === "club" ? "Club Run" : "Casual Run"}
            </span>
            {run.status === "cancelled" && (
              <span className="badge badge--danger">Cancelled</span>
            )}
            {run.requiresHostApproval && (
              <span className="badge badge--warning">
                <Lock size={11} />
                Approval
              </span>
            )}
            {statusBadge && (
              <span className={`badge badge--${statusBadge.tone}`}>{statusBadge.label}</span>
            )}
          </div>
          {paceGroupLabel && (
            <span className="badge badge--neutral">{paceGroupLabel}</span>
          )}
        </div>

        <div className="stack-xs">
          <Link href={`/runs/${run.slug}`} style={{ fontSize: 18, fontWeight: 700, lineHeight: 1.25 }}>
            {run.title}
          </Link>
          <div className="muted" style={{ fontSize: 13 }}>
            {run.club ? (
              <Link href={`/clubs/${run.club.slug}`} style={{ fontWeight: 600, color: "var(--accent-primary)" }}>
                {run.club.name}
              </Link>
            ) : run.host ? (
              <span>
                Hosted by{" "}
                <Link href={`/runners/${run.host.handle}`} style={{ fontWeight: 600 }}>
                  {run.host.displayName}
                </Link>
              </span>
            ) : (
              <span>Social Run</span>
            )}
          </div>
        </div>

        <div className="stack-xs muted" style={{ fontSize: 13 }}>
          <div className="row" style={{ gap: 6 }}>
            <Calendar size={14} />
            <span>{formatRunDateTime(run.startsAt)}</span>
            <span>·</span>
            <Clock size={14} />
            <span>~{run.durationEstMin}m</span>
          </div>
          <div className="row" style={{ gap: 6 }}>
            <MapPin size={14} />
            <span>
              {run.locationMasked
                ? `${run.area} (exact pin on approval)`
                : `${run.meetingPointName} · ${run.area}`}
            </span>
          </div>
        </div>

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

        {run.tags.length > 0 && (
          <div className="row-wrap">
            {run.tags.slice(0, 4).map((tag) => (
              <span key={tag} className="badge badge--neutral">
                {TAG_LABELS.get(tag) ?? tag}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="row-between" style={{ paddingTop: 6, borderTop: "1px solid var(--border-default)" }}>
        <div className="row muted" style={{ fontSize: 13, gap: 6 }}>
          <Users size={14} />
          <span className="mono" style={{ fontWeight: 600, color: "var(--text-primary)" }}>
            {capacityText}
          </span>
          {run.waitlistCount > 0 && (
            <span className="badge badge--warning">{run.waitlistCount} waitlisted</span>
          )}
        </div>
        <div className="row">
          {actionSlot}
          <Link href={`/runs/${run.slug}`} className="btn btn--outline btn--sm">
            Details
          </Link>
        </div>
      </div>
    </article>
  );
}
