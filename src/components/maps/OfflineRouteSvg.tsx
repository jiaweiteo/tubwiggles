"use client";

import type { LatLngTuple } from "@/lib/types";

interface OfflineRouteSvgProps {
  polyline: LatLngTuple[] | null;
  meetingPointName?: string;
  area?: string;
  masked?: boolean;
}

export function OfflineRouteSvg({
  polyline,
  meetingPointName,
  area,
  masked = false,
}: OfflineRouteSvgProps) {
  if (masked) {
    return (
      <div className="svg-route-box stack-xs" aria-label="Approximate meetup area preview">
        <div className="row-between">
          <strong style={{ fontSize: 14 }}>Approximate Area: {area || "Singapore"}</strong>
          <span className="badge badge--warning">Exact route hidden until approved</span>
        </div>
        <p className="muted" style={{ fontSize: 13 }}>
          Request to join this casual run to unlock the exact meetup pin, notes, and GPX route.
        </p>
      </div>
    );
  }

  if (!polyline || polyline.length < 2) {
    return (
      <div className="svg-route-box stack-xs">
        <div className="row-between">
          <strong style={{ fontSize: 14 }}>{meetingPointName || area || "Meetup Spot"}</strong>
          <span className="badge badge--neutral">No GPX attached</span>
        </div>
        <p className="muted" style={{ fontSize: 13 }}>
          Use the interactive map or directions buttons to navigate to the meetup pin.
        </p>
      </div>
    );
  }

  const lats = polyline.map((p) => p[0]);
  const lngs = polyline.map((p) => p[1]);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const spanLat = Math.max(maxLat - minLat, 0.0005);
  const spanLng = Math.max(maxLng - minLng, 0.0005);

  const w = 360;
  const h = 156;
  const pad = 18;

  const coords = polyline.map(([lat, lng]) => {
    const x = pad + ((lng - minLng) / spanLng) * (w - pad * 2);
    const y = h - pad - ((lat - minLat) / spanLat) * (h - pad * 2);
    return [Number(x.toFixed(1)), Number(y.toFixed(1))] as const;
  });

  const pointsAttr = coords.map(([x, y]) => `${x},${y}`).join(" ");
  const [startX, startY] = coords[0];
  const [endX, endY] = coords[coords.length - 1];

  return (
    <div className="svg-route-box stack-xs">
      <div className="row-between">
        <strong style={{ fontSize: 14 }}>Route Preview (Tile-Free SVG)</strong>
        <span className="badge badge--neutral mono">{polyline.length} pts</span>
      </div>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        width="100%"
        height="156"
        role="img"
        aria-label={`Route preview for ${meetingPointName || area || "run"}`}
      >
        <rect x="0" y="0" width={w} height={h} rx="8" fill="var(--bg-surface)" />
        <polyline
          fill="none"
          stroke="var(--accent-primary)"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={pointsAttr}
        />
        <circle cx={startX} cy={startY} r="6" fill="var(--accent-secondary)" stroke="#FFFFFF" strokeWidth="2" />
        <circle cx={endX} cy={endY} r="4.5" fill="var(--accent-primary)" stroke="#FFFFFF" strokeWidth="1.5" />
      </svg>
      <div className="row-between muted" style={{ fontSize: 12 }}>
        <span>Green dot: Start / Meetup ({meetingPointName || area})</span>
        <span>Works offline</span>
      </div>
    </div>
  );
}
