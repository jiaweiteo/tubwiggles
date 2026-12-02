export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  );
}

/**
 * Determines whether the application operates in Demo Mode.
 * - Explicit `NEXT_PUBLIC_DEMO_MODE=true` forces Demo Mode.
 * - Otherwise, if Supabase public URL and anon key are configured, Supabase Mode runs.
 * - Otherwise, Demo Mode activates in non-production, and fails closed in production.
 */
export function isDemoMode(): boolean {
  if (process.env.NEXT_PUBLIC_DEMO_MODE === "true") {
    return true;
  }
  if (isSupabaseConfigured()) {
    return false;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Tubwiggles misconfiguration: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be set in production unless NEXT_PUBLIC_DEMO_MODE=true is explicitly enabled."
    );
  }
  return true;
}

export function isVapidConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() &&
      process.env.VAPID_PRIVATE_KEY?.trim() &&
      process.env.VAPID_SUBJECT?.trim()
  );
}

export function getPublicVapidKey(): string | null {
  return process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || null;
}
