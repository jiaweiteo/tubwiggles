"use client";

import "leaflet/dist/leaflet.css";
import dynamic from "next/dynamic";

export const CARTO_LIGHT_URL =
  "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png";
export const CARTO_DARK_URL =
  "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png";
export const CARTO_ATTRIBUTION = "© OpenStreetMap contributors © CARTO";

export const ExploreMapDynamic = dynamic(() => import("./ExploreMap"), {
  ssr: false,
  loading: () => (
    <div className="map-frame map-frame--tall row" style={{ justifyContent: "center" }}>
      <span className="muted">Loading Singapore map…</span>
    </div>
  ),
});

export const RoutePreviewMapDynamic = dynamic(() => import("./RoutePreviewMap"), {
  ssr: false,
  loading: () => (
    <div className="map-frame row" style={{ justifyContent: "center" }}>
      <span className="muted">Loading route map…</span>
    </div>
  ),
});

export const LocationPickerMapDynamic = dynamic(() => import("./LocationPickerMap"), {
  ssr: false,
  loading: () => (
    <div className="map-frame row" style={{ height: 260, justifyContent: "center" }}>
      <span className="muted">Loading map pin picker…</span>
    </div>
  ),
});
