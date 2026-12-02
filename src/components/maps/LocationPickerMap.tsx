"use client";

import L from "leaflet";
import { useEffect, useRef } from "react";
import { CARTO_ATTRIBUTION, CARTO_DARK_URL, CARTO_LIGHT_URL } from "./DynamicMaps";

export interface LocationPickerMapProps {
  lat: number;
  lng: number;
  theme: "light" | "dark";
  onChange: (lat: number, lng: number) => void;
}

export default function LocationPickerMap({
  lat,
  lng,
  theme,
  onChange,
}: LocationPickerMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [lat, lng],
      zoom: 14,
    });
    const tile = L.tileLayer(theme === "dark" ? CARTO_DARK_URL : CARTO_LIGHT_URL, {
      attribution: CARTO_ATTRIBUTION,
      maxZoom: 19,
    }).addTo(map);

    const icon = L.divIcon({
      className: "",
      html: `<div class="tw-map-pin tw-map-pin--club">P</div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
    });
    const marker = L.marker([lat, lng], { icon, draggable: true }).addTo(map);

    marker.on("dragend", () => {
      const pos = marker.getLatLng();
      onChangeRef.current(Number(pos.lat.toFixed(5)), Number(pos.lng.toFixed(5)));
    });

    map.on("click", (ev: L.LeafletMouseEvent) => {
      marker.setLatLng(ev.latlng);
      onChangeRef.current(
        Number(ev.latlng.lat.toFixed(5)),
        Number(ev.latlng.lng.toFixed(5))
      );
    });

    mapRef.current = map;
    tileRef.current = tile;
    markerRef.current = marker;

    return () => {
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!tileRef.current) return;
    tileRef.current.setUrl(theme === "dark" ? CARTO_DARK_URL : CARTO_LIGHT_URL);
  }, [theme]);

  useEffect(() => {
    if (markerRef.current && mapRef.current) {
      markerRef.current.setLatLng([lat, lng]);
      mapRef.current.panTo([lat, lng]);
    }
  }, [lat, lng]);

  return <div ref={containerRef} className="map-frame" style={{ height: 260 }} aria-label="Meetup pin picker" />;
}
