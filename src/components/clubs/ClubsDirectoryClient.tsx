"use client";

import { PlusCircle, RotateCcw, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ClubCard } from "@/components/clubs/ClubCard";
import { useApp } from "@/components/providers/AppProviders";
import { SINGAPORE_AREAS } from "@/lib/singaporePresets";
import type { Club, ClubFilters, ClubJoinPolicy } from "@/lib/types";

interface ClubsDirectoryClientProps {
  initialClubs: Club[];
}

export function ClubsDirectoryClient({ initialClubs }: ClubsDirectoryClientProps) {
  const { repo, user, resumeTick } = useApp();
  const [clubs, setClubs] = useState<Club[]>(initialClubs);

  const [area, setArea] = useState("");
  const [joinPolicy, setJoinPolicy] = useState<"all" | ClubJoinPolicy>("all");
  const [query, setQuery] = useState("");

  const filters = useMemo<ClubFilters>(
    () => ({
      area: area || undefined,
      joinPolicy,
      query: query.trim() || undefined,
    }),
    [area, joinPolicy, query]
  );

  const hasFilters = area !== "" || joinPolicy !== "all" || query.trim() !== "";

  useEffect(() => {
    let active = true;
    void repo.clubs
      .listClubs(filters)
      .then((next) => {
        if (active) setClubs(next);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [repo, filters, user?.id, resumeTick]);

  return (
    <div className="stack-md">
      <section className="page-header">
        <div>
          <h1 className="page-title">Singapore Run Clubs</h1>
          <p className="page-subtitle">
            Find your weekly crew, explore multi-pace schedules, or start a new local running club.
          </p>
        </div>
        <Link href="/clubs/new" className="btn btn--primary">
          <PlusCircle size={16} /> Create Club
        </Link>
      </section>

      <section className="filter-bar" aria-label="Club filters">
        <div className="filter-controls">
          <div style={{ position: "relative" }}>
            <Search
              size={15}
              style={{
                position: "absolute",
                left: 11,
                top: "50%",
                transform: "translateY(-50%)",
                color: "var(--text-muted)",
                pointerEvents: "none",
              }}
            />
            <input
              type="search"
              className="input"
              style={{ paddingLeft: 34 }}
              placeholder="Search clubs..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search clubs"
            />
          </div>

          <select
            className="select"
            aria-label="Filter by home area"
            value={area}
            onChange={(e) => setArea(e.target.value)}
          >
            <option value="">All Home Areas</option>
            {SINGAPORE_AREAS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>

          <select
            className="select"
            aria-label="Filter by join policy"
            value={joinPolicy}
            onChange={(e) => setJoinPolicy(e.target.value as "all" | ClubJoinPolicy)}
          >
            <option value="all">All Join Policies</option>
            <option value="open">Open Clubs</option>
            <option value="approval">Approval Required</option>
          </select>
        </div>

        <div className="row-between" style={{ fontSize: 13 }}>
          <span className="muted">
            {clubs.length} club{clubs.length === 1 ? "" : "s"}
          </span>
          {hasFilters && (
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => {
                setArea("");
                setJoinPolicy("all");
                setQuery("");
              }}
            >
              <RotateCcw size={13} /> Clear filters
            </button>
          )}
        </div>
      </section>

      {clubs.length === 0 ? (
        <div className="empty-state">
          <strong>No clubs match your filters</strong>
          <p className="muted" style={{ fontSize: 14 }}>
            Clear filters or create your own running club to schedule recurring group runs.
          </p>
          <Link href="/clubs/new" className="btn btn--primary">
            Create a Club
          </Link>
        </div>
      ) : (
        <section className="clubs-grid" aria-label="Clubs list">
          {clubs.map((club) => (
            <ClubCard key={club.id} club={club} />
          ))}
        </section>
      )}
    </div>
  );
}
