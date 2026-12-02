"use client";

import { getPublicVapidKey, isDemoMode } from "@/lib/env";

export interface PushSupportState {
  supported: boolean;
  permission: NotificationPermission | "unsupported";
  isIosSafariTab: boolean;
  subscribed: boolean;
  vapidConfigured: boolean;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isIosNonStandalone(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone =
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return isIos && !standalone;
}

export async function getPushSupportState(): Promise<PushSupportState> {
  const isIosSafariTab = isIosNonStandalone();
  const vapidConfigured = isDemoMode() || Boolean(getPublicVapidKey());

  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("Notification" in window)
  ) {
    return {
      supported: false,
      permission: "unsupported",
      isIosSafariTab,
      subscribed: false,
      vapidConfigured,
    };
  }

  let subscribed = false;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg?.pushManager) {
      const sub = await reg.pushManager.getSubscription();
      subscribed = Boolean(sub);
    }
  } catch {
    subscribed = false;
  }

  return {
    supported: true,
    permission: Notification.permission,
    isIosSafariTab,
    subscribed,
    vapidConfigured,
  };
}

export async function enableWebPush(): Promise<{ ok: boolean; message: string }> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return { ok: false, message: "Notifications are not supported in this browser." };
  }
  if (isIosNonStandalone()) {
    return {
      ok: false,
      message: "On iOS 16.4+, tap Share -> Add to Home Screen first to enable Web Push.",
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return { ok: false, message: "Notification permission was not granted." };
  }

  if (isDemoMode()) {
    return { ok: true, message: "Demo notifications enabled on this browser." };
  }

  const vapidKey = getPublicVapidKey();
  if (!vapidKey) {
    return { ok: false, message: "Web Push VAPID key is not configured on this server." };
  }

  const reg = await navigator.serviceWorker.ready;
  if (!reg.pushManager) {
    return { ok: false, message: "PushManager is unavailable in this browser." };
  }

  const existing = await reg.pushManager.getSubscription();
  const sub =
    existing ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidKey),
    }));

  const json = sub.toJSON();
  const res = await fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      endpoint: sub.endpoint,
      keys: {
        p256dh: json.keys?.p256dh ?? "",
        auth: json.keys?.auth ?? "",
      },
      userAgent: navigator.userAgent,
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    return {
      ok: false,
      message: (err as { error?: string }).error || "Failed to register push subscription.",
    };
  }

  return { ok: true, message: "Web Push notifications enabled for this device." };
}

/**
 * Unsubscribes server-side BEFORE auth sign-out clears session cookies, then unsubscribes locally.
 */
export async function disableWebPushForSignOut(): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (!sub) return;
    const endpoint = sub.endpoint;
    if (!isDemoMode()) {
      await fetch("/api/push/subscribe", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint }),
      }).catch(() => undefined);
    }
    await sub.unsubscribe().catch(() => undefined);
  } catch {
    // Best-effort cleanup on sign-out
  }
}

/**
 * Local-only browser unsubscribe used when an authenticated user changes across tabs
 * (where the prior user's server session cookie is already replaced).
 */
export async function unsubscribeBrowserPush(): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (sub) {
      await sub.unsubscribe().catch(() => undefined);
    }
  } catch {
    // Best-effort cleanup
  }
}

export async function sendTestPushNotification(): Promise<{ ok: boolean; message: string }> {
  if (isDemoMode()) {
    if (typeof window === "undefined" || !("Notification" in window)) {
      return { ok: false, message: "Browser notifications unavailable." };
    }
    if (Notification.permission !== "granted") {
      const p = await Notification.requestPermission();
      if (p !== "granted") {
        return { ok: false, message: "Enable notification permission first." };
      }
    }
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg?.showNotification) {
      await reg.showNotification("Tubwiggles Demo Push", {
        body: "Local service worker notifications are active on this device.",
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        tag: "demo-test",
        data: { url: "/settings" },
      });
    } else {
      new Notification("Tubwiggles Demo Push", {
        body: "Notifications are active on this device.",
      });
    }
    return { ok: true, message: "Sent local demo notification." };
  }

  const res = await fetch("/api/push/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "self_test" }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    delivered?: number;
    disabled?: boolean;
    reason?: string;
    error?: string;
  };
  if (!res.ok) {
    return { ok: false, message: data.error || "Test push failed." };
  }
  if (data.disabled) {
    return { ok: false, message: `Push disabled (${data.reason ?? "unconfigured"}).` };
  }
  return { ok: true, message: `Test push sent to ${data.delivered ?? 0} device(s).` };
}
