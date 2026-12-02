"use client";

import { Mail, Sparkles } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { useApp } from "@/components/providers/AppProviders";
import { type DemoPersonaHandle } from "@/lib/data/demoController";

const DEMO_PERSONA_CARDS: Array<{
  handle: DemoPersonaHandle;
  label: string;
  roleHint: string;
}> = [
  {
    handle: "weilin",
    label: "Wei Lin (@weilin)",
    roleHint: "Club Owner & Captain — Marina Bay Striders & MacRitchie Trail Pack",
  },
  {
    handle: "marcus",
    label: "Marcus Tan (@marcus)",
    roleHint: "Club Pacer & Casual Run Host (approval-gated Robertson Quay run)",
  },
  {
    handle: "priya",
    label: "Priya Nair (@priya)",
    roleHint: "Social Runner — pending club & casual requests, waitlist tester",
  },
];

function sanitizeClientNext(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) {
    return "/";
  }
  return raw;
}

function AuthPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextUrl = sanitizeClientNext(searchParams.get("next"));
  const urlError = searchParams.get("error");

  const { demoMode, repo, user, refreshSession, switchDemoPersona } = useApp();

  const [tab, setTab] = useState<"signin" | "signup" | "magic">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(
    urlError === "auth_callback_failed"
      ? "Authentication link expired or failed. Please try signing in again."
      : null
  );
  const [notice, setNotice] = useState<string | null>(null);

  async function handleDemoSwitch(handle: DemoPersonaHandle) {
    setBusy(true);
    setError(null);
    try {
      await switchDemoPersona(handle);
      router.push(nextUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not switch persona.");
    } finally {
      setBusy(false);
    }
  }

  async function handleEmailSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      if (tab === "signin") {
        await repo.auth.signInWithPassword(email.trim(), password);
        await refreshSession();
        router.push(nextUrl);
      } else if (tab === "signup") {
        const res = await repo.auth.signUpWithPassword(
          email.trim(),
          password,
          displayName.trim() || email.split("@")[0]
        );
        if (res.confirmationRequired) {
          setNotice("Check your inbox to confirm your email address, then return to sign in.");
        } else {
          await refreshSession();
          router.push(nextUrl);
        }
      } else {
        await repo.auth.signInWithMagicLink(email.trim(), nextUrl);
        setNotice("Magic sign-in link sent! Check your email inbox.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogle() {
    setError(null);
    setBusy(true);
    try {
      await repo.auth.signInWithGoogle(nextUrl);
      if (demoMode) {
        await refreshSession();
        router.push(nextUrl);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in failed.");
      setBusy(false);
    }
  }

  return (
    <div className="stack-lg" style={{ maxWidth: 520, margin: "12px auto" }}>
      <div className="stack-xs" style={{ textAlign: "center" }}>
        <h1 className="page-title">Welcome to Tubwiggles</h1>
        <p className="muted" style={{ fontSize: 15 }}>
          Sign in to RSVP for runs, join Singapore run clubs, chat with pacers, and save routes offline.
        </p>
      </div>

      {user && (
        <div className="banner banner--success">
          <span>
            Currently signed in as <strong>{user.displayName}</strong> (@{user.handle}).
          </span>
          <button type="button" className="btn btn--outline btn--sm" onClick={() => router.push(nextUrl)}>
            Continue
          </button>
        </div>
      )}

      {error && <div className="banner banner--danger">{error}</div>}
      {notice && <div className="banner banner--success">{notice}</div>}

      {demoMode && (
        <section className="card card--padded stack-md" aria-label="Demo Persona Sign In">
          <div className="row">
            <Sparkles size={18} color="var(--accent-primary)" />
            <h2 className="section-title" style={{ fontSize: 17 }}>
              Instant Demo Mode Personas
            </h2>
          </div>
          <p className="muted" style={{ fontSize: 13 }}>
            Test clubs, recurring schedules, approval-gated runs, waitlists, and DMs with zero signup. Everything persists locally in IndexedDB.
          </p>
          <div className="stack-xs">
            {DEMO_PERSONA_CARDS.map((p) => (
              <button
                key={p.handle}
                type="button"
                className="pace-group-card"
                disabled={busy}
                onClick={() => void handleDemoSwitch(p.handle)}
              >
                <div>
                  <div style={{ fontWeight: 700 }}>{p.label}</div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {p.roleHint}
                  </div>
                </div>
                <span className="btn btn--primary btn--sm">Sign In</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="card card--padded stack-md">
        <div className="segmented" style={{ width: "100%" }} role="tablist">
          <button
            type="button"
            role="tab"
            style={{ flex: 1, justifyContent: "center" }}
            aria-selected={tab === "signin"}
            className={`segmented__btn ${tab === "signin" ? "segmented__btn--active" : ""}`}
            onClick={() => setTab("signin")}
          >
            Sign In
          </button>
          <button
            type="button"
            role="tab"
            style={{ flex: 1, justifyContent: "center" }}
            aria-selected={tab === "signup"}
            className={`segmented__btn ${tab === "signup" ? "segmented__btn--active" : ""}`}
            onClick={() => setTab("signup")}
          >
            Sign Up
          </button>
          <button
            type="button"
            role="tab"
            style={{ flex: 1, justifyContent: "center" }}
            aria-selected={tab === "magic"}
            className={`segmented__btn ${tab === "magic" ? "segmented__btn--active" : ""}`}
            onClick={() => setTab("magic")}
          >
            Magic Link
          </button>
        </div>

        <form className="stack-md" onSubmit={(e) => void handleEmailSubmit(e)}>
          {tab === "signup" && (
            <label className="field">
              <span className="field__label">Display Name</span>
              <input
                className="input"
                required
                maxLength={60}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Alex Tan"
              />
            </label>
          )}

          <label className="field">
            <span className="field__label">Email Address</span>
            <input
              type="email"
              className="input"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="runner@example.com"
            />
          </label>

          {tab !== "magic" && (
            <label className="field">
              <span className="field__label">Password</span>
              <input
                type="password"
                className="input"
                required
                minLength={6}
                autoComplete={tab === "signin" ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          )}

          <button type="submit" className="btn btn--primary" disabled={busy}>
            <Mail size={15} />
            {busy
              ? "Please wait..."
              : tab === "signin"
              ? "Sign In with Email"
              : tab === "signup"
              ? "Create Account"
              : "Send Magic Link"}
          </button>
        </form>

        <hr className="divider" />

        <button
          type="button"
          className="btn btn--outline"
          disabled={busy}
          onClick={() => void handleGoogle()}
        >
          Continue with Google
        </button>
      </section>
    </div>
  );
}

export default function AuthPage() {
  return (
    <Suspense fallback={<div className="card card--padded muted">Loading sign in...</div>}>
      <AuthPageInner />
    </Suspense>
  );
}
