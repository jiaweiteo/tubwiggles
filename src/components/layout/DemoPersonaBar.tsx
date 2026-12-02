"use client";

import { useState } from "react";
import { useApp } from "@/components/providers/AppProviders";
import type { DemoPersonaHandle } from "@/lib/data/demoController";

const PERSONAS: Array<{ handle: DemoPersonaHandle; label: string; role: string }> = [
  { handle: "guest", label: "Guest", role: "Public browse" },
  { handle: "weilin", label: "@weilin", role: "Club Captain" },
  { handle: "marcus", label: "@marcus", role: "Pacer & Host" },
  { handle: "priya", label: "@priya", role: "Social Runner" },
];

export function DemoPersonaBar() {
  const { demoMode, user, switchDemoPersona } = useApp();
  const [busy, setBusy] = useState(false);

  if (!demoMode) return null;

  const activeHandle: DemoPersonaHandle =
    user?.handle === "weilin" || user?.handle === "marcus" || user?.handle === "priya"
      ? user.handle
      : "guest";

  async function onSwitch(handle: DemoPersonaHandle) {
    if (busy || handle === activeHandle) return;
    setBusy(true);
    try {
      await switchDemoPersona(handle);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="demo-bar" role="region" aria-label="Demo Mode persona switcher">
      <div className="demo-bar__inner">
        <span className="demo-bar__label">
          <span className="badge badge--warning">Demo Mode</span>
          <span>Local Singapore sandbox</span>
        </span>
        <div className="demo-bar__pills">
          {PERSONAS.map((p) => {
            const active = activeHandle === p.handle;
            return (
              <button
                key={p.handle}
                type="button"
                disabled={busy}
                className={`demo-pill ${active ? "demo-pill--active" : ""}`}
                onClick={() => void onSwitch(p.handle)}
                title={p.role}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
