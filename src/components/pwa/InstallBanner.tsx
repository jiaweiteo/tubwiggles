"use client";

import { Download, X } from "lucide-react";
import { useEffect, useState } from "react";
import { isIosNonStandalone } from "@/lib/pwa/pushClient";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "tubwiggles-install-dismissed";

export function InstallBanner() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosHint, setShowIosHint] = useState(false);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    let active = true;
    try {
      if (localStorage.getItem(DISMISS_KEY) === "1") {
        return;
      }
    } catch {
      // Ignore
    }

    if (isIosNonStandalone()) {
      queueMicrotask(() => {
        if (!active) return;
        setShowIosHint(true);
        setDismissed(false);
      });
    }

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setDismissed(false);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => {
      active = false;
      window.removeEventListener("beforeinstallprompt", onPrompt);
    };
  }, []);

  if (dismissed || (!deferredPrompt && !showIosHint)) return null;

  function dismiss() {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // Ignore
    }
  }

  async function install() {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    setDeferredPrompt(null);
    dismiss();
  }

  return (
    <div className="banner banner--info" style={{ marginBottom: 16 }}>
      <div className="row" style={{ flex: 1 }}>
        <Download size={18} />
        <span style={{ fontSize: 13 }}>
          {deferredPrompt
            ? "Install Tubwiggles for one-tap access and offline park/trail route cards."
            : "On iPhone/iPad (iOS 16.4+), tap Share -> Add to Home Screen for offline meetup cards and Web Push."}
        </span>
      </div>
      <div className="row">
        {deferredPrompt && (
          <button type="button" className="btn btn--primary btn--sm" onClick={() => void install()}>
            Install App
          </button>
        )}
        <button
          type="button"
          className="btn btn--ghost btn--icon"
          onClick={dismiss}
          aria-label="Dismiss install banner"
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
}
