"use client";

import { useRouter } from "next/navigation";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function dayParts(iso: string, today: string): { top: string; num: number } {
  const [y, m, d] = iso.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (iso === today) return { top: "Today", num: d };
  return { top: DAY_LABELS[dow], num: d };
}

/**
 * A horizontal strip of the last N days. Days with nothing logged get a soft
 * hollow dot — a gentle "you can still catch this up", never a guilt marker.
 */
export function DayStrip({
  dates,
  selected,
  today,
  emptyDates,
  onSelect,
}: {
  dates: string[];
  selected: string;
  today: string;
  emptyDates?: Set<string>;
  onSelect: (date: string) => void;
}) {
  return (
    <div className="-mx-4 overflow-x-auto px-4">
      <div className="flex gap-2">
        {dates.map((d) => {
          const { top, num } = dayParts(d, today);
          const active = d === selected;
          // Solid dot = a logged day (a little win); hollow = still open for
          // catch-up — gentle, never a guilt marker. No dots without data.
          const empty = emptyDates?.has(d) && d !== today;
          const logged = emptyDates ? !emptyDates.has(d) : false;
          return (
            <button
              key={d}
              onClick={() => onSelect(d)}
              className={`flex min-h-14 min-w-12 flex-1 flex-col items-center justify-center rounded-xl border text-xs transition ${
                active
                  ? "border-brand bg-brand font-bold text-white"
                  : "border-line bg-card text-muted"
              }`}
            >
              <span>{top}</span>
              <span className={`text-sm ${active ? "" : "text-foreground"}`}>
                {num}
              </span>
              <span
                aria-hidden="true"
                className={`mt-0.5 h-1.5 w-1.5 rounded-full ${
                  logged
                    ? active
                      ? "bg-white"
                      : "bg-brand"
                    : empty
                      ? active
                        ? "border border-white/70"
                        : "border border-line"
                      : "bg-transparent"
                }`}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** DayStrip that navigates the Today screen (`/today?date=…`). */
export default function DayStripNav({
  dates,
  selected,
  today,
  emptyDates,
}: {
  dates: string[];
  selected: string;
  today: string;
  emptyDates?: string[];
}) {
  const router = useRouter();
  return (
    <DayStrip
      dates={dates}
      selected={selected}
      today={today}
      emptyDates={new Set(emptyDates ?? [])}
      onSelect={(d) =>
        router.push(d === today ? "/today" : `/today?date=${d}`)
      }
    />
  );
}
