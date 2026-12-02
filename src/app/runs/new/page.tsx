"use client";

import {
  Calendar,
  MapPin,
  Plus,
  Repeat,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState, type FormEvent } from "react";
import { LocationPickerMapDynamic } from "@/components/maps/DynamicMaps";
import { OfflineRouteSvg } from "@/components/maps/OfflineRouteSvg";
import { useApp } from "@/components/providers/AppProviders";
import { parseGpx } from "@/lib/gpx";
import { getDateInTimeZone, materializeSeriesOccurrences } from "@/lib/recurrence";
import { SINGAPORE_AREAS, SINGAPORE_SPOTS } from "@/lib/singaporePresets";
import {
  RUN_TAGS,
  type Club,
  type ClubMember,
  type LatLngTuple,
  type PaceGroupTemplate,
  type RecurrenceFreq,
  type RunSeries,
  type RunTag,
} from "@/lib/types";
import { formatDistance, formatElevation, parsePaceInput } from "@/lib/units";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

interface GeocodeHit {
  name: string;
  area: string;
  lat: number;
  lng: number;
}

interface EditablePaceGroup {
  label: string;
  paceInput: string;
  paceRangeLabel: string;
  pacerId: string;
  maxCapacity: string;
}

function defaultFutureDatetimeLocal(): string {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  d.setHours(19, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function CreateRunInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { repo, user, loadingUser, unit, resolvedTheme } = useApp();

  const initialMode = searchParams.get("mode") === "club" ? "club" : "casual";
  const initialClubId = searchParams.get("clubId") ?? "";

  const [mode, setMode] = useState<"casual" | "club">(initialMode);
  const [clubScheduleMode, setClubScheduleMode] = useState<"single" | "recurring">("recurring");
  const [captainedClubs, setCaptainedClubs] = useState<Club[]>([]);
  const [selectedClubId, setSelectedClubId] = useState(initialClubId);
  const [clubPacers, setClubPacers] = useState<ClubMember[]>([]);

  // Shared run fields
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [startsAtLocal, setStartsAtLocal] = useState(defaultFutureDatetimeLocal);
  const [recurrenceFreq, setRecurrenceFreq] = useState<RecurrenceFreq>("weekly");
  const [dayOfWeek, setDayOfWeek] = useState<number>(3); // Wednesday
  const [startTimeLocal, setStartTimeLocal] = useState("19:00");
  const [anchorDate, setAnchorDate] = useState(() =>
    getDateInTimeZone(new Date(), "Asia/Singapore")
  );
  const [durationEstMin, setDurationEstMin] = useState("55");
  const [distanceKm, setDistanceKm] = useState("8.0");
  const [paceInput, setPaceInput] = useState(unit === "mi" ? "8:50" : "5:30");
  const [elevationGainM, setElevationGainM] = useState("35");
  const [maxCapacity, setMaxCapacity] = useState("12");
  const [requiresHostApproval, setRequiresHostApproval] = useState(false);
  const [tags, setTags] = useState<RunTag[]>(["hydration", "beginner_friendly"]);

  // Location & GPX
  const [meetingPointName, setMeetingPointName] = useState(SINGAPORE_SPOTS[0].name);
  const [meetingPointNotes, setMeetingPointNotes] = useState("");
  const [area, setArea] = useState(SINGAPORE_SPOTS[0].area);
  const [lat, setLat] = useState(SINGAPORE_SPOTS[0].lat);
  const [lng, setLng] = useState(SINGAPORE_SPOTS[0].lng);
  const [geocodeQuery, setGeocodeQuery] = useState("");
  const [geocodeResults, setGeocodeResults] = useState<GeocodeHit[]>([]);
  const [searchingGeo, setSearchingGeo] = useState(false);
  const [routePolyline, setRoutePolyline] = useState<LatLngTuple[] | null>(null);
  const [gpxSummary, setGpxSummary] = useState<string | null>(null);

  // Club pace groups
  const [paceGroups, setPaceGroups] = useState<EditablePaceGroup[]>([
    {
      label: "Fast Pack",
      paceInput: unit === "mi" ? "7:40" : "4:45",
      paceRangeLabel: unit === "mi" ? "7:30–7:50 /mi" : "4:40–4:50 /km",
      pacerId: "",
      maxCapacity: "20",
    },
    {
      label: "Steady Crew",
      paceInput: unit === "mi" ? "8:50" : "5:30",
      paceRangeLabel: unit === "mi" ? "8:40–9:05 /mi" : "5:20–5:40 /km",
      pacerId: "",
      maxCapacity: "25",
    },
    {
      label: "Social Easy",
      paceInput: unit === "mi" ? "10:15" : "6:20",
      paceRangeLabel: unit === "mi" ? "10:00–10:30 /mi" : "6:10–6:30 /km",
      pacerId: "",
      maxCapacity: "25",
    },
  ]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Discover clubs captained by current user
  const [loadedClubsForUid, setLoadedClubsForUid] = useState<string | null>(null);
  const loadingClubs = Boolean(user && loadedClubsForUid !== user.id);

  useEffect(() => {
    if (!user) return;
    let active = true;
    void repo.auth
      .getProfileByHandle(user.handle)
      .then((profileDetail) => {
        if (!active) return;
        const capClubs = (profileDetail?.clubs ?? [])
          .filter((c) => c.role === "owner" || c.role === "admin")
          .map((c) => c.club);
        setCaptainedClubs(capClubs);
        setSelectedClubId((prev) => {
          if (prev && capClubs.some((c) => c.id === prev)) return prev;
          return capClubs[0]?.id ?? "";
        });
        setLoadedClubsForUid(user.id);
      })
      .catch(() => {
        if (active) setLoadedClubsForUid(user.id);
      });
    return () => {
      active = false;
    };
  }, [user, repo]);

  // Load eligible pacers for selected club
  useEffect(() => {
    const club = captainedClubs.find((c) => c.id === selectedClubId);
    if (!club) return;
    let active = true;
    void repo.clubs.getClubBySlug(club.slug).then((d) => {
      if (!active || !d) return;
      setClubPacers(
        d.members.filter(
          (m) => m.status === "active" && ["owner", "admin", "pacer"].includes(m.role)
        )
      );
    });
    return () => {
      active = false;
    };
  }, [captainedClubs, selectedClubId, repo]);

  // Live preview of recurring dates
  const recurringPreview = useMemo(() => {
    if (mode !== "club" || clubScheduleMode !== "recurring") return [];
    const selectedClub = captainedClubs.find((c) => c.id === selectedClubId);
    const previewSeries: RunSeries = {
      id: "preview0000000",
      clubId: selectedClubId || "preview",
      createdBy: user?.id ?? "",
      title: title || "Club Run",
      description: "",
      recurrenceFreq,
      dayOfWeek,
      startTimeLocal,
      timezone: "Asia/Singapore",
      anchorDate,
      durationEstMin: Number(durationEstMin) || 60,
      distanceKm: Number(distanceKm) || 8,
      targetPaceSecPerKm: 330,
      meetingPointName,
      meetingPointNotes,
      area,
      lat,
      lng,
      routePolyline: null,
      elevationGainM: 0,
      maxCapacity: null,
      tags,
      defaultPaceGroups: [],
      isPaused: false,
      materializedThrough: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    return materializeSeriesOccurrences(previewSeries, [], {
      clubSlug: selectedClub?.slug ?? "club",
      horizonWeeks: 6,
    });
  }, [
    mode,
    clubScheduleMode,
    captainedClubs,
    selectedClubId,
    user?.id,
    title,
    recurrenceFreq,
    dayOfWeek,
    startTimeLocal,
    anchorDate,
    durationEstMin,
    distanceKm,
    meetingPointName,
    meetingPointNotes,
    area,
    lat,
    lng,
    tags,
  ]);

  if (loadingUser) {
    return (
      <div className="card card--padded">
        <p className="muted">Checking session...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="empty-state">
        <h1 className="page-title" style={{ fontSize: 24 }}>
          Sign in to Create a Run
        </h1>
        <p className="muted" style={{ maxWidth: 440 }}>
          Sign in or pick a Demo Persona to host a casual social run or schedule recurring club sessions.
        </p>
        <Link href="/auth?next=/runs/new" className="btn btn--primary">
          Sign In
        </Link>
      </div>
    );
  }

  function toggleTag(t: RunTag) {
    setTags((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));
  }

  async function handleGeocodeSearch() {
    if (geocodeQuery.trim().length < 2) return;
    setSearchingGeo(true);
    setError(null);
    try {
      const res = await fetch(`/api/geocode?q=${encodeURIComponent(geocodeQuery.trim())}`);
      const data = (await res.json()) as { results?: GeocodeHit[]; error?: string };
      if (!res.ok) {
        setError(data.error || "Location search failed.");
        return;
      }
      setGeocodeResults(data.results ?? []);
    } catch {
      setError("Location search failed. You can pick a Singapore preset or click the map directly.");
    } finally {
      setSearchingGeo(false);
    }
  }

  async function handleGpxFile(file: File | null) {
    if (!file) return;
    setError(null);
    try {
      const text = await file.text();
      const parsed = parseGpx(text, file.size);
      if (!parsed.ok) {
        setError(parsed.error);
        return;
      }
      setRoutePolyline(parsed.route.polyline);
      setDistanceKm(String(parsed.route.distanceKm));
      setElevationGainM(String(parsed.route.elevationGainM));
      if (!title.trim() && parsed.route.name) {
        setTitle(parsed.route.name);
      }
      if (parsed.route.polyline.length > 0) {
        setLat(parsed.route.polyline[0][0]);
        setLng(parsed.route.polyline[0][1]);
      }
      setGpxSummary(
        `Parsed ${parsed.route.pointCount} points -> ${formatDistance(
          parsed.route.distanceKm,
          unit
        )}, ${formatElevation(parsed.route.elevationGainM, unit)} (${
          parsed.route.polyline.length
        } simplified vertices).`
      );
    } catch {
      setError("Failed to read GPX file.");
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!title.trim()) {
      setError("Enter a run title.");
      return;
    }
    const distNum = Number(distanceKm);
    if (!Number.isFinite(distNum) || distNum <= 0) {
      setError("Distance must be greater than 0 km.");
      return;
    }
    const durNum = Number(durationEstMin);
    if (!Number.isFinite(durNum) || durNum <= 0) {
      setError("Duration must be greater than 0 minutes.");
      return;
    }
    const paceSec = parsePaceInput(paceInput, unit);
    if (paceSec == null) {
      setError(`Enter a valid target pace (m:ss /${unit}).`);
      return;
    }
    const elevNum = Math.max(0, Math.round(Number(elevationGainM) || 0));
    const capNum = maxCapacity.trim() === "" ? null : Number(maxCapacity);
    if (capNum !== null && (!Number.isInteger(capNum) || capNum < 1)) {
      setError("Overall capacity must be a positive whole number or left blank.");
      return;
    }

    if (mode === "casual") {
      const dt = new Date(startsAtLocal);
      if (Number.isNaN(dt.getTime()) || dt.getTime() <= Date.now()) {
        setError("Start date & time must be in the future.");
        return;
      }
      setSubmitting(true);
      try {
        const created = await repo.runs.createCasualRun({
          title: title.trim(),
          description: description.trim(),
          startsAt: dt.toISOString(),
          durationEstMin: Math.round(durNum),
          distanceKm: Number(distNum.toFixed(2)),
          targetPaceSecPerKm: paceSec,
          meetingPointName: meetingPointName.trim(),
          meetingPointNotes: meetingPointNotes.trim(),
          area,
          lat,
          lng,
          routePolyline,
          elevationGainM: elevNum,
          maxCapacity: capNum,
          requiresHostApproval,
          tags,
        });
        router.push(`/runs/${created.slug}`);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to publish casual run.");
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Club run or recurring series
    if (!selectedClubId) {
      setError("Select a club you captain before scheduling a club run.");
      return;
    }
    if (paceGroups.length === 0) {
      setError("Club runs require at least one pace group.");
      return;
    }

    const validatedGroups: PaceGroupTemplate[] = [];
    for (let i = 0; i < paceGroups.length; i++) {
      const g = paceGroups[i];
      const gPace = parsePaceInput(g.paceInput, unit);
      if (!g.label.trim() || gPace == null) {
        setError(`Pace group #${i + 1} needs a label and valid pace (m:ss /${unit}).`);
        return;
      }
      const gCap = g.maxCapacity.trim() === "" ? null : Number(g.maxCapacity);
      if (gCap !== null && (!Number.isInteger(gCap) || gCap < 1)) {
        setError(`Pace group "${g.label}" capacity must be a positive whole number.`);
        return;
      }
      if (capNum !== null && gCap !== null && gCap > capNum) {
        setError(`Pace group "${g.label}" capacity (${gCap}) cannot exceed overall run capacity (${capNum}).`);
        return;
      }
      validatedGroups.push({
        label: g.label.trim(),
        paceSecPerKm: gPace,
        paceRangeLabel: g.paceRangeLabel.trim() || `${g.paceInput} /${unit}`,
        pacerId: g.pacerId || null,
        maxCapacity: gCap,
        sortOrder: i,
      });
    }

    let startsAtIso: string | undefined;
    if (clubScheduleMode === "single") {
      const dt = new Date(startsAtLocal);
      if (Number.isNaN(dt.getTime()) || dt.getTime() <= Date.now()) {
        setError("Start date & time must be in the future.");
        return;
      }
      startsAtIso = dt.toISOString();
    }

    setSubmitting(true);
    try {
      const res = await repo.runs.createClubRunOrSeries({
        clubId: selectedClubId,
        mode: clubScheduleMode,
        title: title.trim(),
        description: description.trim(),
        startsAt: startsAtIso,
        recurrenceFreq: clubScheduleMode === "recurring" ? recurrenceFreq : undefined,
        dayOfWeek: clubScheduleMode === "recurring" ? dayOfWeek : undefined,
        startTimeLocal: clubScheduleMode === "recurring" ? startTimeLocal : undefined,
        timezone: "Asia/Singapore",
        anchorDate: clubScheduleMode === "recurring" ? anchorDate : undefined,
        durationEstMin: Math.round(durNum),
        distanceKm: Number(distNum.toFixed(2)),
        targetPaceSecPerKm: paceSec,
        meetingPointName: meetingPointName.trim(),
        meetingPointNotes: meetingPointNotes.trim(),
        area,
        lat,
        lng,
        routePolyline,
        elevationGainM: elevNum,
        maxCapacity: capNum,
        tags,
        paceGroups: validatedGroups,
      });
      if (res.run) {
        router.push(`/runs/${res.run.slug}`);
      } else {
        const club = captainedClubs.find((c) => c.id === selectedClubId);
        router.push(club ? `/clubs/${club.slug}` : "/clubs");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to schedule club run.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="stack-md" style={{ maxWidth: 820, margin: "0 auto" }}>
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1 className="page-title">Create a Run</h1>
          <p className="page-subtitle">
            Host a casual peer run or publish a multi-pace club mass schedule.
          </p>
        </div>
        <div className="segmented" role="tablist" aria-label="Run composer mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "casual"}
            className={`segmented__btn ${mode === "casual" ? "segmented__btn--active" : ""}`}
            onClick={() => setMode("casual")}
          >
            Casual Social Run
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "club"}
            className={`segmented__btn ${mode === "club" ? "segmented__btn--active" : ""}`}
            onClick={() => {
              setMode("club");
              setMaxCapacity("70");
            }}
          >
            Club Mass Run / Series
          </button>
        </div>
      </div>

      {error && <div className="banner banner--danger">{error}</div>}

      {mode === "club" && !loadingClubs && captainedClubs.length === 0 ? (
        <div className="empty-state">
          <strong>You don&apos;t captain any clubs yet</strong>
          <p className="muted" style={{ maxWidth: 460 }}>
            Only club owners and admins can publish multi-pace club mass runs or recurring schedules. Create your own club first!
          </p>
          <Link href="/clubs/new" className="btn btn--primary">
            Create a Run Club
          </Link>
        </div>
      ) : (
        <form className="card card--padded stack-lg" onSubmit={(e) => void handleSubmit(e)}>
          {/* Club & Recurrence Controls */}
          {mode === "club" && (
            <div className="stack-md">
              <div className="form-grid-2">
                <label className="field">
                  <span className="field__label">Select Club</span>
                  <select
                    className="select"
                    value={selectedClubId}
                    onChange={(e) => setSelectedClubId(e.target.value)}
                  >
                    {captainedClubs.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="field">
                  <span className="field__label">Schedule Type</span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={`segmented__btn ${
                        clubScheduleMode === "recurring" ? "segmented__btn--active" : ""
                      }`}
                      onClick={() => setClubScheduleMode("recurring")}
                    >
                      <Repeat size={14} /> Recurring Series
                    </button>
                    <button
                      type="button"
                      className={`segmented__btn ${
                        clubScheduleMode === "single" ? "segmented__btn--active" : ""
                      }`}
                      onClick={() => setClubScheduleMode("single")}
                    >
                      <Calendar size={14} /> Single Date
                    </button>
                  </div>
                </div>
              </div>

              {clubScheduleMode === "recurring" && (
                <div className="subtle-panel stack-md">
                  <div className="form-grid-2">
                    <label className="field">
                      <span className="field__label">Cadence</span>
                      <select
                        className="select"
                        value={recurrenceFreq}
                        onChange={(e) => setRecurrenceFreq(e.target.value as RecurrenceFreq)}
                      >
                        <option value="weekly">Weekly</option>
                        <option value="biweekly">Biweekly (Every 2 Weeks)</option>
                      </select>
                    </label>
                    <label className="field">
                      <span className="field__label">Day of Week</span>
                      <select
                        className="select"
                        value={dayOfWeek}
                        onChange={(e) => setDayOfWeek(Number(e.target.value))}
                      >
                        {WEEKDAYS.map((day, idx) => (
                          <option key={day} value={idx}>
                            {day}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="form-grid-2">
                    <label className="field">
                      <span className="field__label">Start Time (Asia/Singapore)</span>
                      <input
                        type="time"
                        className="input mono"
                        required
                        value={startTimeLocal}
                        onChange={(e) => setStartTimeLocal(e.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span className="field__label">Starting From (Anchor Date)</span>
                      <input
                        type="date"
                        className="input mono"
                        required
                        value={anchorDate}
                        onChange={(e) => setAnchorDate(e.target.value)}
                      />
                    </label>
                  </div>

                  <div className="stack-xs">
                    <span className="field__label">
                      6-Week Materialization Preview ({recurringPreview.length} upcoming runs)
                    </span>
                    <div className="row-wrap">
                      {recurringPreview.map((occ) => (
                        <span key={occ.occurrenceDate} className="badge badge--neutral mono">
                          {occ.occurrenceDate} · {startTimeLocal} SGT
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Core Details */}
          <div className="stack-md">
            <h2 className="section-title" style={{ fontSize: 17 }}>
              Run Details
            </h2>
            <label className="field">
              <span className="field__label">Title</span>
              <input
                className="input"
                required
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  mode === "club"
                    ? "e.g. Wednesday Marina Bay Tempo & Social 8K"
                    : "e.g. Sunset Shakeout along Robertson Quay"
                }
              />
            </label>

            <label className="field">
              <span className="field__label">Description</span>
              <textarea
                className="textarea"
                maxLength={2000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Warm-up routine, water stops, bag-drop notes, and post-run hangout..."
              />
            </label>

            {(mode === "casual" || clubScheduleMode === "single") && (
              <div className="form-grid-2">
                <label className="field">
                  <span className="field__label">Start Date & Time</span>
                  <input
                    type="datetime-local"
                    className="input"
                    required
                    value={startsAtLocal}
                    onChange={(e) => setStartsAtLocal(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field__label">Estimated Duration (min)</span>
                  <input
                    type="number"
                    min={10}
                    max={600}
                    className="input"
                    required
                    value={durationEstMin}
                    onChange={(e) => setDurationEstMin(e.target.value)}
                  />
                </label>
              </div>
            )}

            <div className="form-grid-2">
              <label className="field">
                <span className="field__label">Distance (km)</span>
                <input
                  type="number"
                  step="0.1"
                  min={0.5}
                  max={200}
                  className="input mono"
                  required
                  value={distanceKm}
                  onChange={(e) => setDistanceKm(e.target.value)}
                />
              </label>
              <label className="field">
                <span className="field__label">Target Pace (m:ss /{unit})</span>
                <input
                  className="input mono"
                  required
                  value={paceInput}
                  onChange={(e) => setPaceInput(e.target.value)}
                  placeholder={unit === "mi" ? "8:50" : "5:30"}
                />
              </label>
            </div>

            <div className="form-grid-2">
              <label className="field">
                <span className="field__label">Elevation Gain (m)</span>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  className="input mono"
                  value={elevationGainM}
                  onChange={(e) => setElevationGainM(e.target.value)}
                />
              </label>
              <label className="field">
                <span className="field__label">Overall Max Capacity (blank = unlimited)</span>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  className="input"
                  value={maxCapacity}
                  onChange={(e) => setMaxCapacity(e.target.value)}
                  placeholder="Unlimited"
                />
              </label>
            </div>

            {mode === "casual" && (
              <label className="subtle-panel row" style={{ gap: 10, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={requiresHostApproval}
                  onChange={(e) => setRequiresHostApproval(e.target.checked)}
                />
                <div>
                  <strong style={{ fontSize: 14 }}>Require host approval before revealing exact meetup</strong>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Masks exact meetup name, coordinates (~1.1 km grid), route polyline, chat, and recaps until you approve each runner.
                  </div>
                </div>
              </label>
            )}

            <div className="field">
              <span className="field__label">Logistics Tags</span>
              <div className="row-wrap">
                {RUN_TAGS.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    className={`demo-pill ${tags.includes(t.value) ? "demo-pill--active" : ""}`}
                    onClick={() => toggleTag(t.value)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Club Pace Groups Builder */}
          {mode === "club" && (
            <div className="stack-sm">
              <div className="row-between">
                <h2 className="section-title" style={{ fontSize: 17 }}>
                  Pace Groups
                </h2>
                <button
                  type="button"
                  className="btn btn--outline btn--sm"
                  onClick={() =>
                    setPaceGroups((prev) => [
                      ...prev,
                      {
                        label: `Group ${prev.length + 1}`,
                        paceInput: unit === "mi" ? "9:30" : "5:55",
                        paceRangeLabel: unit === "mi" ? "9:15–9:45 /mi" : "5:45–6:05 /km",
                        pacerId: "",
                        maxCapacity: "",
                      },
                    ])
                  }
                >
                  <Plus size={14} /> Add Pace Group
                </button>
              </div>
              {paceGroups.map((g, idx) => (
                <div key={idx} className="subtle-panel stack-sm">
                  <div className="row-between">
                    <strong style={{ fontSize: 13 }}>Pace Group #{idx + 1}</strong>
                    {paceGroups.length > 1 && (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => setPaceGroups((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 size={14} /> Remove
                      </button>
                    )}
                  </div>
                  <div className="form-grid-2">
                    <input
                      className="input"
                      placeholder="Group label"
                      value={g.label}
                      onChange={(e) =>
                        setPaceGroups((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item))
                        )
                      }
                    />
                    <input
                      className="input mono"
                      placeholder={`Target pace m:ss /${unit}`}
                      value={g.paceInput}
                      onChange={(e) =>
                        setPaceGroups((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, paceInput: e.target.value } : item
                          )
                        )
                      }
                    />
                  </div>
                  <div className="form-grid-2">
                    <select
                      className="select"
                      value={g.pacerId}
                      onChange={(e) =>
                        setPaceGroups((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, pacerId: e.target.value } : item
                          )
                        )
                      }
                    >
                      <option value="">Assign pacer (optional)</option>
                      {clubPacers.map((p) => (
                        <option key={p.userId} value={p.userId}>
                          {p.profile?.displayName ?? p.userId} ({p.role})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      className="input"
                      placeholder="Group max cap (<= overall cap)"
                      value={g.maxCapacity}
                      onChange={(e) =>
                        setPaceGroups((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, maxCapacity: e.target.value } : item
                          )
                        )
                      }
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Meeting Point, Geocode & GPX */}
          <div className="stack-md">
            <h2 className="section-title" style={{ fontSize: 17 }}>
              Meetup Spot & Optional GPX Route
            </h2>

            <div className="row-wrap">
              <span className="field__label" style={{ width: "100%" }}>
                Quick Singapore Presets:
              </span>
              {SINGAPORE_SPOTS.map((spot) => (
                <button
                  key={spot.name}
                  type="button"
                  className="demo-pill"
                  onClick={() => {
                    setMeetingPointName(spot.name);
                    setArea(spot.area);
                    setLat(spot.lat);
                    setLng(spot.lng);
                  }}
                >
                  <MapPin size={11} style={{ marginRight: 4, verticalAlign: "-1px" }} />
                  {spot.area}
                </button>
              ))}
            </div>

            <div className="row">
              <input
                className="input"
                placeholder="Search Singapore landmark (e.g. Stadium MRT, Bishan Park)..."
                value={geocodeQuery}
                onChange={(e) => setGeocodeQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleGeocodeSearch();
                  }
                }}
              />
              <button
                type="button"
                className="btn btn--outline"
                disabled={searchingGeo || geocodeQuery.trim().length < 2}
                onClick={() => void handleGeocodeSearch()}
              >
                <Search size={15} /> {searchingGeo ? "Searching..." : "Search"}
              </button>
            </div>

            {geocodeResults.length > 0 && (
              <div className="subtle-panel stack-xs">
                <strong style={{ fontSize: 12 }}>Select a search match:</strong>
                {geocodeResults.map((hit, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className="menu-item"
                    onClick={() => {
                      setMeetingPointName(hit.name);
                      setArea(hit.area);
                      setLat(hit.lat);
                      setLng(hit.lng);
                      setGeocodeResults([]);
                    }}
                  >
                    <MapPin size={14} /> {hit.name} ({hit.area})
                  </button>
                ))}
              </div>
            )}

            <div className="form-grid-2">
              <label className="field">
                <span className="field__label">Meeting Point Name</span>
                <input
                  className="input"
                  required
                  value={meetingPointName}
                  onChange={(e) => setMeetingPointName(e.target.value)}
                />
              </label>
              <label className="field">
                <span className="field__label">Area</span>
                <select className="select" value={area} onChange={(e) => setArea(e.target.value)}>
                  {!SINGAPORE_AREAS.includes(area) && <option value={area}>{area}</option>}
                  {SINGAPORE_AREAS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="field">
              <span className="field__label">Meeting Notes (landmarks, bag drop, exit gate)</span>
              <input
                className="input"
                value={meetingPointNotes}
                onChange={(e) => setMeetingPointNotes(e.target.value)}
                placeholder="e.g. Gather under the Marina Bay canopy outside Bayfront Exit B"
              />
            </label>

            <div className="stack-xs">
              <span className="field__hint mono">
                Pin coordinates: {lat.toFixed(5)}, {lng.toFixed(5)} (drag pin or click map to adjust)
              </span>
              <LocationPickerMapDynamic
                lat={lat}
                lng={lng}
                theme={resolvedTheme}
                onChange={(nextLat, nextLng) => {
                  setLat(nextLat);
                  setLng(nextLng);
                }}
              />
            </div>

            <div className="subtle-panel stack-sm">
              <div className="row-between" style={{ flexWrap: "wrap" }}>
                <div>
                  <strong style={{ fontSize: 14 }}>Attach GPX Route (optional, parsed locally)</strong>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Auto-fills distance, elevation gain, and offline SVG route polyline (max 5 MB).
                  </div>
                </div>
                <label className="btn btn--outline btn--sm" style={{ cursor: "pointer" }}>
                  <Upload size={14} /> Choose .gpx
                  <input
                    type="file"
                    accept=".gpx,application/gpx+xml,text/xml,application/xml"
                    style={{ display: "none" }}
                    onChange={(e) => void handleGpxFile(e.target.files?.[0] ?? null)}
                  />
                </label>
              </div>
              {gpxSummary && <div className="badge badge--success">{gpxSummary}</div>}
              {routePolyline && (
                <OfflineRouteSvg
                  polyline={routePolyline}
                  meetingPointName={meetingPointName}
                  area={area}
                />
              )}
            </div>
          </div>

          <div className="row" style={{ justifyContent: "flex-end" }}>
            <Link href="/" className="btn btn--outline">
              Cancel
            </Link>
            <button type="submit" className="btn btn--primary" disabled={submitting}>
              {submitting
                ? "Publishing..."
                : mode === "club" && clubScheduleMode === "recurring"
                ? `Publish Recurring Schedule (${recurringPreview.length} runs)`
                : "Publish Run"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export default function CreateRunPage() {
  return (
    <Suspense fallback={<div className="card card--padded muted">Loading run composer...</div>}>
      <CreateRunInner />
    </Suspense>
  );
}
