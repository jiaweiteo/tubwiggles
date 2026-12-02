export interface SingaporeSpotPreset {
  name: string;
  area: string;
  lat: number;
  lng: number;
}

export const SINGAPORE_SPOTS: SingaporeSpotPreset[] = [
  {
    name: "Marina Bay Sands / Helix Bridge",
    area: "Marina Bay",
    lat: 1.2876,
    lng: 103.8607,
  },
  {
    name: "East Coast Park Parkland Green",
    area: "East Coast Park",
    lat: 1.3005,
    lng: 103.9086,
  },
  {
    name: "MacRitchie Reservoir Park",
    area: "MacRitchie Reservoir",
    lat: 1.3447,
    lng: 103.835,
  },
  {
    name: "Kallang Practice Track",
    area: "Kallang",
    lat: 1.3029,
    lng: 103.8758,
  },
  {
    name: "Robertson Quay",
    area: "Robertson Quay",
    lat: 1.2903,
    lng: 103.8384,
  },
  {
    name: "Fort Canning Park",
    area: "Fort Canning Park",
    lat: 1.2944,
    lng: 103.8466,
  },
];

export const SINGAPORE_AREAS: string[] = [
  "Marina Bay",
  "East Coast Park",
  "MacRitchie Reservoir",
  "Kallang",
  "Robertson Quay",
  "Fort Canning Park",
  "Bishan-Ang Mo Kio",
  "West Coast Park",
  "Punggol Waterway",
];

export function searchSingaporePresets(query: string): SingaporeSpotPreset[] {
  const q = query.trim().toLowerCase();
  if (!q) return SINGAPORE_SPOTS;
  const matches = SINGAPORE_SPOTS.filter(
    (s) => s.name.toLowerCase().includes(q) || s.area.toLowerCase().includes(q)
  );
  return matches.length > 0 ? matches : SINGAPORE_SPOTS.slice(0, 3);
}
