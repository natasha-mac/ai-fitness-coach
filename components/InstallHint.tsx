"use client";

import { useState, useSyncExternalStore } from "react";

const DISMISS_KEY = "coach.installHintDismissed";

function subscribeToDisplayMode(callback: () => void) {
  const mq = window.matchMedia("(display-mode: standalone)");
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    ("standalone" in navigator &&
      (navigator as { standalone?: boolean }).standalone === true)
  );
}

export default function InstallHint() {
  // Server snapshot pretends we're installed so nothing flashes during hydration.
  const standalone = useSyncExternalStore(
    subscribeToDisplayMode,
    isStandalone,
    () => true
  );
  const [dismissed, setDismissed] = useState(
    () =>
      typeof window !== "undefined" &&
      localStorage.getItem(DISMISS_KEY) === "1"
  );

  if (standalone || dismissed) {
    return null;
  }

  return (
    <div className="mb-4 flex items-start gap-3 rounded-xl bg-brand-soft p-4 text-sm">
      <div className="flex-1">
        <p className="font-medium">Install me for reminders</p>
        <p className="mt-1 text-muted">
          Tap the <span className="font-medium">Share</span> button, then{" "}
          <span className="font-medium">Add to Home Screen</span>. Push
          reminders only work from the installed app.
        </p>
      </div>
      <button
        aria-label="Dismiss"
        className="-mr-1 -mt-1 p-2 text-muted"
        onClick={() => {
          localStorage.setItem(DISMISS_KEY, "1");
          setDismissed(true);
        }}
      >
        ✕
      </button>
    </div>
  );
}
