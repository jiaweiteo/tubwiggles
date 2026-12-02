import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { isDemoMode } from "@/lib/env";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const ALLOWED_OTP_TYPES = new Set<EmailOtpType>([
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
]);

export function sanitizeNext(raw: string | null): string {
  if (!raw) return "/";
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) {
    return "/";
  }
  return raw;
}

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const rawNext = url.searchParams.get("next");

  if (isDemoMode()) {
    const target = rawNext !== null ? sanitizeNext(rawNext) : "/auth";
    return NextResponse.redirect(new URL(target, url.origin));
  }

  const nextPath = sanitizeNext(rawNext);
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type");

  try {
    const supabase = await createServerSupabaseClient();
    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) {
        return NextResponse.redirect(new URL(nextPath, url.origin));
      }
    } else if (tokenHash && type && ALLOWED_OTP_TYPES.has(type as EmailOtpType)) {
      const { error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: type as EmailOtpType,
      });
      if (!error) {
        return NextResponse.redirect(new URL(nextPath, url.origin));
      }
    }
  } catch {
    // Fall through to error redirect
  }

  return NextResponse.redirect(new URL("/auth?error=auth_callback_failed", url.origin));
}
