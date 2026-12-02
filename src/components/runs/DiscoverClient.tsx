"use client";

import { List, Map as MapIcon, PlusCircle, RotateCcw, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ExploreMapDynamic } from "@/components/maps/DynamicMaps";
import { useApp } from "@/components/providers/AppProviders";
import { RunCard } from "@/components/runs/RunCard";
import { SINGAPORE_AREAS } from "@/lib/singaporePresets";
import { RUN_TAGS, type Run, type RunFilters, type RunTag } from "@/lib/types";
import { formatPace } from "@/lib/units";

interface DiscoverClientProps {
  initialRuns: Run[];
}

type PacePreset = "all" | "fast" | "steady" | "social" | "easy";

function pacePresetToBounds(preset: PacePreset): {
  minPaceSecPerKm: number | null;
  maxPaceSecPerKm: number | null;
} {
  switch (preset) {
    case "fast":
      return { minPaceSecPerKm: null, maxPaceSecPerKm: 285 };
    case "steady":
      return { minPaceSecPerKm: 285, maxPaceSecPerKm: 345 };
    case "social":
      return { minPaceSecPerKm: 345, maxPaceSecPerKm: 405 };
    case "easy":
      return { minPaceSecPerKm: 405, maxPaceSecPerKm: null };
    default:
      return { minPaceSecPerKm: null, maxPaceSecPerKm: null };
  }
}

export function DiscoverClient({ initialRuns }: DiscoverClientProps) {
  const router = useRouter();
  const { repo, unit, resolvedTheme, user, resumeTick } = useApp();

  const [runs, setRuns] = useState<Run[]>(initialRuns);
  const [viewMode, setViewMode] = useState<"list" | "map">("list");

  const [typeFilter, setTypeFilter] = useState<"all" | "club" | "casual">("all");
  const [area, setArea] = useState("");
  const [distanceBucket, setDistanceBucket] = useState<NonNullable<RunFilters["distanceBucket"]>>("all");
  const [dateWindow, setDateWindow] = useState<NonNullable<RunFilters["dateWindow"]>>("all");
  const [pacePreset, setPacePreset] = useState<PacePreset>("all");
  const [tag, setTag] = useState<RunTag | "">("");
  const [query, setQuery] = useState("");

  const filters = useMemo<RunFilters>(() => {
    const { minPaceSecPerKm, maxPaceSecPerKm } = pacePresetToBounds(pacePreset);
    return {
      type: typeFilter,
      area: area || undefined,
      distanceBucket,
      dateWindow,
      minPaceSecPerKm,
      maxPaceSecPerKm,
      tag,
      query: query.trim() || undefined,
      includePast: false,
    };
  }, [typeFilter, area, distanceBucket, dateWindow, pacePreset, tag, query]);

  const hasActiveFilters =
    typeFilter !== "all" ||
    area !== "" ||
    distanceBucket !== "all" ||
    dateWindow !== "all" ||
    pacePreset !== "all" ||
    tag !== "" ||
    query.trim() !== "";

  useEffect(() => {
    let active = true;
    void repo.runs
      .listRuns(filters)
      .then((next) => {
        if (active) setRuns(next);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [repo, filters, user?.id, resumeTick]);

  function resetFilters() {
    setTypeFilter("all");
    setArea("");
    setDistanceBucket("all");
    setDateWindow("all");
    setPacePreset("all");
    setTag("");
    setQuery("");
  }

  return (
    <div className="stack-md">
      <section className="page-header">
        <div>
          <h1 className="page-title">Discover Singapore Runs</h1>
          <p className="page-subtitle">
            Join pace-matched club sessions or host casual peer runs along Marina Bay, East Coast Park, and MacRitchie.
          </p>
        </div>
        <div className="row-wrap">
          <div className="segmented" role="tablist" aria-label="Discover view mode">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "list"}
              className={`segmented__btn ${viewMode === "list" ? "segmented__btn--active" : ""}`}
              onClick={() => setViewMode("list")}
            >
              <List size={15} /> List
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "map"}
              className={`segmented__btn ${viewMode === "map" ? "segmented__btn--active" : ""}`}
              onClick={() => setViewMode("map")}
            >
              <MapIcon size={15} /> Map
            </button>
          </div>
          <Link href="/runs/new" className="btn btn--primary">
            <PlusCircle size={16} /> Create Run
          </Link>
        </div>
      </section>

      <section className="filter-bar" aria-label="Run filters">
        <div className="row-between" style={{ flexWrap: "wrap" }}>
          <div className="segmented" role="group" aria-label="Filter by run type">
            {(["all", "club", "casual"] as const).map((t) => (
              <button
                key={t}
                type="button"
                className={`segmented__btn ${typeFilter === t ? "segmented__btn--active" : ""}`}
                onClick={() => setTypeFilter(t)}
              >
                {t === "all" ? "All Runs" : t === "club" ? "Club Runs" : "Casual Runs"}
              </button>
            ))}
          </div>

          <div className="row" style={{ flex: "1 1 240px", maxWidth: 360 }}>
            <div style={{ position: "relative", width: "100%" }}>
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
                placeholder="Search runs, clubs, areas..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search runs"
              />
            </div>
          </div>
        </div>

        <div className="filter-controls">
          <select
            className="select"
            aria-label="Area"
            value={area}
            onChange={(e) => setArea(e.target.value)}
          >
            <option value="">All Areas</option>
            {SINGAPORE_AREAS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>

          <select
            className="select"
            aria-label="Pace range"
            value={pacePreset}
            onChange={(e) => setPacePreset(e.target.value as PacePreset)}
          >
            <option value="all">All Paces</option>
            <option value="fast">Fast (&le; {formatPace(285, unit)})</option>
            <option value="steady">
              Steady ({formatPace(285, unit)} – {formatPace(345, unit)})
            </option>
            <option value="social">
              Social ({formatPace(345, unit)} – {formatPace(405, unit)})
            </option>
            <option value="easy">Easy ({formatPace(405, unit)}+)</option>
          </select>

          <select
            className="select"
            aria-label="Distance bucket"
            value={distanceBucket}
            onChange={(e) =>
              setDistanceBucket(e.target.value as NonNullable<RunFilters["distanceBucket"]>)
            }
          >
            <option value="all">All Distances</option>
            <option value="lt5">&lt; 5 km</option>
            <option value="5to10">5–10 km</option>
            <option value="10to21">10–21 km</option>
            <option value="21plus">21+ km</option>
          </select>

          <select
            className="select"
            aria-label="Date window"
            value={dateWindow}
            onChange={(e) =>
              setDateWindow(e.target.value as NonNullable<RunFilters["dateWindow"]>)
            }
          >
            <option value="all">All Upcoming</option>
            <option value="today">Today</option>
            <option value="week">This Week</option>
            <option value="month">This Month</option>
          </select>

          <select
            className="select"
            aria-label="Logistics tag"
            value={tag}
            onChange={(e) => setTag(e.target.value as RunTag | "")}
          >
            <option value="">All Logistics Tags</option>
            {RUN_TAGS.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        <div className="row-between" style={{ fontSize: 13 }}>
          <span className="muted">
            {runs.length} upcoming run{runs.length === 1 ? "" : "s"}
          </span>
          {hasActiveFilters && (
            <button type="button" className="btn btn--ghost btn--sm" onClick={resetFilters}>
              <RotateCcw size={13} /> Clear filters
            </button>
          )}
        </div>
      </section>

      {runs.length === 0 ? (
        <div className="empty-state">
          <strong>No upcoming runs match your filters</strong>
          <p className="muted" style={{ fontSize: 14 }}>
            Try widening your pace or area filter, or host a new social run for the community.
          </p>
          <div className="row-wrap">
            {hasActiveFilters && (
              <button type="button" className="btn btn--outline" onClick={resetFilters}>
                Reset Filters
              </button>
            )}
            <Link href="/runs/new" className="btn btn--primary">
              Create a Run
            </Link>
          </div>
        </div>
      ) : viewMode === "map" ? (
        <ExploreMapDynamic
          runs={runs}
          unit={unit}
          theme={resolvedTheme}
          onSelectRun={(slug) => router.push(`/runs/${slug}`)}
        />
      ) : (
        <section className="runs-grid" aria-label="Upcoming runs list">
          {runs.map((run) => (
            <RunCard key={run.id} run={run} unit={unit} />
          ))}
        </section>
      )}
    </div>
  );
}
