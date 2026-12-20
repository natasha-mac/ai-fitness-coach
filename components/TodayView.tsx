"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import Celebrate from "@/components/Celebrate";
import DailyGoalHero from "@/components/DailyGoalHero";
import { composeDayXp, dailyGoal, levelFromXp } from "@/lib/xp";
import type { DailyPlanT } from "@/lib/ai/schemas";
import {
  mealTotals,
  type MealLogPayload,
  type WorkoutExerciseLog,
  type WorkoutLogPayload,
} from "@/lib/logs";
import {
  PHASE_LABEL,
  type CycleStats,
  type Flow,
} from "@/lib/cycle";

type LogRow<P> = { id: string; payload: P };

export default function TodayView({
  heading,
  streakChip,
  date,
  isToday,
  plan,
  planStatus,
  initialWorkoutLog,
  initialMealLogs,
  initialWaterGlasses,
  cycle,
  userId,
  xpBeforeToday = 0,
  otherTodayXp = 0,
}: {
  heading: string;
  /** e.g. "🔥 5-day streak" — empty string hides the chip. */
  streakChip: string;
  /** The day being viewed/logged — today, or a recent past day (catch-up). */
  date: string;
  isToday: boolean;
  plan: DailyPlanT;
  planStatus: string;
  initialWorkoutLog: LogRow<WorkoutLogPayload> | null;
  initialMealLogs: LogRow<MealLogPayload>[];
  initialWaterGlasses: number;
  cycle: CycleStats | null;
  userId: string;
  /** Lifetime XP before today — added to today's live XP for the level. */
  xpBeforeToday?: number;
  /** Today's XP from actions logged elsewhere (sleep/weight/activity). */
  otherTodayXp?: number;
}) {
  const [workoutLog, setWorkoutLog] = useState<LogRow<WorkoutLogPayload> | null>(
    initialWorkoutLog
  );
  const [mealLogs, setMealLogs] = useState(initialMealLogs);
  const [editing, setEditing] = useState<number | null>(null);
  const [note, setNote] = useState(initialWorkoutLog?.payload.note ?? "");
  const [water, setWater] = useState(initialWaterGlasses);
  const [error, setError] = useState<string | null>(null);
  const [quickBusy, setQuickBusy] = useState(false);
  // Incrementing fires one confetti shower — celebration on winning the day or
  // leveling up, never anything competitive.
  const [burst, setBurst] = useState(0);
  // A "+N XP" reward that floats up on each logged action.
  const [xpGain, setXpGain] = useState<{ id: number; amount: number } | null>(null);

  async function addWater(glasses: number) {
    setWater((w) => Math.max(0, w + glasses));
    const supabase = createClient();
    if (glasses > 0) {
      await supabase.from("logs").insert({
        user_id: userId,
        log_date: date,
        type: "water",
        source: "tap",
        ai_status: "none",
        payload: { glasses },
      });
    } else {
      // Undo: remove the most recent water log for today.
      const { data: last } = await supabase
        .from("logs")
        .select("id")
        .eq("user_id", userId)
        .eq("log_date", date)
        .eq("type", "water")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (last) await supabase.from("logs").delete().eq("id", last.id);
    }
  }

  const consumed = mealLogs.reduce(
    (sum, m) => sum + mealTotals(m.payload.items ?? []).calories,
    0
  );
  const protein = mealLogs.reduce(
    (sum, m) => sum + mealTotals(m.payload.items ?? []).protein_g,
    0
  );

  function defaultWorkoutPayload(): WorkoutLogPayload {
    return {
      title: plan.workout.title,
      exercises: plan.workout.exercises.map((ex) => ({
        name: ex.name,
        prescribed: `${ex.sets} x ${ex.reps}`,
        done: false,
        sets: ex.sets,
        reps: ex.reps,
        weight_kg: null,
      })),
    };
  }

  async function saveWorkout(payload: WorkoutLogPayload) {
    setError(null);
    const supabase = createClient();
    if (workoutLog) {
      setWorkoutLog({ ...workoutLog, payload });
      const { error } = await supabase
        .from("logs")
        .update({ payload })
        .eq("id", workoutLog.id);
      if (error) setError("Couldn't save — check your connection.");
    } else {
      const { data, error } = await supabase
        .from("logs")
        .insert({
          user_id: userId,
          log_date: date,
          type: "workout",
          source: "tap",
          ai_status: "none",
          payload,
        })
        .select("id")
        .single();
      if (error || !data) {
        setError("Couldn't save — check your connection.");
        return;
      }
      setWorkoutLog({ id: data.id, payload });
    }
  }

  function toggleExercise(i: number) {
    const payload = workoutLog?.payload ?? defaultWorkoutPayload();
    const exercises = payload.exercises.map((ex, j) =>
      j === i ? { ...ex, done: !ex.done } : ex
    );
    void saveWorkout({ ...payload, exercises });
  }

  function updateExercise(i: number, patch: Partial<WorkoutExerciseLog>) {
    const payload = workoutLog?.payload ?? defaultWorkoutPayload();
    const exercises = payload.exercises.map((ex, j) =>
      j === i ? { ...ex, ...patch } : ex
    );
    void saveWorkout({ ...payload, exercises });
  }

  function addExercise() {
    const payload = workoutLog?.payload ?? defaultWorkoutPayload();
    const exercises = [
      ...payload.exercises,
      {
        name: "",
        prescribed: "added by you",
        done: false,
        sets: 3,
        reps: "10",
        weight_kg: null,
      },
    ];
    void saveWorkout({ ...payload, exercises });
    setEditing(exercises.length - 1);
  }

  function removeExercise(i: number) {
    const payload = workoutLog?.payload ?? defaultWorkoutPayload();
    const exercises = payload.exercises.filter((_, j) => j !== i);
    setEditing(null);
    void saveWorkout({ ...payload, exercises });
  }

  async function saveNote() {
    const payload = workoutLog?.payload ?? defaultWorkoutPayload();
    await saveWorkout({ ...payload, note: note.trim() || undefined });
  }

  async function logMealAsPlanned(mealIndex: number): Promise<boolean> {
    setError(null);
    const meal = plan.meals[mealIndex];
    const payload: MealLogPayload = {
      slot: meal.slot,
      items: meal.dishes.map((d) => ({
        name: d.name,
        portion: d.portion,
        calories: d.calories,
        protein_g: d.protein_g,
        carbs_g: d.carbs_g,
        fat_g: d.fat_g,
      })),
      confirmed: true,
    };
    const supabase = createClient();
    const { data, error } = await supabase
      .from("logs")
      .insert({
        user_id: userId,
        log_date: date,
        type: "meal",
        source: "tap",
        ai_status: "none",
        payload,
      })
      .select("id")
      .single();
    if (error || !data) {
      setError("Couldn't save — check your connection.");
      return false;
    }
    setMealLogs((m) => [...m, { id: data.id, payload }]);
    return true;
  }

  /** Catch-up shortcut: log every still-unlogged planned meal in one go. */
  async function logAllMealsAsPlanned() {
    for (let i = 0; i < plan.meals.length; i++) {
      if (!slotLogged(plan.meals[i].slot)) {
        const ok = await logMealAsPlanned(i);
        if (!ok) return;
      }
    }
  }

  /** Catch-up shortcut: tick every exercise at its prescribed numbers. */
  function markWorkoutAllDone() {
    const payload = workoutLog?.payload ?? defaultWorkoutPayload();
    void saveWorkout({
      ...payload,
      exercises: payload.exercises.map((ex) => ({ ...ex, done: true })),
    });
  }

  const exercises =
    workoutLog?.payload.exercises ??
    plan.workout.exercises.map((ex) => ({
      name: ex.name,
      prescribed: `${ex.sets} x ${ex.reps}`,
      done: false,
      sets: ex.sets,
      reps: ex.reps,
      weight_kg: null as number | null,
    }));
  const slotLogged = (slot: string) =>
    mealLogs.some((m) => m.payload.slot?.toLowerCase() === slot.toLowerCase());

  const allMealsLogged = plan.meals.every((m) => slotLogged(m.slot));
  const workoutAllDone =
    plan.workout.kind === "workout" &&
    exercises.length > 0 &&
    exercises.every((ex) => ex.done);
  const dayComplete =
    allMealsLogged && (plan.workout.kind !== "workout" || workoutAllDone);

  // Live XP for the day, recomputed as she logs (the ring jumps instantly).
  const workoutDoneForXp = Boolean(
    workoutLog?.payload.exercises?.some((ex) => ex.done)
  );
  const todayXp =
    composeDayXp({
      mealCount: mealLogs.length,
      workoutDone: workoutDoneForXp,
      glasses: water,
    }) + otherTodayXp;
  const goal = dailyGoal(plan);
  const goalMet = todayXp >= goal;
  const level = levelFromXp(xpBeforeToday + todayXp);
  const showQuickLog =
    isToday &&
    !goalMet &&
    (!allMealsLogged ||
      (plan.workout.kind === "workout" && !workoutAllDone));

  async function logWholeDay() {
    setQuickBusy(true);
    await logAllMealsAsPlanned();
    if (plan.workout.kind === "workout") markWorkoutAllDone();
    setQuickBusy(false);
  }

  // Celebrate winning the day or leveling up (transitions only — reloading an
  // already-won day stays calm); float a "+N XP" chip on each XP gain.
  const prevXp = useRef(todayXp);
  const prevGoalMet = useRef(goalMet);
  const prevLevel = useRef(level.level);
  const xpGainId = useRef(0);
  useEffect(() => {
    if (!isToday) return;
    const gained = todayXp - prevXp.current;
    if (gained > 0) {
      setXpGain({ id: ++xpGainId.current, amount: gained });
    }
    if ((goalMet && !prevGoalMet.current) || level.level > prevLevel.current) {
      setBurst((b) => b + 1);
    }
    prevXp.current = todayXp;
    prevGoalMet.current = goalMet;
    prevLevel.current = level.level;
  }, [todayXp, goalMet, level.level, isToday]);

  useEffect(() => {
    if (!xpGain) return;
    const timer = setTimeout(() => setXpGain(null), 1000);
    return () => clearTimeout(timer);
  }, [xpGain]);

  return (
    <div className="flex flex-col gap-4">
      <Celebrate burst={burst} />
      {xpGain && (
        <div
          key={xpGain.id}
          className="animate-xpfly pointer-events-none fixed left-1/2 top-16 z-50 -translate-x-1/2 rounded-full bg-brand px-3 py-1 text-sm font-bold text-white shadow-lg"
        >
          +{xpGain.amount} XP
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">{heading}</h1>
        {streakChip && (
          <span className="animate-pop rounded-full bg-gold px-3 py-1.5 text-xs font-bold text-[#4a3410]">
            {streakChip}
          </span>
        )}
      </div>

      {isToday && (
        <DailyGoalHero
          xp={todayXp}
          goal={goal}
          level={level}
          goalMet={goalMet}
          showQuickLog={showQuickLog}
          onQuickLog={logWholeDay}
          quickLogBusy={quickBusy}
        />
      )}

      {!isToday && (
        <div className="rounded-2xl border border-brand/40 bg-brand-soft p-4 text-sm">
          <p className="font-medium">Catching up — no problem at all 💛</p>
          <p className="mt-1">
            Everything you tick or log here saves to this day. Close enough is
            perfect; your coach just wants the gist.
          </p>
          {!allMealsLogged && (
            <button
              onClick={logAllMealsAsPlanned}
              className="btn-3d mt-3 min-h-11 w-full rounded-xl bg-brand text-sm font-bold text-white"
            >
              Ate roughly as planned — log all meals ✓
            </button>
          )}
        </div>
      )}

      {isToday && goalMet && (
        <div className="animate-pop rounded-2xl border border-brand/40 bg-brand-soft p-4">
          <p className="font-semibold">
            Day won! 🎉 Level {level.level} · {level.name}
          </p>
          <p className="mt-1 text-sm">
            You hit today&apos;s goal — that&apos;s all it takes. Anything extra
            you log is a bonus. See you tomorrow 💛
          </p>
        </div>
      )}

      {!isToday && dayComplete && (
        <div className="animate-pop rounded-2xl border border-brand/40 bg-brand-soft p-4">
          <p className="font-semibold">This day is all caught up 🎉</p>
          <p className="mt-1 text-sm">Nothing left to fill in here — nicely done.</p>
        </div>
      )}

      {isToday && plan.rationale && (
        <p className="rounded-2xl bg-brand-soft p-4 text-sm">
          {plan.rationale}
          {planStatus === "carried_forward" && " (carried forward)"}
        </p>
      )}

      <div className="rounded-2xl bg-card p-4 shadow-sm">
        <div className="flex items-baseline justify-between text-sm">
          <span className="font-medium">Eaten: {Math.round(consumed)} kcal</span>
          <span className="text-muted">
            of {Math.round(plan.targets.calories)} · protein{" "}
            {Math.round(protein)}/{Math.round(plan.targets.protein_g)}g
          </span>
        </div>
        <div className="mt-2 h-3 overflow-hidden rounded-full bg-brand-soft">
          <div
            className="h-full rounded-full bg-brand transition-all"
            style={{
              width: `${Math.min(100, (consumed / Math.max(1, plan.targets.calories)) * 100)}%`,
            }}
          />
        </div>
      </div>

      {/* Water — quick tap (also loggable by voice) */}
      <div className="flex items-center gap-3 rounded-2xl bg-card p-4 shadow-sm">
        <span className="text-sm font-medium">Water</span>
        <span className="text-sm text-muted">
          {water} {water === 1 ? "glass" : "glasses"}
          {water > 0 && ` · ~${(water * 0.25).toFixed(1)} L`}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {water > 0 && (
            <button
              aria-label="Remove a glass"
              onClick={() => addWater(-1)}
              className="h-10 w-10 rounded-xl border border-line text-lg active:bg-brand-soft"
            >
              −
            </button>
          )}
          <button
            onClick={() => addWater(1)}
            className="h-10 rounded-xl bg-brand-soft px-4 text-sm font-medium"
          >
            +1 glass
          </button>
        </div>
      </div>

      {cycle && isToday && (
        <CycleCard cycle={cycle} date={date} userId={userId} />
      )}

      <div className="rounded-2xl bg-card p-5 shadow-sm">
        <div className="flex items-baseline justify-between gap-2">
          <p className="font-medium">
            {plan.workout.kind === "rest" ? "Rest day" : plan.workout.title}
          </p>
          <span className="flex shrink-0 items-center gap-2">
            {plan.workout.kind !== "rest" &&
              exercises.length > 0 &&
              !exercises.some((ex) => ex.done) && (
                <button
                  onClick={markWorkoutAllDone}
                  className="min-h-8 rounded-lg bg-brand-soft px-2.5 text-xs font-medium"
                >
                  Did it all ✓
                </button>
              )}
            {plan.workout.est_minutes > 0 && (
              <span className="text-xs text-muted">
                ~{plan.workout.est_minutes} min
              </span>
            )}
          </span>
        </div>

        {plan.workout.kind === "rest" ? (
          <p className="mt-2 text-sm text-muted">
            Recovery is where progress happens — enjoy it.
          </p>
        ) : (
          <ul className="mt-3 flex flex-col">
            {exercises.map((ex, i) => (
              <li key={i} className="border-b border-line py-2 last:border-0">
                <div className="flex items-center gap-3">
                  <button
                    aria-label={ex.done ? `Mark ${ex.name} not done` : `Mark ${ex.name} done`}
                    onClick={() => toggleExercise(i)}
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-sm transition ${
                      ex.done
                        ? "border-brand bg-brand text-white"
                        : "border-line bg-card"
                    }`}
                  >
                    {ex.done ? <span className="animate-pop inline-block">✓</span> : ""}
                  </button>
                  <button
                    className="flex flex-1 items-baseline justify-between gap-2 text-left text-sm"
                    onClick={() => setEditing(editing === i ? null : i)}
                  >
                    <span className={ex.done ? "text-muted line-through" : ""}>
                      {ex.name || "New exercise"}
                    </span>
                    <span className="shrink-0 text-xs text-muted">
                      {ex.sets} × {ex.reps}
                      {ex.weight_kg ? ` @ ${ex.weight_kg}kg` : ""}
                    </span>
                  </button>
                </div>
                {editing === i && (
                  <div className="mt-3 flex flex-col gap-3 pl-10">
                    <input
                      value={ex.name}
                      placeholder="Exercise name"
                      onChange={(e) => updateExercise(i, { name: e.target.value })}
                      className="min-h-10 w-full rounded-lg border border-line bg-card px-2 text-sm"
                    />
                    <Stepper
                      label="sets"
                      value={ex.sets}
                      step={1}
                      min={1}
                      onChange={(v) => updateExercise(i, { sets: v })}
                    />
                    <RepsStepper
                      value={ex.reps}
                      onChange={(v) => updateExercise(i, { reps: v })}
                    />
                    <Stepper
                      label="kg"
                      value={ex.weight_kg ?? 0}
                      step={2.5}
                      min={0}
                      onChange={(v) => updateExercise(i, { weight_kg: v === 0 ? null : v })}
                    />
                    <div className="flex gap-2">
                      <button
                        className="h-10 flex-1 rounded-lg border border-line text-sm font-medium text-red-600 dark:text-red-400"
                        onClick={() => removeExercise(i)}
                      >
                        Remove
                      </button>
                      <button
                        className="h-10 flex-1 rounded-lg bg-brand text-sm font-medium text-white"
                        onClick={() => setEditing(null)}
                      >
                        Done
                      </button>
                    </div>
                  </div>
                )}
              </li>
            ))}
            <li className="pt-2">
              <button
                onClick={addExercise}
                className="text-sm font-medium text-brand"
              >
                + Add exercise
              </button>
            </li>
          </ul>
        )}

        <div className="mt-3 flex gap-2">
          <input
            className="min-h-11 w-full min-w-0 rounded-xl border border-line bg-card px-3 text-sm"
            placeholder="A note for me? e.g. shoulder hurt on press"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onBlur={saveNote}
          />
        </div>
      </div>

      {plan.meals.map((meal, i) => {
        const logged = slotLogged(meal.slot);
        return (
          <div key={i} className="rounded-2xl bg-card p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <p className="font-medium capitalize">
                {meal.slot}{" "}
                {logged && (
                  <span className="animate-pop inline-block text-brand">✓</span>
                )}
              </p>
              {!logged && (
                <button
                  onClick={() => logMealAsPlanned(i)}
                  className="min-h-9 rounded-lg bg-brand-soft px-3 text-xs font-medium"
                >
                  Ate as planned
                </button>
              )}
            </div>
            <ul className="mt-2 flex flex-col gap-1.5">
              {meal.dishes.map((dish, j) => (
                <li key={j} className="flex items-baseline justify-between gap-3 text-sm">
                  <span>
                    {dish.name} <span className="text-muted">— {dish.portion}</span>
                  </span>
                  <span className="shrink-0 text-muted">{Math.round(dish.calories)} kcal</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}

      <Link
        href={isToday ? "/log" : `/log?date=${date}`}
        className="btn-3d min-h-13 rounded-2xl bg-brand text-center font-bold leading-[3.25rem] text-white"
      >
        {isToday
          ? "Ate something else? Log it 📸"
          : "Ate something different that day? Log it"}
      </Link>

      {isToday && (
        <div className="grid grid-cols-2 gap-3">
          <Link
            href="/grocery"
            className="rounded-2xl bg-card p-4 text-center text-sm font-medium shadow-sm active:scale-[0.98]"
          >
            🛒 Grocery list
          </Link>
          <Link
            href="/chat"
            className="rounded-2xl bg-card p-4 text-center text-sm font-medium shadow-sm active:scale-[0.98]"
          >
            💬 Ask your coach
          </Link>
        </div>
      )}

      {error && (
        <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}
    </div>
  );
}

function CycleCard({
  cycle,
  date,
  userId,
}: {
  cycle: CycleStats;
  date: string;
  userId: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function logPeriod(event: "start" | "end", flow?: Flow) {
    setBusy(true);
    const supabase = createClient();
    await supabase.from("logs").insert({
      user_id: userId,
      log_date: date,
      type: "period",
      source: "tap",
      ai_status: "none",
      payload: { event, flow },
    });
    setBusy(false);
    setOpen(false);
    router.refresh();
  }

  return (
    <div className="rounded-2xl bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <div>
          {cycle.phase && cycle.cycleDay ? (
            <>
              <p className="font-medium">
                Cycle day {cycle.cycleDay} · {PHASE_LABEL[cycle.phase]}
              </p>
              <p className="text-xs text-muted">
                {cycle.daysUntilNext !== null && cycle.daysUntilNext >= 0
                  ? `Next period in ~${cycle.daysUntilNext} day${cycle.daysUntilNext === 1 ? "" : "s"}`
                  : "Period may be due — log it when it starts"}
                {cycle.cyclesMeasured > 0 && ` · ~${cycle.avgLengthDays}-day cycle`}
              </p>
            </>
          ) : (
            <>
              <p className="font-medium">Cycle tracking</p>
              <p className="text-xs text-muted">
                Log your next period start and I&apos;ll learn your rhythm.
              </p>
            </>
          )}
        </div>
        <button
          onClick={() => setOpen((o) => !o)}
          className="min-h-9 shrink-0 rounded-lg bg-brand-soft px-3 text-xs font-medium"
        >
          Log period
        </button>
      </div>

      {open && (
        <div className="mt-3 flex flex-col gap-2 border-t border-line pt-3">
          <p className="text-xs text-muted">Period started today — flow?</p>
          <div className="flex gap-2">
            {(["light", "medium", "heavy"] as Flow[]).map((f) => (
              <button
                key={f}
                disabled={busy}
                onClick={() => logPeriod("start", f)}
                className="min-h-10 flex-1 rounded-xl border border-line text-sm capitalize active:bg-brand-soft disabled:opacity-50"
              >
                {f}
              </button>
            ))}
          </div>
          <button
            disabled={busy}
            onClick={() => logPeriod("end")}
            className="min-h-10 rounded-xl border border-line text-sm text-muted active:bg-brand-soft disabled:opacity-50"
          >
            My period ended today
          </button>
        </div>
      )}
    </div>
  );
}

function StepBtn({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-line bg-card text-lg font-medium active:bg-brand-soft"
    >
      {children}
    </button>
  );
}

function Stepper({
  label,
  value,
  step,
  min,
  onChange,
}: {
  label: string;
  value: number;
  step: number;
  min: number;
  onChange: (v: number) => void;
}) {
  const round = (n: number) => Math.round(n * 10) / 10;
  return (
    <div className="flex items-center gap-2">
      <span className="w-8 text-xs text-muted">{label}</span>
      <StepBtn onClick={() => onChange(round(Math.max(min, value - step)))}>−</StepBtn>
      <input
        type="number"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(round(Math.max(min, Number(e.target.value) || min)))}
        className="h-10 w-16 rounded-lg border border-line bg-card px-2 text-center"
      />
      <StepBtn onClick={() => onChange(round(value + step))}>＋</StepBtn>
    </div>
  );
}

/** Reps may be a number ("10") or a range ("8-10"); +/- adjust a plain number. */
function RepsStepper({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const asNum = /^\d+$/.test(value.trim()) ? Number(value.trim()) : null;
  return (
    <div className="flex items-center gap-2">
      <span className="w-8 text-xs text-muted">reps</span>
      <StepBtn onClick={() => asNum !== null && onChange(String(Math.max(1, asNum - 1)))}>
        −
      </StepBtn>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 w-16 rounded-lg border border-line bg-card px-2 text-center"
      />
      <StepBtn onClick={() => asNum !== null && onChange(String(asNum + 1))}>＋</StepBtn>
    </div>
  );
}
