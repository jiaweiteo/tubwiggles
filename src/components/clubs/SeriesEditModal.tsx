"use client";

import { Plus, Trash2, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useApp } from "@/components/providers/AppProviders";
import { SINGAPORE_AREAS } from "@/lib/singaporePresets";
import {
  RUN_TAGS,
  type ClubMember,
  type PaceGroupTemplate,
  type RunSeries,
  type RunTag,
} from "@/lib/types";
import { KM_PER_MILE, paceSecondsToString, parsePaceInput } from "@/lib/units";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

interface SeriesEditModalProps {
  open: boolean;
  series: RunSeries;
  members: ClubMember[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}

interface EditableGroup {
  label: string;
  paceInput: string;
  paceRangeLabel: string;
  pacerId: string;
  maxCapacity: string;
}

export function SeriesEditModal({
  open,
  series,
  members,
  onClose,
  onSaved,
}: SeriesEditModalProps) {
  const { repo, unit } = useApp();

  const eligiblePacers = members.filter(
    (m) => m.status === "active" && ["owner", "admin", "pacer"].includes(m.role)
  );

  const [title, setTitle] = useState(series.title);
  const [description, setDescription] = useState(series.description);
  const [startTimeLocal, setStartTimeLocal] = useState(series.startTimeLocal);
  const [durationEstMin, setDurationEstMin] = useState(String(series.durationEstMin));
  const [distanceKm, setDistanceKm] = useState(String(series.distanceKm));
  const [paceStr, setPaceStr] = useState(
    paceSecondsToString(
      unit === "mi"
        ? Math.round(series.targetPaceSecPerKm * KM_PER_MILE)
        : series.targetPaceSecPerKm
    )
  );
  const [meetingPointName, setMeetingPointName] = useState(series.meetingPointName);
  const [meetingPointNotes, setMeetingPointNotes] = useState(series.meetingPointNotes);
  const [area, setArea] = useState(series.area);
  const [maxCapacity, setMaxCapacity] = useState(
    series.maxCapacity != null ? String(series.maxCapacity) : ""
  );
  const [tags, setTags] = useState<RunTag[]>(series.tags);
  const [isPaused, setIsPaused] = useState(series.isPaused);
  const [groups, setGroups] = useState<EditableGroup[]>(() =>
    series.defaultPaceGroups.map((pg) => ({
      label: pg.label,
      paceInput: paceSecondsToString(
        unit === "mi" ? Math.round(pg.paceSecPerKm * KM_PER_MILE) : pg.paceSecPerKm
      ),
      paceRangeLabel: pg.paceRangeLabel,
      pacerId: pg.pacerId ?? "",
      maxCapacity: pg.maxCapacity != null ? String(pg.maxCapacity) : "",
    }))
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  function toggleTag(t: RunTag) {
    setTags((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const dist = Number(distanceKm);
    if (!Number.isFinite(dist) || dist <= 0) {
      setError("Distance must be positive.");
      return;
    }
    const dur = Number(durationEstMin);
    if (!Number.isFinite(dur) || dur <= 0) {
      setError("Duration must be positive.");
      return;
    }
    const paceSec = parsePaceInput(paceStr, unit);
    if (paceSec == null) {
      setError(`Enter a valid target pace (m:ss /${unit}).`);
      return;
    }
    const capNum = maxCapacity.trim() === "" ? null : Number(maxCapacity);
    if (capNum !== null && (!Number.isInteger(capNum) || capNum < 1)) {
      setError("Max capacity must be a positive whole number or blank.");
      return;
    }
    if (groups.length === 0) {
      setError("At least one default pace group is required.");
      return;
    }

    const parsedGroups: PaceGroupTemplate[] = [];
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      const gPace = parsePaceInput(g.paceInput, unit);
      if (!g.label.trim() || gPace == null) {
        setError(`Pace group #${i + 1} needs a label and valid pace.`);
        return;
      }
      const gCap = g.maxCapacity.trim() === "" ? null : Number(g.maxCapacity);
      if (gCap !== null && (!Number.isInteger(gCap) || gCap < 1)) {
        setError(`Pace group "${g.label}" capacity must be a positive whole number.`);
        return;
      }
      if (capNum !== null && gCap !== null && gCap > capNum) {
        setError(`Pace group "${g.label}" capacity cannot exceed overall capacity (${capNum}).`);
        return;
      }
      parsedGroups.push({
        label: g.label.trim(),
        paceSecPerKm: gPace,
        paceRangeLabel: g.paceRangeLabel.trim() || `${g.paceInput} /${unit}`,
        pacerId: g.pacerId || null,
        maxCapacity: gCap,
        sortOrder: i,
      });
    }

    setSaving(true);
    try {
      await repo.runs.updateRunSeries(series.id, {
        title: title.trim(),
        description: description.trim(),
        startTimeLocal,
        durationEstMin: Math.round(dur),
        distanceKm: Number(dist.toFixed(2)),
        targetPaceSecPerKm: paceSec,
        meetingPointName: meetingPointName.trim(),
        meetingPointNotes: meetingPointNotes.trim(),
        area: area.trim(),
        maxCapacity: capNum,
        tags,
        isPaused,
        defaultPaceGroups: parsedGroups,
      });
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update series.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Edit recurring run series"
    >
      <div className="modal-panel stack-md" onClick={(e) => e.stopPropagation()}>
        <div className="row-between">
          <h2 style={{ fontSize: 19 }}>Edit Recurring Series</h2>
          <button type="button" className="btn btn--ghost btn--icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="banner banner--info" style={{ fontSize: 13 }}>
          <div>
            <strong>
              {series.recurrenceFreq === "weekly" ? "Weekly" : "Biweekly"} ·{" "}
              {WEEKDAYS[series.dayOfWeek] ?? "Scheduled day"} ({series.timezone})
            </strong>
            <div className="muted" style={{ fontSize: 12 }}>
              Cadence and weekday are locked after creation (anchor {series.anchorDate}). Metadata changes propagate to future non-overridden dates.
            </div>
          </div>
        </div>

        {error && <div className="banner banner--danger">{error}</div>}

        <form className="stack-md" onSubmit={(e) => void handleSubmit(e)}>
          <label className="field">
            <span className="field__label">Series Title</span>
            <input
              className="input"
              required
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>

          <label className="field">
            <span className="field__label">Description</span>
            <textarea
              className="textarea"
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>

          <div className="form-grid-2">
            <label className="field">
              <span className="field__label">Local Start Time (HH:MM)</span>
              <input
                type="time"
                className="input mono"
                required
                value={startTimeLocal}
                onChange={(e) => setStartTimeLocal(e.target.value)}
              />
            </label>
            <label className="field">
              <span className="field__label">Duration (min)</span>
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

          <div className="form-grid-2">
            <label className="field">
              <span className="field__label">Distance (km)</span>
              <input
                type="number"
                step="0.1"
                min={0.5}
                max={200}
                className="input"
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
                value={paceStr}
                onChange={(e) => setPaceStr(e.target.value)}
              />
            </label>
          </div>

          <div className="form-grid-2">
            <label className="field">
              <span className="field__label">Meeting Point</span>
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
            <span className="field__label">Meeting Notes</span>
            <input
              className="input"
              value={meetingPointNotes}
              onChange={(e) => setMeetingPointNotes(e.target.value)}
            />
          </label>

          <div className="form-grid-2">
            <label className="field">
              <span className="field__label">Overall Max Capacity</span>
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
            <label className="field" style={{ justifyContent: "center" }}>
              <span className="field__label">Schedule Status</span>
              <label className="row" style={{ fontSize: 14, marginTop: 4 }}>
                <input
                  type="checkbox"
                  checked={isPaused}
                  onChange={(e) => setIsPaused(e.target.checked)}
                />
                Pause future materialization
              </label>
            </label>
          </div>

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

          <div className="stack-sm">
            <div className="row-between">
              <span className="field__label">Default Pace Groups (for newly materialized runs)</span>
              <button
                type="button"
                className="btn btn--outline btn--sm"
                onClick={() =>
                  setGroups((prev) => [
                    ...prev,
                    {
                      label: `Group ${prev.length + 1}`,
                      paceInput: unit === "mi" ? "9:00" : "5:45",
                      paceRangeLabel: unit === "mi" ? "8:45–9:15 /mi" : "5:30–6:00 /km",
                      pacerId: "",
                      maxCapacity: "",
                    },
                  ])
                }
              >
                <Plus size={14} /> Add Group
              </button>
            </div>
            {groups.map((g, idx) => (
              <div key={idx} className="subtle-panel stack-sm">
                <div className="row-between">
                  <strong style={{ fontSize: 13 }}>Group #{idx + 1}</strong>
                  {groups.length > 1 && (
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => setGroups((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 size={14} /> Remove
                    </button>
                  )}
                </div>
                <div className="form-grid-2">
                  <input
                    className="input"
                    placeholder="Label"
                    value={g.label}
                    onChange={(e) =>
                      setGroups((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item))
                      )
                    }
                  />
                  <input
                    className="input mono"
                    placeholder={`Pace m:ss /${unit}`}
                    value={g.paceInput}
                    onChange={(e) =>
                      setGroups((prev) =>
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
                      setGroups((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, pacerId: e.target.value } : item
                        )
                      )
                    }
                  >
                    <option value="">No assigned pacer</option>
                    {eligiblePacers.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.profile?.displayName ?? m.userId} ({m.role})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    className="input"
                    placeholder="Group cap (blank = unlimited)"
                    value={g.maxCapacity}
                    onChange={(e) =>
                      setGroups((prev) =>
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

          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="btn btn--outline" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? "Saving..." : "Save Series"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
