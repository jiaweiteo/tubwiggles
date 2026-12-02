"use client";

import {
  Bell,
  CalendarCheck,
  Compass,
  LogIn,
  LogOut,
  MessageCircle,
  Moon,
  PlusCircle,
  Settings,
  Sun,
  User,
  Users,
  WifiOff,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { NotificationDrawer } from "@/components/notifications/NotificationDrawer";
import { useApp } from "@/components/providers/AppProviders";
import { InstallBanner } from "@/components/pwa/InstallBanner";
import { DemoPersonaBar } from "./DemoPersonaBar";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    user,
    resolvedTheme,
    setThemePreference,
    unreadNotificationCount,
    unreadDmCount,
    isOnline,
    signOut,
  } = useApp();

  const [notifOpen, setNotifOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const toggleTheme = () => {
    void setThemePreference(resolvedTheme === "dark" ? "light" : "dark");
  };

  async function handleSignOut() {
    setMenuOpen(false);
    await signOut();
    router.push("/");
  }

  const initials = (user?.displayName || "R")
    .split(" ")
    .map((s) => s[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="app-shell">
      <DemoPersonaBar />

      <header className="top-nav">
        <div className="top-nav__inner">
          <div className="row" style={{ gap: 20 }}>
            <Link href="/" className="brand-link">
              <img src="/icons/icon-192.png" alt="Tubwiggles" />
              <span>Tubwiggles</span>
            </Link>

            <nav className="desktop-links" aria-label="Primary navigation">
              <Link href="/" className={`nav-link ${pathname === "/" ? "nav-link--active" : ""}`}>
                Discover
              </Link>
              <Link
                href="/clubs"
                className={`nav-link ${pathname.startsWith("/clubs") ? "nav-link--active" : ""}`}
              >
                Clubs
              </Link>
              {user && (
                <>
                  <Link
                    href="/my-runs"
                    className={`nav-link ${pathname === "/my-runs" ? "nav-link--active" : ""}`}
                  >
                    My Runs
                  </Link>
                  <Link
                    href="/messages"
                    className={`nav-link ${pathname.startsWith("/messages") ? "nav-link--active" : ""}`}
                  >
                    Inbox
                    {unreadDmCount > 0 && (
                      <span className="badge badge--club">{unreadDmCount}</span>
                    )}
                  </Link>
                </>
              )}
            </nav>
          </div>

          <div className="top-nav__actions">
            {user && (
              <Link href="/runs/new" className="btn btn--primary btn--sm desktop-only">
                <PlusCircle size={15} /> Host Run
              </Link>
            )}

            <button
              type="button"
              className="btn btn--ghost btn--icon"
              onClick={toggleTheme}
              aria-label={`Switch to ${resolvedTheme === "dark" ? "light" : "dark"} mode`}
              title="Toggle theme"
            >
              {resolvedTheme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
            </button>

            {user ? (
              <>
                <button
                  type="button"
                  className="btn btn--ghost btn--icon"
                  onClick={() => setNotifOpen(true)}
                  aria-label="Open notifications"
                >
                  <Bell size={18} />
                  {unreadNotificationCount > 0 && (
                    <span className="bottom-tab__badge" style={{ top: 2, right: 2 }}>
                      {unreadNotificationCount > 9 ? "9+" : unreadNotificationCount}
                    </span>
                  )}
                </button>

                <div className="menu-wrap">
                  <button
                    type="button"
                    className="btn btn--ghost"
                    style={{ padding: "4px 8px" }}
                    onClick={() => setMenuOpen((o) => !o)}
                    aria-expanded={menuOpen}
                    aria-label="Account menu"
                  >
                    <span className="avatar">
                      {user.avatarUrl ? <img src={user.avatarUrl} alt={user.displayName} /> : initials}
                    </span>
                  </button>
                  {menuOpen && (
                    <div className="menu-dropdown" role="menu">
                      <div style={{ padding: "8px 10px" }}>
                        <strong style={{ fontSize: 14, display: "block" }}>{user.displayName}</strong>
                        <span className="muted" style={{ fontSize: 12 }}>
                          @{user.handle}
                        </span>
                      </div>
                      <hr className="divider" />
                      <Link
                        href={`/runners/${user.handle}`}
                        className="menu-item"
                        onClick={() => setMenuOpen(false)}
                      >
                        <User size={16} /> My Profile
                      </Link>
                      <Link
                        href="/settings"
                        className="menu-item"
                        onClick={() => setMenuOpen(false)}
                      >
                        <Settings size={16} /> Settings
                      </Link>
                      <button
                        type="button"
                        className="menu-item"
                        onClick={() => {
                          setMenuOpen(false);
                          toggleTheme();
                        }}
                      >
                        {resolvedTheme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
                        {resolvedTheme === "dark" ? "Light Mode" : "Dark Mode"}
                      </button>
                      <hr className="divider" />
                      <button
                        type="button"
                        className="menu-item"
                        style={{ color: "var(--accent-danger)" }}
                        onClick={() => void handleSignOut()}
                      >
                        <LogOut size={16} /> Sign Out
                      </button>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <Link href="/auth" className="btn btn--primary btn--sm">
                <LogIn size={15} /> Sign In
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="app-main">
        {!isOnline && (
          <div className="banner banner--warning" style={{ marginBottom: 16 }}>
            <div className="row">
              <WifiOff size={17} />
              <span>You are offline. Cached confirmed runs remain readable in My Runs and Run Detail.</span>
            </div>
          </div>
        )}
        <InstallBanner />
        {children}
      </main>

      <nav className="bottom-nav" aria-label="Mobile bottom navigation">
        <div className="bottom-nav__grid">
          <Link href="/" className={`bottom-tab ${pathname === "/" ? "bottom-tab--active" : ""}`}>
            <Compass size={20} />
            <span>Discover</span>
          </Link>
          <Link
            href="/clubs"
            className={`bottom-tab ${pathname.startsWith("/clubs") ? "bottom-tab--active" : ""}`}
          >
            <Users size={20} />
            <span>Clubs</span>
          </Link>
          <Link
            href={user ? "/runs/new" : "/auth?next=/runs/new"}
            className={`bottom-tab ${pathname === "/runs/new" ? "bottom-tab--active" : ""}`}
          >
            <PlusCircle size={20} />
            <span>+ Host</span>
          </Link>
          <Link
            href={user ? "/my-runs" : "/auth?next=/my-runs"}
            className={`bottom-tab ${pathname === "/my-runs" ? "bottom-tab--active" : ""}`}
          >
            <CalendarCheck size={20} />
            <span>My Runs</span>
          </Link>
          <Link
            href={user ? "/messages" : "/auth?next=/messages"}
            className={`bottom-tab ${pathname.startsWith("/messages") ? "bottom-tab--active" : ""}`}
          >
            <MessageCircle size={20} />
            <span>Inbox</span>
            {user && unreadDmCount > 0 && (
              <span className="bottom-tab__badge">
                {unreadDmCount > 9 ? "9+" : unreadDmCount}
              </span>
            )}
          </Link>
        </div>
      </nav>

      <NotificationDrawer open={notifOpen} onClose={() => setNotifOpen(false)} />
    </div>
  );
}
