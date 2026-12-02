import { NextResponse, type NextRequest } from "next/server";
import { isDemoMode } from "@/lib/env";
import { searchSingaporePresets, type SingaporeSpotPreset } from "@/lib/singaporePresets";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const USER_RATE_WINDOW_MS = 60_000;
const USER_MAX_PER_MIN = 10;
const NOMINATIM_MIN_GAP_MS = 1000;
const CACHE_MAX_ENTRIES = 200;
const CACHE_TTL_MS = 15 * 60_000;
const NOMINATIM_USER_AGENT = "TubwigglesPWA/1.0 (+https://github.com/jiaweiteo/tubwiggles)";

const userBuckets = new Map<string, number[]>();
const geocodeCache = new Map<string, { expiresAt: number; results: SingaporeSpotPreset[] }>();
let lastNominatimCallMs = 0;

export function _resetGeocodeStateForTests() {
  userBuckets.clear();
  geocodeCache.clear();
  lastNominatimCallMs = 0;
}

function checkUserRateLimit(userId: string): boolean {
  const now = Date.now();
  const stamps = (userBuckets.get(userId) ?? []).filter(
    (ts) => now - ts < USER_RATE_WINDOW_MS
  );
  if (stamps.length >= USER_MAX_PER_MIN) {
    userBuckets.set(userId, stamps);
    return false;
  }
  stamps.push(now);
  userBuckets.set(userId, stamps);
  return true;
}

function cacheSet(key: string, results: SingaporeSpotPreset[]) {
  if (geocodeCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = geocodeCache.keys().next().value;
    if (oldestKey) geocodeCache.delete(oldestKey);
  }
  geocodeCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, results });
}

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const rawQ = (url.searchParams.get("q") ?? "").trim();

  if (rawQ.length < 2 || rawQ.length > 100) {
    return NextResponse.json(
      { error: "Query parameter q must be between 2 and 100 characters" },
      { status: 400 }
    );
  }

  if (isDemoMode()) {
    return NextResponse.json({
      results: searchSingaporePresets(rawQ),
      source: "presets",
    });
  }

  const supabase = await createServerSupabaseClient();
  const { data: authData } = await supabase.auth.getUser();
  const user = authData.user;
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  if (!checkUserRateLimit(user.id)) {
    return NextResponse.json(
      { error: "Geocoding rate limit exceeded (10 requests/minute)." },
      { status: 429 }
    );
  }

  const cacheKey = rawQ.toLowerCase();
  const cached = geocodeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json({ results: cached.results, source: "cache" });
  }

  const now = Date.now();
  if (now - lastNominatimCallMs < NOMINATIM_MIN_GAP_MS) {
    return NextResponse.json({
      results: searchSingaporePresets(rawQ),
      source: "presets",
    });
  }
  lastNominatimCallMs = now;

  try {
    const nominatimUrl = new URL("https://nominatim.openstreetmap.org/search");
    nominatimUrl.searchParams.set("format", "jsonv2");
    nominatimUrl.searchParams.set("countrycodes", "sg");
    nominatimUrl.searchParams.set("limit", "5");
    nominatimUrl.searchParams.set("q", rawQ);

    const upstream = await fetch(nominatimUrl.toString(), {
      headers: {
        "User-Agent": NOMINATIM_USER_AGENT,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(4000),
    });

    if (!upstream.ok) {
      throw new Error(`Nominatim HTTP ${upstream.status}`);
    }

    const rawList = (await upstream.json()) as Array<{
      display_name?: string;
      name?: string;
      lat?: string;
      lon?: string;
    }>;

    const results: SingaporeSpotPreset[] = rawList
      .map((item) => {
        const lat = Number(item.lat);
        const lng = Number(item.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        const parts = (item.display_name ?? "").split(",").map((p) => p.trim());
        const name = item.name || parts[0] || rawQ;
        const area = parts[1] || "Singapore";
        return { name, area, lat, lng };
      })
      .filter((x): x is SingaporeSpotPreset => x !== null);

    if (results.length > 0) {
      cacheSet(cacheKey, results);
      return NextResponse.json({ results, source: "nominatim" });
    }
  } catch {
    // Fallback to Singapore presets on timeout or upstream error
  }

  return NextResponse.json({
    results: searchSingaporePresets(rawQ),
    source: "presets",
  });
}
