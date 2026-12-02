"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { DemoController, type DemoPersonaHandle } from "@/lib/data/demoController";
import { createDemoRepository } from "@/lib/data/demoRepository";
import { IndexedDbDemoStore } from "@/lib/data/demoStore";
import { createOfflineCachingRepository } from "@/lib/data/offlineRepository";
import type { DataRepository } from "@/lib/data/repository";
import { createSupabaseRepository } from "@/lib/data/supabaseRepository";
import { isDemoMode } from "@/lib/env";
import { IndexedDbOfflineStore, type OfflineStore } from "@/lib/pwa/offlineStore";
import { unsubscribeBrowserPush } from "@/lib/pwa/pushClient";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import type {
  NotificationItem,
  ThemePreference,
  UnitPreference,
  UserProfile,
} from "@/lib/types";

interface AppContextValue {
  demoMode: boolean;
  repo: DataRepository;
  offlineStore: OfflineStore;
  demoController: DemoController | null;
  user: UserProfile | null;
  loadingUser: boolean;
  unit: UnitPreference;
  themePreference: ThemePreference;
  resolvedTheme: "light" | "dark";
  notifications: NotificationItem[];
  unreadNotificationCount: number;
  unreadDmCount: number;
  isTabVisible: boolean;
  resumeTick: number;
  isOnline: boolean;
  refreshSession: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
  refreshUnreadDmCount: () => Promise<void>;
  setThemePreference: (pref: ThemePreference) => Promise<void>;
  setUnitPreference: (unit: UnitPreference) => Promise<void>;
  switchDemoPersona: (handle: DemoPersonaHandle) => Promise<void>;
  resetDemoData: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

function resolveThemeValue(pref: ThemePreference): "light" | "dark" {
  if (pref === "dark") return "dark";
  if (pref === "light") return "light";
  if (typeof window !== "undefined" && window.matchMedia) {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "light";
}

function applyThemeToDom(pref: ThemePreference): "light" | "dark" {
  const resolved = resolveThemeValue(pref);
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = resolved;
  }
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem("tubwiggles-theme", pref);
    } catch {
      // Ignore storage quota errors
    }
  }
  return resolved;
}

function subscribeOnlineStatus(callback: () => void): () => void {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function getOnlineSnapshot(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine;
}

function getOnlineServerSnapshot(): boolean {
  return true;
}

function createRepositoryBundle() {
  const demoMode = isDemoMode();
  const sharedOfflineStore = new IndexedDbOfflineStore();
  if (demoMode) {
    const demoStore = new IndexedDbDemoStore();
    const inner = createDemoRepository(demoStore);
    const wrapped = createOfflineCachingRepository(inner, sharedOfflineStore, "demo");
    const ctrl = new DemoController(demoStore, sharedOfflineStore);
    return { demoMode, repo: wrapped, offlineStore: sharedOfflineStore, demoController: ctrl };
  }
  const supabase = createBrowserSupabaseClient();
  const inner = createSupabaseRepository(supabase);
  const wrapped = createOfflineCachingRepository(inner, sharedOfflineStore, "supabase");
  return { demoMode, repo: wrapped, offlineStore: sharedOfflineStore, demoController: null };
}

export function AppProviders({ children }: { children: ReactNode }) {
  const [{ demoMode, repo, offlineStore, demoController }] = useState(createRepositoryBundle);

  const [user, setUser] = useState<UserProfile | null>(null);
  const [loadingUser, setLoadingUser] = useState(true);
  const [unit, setUnit] = useState<UnitPreference>("km");
  const [themePreference, setThemePrefState] = useState<ThemePreference>("system");
  const [resolvedTheme, setResolvedTheme] = useState<"light" | "dark">("light");
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadDmCount, setUnreadDmCount] = useState(0);
  const [isTabVisible, setIsTabVisible] = useState(true);
  const [resumeTick, setResumeTick] = useState(0);
  const isOnline = useSyncExternalStore(
    subscribeOnlineStatus,
    getOnlineSnapshot,
    getOnlineServerSnapshot
  );

  const lastAuthUserIdRef = useRef<string | null>(null);
  const reconciledNamespaceRef = useRef<string | null>(null);

  // Sync saved localStorage theme & register service worker on mount
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      let savedPref: ThemePreference = "system";
      try {
        const raw = localStorage.getItem("tubwiggles-theme");
        if (raw === "light" || raw === "dark" || raw === "system") savedPref = raw;
      } catch {
        // Ignore
      }
      setThemePrefState(savedPref);
      setResolvedTheme(applyThemeToDom(savedPref));
    });

    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    const onMediaChange = () => {
      setThemePrefState((cur) => {
        if (cur === "system") setResolvedTheme(applyThemeToDom("system"));
        return cur;
      });
    };
    media?.addEventListener?.("change", onMediaChange);

    // Unconditional service worker registration on mount
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }

    return () => {
      active = false;
      media?.removeEventListener?.("change", onMediaChange);
    };
  }, []);

  // Page visibility lifecycle: disconnect Realtime while hidden; reconnect + increment resumeTick on visible
  useEffect(() => {
    const onVisibility = () => {
      const visible = document.visibilityState === "visible";
      setIsTabVisible(visible);
      if (visible) {
        setResumeTick((t) => t + 1);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const refreshNotifications = useCallback(async () => {
    try {
      const list = await repo.notifications.listNotifications();
      setNotifications(list);
    } catch {
      // Ignore offline notification refresh failure
    }
  }, [repo]);

  const refreshUnreadDmCount = useCallback(async () => {
    try {
      const threads = await repo.messaging.listDmThreads();
      setUnreadDmCount(threads.reduce((sum, t) => sum + t.unreadCount, 0));
    } catch {
      setUnreadDmCount(0);
    }
  }, [repo]);

  const syncOfflineCachePolicy = useCallback(
    async (activeUser: UserProfile | null) => {
      const onlineNow = typeof navigator === "undefined" ? true : navigator.onLine;
      if (!onlineNow) return;

      if (!activeUser) {
        reconciledNamespaceRef.current = null;
        await offlineStore.clearOfflineCache().catch(() => undefined);
        return;
      }

      const activeNs = `${demoMode ? "demo" : "supabase"}:${activeUser.id}`;
      await offlineStore.purgeForeignNamespaces(activeNs).catch(() => undefined);
      if (reconciledNamespaceRef.current !== activeNs) {
        reconciledNamespaceRef.current = activeNs;
        await repo.runs.listMyRuns().catch(() => undefined);
      }
    },
    [demoMode, offlineStore, repo]
  );

  const refreshSession = useCallback(async () => {
    try {
      const current = await repo.auth.getCurrentUser();
      setUser(current);
      if (current) {
        setUnit(current.unitPreference);
        setThemePrefState(current.themePreference);
        setResolvedTheme(applyThemeToDom(current.themePreference));
        lastAuthUserIdRef.current = current.id;
      } else {
        lastAuthUserIdRef.current = null;
        setNotifications([]);
        setUnreadDmCount(0);
      }
      await syncOfflineCachePolicy(current);
      if (current) {
        await Promise.all([refreshNotifications(), refreshUnreadDmCount()]);
      }
    } finally {
      setLoadingUser(false);
    }
  }, [repo, refreshNotifications, refreshUnreadDmCount, syncOfflineCachePolicy]);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  // Supabase Auth state change listener for cross-tab login/logout & shared-device protection
  useEffect(() => {
    if (demoMode) return;
    const supabase = createBrowserSupabaseClient();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const nextUid = session?.user?.id ?? null;
      const prevUid = lastAuthUserIdRef.current;
      if (prevUid && prevUid !== nextUid) {
        void unsubscribeBrowserPush();
      }
      lastAuthUserIdRef.current = nextUid;
      void refreshSession();
    });
    return () => subscription.unsubscribe();
  }, [demoMode, refreshSession]);

  // Realtime subscriptions only for authenticated users while tab is visible
  useEffect(() => {
    if (!user || !isTabVisible) return;
    const unsubNotif = repo.subscribe("notifications", () => {
      void refreshNotifications();
    });
    const unsubDm = repo.subscribe("dm-inbox", () => {
      void refreshUnreadDmCount();
    });
    return () => {
      unsubNotif();
      unsubDm();
    };
  }, [user, isTabVisible, repo, refreshNotifications, refreshUnreadDmCount]);

  useEffect(() => {
    if (resumeTick <= 0 || !user) return;
    let active = true;
    void Promise.all([
      repo.notifications.listNotifications().catch(() => null),
      repo.messaging.listDmThreads().catch(() => null),
    ]).then(([notifs, threads]) => {
      if (!active) return;
      if (notifs) setNotifications(notifs);
      if (threads) setUnreadDmCount(threads.reduce((sum, t) => sum + t.unreadCount, 0));
    });
    return () => {
      active = false;
    };
  }, [resumeTick, user, repo]);

  const setThemePreference = useCallback(
    async (pref: ThemePreference) => {
      setThemePrefState(pref);
      setResolvedTheme(applyThemeToDom(pref));
      if (user) {
        try {
          const updated = await repo.auth.updateProfile({ themePreference: pref });
          setUser(updated);
        } catch {
          // Local theme already applied
        }
      }
    },
    [repo, user]
  );

  const setUnitPreference = useCallback(
    async (nextUnit: UnitPreference) => {
      setUnit(nextUnit);
      if (user) {
        const updated = await repo.auth.updateProfile({ unitPreference: nextUnit });
        setUser(updated);
      }
    },
    [repo, user]
  );

  const switchDemoPersona = useCallback(
    async (handle: DemoPersonaHandle) => {
      if (!demoController) return;
      reconciledNamespaceRef.current = null;
      await demoController.switchDemoPersona(handle);
      await refreshSession();
      setResumeTick((t) => t + 1);
    },
    [demoController, refreshSession]
  );

  const resetDemoData = useCallback(async () => {
    if (!demoController) return;
    reconciledNamespaceRef.current = null;
    await demoController.resetDemoData();
    await refreshSession();
    setResumeTick((t) => t + 1);
  }, [demoController, refreshSession]);

  const signOut = useCallback(async () => {
    reconciledNamespaceRef.current = null;
    await repo.auth.signOut();
    setUser(null);
    setNotifications([]);
    setUnreadDmCount(0);
    setResumeTick((t) => t + 1);
  }, [repo]);

  const unreadNotificationCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const value: AppContextValue = {
    demoMode,
    repo,
    offlineStore,
    demoController,
    user,
    loadingUser,
    unit,
    themePreference,
    resolvedTheme,
    notifications,
    unreadNotificationCount,
    unreadDmCount,
    isTabVisible,
    resumeTick,
    isOnline,
    refreshSession,
    refreshNotifications,
    refreshUnreadDmCount,
    setThemePreference,
    setUnitPreference,
    switchDemoPersona,
    resetDemoData,
    signOut,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error("useApp must be used inside AppProviders");
  }
  return ctx;
}
