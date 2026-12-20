"use client";

import type { LevelInfo } from "@/lib/xp";

/**
 * The motivation centrepiece on Today: a daily-goal XP ring + your level, and
 * the one-tap "I followed the plan" check-in. Presentational only — all values
 * are computed live in TodayView so the ring jumps the instant you log.
 */
export default function DailyGoalHero({
  xp,
  goal,
  level,
  goalMet,
  showQuickLog,
  onQuickLog,
  quickLogBusy,
}: {
  xp: number;
  goal: number;
  level: LevelInfo;
  goalMet: boolean;
  showQuickLog: boolean;
  onQuickLog: () => void;
  quickLogBusy: boolean;
}) {
  const pct = Math.min(100, Math.round((xp / Math.max(1, goal)) * 100));
  const toNextPct =
    level.span && level.span > 0
      ? Math.min(100, Math.round((level.intoLevel / level.span) * 100))
      : 100;

  return (
    <div className="rounded-2xl bg-card p-4 shadow-sm">
      <div className="flex items-center gap-4">
        <div className="relative h-20 w-20 shrink-0">
          <div
            className="h-full w-full rounded-full transition-all"
            style={{
              background: `conic-gradient(var(--brand) ${pct * 3.6}deg, var(--brand-soft) 0deg)`,
            }}
          />
          <div className="absolute inset-[6px] flex flex-col items-center justify-center rounded-full bg-card">
            {goalMet ? (
              <span className="animate-pop text-2xl leading-none">🎉</span>
            ) : (
              <>
                <span className="text-base font-bold leading-none">{xp}</span>
                <span className="text-[10px] text-muted">/{goal} XP</span>
              </>
            )}
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="shrink-0 text-xs text-muted">Level {level.level}</span>
            <span className="truncate font-bold">{level.name}</span>
          </div>
          <p className="mt-0.5 text-sm font-medium">
            {goalMet ? "Day won! 🎉" : `${goal - xp} XP to win today`}
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-brand-soft">
            <div
              className="h-full rounded-full bg-brand transition-all"
              style={{ width: `${toNextPct}%` }}
            />
          </div>
          <p className="mt-1 text-[10px] text-muted">
            {level.toNext != null
              ? `${level.toNext} XP to level ${level.level + 1}`
              : "Top level — legendary 🏆"}
          </p>
        </div>
      </div>

      {showQuickLog && (
        <>
          <button
            onClick={onQuickLog}
            disabled={quickLogBusy}
            className="btn-3d mt-4 min-h-12 w-full rounded-xl bg-brand font-bold text-white disabled:opacity-60"
          >
            {quickLogBusy ? "Logging your day…" : "I followed today's plan 🎯"}
          </button>
          <p className="mt-2 text-center text-xs text-muted">
            One tap logs your meals + workout — no need to open the app after
            every meal. Tweak anything below.
          </p>
        </>
      )}
    </div>
  );
}
