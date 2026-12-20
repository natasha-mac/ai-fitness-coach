/**
 * Shapes stored in `logs.payload` per log type. Logs are written to the DB
 * BEFORE any AI call (NFR-5); ai_status tracks enrichment: 'none' needs no AI,
 * 'pending' queues for immediate or nightly processing.
 */

export type MealItem = {
  name: string;
  portion: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
};

export type MealLogPayload = {
  slot: string;
  items: MealItem[];
  /** What the user typed/said, kept for reference and reprocessing. */
  raw_text?: string;
  /** One clarifying question from the AI, if it was uncertain (FR-4.2). */
  question?: string;
  /** True once the user has reviewed/corrected the AI's reading. */
  confirmed?: boolean;
  note?: string;
};

export type WorkoutExerciseLog = {
  name: string;
  prescribed: string;
  done: boolean;
  sets: number;
  reps: string;
  weight_kg: number | null;
};

export type WorkoutLogPayload = {
  title: string;
  exercises: WorkoutExerciseLog[];
  note?: string;
};

/** One exercise as parsed from a voice message ("3 sets of 12 squats at 20kg"). */
export type VoiceExercise = {
  name: string;
  sets: number;
  reps: string;
  weight_kg: number | null;
};

/**
 * Builds a workout log from a voice report, merging spoken exercises onto the
 * day's planned workout so the AI can still compare actual-vs-planned. Pure +
 * unit-tested. Spoken exercises override the plan's numbers and mark that move
 * done; a spoken exercise with no plan match is appended.
 */
export function buildVoiceWorkoutPayload(args: {
  planTitle?: string;
  planExercises?: { name: string; sets: number; reps: string }[];
  spoken: VoiceExercise[] | null;
  completedAll: boolean;
  note?: string;
}): WorkoutLogPayload {
  const { planTitle, planExercises, spoken, completedAll, note } = args;

  const exercises: WorkoutExerciseLog[] = (planExercises ?? []).map((ex) => ({
    name: ex.name,
    prescribed: `${ex.sets} x ${ex.reps}`,
    // completed_all ticks everything planned; otherwise only what she names.
    done: completedAll,
    sets: ex.sets,
    reps: ex.reps,
    weight_kg: null,
  }));

  for (const s of spoken ?? []) {
    const name = s.name.trim();
    if (!name) continue;
    const lower = name.toLowerCase();
    const idx = exercises.findIndex((e) => {
      const en = e.name.toLowerCase();
      return en.includes(lower) || lower.includes(en);
    });
    if (idx >= 0) {
      exercises[idx] = {
        ...exercises[idx],
        done: true,
        sets: s.sets,
        reps: s.reps,
        weight_kg: s.weight_kg,
      };
    } else {
      exercises.push({
        name,
        prescribed: "logged by voice",
        done: true,
        sets: s.sets,
        reps: s.reps,
        weight_kg: s.weight_kg,
      });
    }
  }

  return {
    title: planTitle || "Workout",
    exercises,
    note: note?.trim() || undefined,
  };
}

export type WeightLogPayload = { weight_kg: number };

export type ActivityLogPayload = { text: string; steps?: number };

export type SleepLogPayload = {
  bed_time: string;
  wake_time: string;
  quality?: number | null;
  /** Hours slept, computed at log time for easy trend charts. */
  hours: number;
};

export type WaterLogPayload = { glasses: number };

/** Hours between a bed time and wake time (HH:MM), handling past-midnight. */
export function sleepHours(bedTime: string, wakeTime: string): number {
  const toMin = (t: string) => {
    const [h, m] = t.split(":").map(Number);
    return h * 60 + (m || 0);
  };
  let mins = toMin(wakeTime) - toMin(bedTime);
  if (mins <= 0) mins += 24 * 60;
  return Math.round((mins / 60) * 10) / 10;
}

export function mealTotals(items: MealItem[]) {
  return items.reduce(
    (acc, item) => ({
      calories: acc.calories + item.calories,
      protein_g: acc.protein_g + item.protein_g,
      carbs_g: acc.carbs_g + item.carbs_g,
      fat_g: acc.fat_g + item.fat_g,
    }),
    { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 }
  );
}
