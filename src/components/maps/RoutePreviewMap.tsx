"use client";

import L from "leaflet";
import { useEffect, useRef } from "react";
import type { LatLngTuple, RunType } from "@/lib/types";
import { CARTO_ATTRIBUTION, CARTO_DARK_URL, CARTO_LIGHT_URL } from "./DynamicMaps";

export interface RoutePreviewMapProps {
  lat: number;
  lng: number;
  polyline: LatLngTuple[] | null;
  runType: RunType;
  meetingPointName: string;
  masked?: boolean;
  theme: "light" | "dark";
}

export default function RoutePreviewMap({
  lat,
  lng,
  polyline,
  runType,
  meetingPointName,
  masked = false,
  theme,
}: RoutePreviewMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [lat, lng],
      zoom: masked ? 13 : 15,
      preferCanvas: true,
    });
    const tile = L.tileLayer(theme === "dark" ? CARTO_DARK_URL : CARTO_LIGHT_URL, {
      attribution: CARTO_ATTRIBUTION,
      maxZoom: 19,
    }).addTo(map);

    if (masked) {
      L.circle([lat, lng], {
        radius: 650,
        color: "#C63B19",
        fillColor: "#C63B19",
        fillOpacity: 0.14,
        weight: 2,
      }).addTo(map);
    } else {
      const pinClass = runType === "club" ? "tw-map-pin--club" : "tw-map-pin--casual";
      const icon = L.divIcon({
        className: "",
        html: `<div class="tw-map-pin ${pinClass}">S</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });
      const marker = L.marker([lat, lng], { icon }).addTo(map);
      const pop = document.createElement("div");
      pop.textContent = meetingPointName;
      marker.bindPopup(pop);

      if (polyline && polyline.length >= 2) {
        const line = L.polyline(polyline, {
          color: runType === "club" ? "#C63B19" : "#185E48",
          weight: 4,
          opacity: 0.92,
        }).addTo(map);
        map.fitBounds(line.getBounds(), { padding: [28, 28] });
      }
    }

    mapRef.current = map;
    tileRef.current = tile;

    return () => {
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lng, masked, meetingPointName, polyline, runType]);

  useEffect(() => {
    if (!tileRef.current) return;
    tileRef.current.setUrl(theme === "dark" ? CARTO_DARK_URL : CARTO_LIGHT_URL);
  }, [theme]);

  return <div ref={containerRef} className="map-frame" aria-label="Interactive route map" />;
}
