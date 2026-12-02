"use client";

import { Camera, ShieldCheck, WifiOff } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/components/providers/AppProviders";
import { RunCard, formatRunDateTime } from "@/components/runs/RunCard";
import type { MyRunItem } from "@/lib/types";

type MyRunsTab = "going" | "waitlisted" | "hosting" | "past";

export default function MyRunsPage() {
  const { repo, user, loadingUser, unit, resumeTick } = useApp();
  const [items, setItems] = useState<MyRunItem[]>([]);
  const [fromOfflineCache, setFromOfflineCache] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [loadedForUserId, setLoadedForUserId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [tab, setTab] = useState<MyRunsTab>("going");

  useEffect(() => {
    if (!user) return;
    let active = true;
    void repo.runs
      .listMyRuns()
      .then((res) => {
        if (!active) return;
        setNowMs(Date.now());
        setItems(res.runs);
        setFromOfflineCache(res.fromOfflineCache);
        setLastSyncedAt(res.lastSyncedAt);
        setLoadedForUserId(user.id);
      })
      .catch(() => {
        if (active) setLoadedForUserId(user.id);
      });
    return () => {
      active = false;
    };
  }, [repo, user, resumeTick]);

  const loading = Boolean(user && loadedForUserId !== user.id);

  const { upcomingGoing, waitlistedPending, hostingPacing, pastRuns } = useMemo(() => {
    const activeItems = user && loadedForUserId === user.id ? items : [];
    const dedup = (arr: MyRunItem[]) => {
      const seen = new Set<string>();
      return arr.filter((item) => {
        if (seen.has(item.run.id)) return false;
        seen.add(item.run.id);
        return true;
      });
    };

    const upcoming = activeItems.filter(
      (i) => i.run.status !== "cancelled" && new Date(i.run.startsAt).getTime() > nowMs
    );
    const past = activeItems.filter((i) => new Date(i.run.startsAt).getTime() <= nowMs);

    return {
      upcomingGoing: dedup(upcoming.filter((i) => i.myRsvp?.status === "going")),
      waitlistedPending: dedup(
        upcoming.filter(
          (i) => i.myRsvp?.status === "waitlisted" || i.myRsvp?.status === "pending_approval"
        )
      ),
      hostingPacing: dedup(upcoming.filter((i) => i.isHosting || i.isPacing)),
      pastRuns: dedup(past).sort(
        (a, b) => new Date(b.run.startsAt).getTime() - new Date(a.run.startsAt).getTime()
      ),
    };
  }, [items, nowMs, user, loadedForUserId]);

  if (loadingUser) {
    return (
      <div className="card card--padded">
        <p className="muted">Loading your schedule...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="empty-state">
        <h1 className="page-title" style={{ fontSize: 24 }}>
          Sign in to View My Runs
        </h1>
        <p className="muted" style={{ maxWidth: 440 }}>
          Track your upcoming RSVPs, waitlists, hosted/paced sessions, and offline-cached meetup cards.
        </p>
        <Link href="/auth?next=/my-runs" className="btn btn--primary">
          Sign In
        </Link>
      </div>
    );
  }

  const activeList =
    tab === "going"
      ? upcomingGoing
      : tab === "waitlisted"
      ? waitlistedPending
      : tab === "hosting"
      ? hostingPacing
      : pastRuns;

  return (
    <div className="stack-md">
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1 className="page-title">My Runs</h1>
          <p className="page-subtitle">
            Your upcoming runs are automatically cached on this device for offline race-day access.
          </p>
        </div>
        <Link href="/runs/new" className="btn btn--primary">
          Create Run
        </Link>
      </div>

      {fromOfflineCache ? (
        <div className="banner banner--warning" role="status">
          <div className="row">
            <WifiOff size={16} />
            <span>
              Offline mode — showing saved Upcoming Going runs
              {lastSyncedAt ? ` (last synced ${formatRunDateTime(lastSyncedAt)})` : ""}.
            </span>
          </div>
        </div>
      ) : (
        upcomingGoing.length > 0 && (
          <div className="banner banner--success">
            <div className="row">
              <ShieldCheck size={16} />
              <span>
                <strong>Saved Offline:</strong> {upcomingGoing.length} upcoming run
                {upcomingGoing.length === 1 ? "" : "s"} synced for offline viewing
                {lastSyncedAt ? ` (${formatRunDateTime(lastSyncedAt)})` : ""}.
              </span>
            </div>
          </div>
        )
      )}

      <div className="tabs" role="tablist" aria-label="My runs categories">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "going"}
          className={`tab-btn ${tab === "going" ? "tab-btn--active" : ""}`}
          onClick={() => setTab("going")}
        >
          Upcoming Going ({upcomingGoing.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "waitlisted"}
          className={`tab-btn ${tab === "waitlisted" ? "tab-btn--active" : ""}`}
          onClick={() => setTab("waitlisted")}
        >
          Waitlisted / Pending ({waitlistedPending.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "hosting"}
          className={`tab-btn ${tab === "hosting" ? "tab-btn--active" : ""}`}
          onClick={() => setTab("hosting")}
        >
          Hosting / Pacing ({hostingPacing.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "past"}
          className={`tab-btn ${tab === "past" ? "tab-btn--active" : ""}`}
          onClick={() => setTab("past")}
        >
          Past Runs ({pastRuns.length})
        </button>
      </div>

      {loading ? (
        <div className="card card--padded muted">Loading your runs...</div>
      ) : activeList.length === 0 ? (
        <div className="empty-state">
          <strong>Nothing here yet</strong>
          <p className="muted" style={{ fontSize: 14 }}>
            {tab === "going"
              ? "Browse Discover to join an upcoming club or casual run."
              : tab === "waitlisted"
              ? "You have no pending requests or waitlist spots."
              : tab === "hosting"
              ? "You aren't hosting or pacing any upcoming runs yet."
              : "Completed runs will show up here so you can post recaps and give kudos."}
          </p>
          <Link href="/" className="btn btn--primary">
            Explore Runs
          </Link>
        </div>
      ) : (
        <section className="runs-grid">
          {activeList.map((item) => {
            const statusBadge =
              tab === "going"
                ? { label: "Saved Offline", tone: "success" as const }
                : tab === "waitlisted"
                ? {
                    label:
                      item.myRsvp?.status === "pending_approval"
                        ? "Pending Approval"
                        : "Waitlisted",
                    tone: "warning" as const,
                  }
                : tab === "hosting"
                ? {
                    label:
                      item.isHosting && item.isPacing
                        ? "Host & Pacer"
                        : item.isHosting
                        ? "Host"
                        : "Pacer",
                    tone: "neutral" as const,
                  }
                : null;

            return (
              <RunCard
                key={item.run.id}
                run={item.run}
                unit={unit}
                paceGroupLabel={item.paceGroupLabel}
                statusBadge={statusBadge}
                actionSlot={
                  tab === "past" && item.run.status !== "cancelled" ? (
                    <Link
                      href={`/runs/${item.run.slug}`}
                      className="btn btn--secondary btn--sm"
                    >
                      <Camera size={13} /> Add Recap
                    </Link>
                  ) : null
                }
              />
            );
          })}
        </section>
      )}
    </div>
  );
}
