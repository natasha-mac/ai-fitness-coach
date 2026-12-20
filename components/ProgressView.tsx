"use client";

import { useState } from "react";
import {
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { daysBefore, weekDatesFrom, weekStart } from "@/lib/dates";
import type { StreakStats } from "@/lib/streaks";
import type { LevelInfo } from "@/lib/xp";
import {
  adherence,
  averageSleep,
  calorieSeries,
  weightChange,
  weightSeries,
  type LogRow,
  type PlanRow,
} from "@/lib/progress";
import { mealTotals, type MealLogPayload } from "@/lib/logs";
import type { DailyPlanT } from "@/lib/ai/schemas";
import SummaryCard from "@/components/SummaryCard";

type Tab = "day" | "week" | "month";

export default function ProgressView({
  today,
  plans,
  logs,
  streak,
  level,
  baselinePhotos,
  latestPhotos,
}: {
  today: string;
  plans: PlanRow[];
  logs: LogRow[];
  streak: StreakStats;
  level: LevelInfo;
  baselinePhotos: Record<string, string>;
  latestPhotos: Record<string, string>;
}) {
  const [tab, setTab] = useState<Tab>("week");

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Progress</h1>

      <LevelCard level={level} />
      <StreakCard streak={streak} logs={logs} today={today} />

      <div className="grid grid-cols-3 gap-1 rounded-xl bg-card p-1 shadow-sm">
        {(["day", "week", "month"] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`min-h-10 rounded-lg text-sm font-medium capitalize transition ${
              tab === t ? "bg-brand text-white" : "text-muted"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "day" && <DayView today={today} plans={plans} logs={logs} />}
      {tab === "week" && <PeriodView period="week" today={today} plans={plans} logs={logs} />}
      {tab === "month" && (
        <PeriodView
          period="month"
          today={today}
          plans={plans}
          logs={logs}
          baselinePhotos={baselinePhotos}
          latestPhotos={latestPhotos}
        />
      )}
    </div>
  );
}

const WEEK_LABELS = ["M", "T", "W", "T", "F", "S", "S"];

function LevelCard({ level }: { level: LevelInfo }) {
  const pct =
    level.span && level.span > 0
      ? Math.min(100, Math.round((level.intoLevel / level.span) * 100))
      : 100;
  return (
    <div className="rounded-2xl bg-card p-5 shadow-sm">
      <div className="flex items-center gap-4">
        <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl bg-brand-soft">
          <span className="text-[10px] font-medium text-muted">LVL</span>
          <span className="text-xl font-bold leading-none">{level.level}</span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-lg font-bold">{level.name}</p>
          <p className="text-xs text-muted">{level.total} XP earned</p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-brand-soft">
            <div
              className="h-full rounded-full bg-brand transition-all"
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="mt-1 text-xs text-muted">
            {level.toNext != null
              ? `${level.toNext} XP to level ${level.level + 1}`
              : "Top level reached — legendary 🏆"}
          </p>
        </div>
      </div>
      <p className="mt-3 text-xs text-muted">
        Every meal, workout, and log earns XP. Win each day&apos;s goal and watch
        your level climb — no pressure, just progress. 💛
      </p>
    </div>
  );
}

function StreakCard({
  streak,
  logs,
  today,
}: {
  streak: StreakStats;
  logs: LogRow[];
  today: string;
}) {
  const loggedDates = new Set(logs.map((l) => l.log_date));
  const week = weekDatesFrom(weekStart(today));

  return (
    <div className="rounded-2xl bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <div>
          <p className={`font-bold ${streak.current >= 2 ? "text-lg text-gold" : ""}`}>
            {streak.current >= 2
              ? `🔥 ${streak.current}-day streak`
              : streak.current === 1
                ? "🌱 Day 1 — nice start"
                : "Every day is a fresh start"}
          </p>
          <p className="text-xs text-muted">
            {streak.best > 1
              ? `Best ever: ${streak.best} days`
              : "Log anything — a meal, water, sleep — and the day counts"}
          </p>
        </div>
        <div className="flex gap-1.5">
          {week.map((d, i) => {
            const future = d > today;
            const logged = loggedDates.has(d);
            return (
              <span key={d} className="flex flex-col items-center gap-1">
                <span className="text-[10px] text-muted">{WEEK_LABELS[i]}</span>
                <span
                  aria-label={`${d}: ${future ? "upcoming" : logged ? "logged" : "not logged"}`}
                  className={`flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold text-white ${
                    future
                      ? "border border-line"
                      : logged
                        ? "bg-brand"
                        : "border border-line bg-brand-soft"
                  }`}
                >
                  {!future && logged ? (
                    <span className="animate-pop inline-block">✓</span>
                  ) : (
                    ""
                  )}
                </span>
              </span>
            );
          })}
        </div>
      </div>
      <p className="mt-2 text-xs text-muted">
        Missed a day? Backdating it repairs your streak — life happens. 💛
      </p>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl bg-card p-4 shadow-sm">
      <p className="text-xl font-semibold">{value}</p>
      <p className="text-xs text-muted">{label}</p>
      {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
    </div>
  );
}

function DayView({
  today,
  plans,
  logs,
}: {
  today: string;
  plans: PlanRow[];
  logs: LogRow[];
}) {
  const plan = plans.find((p) => p.plan_date === today)?.plan as DailyPlanT | undefined;
  const dayMeals = logs.filter((l) => l.type === "meal" && l.log_date === today);
  const eaten = dayMeals.reduce(
    (s, l) => {
      const t = mealTotals((l.payload as MealLogPayload).items ?? []);
      return {
        cal: s.cal + t.calories,
        p: s.p + t.protein_g,
        c: s.c + t.carbs_g,
        f: s.f + t.fat_g,
      };
    },
    { cal: 0, p: 0, c: 0, f: 0 }
  );
  const target = plan?.targets;
  const workoutDone = logs.some(
    (l) =>
      l.type === "workout" &&
      l.log_date === today &&
      (l.payload as { exercises?: { done: boolean }[] }).exercises?.some((e) => e.done)
  );

  if (!target) {
    return <p className="text-sm text-muted">No plan for today yet.</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3">
        <Stat label="Calories" value={`${Math.round(eaten.cal)}`} sub={`of ${Math.round(target.calories)} kcal`} />
        <Stat label="Protein" value={`${Math.round(eaten.p)}g`} sub={`of ${Math.round(target.protein_g)}g`} />
        <Stat label="Carbs" value={`${Math.round(eaten.c)}g`} sub={`of ${Math.round(target.carbs_g)}g`} />
        <Stat label="Fat" value={`${Math.round(eaten.f)}g`} sub={`of ${Math.round(target.fat_g)}g`} />
      </div>
      <div className="rounded-2xl bg-card p-4 shadow-sm">
        <p className="text-sm">
          Workout:{" "}
          <span className="font-medium">
            {plan?.workout.kind === "rest"
              ? "Rest day"
              : workoutDone
                ? "Done ✓"
                : "Not yet logged"}
          </span>
        </p>
      </div>
    </div>
  );
}

function PeriodView({
  period,
  today,
  plans,
  logs,
  baselinePhotos,
  latestPhotos,
}: {
  period: "week" | "month";
  today: string;
  plans: PlanRow[];
  logs: LogRow[];
  baselinePhotos?: Record<string, string>;
  latestPhotos?: Record<string, string>;
}) {
  const start = daysBefore(today, period === "week" ? 7 : 30);
  const inWindow = <T extends { log_date?: string; plan_date?: string }>(d: T) => {
    const date = d.log_date ?? d.plan_date ?? "";
    return date >= start && date <= today;
  };
  const wPlans = plans.filter(inWindow);
  const wLogs = logs.filter(inWindow);

  const adh = adherence(wPlans, wLogs);
  const sleep = averageSleep(wLogs);
  const wChange = weightChange(wLogs);
  const weights = weightSeries(wLogs);
  const cals = calorieSeries(wPlans, wLogs);

  const hasComparison =
    period === "month" &&
    latestPhotos &&
    Object.keys(latestPhotos).length > 0;

  return (
    <div className="flex flex-col gap-3">
      <SummaryCard period={period} />

      <div className="grid grid-cols-2 gap-3">
        <Stat label="Workout adherence" value={`${adh.workoutPct}%`} sub={`${adh.workoutsDone}/${adh.workoutsPlanned} sessions`} />
        <Stat label="Days logged" value={`${adh.daysWithMeals}/${adh.totalDays}`} sub="meals tracked" />
        <Stat label="Avg sleep" value={sleep !== null ? `${sleep}h` : "—"} />
        <Stat
          label="Weight trend"
          value={wChange !== null ? `${wChange > 0 ? "+" : ""}${wChange} kg` : "—"}
          sub={period === "week" ? "this week" : "this month"}
        />
      </div>

      {weights.length >= 2 && (
        <div className="rounded-2xl bg-card p-4 shadow-sm">
          <p className="mb-2 text-sm font-medium">Weight (7-day average)</p>
          <ResponsiveContainer width="100%" height={180}>
            <LineChart data={weights} margin={{ top: 5, right: 8, bottom: 0, left: -20 }}>
              <XAxis dataKey="date" tickFormatter={(d) => d.slice(5)} fontSize={11} stroke="var(--muted)" />
              <YAxis domain={["dataMin - 1", "dataMax + 1"]} fontSize={11} stroke="var(--muted)" />
              <Tooltip
                contentStyle={{
                  background: "var(--card)",
                  border: "1px solid var(--line)",
                  borderRadius: 12,
                  fontSize: 12,
                }}
              />
              <Line type="monotone" dataKey="kg" stroke="var(--line)" strokeWidth={1} dot={false} name="logged" />
              <Line type="monotone" dataKey="avg" stroke="var(--brand)" strokeWidth={2} dot={false} name="trend" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {cals.some((c) => c.eaten > 0) && (
        <div className="rounded-2xl bg-card p-4 shadow-sm">
          <p className="mb-2 text-sm font-medium">Calories vs. target</p>
          <ResponsiveContainer width="100%" height={180}>
            <LineChart data={cals} margin={{ top: 5, right: 8, bottom: 0, left: -20 }}>
              <XAxis dataKey="date" tickFormatter={(d) => d.slice(5)} fontSize={11} stroke="var(--muted)" />
              <YAxis fontSize={11} stroke="var(--muted)" />
              <Tooltip
                contentStyle={{
                  background: "var(--card)",
                  border: "1px solid var(--line)",
                  borderRadius: 12,
                  fontSize: 12,
                }}
              />
              <Line type="monotone" dataKey="target" stroke="var(--line)" strokeWidth={1} strokeDasharray="4 4" dot={false} name="target" />
              <Line type="monotone" dataKey="eaten" stroke="var(--brand)" strokeWidth={2} dot={false} name="eaten" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {period === "month" && baselinePhotos && Object.keys(baselinePhotos).length > 0 && (
        <div className="rounded-2xl bg-card p-4 shadow-sm">
          <p className="mb-3 text-sm font-medium">Progress photos</p>
          {!hasComparison && (
            <p className="mb-3 text-xs text-muted">
              Your baseline poses. Retake them from onboarding next month to see
              a side-by-side.
            </p>
          )}
          <div className="flex flex-col gap-3">
            {["body_front", "body_side", "body_back"].map((kind) =>
              baselinePhotos[kind] ? (
                <div key={kind} className="flex gap-2">
                  <figure className="flex-1">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={baselinePhotos[kind]} alt={`${kind} baseline`} className="w-full rounded-xl object-cover" />
                    <figcaption className="mt-1 text-center text-xs text-muted">Baseline</figcaption>
                  </figure>
                  {hasComparison && latestPhotos?.[kind] && (
                    <figure className="flex-1">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={latestPhotos[kind]} alt={`${kind} latest`} className="w-full rounded-xl object-cover" />
                      <figcaption className="mt-1 text-center text-xs text-muted">Latest</figcaption>
                    </figure>
                  )}
                </div>
              ) : null
            )}
          </div>
        </div>
      )}
    </div>
  );
}
