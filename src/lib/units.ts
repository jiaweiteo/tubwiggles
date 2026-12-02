import type { UnitPreference } from "./types";

export const KM_PER_MILE = 1.609344;
export const FEET_PER_METER = 3.28084;

export function paceSecondsToString(sec: number): string {
  const rounded = Math.max(0, Math.round(sec));
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function formatDistance(km: number, unit: UnitPreference = "km"): string {
  if (unit === "mi") {
    const miles = km / KM_PER_MILE;
    return `${miles.toFixed(1)} mi`;
  }
  return `${km.toFixed(1)} km`;
}

export function formatPace(secPerKm: number, unit: UnitPreference = "km"): string {
  if (unit === "mi") {
    const secPerMile = Math.round(secPerKm * KM_PER_MILE);
    return `${paceSecondsToString(secPerMile)} /mi`;
  }
  return `${paceSecondsToString(secPerKm)} /km`;
}

export function formatElevation(meters: number, unit: UnitPreference = "km"): string {
  const safe = Math.max(0, meters);
  if (unit === "mi") {
    return `+${Math.round(safe * FEET_PER_METER)} ft`;
  }
  return `+${Math.round(safe)} m`;
}

/**
 * Parses a "m:ss" pace string in the active unit into seconds per km.
 * Returns null if syntax, seconds range (0..59), or converted sec/km bounds (150..1200) fail.
 */
export function parsePaceInput(raw: string, unit: UnitPreference = "km"): number | null {
  const trimmed = raw.trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!match) {
    return null;
  }
  const mins = Number(match[1]);
  const secs = Number(match[2]);
  if (!Number.isInteger(mins) || !Number.isInteger(secs) || secs < 0 || secs >= 60) {
    return null;
  }
  const totalSec = mins * 60 + secs;
  const secPerKm = unit === "mi" ? Math.round(totalSec / KM_PER_MILE) : totalSec;
  if (secPerKm < 150 || secPerKm > 1200) {
    return null;
  }
  return secPerKm;
}
