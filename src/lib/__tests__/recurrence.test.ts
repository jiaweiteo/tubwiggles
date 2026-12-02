import { describe, expect, it } from "vitest";
import { materializeSeriesOccurrences } from "../recurrence";
import type { Run, RunSeries } from "../types";

function makeSeries(overrides: Partial<RunSeries> = {}): RunSeries {
  return {
    id: "33333333-3333-4333-8333-333333333301",
    clubId: "22222222-2222-4222-8222-222222222201",
    createdBy: "11111111-1111-4111-8111-111111111101",
    title: "Wednesday Waterfront Social 8K",
    description: "",
    recurrenceFreq: "weekly",
    dayOfWeek: 3, // Wednesday
    startTimeLocal: "19:00",
    timezone: "Asia/Singapore",
    anchorDate: "2026-03-04",
    durationEstMin: 60,
    distanceKm: 8,
    targetPaceSecPerKm: 345,
    meetingPointName: "Helix Bridge",
    meetingPointNotes: "",
    area: "Marina Bay",
    lat: 1.2876,
    lng: 103.8607,
    routePolyline: null,
    elevationGainM: 20,
    maxCapacity: 60,
    tags: [],
    defaultPaceGroups: [],
    isPaused: false,
    materializedThrough: null,
    createdAt: "2026-03-01T00:00:00.000Z",
    updatedAt: "2026-03-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("recurrence materialization", () => {
  it("materializes 6 weekly occurrences in Asia/Singapore with 6-char series.id disambiguated slugs", () => {
    const series = makeSeries();
    // Monday 2026-03-02 09:00 SGT = 01:00 UTC
    const fromDate = new Date("2026-03-02T01:00:00.000Z");
    const items = materializeSeriesOccurrences(series, [], {
      clubSlug: "marina-bay-striders",
      fromDate,
      horizonWeeks: 6,
    });

    expect(items).toHaveLength(6);
    expect(items[0].occurrenceDate).toBe("2026-03-04");
    // 19:00 SGT (UTC+8) = 11:00 UTC
    expect(items[0].startsAt).toBe("2026-03-04T11:00:00.000Z");
    expect(items[0].slug).toContain(`-${series.id.slice(0, 6)}-2026-03-04`);
  });

  it("materializes 3 biweekly occurrences and skips dates < anchorDate and same-day past times", () => {
    const series = makeSeries({
      recurrenceFreq: "biweekly",
      anchorDate: "2026-03-04",
      dayOfWeek: 3,
      startTimeLocal: "19:00",
    });
    // On anchor Wednesday at 20:00 SGT (12:00 UTC) -> today's 19:00 SGT has already passed!
    const fromDate = new Date("2026-03-04T12:00:00.000Z");
    const items = materializeSeriesOccurrences(series, [], {
      clubSlug: "marina-bay-striders",
      fromDate,
      horizonWeeks: 6,
    });

    expect(items.map((i) => i.occurrenceDate)).toEqual(["2026-03-18", "2026-04-01"]);

    // Starting before anchor date skips dates earlier than anchorDate
    const earlyItems = materializeSeriesOccurrences(
      makeSeries({ recurrenceFreq: "biweekly", anchorDate: "2026-03-11" }),
      [],
      {
        clubSlug: "marina-bay-striders",
        fromDate: new Date("2026-03-02T01:00:00.000Z"),
        horizonWeeks: 6,
      }
    );
    expect(earlyItems.map((i) => i.occurrenceDate)).toEqual([
      "2026-03-11",
      "2026-03-25",
      "2026-04-08",
    ]);
  });

  it("handles America/Los_Angeles spring-forward DST accurately", () => {
    // 2026 US DST starts Sunday 2026-03-08 (PST -08:00 -> PDT -07:00)
    const series = makeSeries({
      dayOfWeek: 0, // Sunday
      startTimeLocal: "08:00",
      timezone: "America/Los_Angeles",
      anchorDate: "2026-03-01",
    });
    const items = materializeSeriesOccurrences(series, [], {
      clubSlug: "la-club",
      fromDate: new Date("2026-03-01T00:00:00.000Z"),
      horizonWeeks: 3,
    });

    expect(items).toHaveLength(3);
    // 2026-03-01 08:00 PST (UTC-8) -> 16:00 UTC
    expect(items[0].startsAt).toBe("2026-03-01T16:00:00.000Z");
    // 2026-03-08 08:00 PDT (UTC-7) -> 15:00 UTC
    expect(items[1].startsAt).toBe("2026-03-08T15:00:00.000Z");
    expect(items[2].startsAt).toBe("2026-03-15T15:00:00.000Z");
  });

  it("preserves existing overridden/cancelled dates and skips paused series", () => {
    const series = makeSeries();
    const existing: Pick<Run, "seriesId" | "seriesOccurrenceDate">[] = [
      { seriesId: series.id, seriesOccurrenceDate: "2026-03-04" },
      { seriesId: series.id, seriesOccurrenceDate: "2026-03-11" },
    ];
    const items = materializeSeriesOccurrences(series, existing, {
      clubSlug: "marina-bay-striders",
      fromDate: new Date("2026-03-02T01:00:00.000Z"),
      horizonWeeks: 6,
    });
    expect(items).toHaveLength(4);
    expect(items.some((i) => i.occurrenceDate === "2026-03-04")).toBe(false);

    const pausedItems = materializeSeriesOccurrences(
      makeSeries({ isPaused: true }),
      [],
      {
        clubSlug: "marina-bay-striders",
        fromDate: new Date("2026-03-02T01:00:00.000Z"),
        horizonWeeks: 6,
      }
    );
    expect(pausedItems).toHaveLength(0);
  });
});
