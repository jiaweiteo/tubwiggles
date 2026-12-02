"use client";

import L from "leaflet";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import type { Run, UnitPreference } from "@/lib/types";
import { formatDistance, formatPace } from "@/lib/units";
import { CARTO_ATTRIBUTION, CARTO_DARK_URL, CARTO_LIGHT_URL } from "./DynamicMaps";

export interface ExploreMapProps {
  runs: Run[];
  unit: UnitPreference;
  theme: "light" | "dark";
  onSelectRun?: (slug: string) => void;
}

export default function ExploreMap({ runs, unit, theme, onSelectRun }: ExploreMapProps) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [1.3048, 103.855],
      zoom: 12,
      scrollWheelZoom: true,
    });
    const tile = L.tileLayer(theme === "dark" ? CARTO_DARK_URL : CARTO_LIGHT_URL, {
      attribution: CARTO_ATTRIBUTION,
      maxZoom: 19,
    }).addTo(map);
    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    tileRef.current = tile;
    layerRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      layerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!tileRef.current) return;
    tileRef.current.setUrl(theme === "dark" ? CARTO_DARK_URL : CARTO_LIGHT_URL);
  }, [theme]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group) return;
    group.clearLayers();

    const bounds: L.LatLngExpression[] = [];
    for (const run of runs) {
      const pinClass = run.runType === "club" ? "tw-map-pin--club" : "tw-map-pin--casual";
      const icon = L.divIcon({
        className: "",
        html: `<div class="tw-map-pin ${pinClass}">${run.runType === "club" ? "C" : "R"}</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });

      const popupEl = document.createElement("div");
      popupEl.style.minWidth = "190px";
      const titleEl = document.createElement("strong");
      titleEl.textContent = run.title;
      popupEl.appendChild(titleEl);

      const metaEl = document.createElement("div");
      metaEl.style.fontSize = "12px";
      metaEl.style.marginTop = "4px";
      metaEl.textContent = `${formatDistance(run.distanceKm, unit)} · ${formatPace(
        run.targetPaceSecPerKm,
        unit
      )} · ${run.area}`;
      popupEl.appendChild(metaEl);

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn--primary btn--sm";
      btn.style.marginTop = "8px";
      btn.textContent = "View Run";
      btn.addEventListener("click", () => {
        if (onSelectRun) onSelectRun(run.slug);
        else router.push(`/runs/${run.slug}`);
      });
      popupEl.appendChild(btn);

      L.marker([run.lat, run.lng], { icon }).bindPopup(popupEl).addTo(group);
      bounds.push([run.lat, run.lng]);
    }

    if (bounds.length > 0) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [36, 36], maxZoom: 14 });
    }
  }, [runs, unit, onSelectRun, router]);

  return <div ref={containerRef} className="map-frame map-frame--tall" aria-label="Singapore runs map" />;
}
