import type { Run, RunSeries } from "./types";

export interface NewRunMaterialization {
  seriesId: string;
  occurrenceDate: string; // YYYY-MM-DD in series.timezone
  startsAt: string; // ISO-8601 UTC timestamp
  slug: string;
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "run";
}

function parseYmd(ymd: string): { year: number; month: number; day: number } {
  const [y, m, d] = ymd.split("-").map(Number);
  return { year: y, month: m, day: d };
}

function formatYmd(year: number, month: number, day: number): string {
  return `${year.toString().padStart(4, "0")}-${month
    .toString()
    .padStart(2, "0")}-${day.toString().padStart(2, "0")}`;
}

function addDaysYmd(ymd: string, deltaDays: number): string {
  const { year, month, day } = parseYmd(ymd);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return formatYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

function dayOfWeekYmd(ymd: string): number {
  const { year, month, day } = parseYmd(ymd);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function daysBetweenYmd(a: string, b: string): number {
  const pa = parseYmd(a);
  const pb = parseYmd(b);
  const msA = Date.UTC(pa.year, pa.month - 1, pa.day);
  const msB = Date.UTC(pb.year, pb.month - 1, pb.day);
  return Math.round((msB - msA) / 86400000);
}

export function getDateInTimeZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/**
 * Converts a local wall-clock date ("YYYY-MM-DD") and time ("HH:MM") in an IANA
 * timezone into an exact UTC Date, handling DST transitions accurately.
 */
export function zonedWallClockToUtc(
  ymd: string,
  timeLocal: string,
  timeZone: string
): Date {
  const { year, month, day } = parseYmd(ymd);
  const [hour, minute] = timeLocal.split(":").map(Number);

  // Start with UTC guess equal to the wall-clock fields
  const targetUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let guess = new Date(targetUtcMs);

  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  // Two refinement passes converge across any DST boundary
  for (let i = 0; i < 3; i++) {
    const parts = fmt.formatToParts(guess);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
    const observedMs = Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour") === 24 ? 0 : get("hour"),
      get("minute"),
      get("second"),
      0
    );
    const diffMs = targetUtcMs - observedMs;
    if (diffMs === 0) break;
    guess = new Date(guess.getTime() + diffMs);
  }

  return guess;
}

export function buildSeriesOccurrenceSlug(
  clubSlug: string,
  title: string,
  seriesId: string,
  occurrenceDate: string
): string {
  return `${slugify(clubSlug)}-${slugify(title)}-${seriesId.slice(0, 6)}-${occurrenceDate}`;
}

export function materializeSeriesOccurrences(
  series: RunSeries,
  existingRuns: Pick<Run, "seriesId" | "seriesOccurrenceDate">[],
  opts: { clubSlug: string; fromDate?: Date; horizonWeeks?: number }
): NewRunMaterialization[] {
  if (series.isPaused) return [];

  const fromDate = opts.fromDate ?? new Date();
  const horizonWeeks = Math.max(1, Math.min(26, opts.horizonWeeks ?? 6));
  const tz = series.timezone || "Asia/Singapore";

  const existingSet = new Set(
    existingRuns
      .filter((r) => r.seriesId === series.id && r.seriesOccurrenceDate)
      .map((r) => r.seriesOccurrenceDate as string)
  );

  const startYmd = getDateInTimeZone(fromDate, tz);
  const totalDays = horizonWeeks * 7;

  // Align anchor week Sunday for biweekly parity
  const anchorDow = dayOfWeekYmd(series.anchorDate);
  const anchorWeekStart = addDaysYmd(series.anchorDate, -anchorDow);

  const results: NewRunMaterialization[] = [];

  for (let offset = 0; offset < totalDays; offset++) {
    const candYmd = addDaysYmd(startYmd, offset);
    if (candYmd < series.anchorDate) continue;
    if (dayOfWeekYmd(candYmd) !== series.dayOfWeek) continue;

    if (series.recurrenceFreq === "biweekly") {
      const candDow = dayOfWeekYmd(candYmd);
      const candWeekStart = addDaysYmd(candYmd, -candDow);
      const weekDelta = Math.round(daysBetweenYmd(anchorWeekStart, candWeekStart) / 7);
      if (Math.abs(weekDelta) % 2 !== 0) continue;
    }

    if (existingSet.has(candYmd)) continue;

    const utcStart = zonedWallClockToUtc(candYmd, series.startTimeLocal, tz);
    if (utcStart.getTime() <= fromDate.getTime()) continue;

    results.push({
      seriesId: series.id,
      occurrenceDate: candYmd,
      startsAt: utcStart.toISOString(),
      slug: buildSeriesOccurrenceSlug(opts.clubSlug, series.title, series.id, candYmd),
    });
  }

  return results;
}
