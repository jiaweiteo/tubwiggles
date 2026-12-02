"use client";

import { Plus, Trash2, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useApp } from "@/components/providers/AppProviders";
import { SINGAPORE_AREAS } from "@/lib/singaporePresets";
import {
  RUN_TAGS,
  type PaceGroupTemplate,
  type RunDetail,
  type RunTag,
} from "@/lib/types";
import { KM_PER_MILE, paceSecondsToString, parsePaceInput } from "@/lib/units";

interface RunEditModalProps {
  open: boolean;
  detail: RunDetail;
  onClose: () => void;
  onUpdated: () => Promise<void>;
}

function toDatetimeLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

interface EditablePaceGroup {
  id?: string;
  label: string;
  paceInput: string;
  paceRangeLabel: string;
  pacerId: string | null;
  maxCapacity: string;
}

export function RunEditModal({ open, detail, onClose, onUpdated }: RunEditModalProps) {
  const { repo, unit } = useApp();
  const { run, paceGroups } = detail;

  const initialPaceStr = paceSecondsToString(
    unit === "mi" ? Math.round(run.targetPaceSecPerKm * KM_PER_MILE) : run.targetPaceSecPerKm
  );

  const [title, setTitle] = useState(run.title);
  const [description, setDescription] = useState(run.description);
  const [startsAtLocal, setStartsAtLocal] = useState(toDatetimeLocal(run.startsAt));
  const [durationEstMin, setDurationEstMin] = useState(String(run.durationEstMin));
  const [distanceKm, setDistanceKm] = useState(String(run.distanceKm));
  const [paceStr, setPaceStr] = useState(initialPaceStr);
  const [meetingPointName, setMeetingPointName] = useState(run.meetingPointName);
  const [meetingPointNotes, setMeetingPointNotes] = useState(run.meetingPointNotes);
  const [area, setArea] = useState(run.area);
  const [maxCapacity, setMaxCapacity] = useState(
    run.maxCapacity != null ? String(run.maxCapacity) : ""
  );
  const [tags, setTags] = useState<RunTag[]>(run.tags);
  const [groups, setGroups] = useState<EditablePaceGroup[]>(() =>
    paceGroups.map((pg) => ({
      id: pg.id,
      label: pg.label,
      paceInput: paceSecondsToString(
        unit === "mi" ? Math.round(pg.paceSecPerKm * KM_PER_MILE) : pg.paceSecPerKm
      ),
      paceRangeLabel: pg.paceRangeLabel,
      pacerId: pg.pacerId,
      maxCapacity: pg.maxCapacity != null ? String(pg.maxCapacity) : "",
    }))
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  function toggleTag(tag: RunTag) {
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const parsedDate = new Date(startsAtLocal);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.getTime() <= Date.now()) {
      setError("Start time must be in the future.");
      return;
    }
    const distNum = Number(distanceKm);
    if (!Number.isFinite(distNum) || distNum <= 0) {
      setError("Distance must be greater than 0 km.");
      return;
    }
    const durNum = Number(durationEstMin);
    if (!Number.isFinite(durNum) || durNum <= 0) {
      setError("Estimated duration must be greater than 0 minutes.");
      return;
    }
    const paceSec = parsePaceInput(paceStr, unit);
    if (paceSec == null) {
      setError(`Enter a valid target pace (m:ss /${unit}).`);
      return;
    }

    const capNum = maxCapacity.trim() === "" ? null : Number(maxCapacity);
    if (capNum !== null && (!Number.isInteger(capNum) || capNum < 1)) {
      setError("Max capacity must be a positive whole number or left blank.");
      return;
    }

    let nextPaceGroups: PaceGroupTemplate[] | undefined;
    if (run.runType === "club") {
      if (groups.length === 0) {
        setError("Club runs require at least one pace group.");
        return;
      }
      nextPaceGroups = [];
      for (let i = 0; i < groups.length; i++) {
        const g = groups[i];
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
          setError(`Pace group "${g.label}" capacity cannot exceed overall run capacity (${capNum}).`);
          return;
        }
        nextPaceGroups.push({
          id: g.id,
          label: g.label.trim(),
          paceSecPerKm: gPace,
          paceRangeLabel: g.paceRangeLabel.trim() || `${g.paceInput} /${unit}`,
          pacerId: g.pacerId,
          maxCapacity: gCap,
          sortOrder: i,
        });
      }
    }

    setSaving(true);
    try {
      await repo.runs.updateRunOccurrence(run.id, {
        title: title.trim(),
        description: description.trim(),
        startsAt: parsedDate.toISOString(),
        durationEstMin: Math.round(durNum),
        distanceKm: Number(distNum.toFixed(2)),
        targetPaceSecPerKm: paceSec,
        meetingPointName: meetingPointName.trim(),
        meetingPointNotes: meetingPointNotes.trim(),
        area: area.trim(),
        maxCapacity: capNum,
        tags,
        paceGroups: nextPaceGroups,
      });
      await onUpdated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update run.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Edit run">
      <div className="modal-panel stack-md" onClick={(e) => e.stopPropagation()}>
        <div className="row-between">
          <h2 style={{ fontSize: 19 }}>Edit Run Occurrence</h2>
          <button type="button" className="btn btn--ghost btn--icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {run.seriesId && (
          <div className="banner banner--info" style={{ fontSize: 13 }}>
            Editing this occurrence marks it as a single-date override and preserves it during future schedule updates.
          </div>
        )}

        {error && <div className="banner banner--danger">{error}</div>}

        <form className="stack-md" onSubmit={(e) => void handleSubmit(e)}>
          <label className="field">
            <span className="field__label">Title</span>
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
              <span className="field__label">Duration (min)</span>
              <input
                type="number"
                className="input"
                min={10}
                max={600}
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
                placeholder={unit === "mi" ? "8:50" : "5:30"}
              />
            </label>
          </div>

          <div className="form-grid-2">
            <label className="field">
              <span className="field__label">Meeting Point Name</span>
              <input
                className="input"
                required
                maxLength={140}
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
            <span className="field__label">Meeting Point Notes</span>
            <input
              className="input"
              maxLength={400}
              value={meetingPointNotes}
              onChange={(e) => setMeetingPointNotes(e.target.value)}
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

          <div className="field">
            <span className="field__label">Logistics Tags</span>
            <div className="row-wrap">
              {RUN_TAGS.map((t) => {
                const active = tags.includes(t.value);
                return (
                  <button
                    key={t.value}
                    type="button"
                    className={`demo-pill ${active ? "demo-pill--active" : ""}`}
                    onClick={() => toggleTag(t.value)}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          {run.runType === "club" && (
            <div className="stack-sm">
              <div className="row-between">
                <span className="field__label">Pace Groups</span>
                <button
                  type="button"
                  className="btn btn--outline btn--sm"
                  onClick={() =>
                    setGroups((prev) => [
                      ...prev,
                      {
                        label: `Group ${prev.length + 1}`,
                        paceInput: unit === "mi" ? "9:15" : "5:45",
                        paceRangeLabel: unit === "mi" ? "9:00–9:30 /mi" : "5:30–6:00 /km",
                        pacerId: null,
                        maxCapacity: "",
                      },
                    ])
                  }
                >
                  <Plus size={14} /> Add Group
                </button>
              </div>
              {groups.map((g, idx) => (
                <div key={g.id ?? `new-${idx}`} className="subtle-panel stack-sm">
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
                      placeholder="Label (e.g. Steady 5:30)"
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
                          prev.map((item, i) => (i === idx ? { ...item, paceInput: e.target.value } : item))
                        )
                      }
                    />
                  </div>
                  <div className="form-grid-2">
                    <input
                      className="input"
                      placeholder="Range label (e.g. 5:20–5:40 /km)"
                      value={g.paceRangeLabel}
                      onChange={(e) =>
                        setGroups((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, paceRangeLabel: e.target.value } : item
                          )
                        )
                      }
                    />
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
          )}

          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="btn btn--outline" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
