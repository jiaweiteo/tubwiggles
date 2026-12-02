import { describe, expect, it } from "vitest";
import { parseGpx } from "../gpx";

describe("gpx parser & simplifier", () => {
  it("parses multi-segment namespaced GPX with CDATA, reversed attributes, elevation hysteresis, and HTML-stripped name", () => {
    // 1000 points along a ~2.2 km line (0.02 deg latitude ~ 2.224 km) with < 3m elevation jitter and real +20m climb
    const pts: string[] = [];
    for (let i = 0; i <= 500; i++) {
      const lat = 1.28 + (i / 500) * 0.02;
      const lng = 103.86 + Math.sin(i / 20) * 0.0005;
      // Add +/- 1m noise that must be ignored by 3m hysteresis, plus a real +20m climb at midpoint
      const jitter = i % 2 === 0 ? 1.0 : 0.0;
      const climb = i > 250 ? 20 : 0;
      const ele = 10 + climb + jitter;
      pts.push(`<gpx:trkpt lon="${lng.toFixed(6)}" lat="${lat.toFixed(6)}"><gpx:ele>${ele}</gpx:ele></gpx:trkpt>`);
    }
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<gpx:gpx xmlns:gpx="http://www.topografix.com/GPX/1/1" version="1.1">
  <gpx:metadata>
    <gpx:name><![CDATA[<script>alert(1)</script>Marina Bay <b>Loop</b>]]></gpx:name>
  </gpx:metadata>
  <gpx:trk>
    <gpx:trkseg>${pts.slice(0, 250).join("")}</gpx:trkseg>
    <gpx:trkseg>${pts.slice(250).join("")}</gpx:trkseg>
  </gpx:trk>
</gpx:gpx>`;

    const result = parseGpx(xml);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // 0.02 deg latitude + gentle sine wobble ~ 2.4-2.8 km; verify realistic non-zero distance & hysteresis
    expect(result.route.distanceKm).toBeGreaterThan(2.15);
    expect(result.route.distanceKm).toBeLessThan(3.0);
    // Only the real +20m climb passes 3m hysteresis (not 500x 1m jitter)
    expect(result.route.elevationGainM).toBeGreaterThanOrEqual(19);
    expect(result.route.elevationGainM).toBeLessThanOrEqual(22);
    expect(result.route.polyline.length).toBeLessThanOrEqual(400);
    expect(
      new TextEncoder().encode(JSON.stringify(result.route.polyline)).byteLength
    ).toBeLessThanOrEqual(32768);
    expect(result.route.name).toBe("alert(1)Marina Bay Loop");
    expect(result.route.name).not.toContain("<script>");
  });

  it("supports <rtept> fallback when no <trkseg> exists", () => {
    const xml = `<?xml version="1.0"?>
<gpx version="1.1">
  <rte>
    <name>ECP Route</name>
    <rtept lat="1.3005" lon="103.9086"><ele>5</ele></rtept>
    <rtept lat="1.3095" lon="103.9086"><ele>15</ele></rtept>
  </rte>
</gpx>`;

    const res = parseGpx(xml);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.route.polyline).toHaveLength(2);
    // 0.009 deg latitude ~ 1.00075 km
    expect(res.route.distanceKm).toBeCloseTo(1.0, 1);
    expect(res.route.elevationGainM).toBe(10);
    expect(res.route.name).toBe("ECP Route");
  });

  it("rejects malformed XML, empty tracks, and > 5 MB payloads", () => {
    expect(parseGpx("<gpx><trk><unclosed>").ok).toBe(false);
    expect(parseGpx("<gpx><trk><trkseg></trkseg></trk></gpx>").ok).toBe(false);
    expect(parseGpx("<gpx></gpx>", 5 * 1024 * 1024 + 1).ok).toBe(false);
  });
});
