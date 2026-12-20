"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  isSubscribed,
  pushSupported,
  subscribeToPush,
  unsubscribeFromPush,
} from "@/lib/push-client";

type Prefs = {
  morning_plan: boolean;
  workout: boolean;
  meal_nudge: boolean;
  evening: boolean;
};

const TOGGLES: { key: keyof Prefs; label: string; hint: string }[] = [
  { key: "morning_plan", label: "Morning plan", hint: "When tomorrow's plan is ready" },
  { key: "workout", label: "Workout time", hint: "A nudge at your training time" },
  { key: "meal_nudge", label: "Meal nudges", hint: "Only if a meal goes unlogged" },
  { key: "evening", label: "Evening catch-all", hint: "If you haven't logged anything" },
];

type PushState = "loading" | "off" | "on" | "denied" | "unsupported" | "needs_install";

export default function ReminderSettings({
  initialPrefs,
  initialQuietStart,
  initialQuietEnd,
  initialWorkoutTime,
  onboardingWorkoutPref,
}: {
  initialPrefs: Prefs;
  initialQuietStart: string;
  initialQuietEnd: string;
  initialWorkoutTime: string;
  onboardingWorkoutPref: string;
}) {
  const [pushState, setPushState] = useState<PushState>("loading");
  const [prefs, setPrefs] = useState<Prefs>(initialPrefs);
  const [quietStart, setQuietStart] = useState(initialQuietStart);
  const [quietEnd, setQuietEnd] = useState(initialQuietEnd);
  const [workoutTime, setWorkoutTime] = useState(initialWorkoutTime);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!pushSupported()) {
        if (!cancelled) setPushState("unsupported");
        return;
      }
      const standalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        (navigator as { standalone?: boolean }).standalone === true;
      const subscribed = await isSubscribed();
      if (cancelled) return;
      if (subscribed) setPushState("on");
      else if (!standalone && Notification.permission !== "granted")
        setPushState("needs_install");
      else setPushState(Notification.permission === "denied" ? "denied" : "off");
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function enablePush() {
    setBusy(true);
    setMsg(null);
    const result = await subscribeToPush();
    setBusy(false);
    if (result === "ok") {
      setPushState("on");
      setMsg("Notifications on. Tap “Send test” to check.");
    } else if (result === "denied") {
      setPushState("denied");
    } else if (result === "unsupported") {
      setPushState("unsupported");
    } else {
      setMsg("Couldn't turn on notifications — try again.");
    }
  }

  async function disablePush() {
    setBusy(true);
    await unsubscribeFromPush();
    setBusy(false);
    setPushState("off");
  }

  async function sendTest() {
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/push/test", { method: "POST" });
    setBusy(false);
    setMsg(
      res.ok
        ? "Sent! It should pop up in a moment."
        : "Couldn't send — make sure notifications are on."
    );
  }

  async function savePrefs(next: {
    prefs?: Prefs;
    quietStart?: string;
    quietEnd?: string;
    workoutTime?: string;
  }) {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    await supabase.from("reminder_prefs").upsert(
      {
        user_id: user.id,
        prefs: next.prefs ?? prefs,
        quiet_start: next.quietStart ?? quietStart,
        quiet_end: next.quietEnd ?? quietEnd,
        workout_time: (next.workoutTime ?? workoutTime) || null,
      },
      { onConflict: "user_id" }
    );
  }

  function toggle(key: keyof Prefs) {
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    void savePrefs({ prefs: next });
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Push enable card */}
      <div className="rounded-2xl bg-card p-5 shadow-sm">
        {pushState === "on" ? (
          <>
            <p className="font-medium">Notifications are on ✓</p>
            <div className="mt-3 flex gap-2">
              <button
                onClick={sendTest}
                disabled={busy}
                className="min-h-11 flex-1 rounded-xl bg-brand-soft px-4 text-sm font-medium disabled:opacity-60"
              >
                Send test
              </button>
              <button
                onClick={disablePush}
                disabled={busy}
                className="min-h-11 flex-1 rounded-xl border border-line px-4 text-sm font-medium disabled:opacity-60"
              >
                Turn off
              </button>
            </div>
          </>
        ) : pushState === "needs_install" ? (
          <>
            <p className="font-medium">Install the app first</p>
            <p className="mt-1 text-sm text-muted">
              On iPhone, notifications only work from the installed app. Tap the{" "}
              <span className="font-medium">Share</span> button in your browser,
              then <span className="font-medium">Add to Home Screen</span>, and
              open Coach from there.
            </p>
          </>
        ) : pushState === "denied" ? (
          <>
            <p className="font-medium">Notifications are blocked</p>
            <p className="mt-1 text-sm text-muted">
              To turn them on: iPhone Settings → Coach → Notifications → Allow.
            </p>
          </>
        ) : pushState === "unsupported" ? (
          <p className="text-sm text-muted">
            This browser doesn&apos;t support notifications. Everything else
            still works.
          </p>
        ) : pushState === "loading" ? (
          <p className="text-sm text-muted">Checking…</p>
        ) : (
          <>
            <p className="font-medium">Turn on reminders</p>
            <p className="mt-1 text-sm text-muted">
              Gentle nudges so nothing slips. You choose which, below.
            </p>
            <button
              onClick={enablePush}
              disabled={busy}
              className="btn-3d mt-3 min-h-12 w-full rounded-xl bg-brand font-bold text-white disabled:opacity-60"
            >
              {busy ? "…" : "Enable notifications"}
            </button>
          </>
        )}
        {msg && <p className="mt-3 text-sm text-muted">{msg}</p>}
      </div>

      {/* Toggles */}
      <div className="overflow-hidden rounded-2xl bg-card shadow-sm">
        {TOGGLES.map(({ key, label, hint }) => (
          <button
            key={key}
            onClick={() => toggle(key)}
            className="flex w-full items-center justify-between border-b border-line p-4 text-left last:border-0"
          >
            <span>
              <span className="font-medium">{label}</span>
              <span className="block text-xs text-muted">{hint}</span>
            </span>
            <span
              className={`relative h-6 w-11 shrink-0 rounded-full transition ${
                prefs[key] ? "bg-brand" : "bg-line"
              }`}
            >
              <span
                className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${
                  prefs[key] ? "left-[22px]" : "left-0.5"
                }`}
              />
            </span>
          </button>
        ))}
      </div>

      {/* Times */}
      <div className="flex flex-col gap-3 rounded-2xl bg-card p-5 shadow-sm">
        <label className="flex items-center justify-between gap-3">
          <span className="text-sm font-medium">Workout reminder time</span>
          <input
            type="time"
            value={workoutTime}
            onChange={(e) => {
              setWorkoutTime(e.target.value);
              void savePrefs({ workoutTime: e.target.value });
            }}
            className="min-h-11 w-32 rounded-xl border border-line bg-card px-3"
          />
        </label>
        {!workoutTime && onboardingWorkoutPref && (
          <p className="-mt-1 text-xs text-muted">
            You said you prefer {onboardingWorkoutPref}s — set a clock time here
            to get the nudge.
          </p>
        )}
        <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
          <span className="text-sm font-medium">Quiet hours</span>
          <div className="flex items-center gap-2">
            <input
              type="time"
              value={quietStart}
              onChange={(e) => {
                setQuietStart(e.target.value);
                void savePrefs({ quietStart: e.target.value });
              }}
              className="min-h-11 w-28 rounded-xl border border-line bg-card px-3"
            />
            <span className="text-muted">to</span>
            <input
              type="time"
              value={quietEnd}
              onChange={(e) => {
                setQuietEnd(e.target.value);
                void savePrefs({ quietEnd: e.target.value });
              }}
              className="min-h-11 w-28 rounded-xl border border-line bg-card px-3"
            />
          </div>
        </div>
        <p className="text-xs text-muted">
          No reminders during quiet hours. Weekly summaries are never pushed.
        </p>
      </div>
    </div>
  );
}
