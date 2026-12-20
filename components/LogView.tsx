"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { config } from "@/lib/config";
import { daysBefore, weekDatesFrom, weekStart } from "@/lib/dates";
import { downscaleImage } from "@/lib/images";
import { buildPhotoPath, PHOTOS_BUCKET } from "@/lib/photos";
import { DayStrip } from "@/components/DayStrip";
import {
  mealTotals,
  sleepHours,
  type MealItem,
  type MealLogPayload,
} from "@/lib/logs";

type Log = {
  id: string;
  log_date: string;
  type: string;
  payload: MealLogPayload & {
    weight_kg?: number;
    text?: string;
    hours?: number;
    quality?: number | null;
    glasses?: number;
  };
  ai_status: string;
  photo_id: string | null;
  created_at: string;
};

const QUEUED_MSG =
  "Saved! I couldn't read it right now, so I'll process it tonight — your log is safe.";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function dayLabel(iso: string, today: string): string {
  if (iso === today) return "Today";
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const [ty, tm, td] = today.split("-").map(Number);
  const diff = Math.round(
    (Date.UTC(ty, tm - 1, td) - date.getTime()) / 86_400_000
  );
  if (diff === 1) return "Yesterday";
  return `${DAY_LABELS[date.getUTCDay()]} ${d}/${m}`;
}

type PeriodEvent = {
  id: string;
  log_date: string;
  payload: { event: "start" | "end"; flow?: string };
};

export default function LogView({
  userId,
  today,
  initialDate,
  initialLogs,
  cycleEnabled,
  initialPeriodEvents,
}: {
  userId: string;
  today: string;
  initialDate: string;
  initialLogs: Log[];
  cycleEnabled: boolean;
  initialPeriodEvents: PeriodEvent[];
}) {
  const router = useRouter();
  const [periodEvents, setPeriodEvents] = useState<PeriodEvent[]>(initialPeriodEvents);
  const [logs, setLogs] = useState<Log[]>(initialLogs);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [mealText, setMealText] = useState("");
  const [weight, setWeight] = useState("");
  const [bedTime, setBedTime] = useState("23:00");
  const [wakeTime, setWakeTime] = useState("07:00");
  const [quality, setQuality] = useState<number | null>(null);
  const [activity, setActivity] = useState("");
  // The date new entries attach to — defaults to today, can be backdated (FR-4.6+).
  const [logDate, setLogDate] = useState(initialDate);
  const [histTab, setHistTab] = useState<"meals" | "workouts">("meals");
  // 0 = week containing today, 1 = the week before (so nothing ever vanishes).
  const [histWeek, setHistWeek] = useState(0);
  const cameraRef = useRef<HTMLInputElement>(null);

  const stripDates = Array.from({ length: 7 }, (_, i) => daysBefore(today, 6 - i));
  const backdating = logDate !== today;
  const dateWord = dayLabel(logDate, today);

  const editingLog = editingId ? logs.find((l) => l.id === editingId) : null;

  function startEditing(id: string) {
    setEditingId(id);
    // The editor renders near the top so it's never buried below history.
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function refreshLog(id: string) {
    const supabase = createClient();
    const { data } = await supabase
      .from("logs")
      .select("id, log_date, type, payload, ai_status, photo_id, created_at")
      .eq("id", id)
      .single();
    if (data) {
      setLogs((ls) => ls.map((l) => (l.id === id ? (data as Log) : l)));
    }
  }

  async function onPhotoPick(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy("photo");
    setError(null);
    setNotice(null);
    const supabase = createClient();
    try {
      const blob = await downscaleImage(
        file,
        config.images.maxDimensionPx,
        config.images.jpegQuality
      );
      const path = buildPhotoPath(userId, "meal");
      const { error: upErr } = await supabase.storage
        .from(PHOTOS_BUCKET)
        .upload(path, blob, { contentType: "image/jpeg" });
      if (upErr) throw upErr;

      const archiveAfter = new Date(
        Date.now() + config.retention.mealPhotoArchiveDays * 86_400_000
      )
        .toISOString()
        .slice(0, 10);
      const { data: photo, error: phErr } = await supabase
        .from("photos")
        .insert({
          user_id: userId,
          kind: "meal",
          storage_path: path,
          archive_after: archiveAfter,
        })
        .select("id")
        .single();
      if (phErr || !photo) throw phErr;

      // Log persists BEFORE the AI is asked anything (NFR-5).
      const payload: MealLogPayload = { slot: "", items: [] };
      const { data: log, error: logErr } = await supabase
        .from("logs")
        .insert({
          user_id: userId,
          log_date: logDate,
          type: "meal",
          source: "photo",
          ai_status: "pending",
          photo_id: photo.id,
          payload,
        })
        .select("id, log_date, type, payload, ai_status, photo_id, created_at")
        .single();
      if (logErr || !log) throw logErr;
      setLogs((ls) => [log as Log, ...ls]);

      const res = await fetch("/api/log/meal-photo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ logId: log.id }),
      });
      if (res.ok) {
        await refreshLog(log.id);
        setEditingId(log.id);
      } else {
        setNotice(QUEUED_MSG);
      }
    } catch {
      setError("That photo didn't go through — your meal isn't lost, try again.");
    } finally {
      setBusy(null);
    }
  }

  async function onTextLog() {
    const text = mealText.trim();
    if (!text) return;
    setBusy("text");
    setError(null);
    setNotice(null);
    const supabase = createClient();
    try {
      const payload: MealLogPayload = { slot: "", items: [], raw_text: text };
      const { data: log, error: logErr } = await supabase
        .from("logs")
        .insert({
          user_id: userId,
          log_date: logDate,
          type: "meal",
          source: "text",
          ai_status: "pending",
          payload,
        })
        .select("id, log_date, type, payload, ai_status, photo_id, created_at")
        .single();
      if (logErr || !log) throw logErr;
      setLogs((ls) => [log as Log, ...ls]);
      setMealText("");

      const res = await fetch("/api/log/meal-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ logId: log.id }),
      });
      if (res.ok) {
        await refreshLog(log.id);
        setEditingId(log.id);
      } else {
        setNotice(QUEUED_MSG);
      }
    } catch {
      setError("Couldn't save that — check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  async function onWeightLog() {
    const w = Number(weight);
    if (!w || w < 20 || w > 300) {
      setError("That weight doesn't look right — try again?");
      return;
    }
    setBusy("weight");
    setError(null);
    const supabase = createClient();
    const { data: log, error: logErr } = await supabase
      .from("logs")
      .insert({
        user_id: userId,
        log_date: logDate,
        type: "weight",
        source: "tap",
        ai_status: "none",
        payload: { weight_kg: w },
      })
      .select("id, log_date, type, payload, ai_status, photo_id, created_at")
      .single();
    setBusy(null);
    if (logErr || !log) {
      setError("Couldn't save — try again.");
      return;
    }
    setLogs((ls) => [log as Log, ...ls]);
    setWeight("");
  }

  async function onSleepLog() {
    setBusy("sleep");
    setError(null);
    const supabase = createClient();
    const { data: log, error: err } = await supabase
      .from("logs")
      .insert({
        user_id: userId,
        log_date: logDate,
        type: "sleep",
        source: "tap",
        ai_status: "none",
        payload: {
          bed_time: bedTime,
          wake_time: wakeTime,
          quality,
          hours: sleepHours(bedTime, wakeTime),
        },
      })
      .select("id, log_date, type, payload, ai_status, photo_id, created_at")
      .single();
    setBusy(null);
    if (err || !log) {
      setError("Couldn't save — try again.");
      return;
    }
    setLogs((ls) => [log as Log, ...ls.filter((l) => !(l.type === "sleep" && l.log_date === logDate))]);
    setQuality(null);
    setNotice("Sleep logged 🌙");
    setTimeout(() => setNotice(null), 2000);
  }

  async function onActivityLog() {
    const text = activity.trim();
    if (!text) return;
    setBusy("activity");
    setError(null);
    const supabase = createClient();
    const { data: log, error: err } = await supabase
      .from("logs")
      .insert({
        user_id: userId,
        log_date: logDate,
        type: "activity",
        source: "tap",
        ai_status: "none",
        payload: { text },
      })
      .select("id, log_date, type, payload, ai_status, photo_id, created_at")
      .single();
    setBusy(null);
    if (err || !log) {
      setError("Couldn't save — try again.");
      return;
    }
    setLogs((ls) => [log as Log, ...ls]);
    setActivity("");
  }

  async function onDelete(log: Log) {
    if (!confirm("Delete this log?")) return;
    const supabase = createClient();
    if (log.photo_id) {
      const { data: photo } = await supabase
        .from("photos")
        .select("storage_path")
        .eq("id", log.photo_id)
        .single();
      if (photo) {
        await supabase.storage.from(PHOTOS_BUCKET).remove([photo.storage_path]);
      }
      await supabase.from("photos").delete().eq("id", log.photo_id);
    }
    await supabase.from("logs").delete().eq("id", log.id);
    setLogs((ls) => ls.filter((l) => l.id !== log.id));
  }

  async function deletePeriodEvent(id: string) {
    if (!confirm("Delete this period entry?")) return;
    const supabase = createClient();
    await supabase.from("logs").delete().eq("id", id);
    setPeriodEvents((evs) => evs.filter((e) => e.id !== id));
  }

  async function saveMealEdit(log: Log, payload: MealLogPayload) {
    const supabase = createClient();
    const confirmed: MealLogPayload = {
      ...payload,
      confirmed: true,
      question: undefined,
    };
    // Saving by hand also settles a stuck "waiting for AI" log (NFR-5 escape
    // hatch): once confirmed, the nightly batch won't touch it.
    const { error: err } = await supabase
      .from("logs")
      .update({ payload: confirmed, ai_status: "processed" })
      .eq("id", log.id);
    if (err) {
      setError("Couldn't save — try again.");
      return;
    }
    setLogs((ls) =>
      ls.map((l) =>
        l.id === log.id
          ? { ...l, payload: confirmed as never, ai_status: "processed" }
          : l
      )
    );
    setEditingId(null);
  }

  const byDay = (d: string) => logs.filter((l) => l.log_date === d);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Log</h1>

      {/* Which day am I logging for? Tap a day to backdate (FR-4.6+). */}
      <DayStrip
        dates={stripDates}
        selected={logDate}
        today={today}
        onSelect={setLogDate}
      />
      {backdating && (
        <div className="-mt-1 flex items-center justify-between rounded-xl border border-brand/40 bg-brand-soft px-3 py-2 text-sm">
          <span>
            Logging for <span className="font-medium">{dateWord}</span>
          </span>
          <button onClick={() => setLogDate(today)} className="font-medium text-brand">
            Back to today
          </button>
        </div>
      )}

      {editingLog && editingLog.type === "meal" && (
        <MealEditor
          key={editingLog.id}
          payload={editingLog.payload}
          onSave={(p) => saveMealEdit(editingLog, p)}
          onCancel={() => setEditingId(null)}
        />
      )}

      <button
        onClick={() => cameraRef.current?.click()}
        disabled={busy !== null}
        className="btn-3d min-h-14 rounded-2xl bg-brand font-bold text-white disabled:opacity-70"
      >
        {busy === "photo"
          ? "Reading your meal…"
          : `📸 Photograph a meal${backdating ? ` (${dateWord})` : ""}`}
      </button>
      <p className="-mt-2 text-center text-xs text-muted">
        {backdating
          ? "Snap it now or pick the photo you took that day from your library."
          : "Keep your hand beside the plate — it's my measuring tape."}
      </p>
      {/* No `capture` attr: iOS then offers Camera OR photo library — the
          library matters for catch-up (photos taken days ago). */}
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={onPhotoPick}
      />

      <div className="flex gap-2">
        <input
          className="min-h-12 w-full min-w-0 rounded-xl border border-line bg-card px-3"
          placeholder={
            backdating
              ? `…or type what you ate ${dateWord}`
              : "…or type it: 2 rotis, dal, a Coke"
          }
          value={mealText}
          onChange={(e) => setMealText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && onTextLog()}
        />
        <button
          onClick={onTextLog}
          disabled={busy !== null || !mealText.trim()}
          className="btn-3d min-h-12 shrink-0 rounded-xl bg-brand px-4 font-bold text-white disabled:opacity-50"
        >
          {busy === "text" ? "…" : "Log"}
        </button>
      </div>

      <div className="flex items-center gap-2 rounded-2xl bg-card p-4 shadow-sm">
        <span className="text-sm font-medium">
          Weight{backdating ? ` — ${dateWord}` : " today"}
        </span>
        <input
          type="number"
          inputMode="decimal"
          className="min-h-11 w-24 rounded-xl border border-line bg-card px-3"
          placeholder="60.2"
          value={weight}
          onChange={(e) => setWeight(e.target.value)}
        />
        <span className="text-sm text-muted">kg</span>
        <button
          onClick={onWeightLog}
          disabled={busy !== null || !weight}
          className="ml-auto min-h-11 rounded-xl bg-brand-soft px-4 text-sm font-medium disabled:opacity-50"
        >
          Save
        </button>
      </div>

      <div className="flex flex-col gap-3 rounded-2xl bg-card p-4 shadow-sm">
        <p className="text-sm font-medium">
          {backdating ? `Sleep — night ending ${dateWord}` : "Sleep last night"}
        </p>
        <div className="flex items-end gap-2">
          <label className="flex min-w-0 flex-1 flex-col text-xs text-muted">
            Bed
            <input
              type="time"
              value={bedTime}
              onChange={(e) => setBedTime(e.target.value)}
              className="mt-1 min-h-11 w-full min-w-0 appearance-none rounded-xl border border-line bg-card px-2"
            />
          </label>
          <label className="flex min-w-0 flex-1 flex-col text-xs text-muted">
            Wake
            <input
              type="time"
              value={wakeTime}
              onChange={(e) => setWakeTime(e.target.value)}
              className="mt-1 min-h-11 w-full min-w-0 appearance-none rounded-xl border border-line bg-card px-2"
            />
          </label>
          <span className="pb-2 text-sm text-muted">
            {sleepHours(bedTime, wakeTime)}h
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted">Quality</span>
          {[1, 2, 3, 4, 5].map((q) => (
            <button
              key={q}
              onClick={() => setQuality(quality === q ? null : q)}
              className={`h-9 w-9 rounded-full border text-sm ${
                quality === q
                  ? "border-brand bg-brand-soft font-medium"
                  : "border-line text-muted"
              }`}
            >
              {q}
            </button>
          ))}
          <button
            onClick={onSleepLog}
            disabled={busy !== null}
            className="ml-auto min-h-11 rounded-xl bg-brand-soft px-4 text-sm font-medium disabled:opacity-50"
          >
            {busy === "sleep" ? "…" : "Save"}
          </button>
        </div>
      </div>

      <div className="flex gap-2">
        <input
          className="min-h-12 w-full min-w-0 rounded-xl border border-line bg-card px-3"
          placeholder="Activity note: 8k steps, evening walk…"
          value={activity}
          onChange={(e) => setActivity(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && onActivityLog()}
        />
        <button
          onClick={onActivityLog}
          disabled={busy !== null || !activity.trim()}
          className="btn-3d min-h-12 shrink-0 rounded-xl bg-brand px-4 font-bold text-white disabled:opacity-50"
        >
          {busy === "activity" ? "…" : "Log"}
        </button>
      </div>

      {notice && <p className="rounded-xl bg-brand-soft p-3 text-sm">{notice}</p>}
      {error && (
        <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}

      {cycleEnabled && (
        <div className="rounded-2xl bg-card p-4 shadow-sm">
          <p className="font-medium">Period history</p>
          {periodEvents.length === 0 ? (
            <p className="mt-1 text-xs text-muted">
              No period entries yet. Log one from the Today screen or by voice.
            </p>
          ) : (
            <ul className="mt-2 flex flex-col">
              {periodEvents.map((e) => (
                <li
                  key={e.id}
                  className="flex items-center justify-between gap-3 border-b border-line py-2 text-sm last:border-0"
                >
                  <span>
                    {dayLabel(e.log_date, today)} ·{" "}
                    <span className="capitalize">
                      {e.payload.event === "start" ? "period started" : "period ended"}
                    </span>
                    {e.payload.flow && (
                      <span className="text-muted"> · {e.payload.flow} flow</span>
                    )}
                  </span>
                  <button
                    onClick={() => deletePeriodEvent(e.id)}
                    className="shrink-0 text-xs font-medium text-red-600 dark:text-red-400"
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* History (Mon–Sun weeks with a pager), split into meals and workouts
          (FR-7). The pager means a backdated log can never silently vanish. */}
      <div className="mt-2">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-medium">History</h2>
          <div className="flex items-center gap-1 text-sm">
            <button
              aria-label="Previous week"
              onClick={() => setHistWeek((w) => Math.min(3, w + 1))}
              disabled={histWeek >= 3}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-line disabled:opacity-30"
            >
              ‹
            </button>
            <span className="min-w-20 text-center text-xs text-muted">
              {histWeek === 0 ? "This week" : histWeek === 1 ? "Last week" : `${histWeek} weeks ago`}
            </span>
            <button
              aria-label="Next week"
              onClick={() => setHistWeek((w) => Math.max(0, w - 1))}
              disabled={histWeek === 0}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-line disabled:opacity-30"
            >
              ›
            </button>
          </div>
        </div>
        <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-card p-1 shadow-sm">
          {(["meals", "workouts"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setHistTab(t)}
              className={`min-h-10 rounded-lg text-sm font-medium capitalize transition ${
                histTab === t ? "bg-brand text-white" : "text-muted"
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-4">
          {weekDatesFrom(daysBefore(weekStart(today), histWeek * 7))
            .filter((d) => d <= today)
            .reverse()
            .map((date) => {
              const all = byDay(date);
              const dayLogs = all.filter((l) =>
                histTab === "meals" ? l.type === "meal" : l.type === "workout"
              );
              const extras = all
                .filter((l) =>
                  ["weight", "sleep", "water", "activity", "note"].includes(l.type)
                )
                .map((l) =>
                  l.type === "weight"
                    ? `weight ${l.payload.weight_kg}kg`
                    : l.type === "sleep"
                      ? `sleep ${l.payload.hours ?? "?"}h`
                      : l.type === "water"
                        ? `${l.payload.glasses} glass${(l.payload.glasses ?? 0) > 1 ? "es" : ""} water`
                        : l.payload.text ?? ""
                )
                .filter(Boolean);
              return (
                <section key={date} className="flex flex-col gap-2">
                  <div className="flex items-baseline justify-between">
                    <h3 className="text-sm font-medium text-muted">
                      {dayLabel(date, today)}
                    </h3>
                    {date !== today && (
                      <button
                        onClick={() => setLogDate(date)}
                        className="text-xs font-medium text-brand"
                        aria-label={`Log something for ${dayLabel(date, today)}`}
                      >
                        + Add to this day
                      </button>
                    )}
                  </div>
                  {dayLogs.length === 0 ? (
                    histTab === "workouts" ? (
                      <button
                        onClick={() =>
                          router.push(date === today ? "/today" : `/today?date=${date}`)
                        }
                        className="w-fit text-xs text-muted underline decoration-line underline-offset-2"
                      >
                        No workout logged — open the day to tick it off
                      </button>
                    ) : (
                      <p className="text-xs text-muted">No meals logged.</p>
                    )
                  ) : (
                    dayLogs.map((log) => (
                      <LogCard
                        key={log.id}
                        log={log}
                        onEdit={
                          log.type === "workout"
                            ? () =>
                                router.push(
                                  date === today ? "/today" : `/today?date=${date}`
                                )
                            : () => startEditing(log.id)
                        }
                        onDelete={() => onDelete(log)}
                      />
                    ))
                  )}
                  {extras.length > 0 && (
                    <p className="text-xs text-muted">Also: {extras.join(" · ")}</p>
                  )}
                </section>
              );
            })}
        </div>
      </div>
    </div>
  );
}

function LogCard({
  log,
  onEdit,
  onDelete,
}: {
  log: Log;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const time = new Date(log.created_at).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });

  let body: React.ReactNode;
  let editable = false;
  if (log.type === "meal") {
    editable = true;
    if (log.ai_status === "pending") {
      body = (
        <p className="text-sm text-muted">
          {log.payload.raw_text ? `"${log.payload.raw_text}" — ` : "Photo meal — "}
          waiting for AI. It&apos;ll be read tonight, or tap Edit to fill it in
          yourself now.
        </p>
      );
    } else {
      const totals = mealTotals(log.payload.items ?? []);
      body = (
        <>
          <p className="text-sm">
            {(log.payload.items ?? []).map((i) => i.name).join(", ") || "Meal"}
          </p>
          <p className="text-xs text-muted">
            {log.payload.slot && <span className="capitalize">{log.payload.slot} · </span>}
            {Math.round(totals.calories)} kcal · P{Math.round(totals.protein_g)} C
            {Math.round(totals.carbs_g)} F{Math.round(totals.fat_g)}
            {log.payload.confirmed === false && " · tap Edit to confirm"}
          </p>
          {log.payload.question && (
            <p className="mt-1 rounded-lg bg-brand-soft px-2 py-1 text-xs">
              🤔 {log.payload.question}
            </p>
          )}
        </>
      );
    }
  } else if (log.type === "weight") {
    body = <p className="text-sm">Weight: {log.payload.weight_kg} kg</p>;
  } else if (log.type === "sleep") {
    body = (
      <p className="text-sm">
        Sleep: {log.payload.hours ?? "?"}h
        {log.payload.quality ? ` · quality ${log.payload.quality}/5` : ""}
      </p>
    );
  } else if (log.type === "water") {
    body = <p className="text-sm">Water: {log.payload.glasses} glasses</p>;
  } else if (log.type === "workout") {
    editable = true; // Edit opens that day's full workout view.
    const w = log.payload as unknown as {
      title?: string;
      note?: string;
      exercises?: { name: string; done: boolean; sets: number; reps: string; weight_kg: number | null }[];
    };
    const done = (w.exercises ?? []).filter((e) => e.done);
    body = (
      <>
        <p className="text-sm font-medium">{w.title || "Workout"}</p>
        {done.length > 0 ? (
          <ul className="mt-1 flex flex-col gap-0.5 text-xs text-muted">
            {done.map((e, i) => (
              <li key={i}>
                {e.name} — {e.sets}×{e.reps}
                {e.weight_kg ? ` @ ${e.weight_kg}kg` : ""}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted">
            No exercises ticked yet — tap Edit to catch it up.
          </p>
        )}
        {w.note && <p className="mt-1 text-xs italic text-muted">“{w.note}”</p>}
      </>
    );
  } else {
    body = <p className="text-sm">{log.payload.text}</p>;
  }

  return (
    <div className="rounded-2xl bg-card p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">{body}</div>
        <span className="shrink-0 text-xs text-muted">{time}</span>
      </div>
      <div className="mt-2 flex gap-3 text-xs font-medium">
        {editable && (
          <button onClick={onEdit} className="text-brand">
            Edit
          </button>
        )}
        <button onClick={onDelete} className="text-red-600 dark:text-red-400">
          Delete
        </button>
      </div>
    </div>
  );
}

function MealEditor({
  payload,
  onSave,
  onCancel,
}: {
  payload: MealLogPayload;
  onSave: (p: MealLogPayload) => void;
  onCancel: () => void;
}) {
  const [items, setItems] = useState<MealItem[]>(
    payload.items?.length
      ? payload.items
      : [{ name: "", portion: "", calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 }]
  );
  const [slot, setSlot] = useState(payload.slot || "snack");
  const [lookupBusy, setLookupBusy] = useState<number | null>(null);
  const [lookupNote, setLookupNote] = useState<Record<number, string>>({});

  function patch(i: number, p: Partial<MealItem>) {
    setItems((arr) => arr.map((it, j) => (j === i ? { ...it, ...p } : it)));
  }

  // Live web lookup for exact branded/restaurant nutrition (on-demand so the
  // normal logging path stays fast). Overwrites just this item's numbers.
  async function lookUp(i: number) {
    const item = items[i];
    if (!item.name.trim() || lookupBusy !== null) return;
    setLookupBusy(i);
    setLookupNote((n) => ({ ...n, [i]: "" }));
    try {
      const res = await fetch("/api/log/lookup-nutrition", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: item.name,
          portion: item.portion || undefined,
          // The original text/voice ("…from California Burrito") often names
          // the restaurant the item name dropped — feed it to the search.
          context: payload.raw_text || undefined,
        }),
      });
      if (res.ok) {
        const { item: found } = await res.json();
        patch(i, {
          name: found.name || item.name,
          portion: found.portion || item.portion,
          calories: found.calories,
          protein_g: found.protein_g,
          carbs_g: found.carbs_g,
          fat_g: found.fat_g,
        });
        setLookupNote((n) => ({
          ...n,
          [i]: `Updated from the web${found.source_note ? ` · ${found.source_note}` : ""}`,
        }));
      } else {
        const { error } = await res.json().catch(() => ({ error: "" }));
        setLookupNote((n) => ({
          ...n,
          [i]:
            error === "cap"
              ? "Daily AI limit reached — try again tomorrow."
              : "Couldn't look that up — check the name and retry.",
        }));
      }
    } catch {
      setLookupNote((n) => ({ ...n, [i]: "Network hiccup — try again." }));
    } finally {
      setLookupBusy(null);
    }
  }

  const totals = mealTotals(items);

  return (
    <div className="rounded-2xl border-2 border-brand bg-card p-4 shadow-sm">
      <p className="font-medium">Check my reading — correct anything</p>
      {payload.raw_text && (
        <p className="mt-1 text-xs italic text-muted">
          You said: &ldquo;{payload.raw_text}&rdquo;
        </p>
      )}
      {payload.question && (
        <p className="mt-2 rounded-lg bg-brand-soft px-3 py-2 text-sm">
          🤔 {payload.question}
          <span className="block text-xs text-muted">
            (fix the items below to answer)
          </span>
        </p>
      )}

      <div className="mt-3 flex gap-2">
        {["breakfast", "lunch", "snack", "dinner"].map((s) => (
          <button
            key={s}
            onClick={() => setSlot(s)}
            className={`min-h-9 rounded-lg border px-2.5 text-xs capitalize ${
              slot === s ? "border-brand bg-brand-soft font-medium" : "border-line"
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      {items.map((item, i) => (
        <div key={i} className="mt-3 rounded-xl border border-line p-3">
          <div className="flex gap-2">
            <input
              className="min-h-10 w-full min-w-0 rounded-lg border border-line bg-card px-2 text-sm"
              placeholder="Dish"
              value={item.name}
              onChange={(e) => patch(i, { name: e.target.value })}
            />
            <input
              className="min-h-10 w-28 shrink-0 rounded-lg border border-line bg-card px-2 text-sm"
              placeholder="portion"
              value={item.portion}
              onChange={(e) => patch(i, { portion: e.target.value })}
            />
          </div>
          <div className="mt-2 grid grid-cols-4 gap-2">
            {(
              [
                ["kcal", "calories"],
                ["P g", "protein_g"],
                ["C g", "carbs_g"],
                ["F g", "fat_g"],
              ] as const
            ).map(([label, key]) => (
              <label key={key} className="flex flex-col text-xs text-muted">
                {label}
                <input
                  type="number"
                  inputMode="decimal"
                  className="mt-1 min-h-9 w-full min-w-0 rounded-lg border border-line bg-card px-1.5 text-sm"
                  value={item[key]}
                  onChange={(e) => patch(i, { [key]: Number(e.target.value) || 0 })}
                />
              </label>
            ))}
          </div>
          <div className="mt-2 flex items-center gap-3">
            <button
              type="button"
              disabled={lookupBusy !== null || !item.name.trim()}
              onClick={() => lookUp(i)}
              className="text-xs font-medium text-brand disabled:opacity-40"
            >
              {lookupBusy === i
                ? "Searching the web…"
                : "🔍 Look up exact nutrition online"}
            </button>
            {items.length > 1 && (
              <button
                className="ml-auto text-xs font-medium text-red-600 dark:text-red-400"
                onClick={() => setItems((arr) => arr.filter((_, j) => j !== i))}
              >
                Remove item
              </button>
            )}
          </div>
          {lookupNote[i] && (
            <p className="mt-1 text-xs text-muted">{lookupNote[i]}</p>
          )}
        </div>
      ))}

      <button
        className="mt-3 text-sm font-medium text-brand"
        onClick={() =>
          setItems((arr) => [
            ...arr,
            { name: "", portion: "", calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
          ])
        }
      >
        + Add item
      </button>

      <p className="mt-3 text-sm text-muted">
        Total: {Math.round(totals.calories)} kcal · P{Math.round(totals.protein_g)} C
        {Math.round(totals.carbs_g)} F{Math.round(totals.fat_g)}
      </p>

      <div className="mt-3 flex gap-2">
        <button
          onClick={onCancel}
          className="min-h-11 flex-1 rounded-xl border border-line bg-card text-sm font-medium"
        >
          Cancel
        </button>
        <button
          onClick={() => onSave({ ...payload, slot, items })}
          className="btn-3d min-h-11 flex-[2] rounded-xl bg-brand text-sm font-bold text-white"
        >
          Looks right ✓
        </button>
      </div>
    </div>
  );
}
