"use client";

import {
  Ban,
  Bell,
  HardDrive,
  LogOut,
  RotateCcw,
  Save,
  Send,
  Smartphone,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { useApp } from "@/components/providers/AppProviders";
import { formatRunDateTime } from "@/components/runs/RunCard";
import { compressImage } from "@/lib/imageCompress";
import {
  enableWebPush,
  getPushSupportState,
  sendTestPushNotification,
  type PushSupportState,
} from "@/lib/pwa/pushClient";
import { SINGAPORE_AREAS } from "@/lib/singaporePresets";
import type {
  DmPrivacy,
  PublicProfile,
  ThemePreference,
  UnitPreference,
  UserProfile,
} from "@/lib/types";
import { KM_PER_MILE, paceSecondsToString, parsePaceInput } from "@/lib/units";

const HANDLE_REGEX = /^[a-z0-9_]{3,24}$/;

export default function SettingsPage() {
  const { user, loadingUser } = useApp();

  if (loadingUser) {
    return <div className="card card--padded muted">Loading settings...</div>;
  }

  if (!user) {
    return (
      <div className="empty-state">
        <h1 className="page-title" style={{ fontSize: 24 }}>
          Sign in to Manage Settings
        </h1>
        <p className="muted" style={{ maxWidth: 440 }}>
          Edit your runner profile, switch km/mi units, configure DM privacy, and enable Web Push notifications.
        </p>
        <Link href="/auth?next=/settings" className="btn btn--primary">
          Sign In
        </Link>
      </div>
    );
  }

  return <SettingsContent key={`${user.id}:${user.unitPreference}`} user={user} />;
}

function SettingsContent({ user }: { user: UserProfile }) {
  const {
    demoMode,
    repo,
    offlineStore,
    unit,
    themePreference,
    refreshSession,
    setThemePreference,
    setUnitPreference,
    resetDemoData,
    signOut,
  } = useApp();

  // Profile fields initialized cleanly from current user
  const [displayName, setDisplayName] = useState(user.displayName);
  const [handle, setHandle] = useState(user.handle);
  const [bio, setBio] = useState(user.bio);
  const [homeArea, setHomeArea] = useState(user.homeArea || SINGAPORE_AREAS[0]);
  const [paceInput, setPaceInput] = useState(() =>
    user.preferredPaceSecPerKm
      ? paceSecondsToString(
          user.unitPreference === "mi"
            ? Math.round(user.preferredPaceSecPerKm * KM_PER_MILE)
            : user.preferredPaceSecPerKm
        )
      : ""
  );
  const [distInput, setDistInput] = useState(() =>
    user.preferredDistanceKm != null
      ? (user.unitPreference === "mi"
          ? user.preferredDistanceKm / KM_PER_MILE
          : user.preferredDistanceKm
        ).toFixed(1)
      : ""
  );
  const [dmPrivacy, setDmPrivacy] = useState<DmPrivacy>(user.dmPrivacy);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);

  const [blockedUsers, setBlockedUsers] = useState<PublicProfile[]>([]);
  const [offlineCount, setOfflineCount] = useState(0);
  const [offlineLastSynced, setOfflineLastSynced] = useState<string | null>(null);
  const [pushState, setPushState] = useState<PushSupportState | null>(null);

  const [saving, setSaving] = useState(false);
  const [busyPush, setBusyPush] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const activeNs = `${demoMode ? "demo" : "supabase"}:${user.id}`;
    void Promise.all([
      repo.auth.listBlockedUsers().catch(() => []),
      offlineStore.readOfflineRuns(activeNs).catch(() => ({ runs: [], lastSyncedAt: null })),
      getPushSupportState().catch(() => null),
    ]).then(([blocked, offline, push]) => {
      if (!active) return;
      setBlockedUsers(blocked);
      setOfflineCount(offline.runs.length);
      setOfflineLastSynced(offline.lastSyncedAt);
      setPushState(push);
    });
    return () => {
      active = false;
    };
  }, [user.id, repo, offlineStore, demoMode]);

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const cleanHandle = handle.trim().toLowerCase();
    if (!HANDLE_REGEX.test(cleanHandle)) {
      setError("Handle must be 3–24 lowercase letters, numbers, or underscores.");
      return;
    }

    let preferredPaceSecPerKm: number | null = null;
    if (paceInput.trim()) {
      const parsed = parsePaceInput(paceInput, unit);
      if (parsed == null) {
        setError(`Enter preferred pace as m:ss /${unit} (e.g. ${unit === "mi" ? "8:50" : "5:30"}).`);
        return;
      }
      preferredPaceSecPerKm = parsed;
    }

    let preferredDistanceKm: number | null = null;
    if (distInput.trim()) {
      const num = Number(distInput);
      if (!Number.isFinite(num) || num <= 0) {
        setError("Preferred distance must be positive.");
        return;
      }
      preferredDistanceKm = Number((unit === "mi" ? num * KM_PER_MILE : num).toFixed(2));
    }

    setSaving(true);
    try {
      let avatarUrl: string | undefined;
      if (avatarFile) {
        const compressed = await compressImage(avatarFile, { maxDimension: 512 });
        const uploaded = await repo.uploadMedia("avatars", compressed.blob);
        avatarUrl = uploaded.url;
      }

      await repo.auth.updateProfile({
        displayName: displayName.trim(),
        handle: cleanHandle,
        bio: bio.trim(),
        homeArea,
        preferredPaceSecPerKm,
        preferredDistanceKm,
        dmPrivacy,
        ...(avatarUrl ? { avatarUrl } : {}),
      });
      setAvatarFile(null);
      await refreshSession();
      setNotice("Profile and privacy settings saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings.");
    } finally {
      setSaving(false);
    }
  }

  async function handleUnblock(targetId: string) {
    setError(null);
    try {
      await repo.social.unblockUser(targetId);
      setBlockedUsers((prev) => prev.filter((u) => u.id !== targetId));
      setNotice("Runner unblocked.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to unblock user.");
    }
  }

  async function handleEnablePush() {
    setBusyPush(true);
    setError(null);
    setNotice(null);
    try {
      const res = await enableWebPush();
      if (res.ok) setNotice(res.message);
      else setError(res.message);
      setPushState(await getPushSupportState());
    } finally {
      setBusyPush(false);
    }
  }

  async function handleTestPush() {
    setBusyPush(true);
    setError(null);
    setNotice(null);
    try {
      const res = await sendTestPushNotification();
      if (res.ok) setNotice(res.message);
      else setError(res.message);
    } finally {
      setBusyPush(false);
    }
  }

  return (
    <div className="stack-lg" style={{ maxWidth: 760, margin: "0 auto" }}>
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1 className="page-title">Settings</h1>
          <p className="page-subtitle">
            Manage your runner profile, display units, direct message privacy, and PWA preferences.
          </p>
        </div>
        <Link href={`/runners/${user.handle}`} className="btn btn--outline btn--sm">
          View Public Profile
        </Link>
      </div>

      {error && <div className="banner banner--danger">{error}</div>}
      {notice && <div className="banner banner--success">{notice}</div>}

      {/* Profile & Privacy Form */}
      <form className="card card--padded stack-md" onSubmit={(e) => void handleSaveProfile(e)}>
        <h2 className="section-title">Runner Profile & DM Privacy</h2>

        <div className="form-grid-2">
          <label className="field">
            <span className="field__label">Display Name</span>
            <input
              className="input"
              required
              maxLength={60}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </label>
          <label className="field">
            <span className="field__label">Handle (@username)</span>
            <input
              className="input mono"
              required
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
            />
            <span className="field__hint">3–24 lowercase letters, digits, or underscores.</span>
          </label>
        </div>

        <label className="field">
          <span className="field__label">Bio</span>
          <textarea
            className="textarea"
            maxLength={400}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Favorite loops, target race, or post-run coffee spot..."
          />
        </label>

        <div className="form-grid-2">
          <label className="field">
            <span className="field__label">Home Area</span>
            <select
              className="select"
              value={homeArea}
              onChange={(e) => setHomeArea(e.target.value)}
            >
              {!SINGAPORE_AREAS.includes(homeArea) && <option value={homeArea}>{homeArea}</option>}
              {SINGAPORE_AREAS.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field__label">Avatar Photo (optional)</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="input"
              onChange={(e) => setAvatarFile(e.target.files?.[0] ?? null)}
            />
          </label>
        </div>

        <div className="form-grid-2">
          <label className="field">
            <span className="field__label">Preferred Pace (m:ss /{unit})</span>
            <input
              className="input mono"
              value={paceInput}
              onChange={(e) => setPaceInput(e.target.value)}
              placeholder={unit === "mi" ? "8:50" : "5:30"}
            />
          </label>
          <label className="field">
            <span className="field__label">Typical Distance ({unit})</span>
            <input
              type="number"
              step="0.1"
              min={0.5}
              max={200}
              className="input mono"
              value={distInput}
              onChange={(e) => setDistInput(e.target.value)}
              placeholder={unit === "mi" ? "6.2" : "10.0"}
            />
          </label>
        </div>

        <label className="field">
          <span className="field__label">Who Can Start a Direct Message With You</span>
          <select
            className="select"
            value={dmPrivacy}
            onChange={(e) => setDmPrivacy(e.target.value as DmPrivacy)}
          >
            <option value="anyone">Anyone on Tubwiggles</option>
            <option value="connections">
              Connections (Mutual Follows, shared active Club, or shared Going Run)
            </option>
            <option value="mutual_follows">Mutual Follows (Running Buddies) only</option>
            <option value="nobody">Nobody (existing threads stay readable unless blocked)</option>
          </select>
        </label>

        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            <Save size={15} /> {saving ? "Saving..." : "Save Profile & Privacy"}
          </button>
        </div>
      </form>

      {/* Units & Theme */}
      <section className="card card--padded stack-md">
        <h2 className="section-title">Display Preferences</h2>
        <div className="form-grid-2">
          <div className="field">
            <span className="field__label">Distance & Pace Units</span>
            <div className="segmented" role="group" aria-label="Unit preference">
              {(["km", "mi"] as UnitPreference[]).map((u) => (
                <button
                  key={u}
                  type="button"
                  className={`segmented__btn ${unit === u ? "segmented__btn--active" : ""}`}
                  onClick={() => void setUnitPreference(u)}
                >
                  {u === "km" ? "Kilometers (km)" : "Miles (mi)"}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span className="field__label">Appearance Theme</span>
            <div className="segmented" role="group" aria-label="Theme preference">
              {(["system", "light", "dark"] as ThemePreference[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`segmented__btn ${
                    themePreference === t ? "segmented__btn--active" : ""
                  }`}
                  onClick={() => void setThemePreference(t)}
                  style={{ textTransform: "capitalize" }}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Web Push Notifications */}
      <section className="card card--padded stack-md">
        <div className="row">
          <Bell size={18} color="var(--accent-primary)" />
          <h2 className="section-title">Web Push Notifications</h2>
        </div>

        {pushState?.isIosSafariTab && (
          <div className="banner banner--info">
            <div className="row">
              <Smartphone size={16} />
              <span>
                On iOS 16.4+, tap <strong>Share → Add to Home Screen</strong> and open Tubwiggles from your Home Screen to enable Web Push alerts.
              </span>
            </div>
          </div>
        )}

        <p className="muted" style={{ fontSize: 14 }}>
          Receive waitlist promotions, pinned announcements, club approvals, and DM alerts.
          {pushState && !pushState.vapidConfigured && !demoMode
            ? " (VAPID keys are not configured on this server; in-app notifications remain active.)"
            : ""}
        </p>

        <div className="row-wrap">
          <button
            type="button"
            className="btn btn--primary btn--sm"
            disabled={busyPush || Boolean(pushState?.isIosSafariTab)}
            onClick={() => void handleEnablePush()}
          >
            <Bell size={14} />{" "}
            {pushState?.subscribed ? "Refresh Push Subscription" : "Enable Web Push"}
          </button>
          <button
            type="button"
            className="btn btn--outline btn--sm"
            disabled={busyPush}
            onClick={() => void handleTestPush()}
          >
            <Send size={14} /> Send Test Notification
          </button>
        </div>
      </section>

      {/* Blocked Users */}
      <section className="card card--padded stack-md">
        <div className="row">
          <Ban size={18} />
          <h2 className="section-title">Blocked Runners ({blockedUsers.length})</h2>
        </div>
        {blockedUsers.length === 0 ? (
          <p className="muted" style={{ fontSize: 14 }}>
            You haven&apos;t blocked any runners.
          </p>
        ) : (
          <div className="stack-xs">
            {blockedUsers.map((bu) => (
              <div key={bu.id} className="subtle-panel row-between">
                <div>
                  <strong>{bu.displayName}</strong>{" "}
                  <span className="muted mono" style={{ fontSize: 12 }}>
                    @{bu.handle}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn--outline btn--sm"
                  onClick={() => void handleUnblock(bu.id)}
                >
                  Unblock
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Offline Cache & Demo Controls */}
      <section className="card card--padded stack-md">
        <div className="row">
          <HardDrive size={18} />
          <h2 className="section-title">Offline RSVP Cache & Session</h2>
        </div>
        <p className="muted" style={{ fontSize: 14 }}>
          <strong>{offlineCount}</strong> upcoming run{offlineCount === 1 ? "" : "s"} currently cached in IndexedDB
          {offlineLastSynced ? ` (last synced ${formatRunDateTime(offlineLastSynced)})` : ""}.
        </p>
        <div className="row-wrap">
          {demoMode && (
            <button
              type="button"
              className="btn btn--outline"
              onClick={() => {
                if (window.confirm("Reset all Demo Mode data back to the initial Singapore seed?")) {
                  void resetDemoData().then(() => setNotice("Demo Mode data reset."));
                }
              }}
            >
              <RotateCcw size={15} /> Reset Demo Data
            </button>
          )}
          <button
            type="button"
            className="btn btn--danger"
            onClick={() => void signOut()}
          >
            <LogOut size={15} /> Sign Out
          </button>
        </div>
      </section>
    </div>
  );
}
