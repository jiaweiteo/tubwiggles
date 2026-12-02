"use client";

import { Lock, MapPin, Users } from "lucide-react";
import Link from "next/link";
import type { Club } from "@/lib/types";

interface ClubCardProps {
  club: Club;
}

export function ClubCard({ club }: ClubCardProps) {
  return (
    <article className="card card--interactive club-card">
      <Link href={`/clubs/${club.slug}`} className="club-card__media" aria-label={club.name}>
        {club.coverImageUrl ? (
          <img src={club.coverImageUrl} alt={`${club.name} cover`} loading="lazy" />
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
      </Link>
      <div className="club-card__body">
        <div className="row-between" style={{ alignItems: "flex-start" }}>
          <Link href={`/clubs/${club.slug}`} style={{ fontSize: 19, fontWeight: 700, lineHeight: 1.25 }}>
            {club.name}
          </Link>
          <span
            className={`badge ${
              club.joinPolicy === "open" ? "badge--success" : "badge--warning"
            }`}
          >
            {club.joinPolicy === "approval" && <Lock size={11} />}
            {club.joinPolicy === "open" ? "Open" : "Approval"}
          </span>
        </div>

        <p className="muted" style={{ fontSize: 14 }}>
          {club.tagline || club.description.slice(0, 110)}
        </p>

        <div
          className="row-between"
          style={{ marginTop: "auto", paddingTop: 10, borderTop: "1px solid var(--border-default)" }}
        >
          <div className="row-wrap muted" style={{ fontSize: 13 }}>
            <span className="row" style={{ gap: 5 }}>
              <MapPin size={14} /> {club.homeArea}
            </span>
            <span>·</span>
            <span className="row mono" style={{ gap: 5 }}>
              <Users size={14} /> {club.memberCount} member{club.memberCount === 1 ? "" : "s"}
            </span>
          </div>
          <Link href={`/clubs/${club.slug}`} className="btn btn--outline btn--sm">
            View Club
          </Link>
        </div>
      </div>
    </article>
  );
}
