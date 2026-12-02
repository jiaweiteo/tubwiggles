import { XMLParser, XMLValidator } from "fast-xml-parser";
import type { LatLngTuple, ParsedGpxRoute } from "./types";

const MAX_GPX_BYTES = 5 * 1024 * 1024;
const MAX_VERTICES = 400;
const MAX_POLYLINE_BYTES = 32768;
const ELEVATION_HYSTERESIS_M = 3;

interface RawPoint {
  lat: number;
  lng: number;
  ele: number | null;
}

function toArray<T>(val: T | T[] | undefined | null): T[] {
  if (val == null) return [];
  return Array.isArray(val) ? val : [val];
}

function stripHtmlTags(input: string): string {
  return input.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
}

function haversineKm(a: RawPoint, b: RawPoint): number {
  const R = 6371.0088;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function perpendicularDistance(
  p: LatLngTuple,
  a: LatLngTuple,
  b: LatLngTuple
): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  if (dx === 0 && dy === 0) {
    return Math.hypot(p[0] - a[0], p[1] - a[1]);
  }
  const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy);
  const clamped = Math.max(0, Math.min(1, t));
  const projX = a[0] + clamped * dx;
  const projY = a[1] + clamped * dy;
  return Math.hypot(p[0] - projX, p[1] - projY);
}

function douglasPeucker(points: LatLngTuple[], epsilon: number): LatLngTuple[] {
  if (points.length <= 2) return points;
  let maxDist = -1;
  let index = 0;
  const start = points[0];
  const end = points[points.length - 1];

  for (let i = 1; i < points.length - 1; i++) {
    const dist = perpendicularDistance(points[i], start, end);
    if (dist > maxDist) {
      maxDist = dist;
      index = i;
    }
  }

  if (maxDist > epsilon) {
    const left = douglasPeucker(points.slice(0, index + 1), epsilon);
    const right = douglasPeucker(points.slice(index), epsilon);
    return left.slice(0, -1).concat(right);
  }
  return [start, end];
}

function simplifyPolyline(rawPoints: RawPoint[]): LatLngTuple[] {
  const coords: LatLngTuple[] = rawPoints.map((p) => [
    Number(p.lat.toFixed(6)),
    Number(p.lng.toFixed(6)),
  ]);
  const encoder = new TextEncoder();
  const fits = (arr: LatLngTuple[]) =>
    arr.length <= MAX_VERTICES &&
    encoder.encode(JSON.stringify(arr)).byteLength <= MAX_POLYLINE_BYTES;

  if (fits(coords)) return coords;

  let epsilon = 0.00008;
  let simplified = coords;
  for (let iter = 0; iter < 24; iter++) {
    simplified = douglasPeucker(coords, epsilon);
    if (fits(simplified)) {
      return simplified;
    }
    epsilon *= 2;
  }

  // Guaranteed fallback downsample if path is dense or degenerate
  const step = Math.ceil(simplified.length / (MAX_VERTICES - 1));
  const sampled: LatLngTuple[] = [];
  for (let i = 0; i < simplified.length; i += step) {
    sampled.push(simplified[i]);
  }
  const last = simplified[simplified.length - 1];
  if (sampled[sampled.length - 1] !== last) {
    sampled.push(last);
  }
  return sampled.slice(0, MAX_VERTICES);
}

function extractPoint(node: Record<string, unknown>): RawPoint | null {
  const lat = Number(node["@_lat"]);
  const lng = Number(node["@_lon"]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  const rawEle = node.ele;
  const eleNum = rawEle !== undefined && rawEle !== null && rawEle !== "" ? Number(rawEle) : null;
  return {
    lat,
    lng,
    ele: eleNum !== null && Number.isFinite(eleNum) ? eleNum : null,
  };
}

function extractText(val: unknown): string | null {
  if (typeof val === "string") return stripHtmlTags(val) || null;
  if (typeof val === "number") return String(val);
  if (val && typeof val === "object" && "#text" in val) {
    return extractText((val as Record<string, unknown>)["#text"]);
  }
  return null;
}

export function parseGpx(
  xmlText: string,
  byteLength?: number
): { ok: true; route: ParsedGpxRoute } | { ok: false; error: string } {
  const actualBytes = byteLength ?? new TextEncoder().encode(xmlText).byteLength;
  if (actualBytes > MAX_GPX_BYTES) {
    return { ok: false, error: "GPX file exceeds the 5 MB limit." };
  }
  if (!xmlText || !xmlText.trim()) {
    return { ok: false, error: "GPX file is empty." };
  }

  const valid = XMLValidator.validate(xmlText);
  if (valid !== true) {
    return { ok: false, error: "Malformed GPX XML document." };
  }

  let parsed: Record<string, unknown>;
  try {
    const parser = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: "@_",
      removeNSPrefix: true,
      parseTagValue: false,
      trimValues: true,
    });
    parsed = parser.parse(xmlText) as Record<string, unknown>;
  } catch {
    return { ok: false, error: "Unable to parse GPX XML." };
  }

  const gpx = parsed.gpx as Record<string, unknown> | undefined;
  if (!gpx || typeof gpx !== "object") {
    return { ok: false, error: "Missing root <gpx> element." };
  }

  let name: string | null = null;
  const metadata = gpx.metadata as Record<string, unknown> | undefined;
  if (metadata?.name) {
    name = extractText(metadata.name);
  }

  const segments: RawPoint[][] = [];
  const tracks = toArray(gpx.trk as Record<string, unknown> | Record<string, unknown>[] | undefined);
  for (const trk of tracks) {
    if (!name && trk?.name) {
      name = extractText(trk.name);
    }
    const trksegs = toArray(
      trk?.trkseg as Record<string, unknown> | Record<string, unknown>[] | undefined
    );
    for (const seg of trksegs) {
      const pts = toArray(
        seg?.trkpt as Record<string, unknown> | Record<string, unknown>[] | undefined
      )
        .map((n) => (n && typeof n === "object" ? extractPoint(n) : null))
        .filter((p): p is RawPoint => p !== null);
      if (pts.length > 0) segments.push(pts);
    }
  }

  // Fallback to <rte><rtept> if no track points exist
  if (segments.length === 0) {
    const routes = toArray(gpx.rte as Record<string, unknown> | Record<string, unknown>[] | undefined);
    for (const rte of routes) {
      if (!name && rte?.name) {
        name = extractText(rte.name);
      }
      const pts = toArray(
        rte?.rtept as Record<string, unknown> | Record<string, unknown>[] | undefined
      )
        .map((n) => (n && typeof n === "object" ? extractPoint(n) : null))
        .filter((p): p is RawPoint => p !== null);
      if (pts.length > 0) segments.push(pts);
    }
  }

  const flatPoints = segments.flat();
  if (flatPoints.length < 2) {
    return { ok: false, error: "GPX route must contain at least 2 valid track or route points." };
  }

  let totalDistanceKm = 0;
  let elevationGainM = 0;

  for (const seg of segments) {
    let refEle: number | null = seg[0]?.ele ?? null;
    for (let i = 1; i < seg.length; i++) {
      totalDistanceKm += haversineKm(seg[i - 1], seg[i]);
      const ele = seg[i].ele;
      if (ele !== null) {
        if (refEle === null) {
          refEle = ele;
        } else {
          const delta = ele - refEle;
          if (delta >= ELEVATION_HYSTERESIS_M) {
            elevationGainM += delta;
            refEle = ele;
          } else if (delta <= -ELEVATION_HYSTERESIS_M) {
            refEle = ele;
          }
        }
      }
    }
  }

  const polyline = simplifyPolyline(flatPoints);

  return {
    ok: true,
    route: {
      name,
      distanceKm: Number(totalDistanceKm.toFixed(2)),
      elevationGainM: Math.round(elevationGainM),
      polyline,
      pointCount: flatPoints.length,
    },
  };
}
