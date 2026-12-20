import { z } from "zod";
import { config } from "@/lib/config";

/**
 * Zod schemas for everything the AI returns (PRD §7: strict JSON only),
 * plus the matching Gemini responseSchema objects that force the model
 * into structured-output mode.
 */

// ---------------------------------------------------------------------------
// Baseline profile (FR-2.7)
// ---------------------------------------------------------------------------

export const HandCalibration = z.object({
  palm_width_cm: z.number().min(4).max(15),
  hand_length_cm: z.number().min(10).max(25),
  confidence: z.enum(["low", "medium", "high"]),
  note: z.string(),
});

export const BaselineProfile = z.object({
  summary_plain: z.string().min(40),
  estimated_tdee_kcal: z.number().min(800).max(5000),
  target_calories: z.number().min(600).max(5000),
  macro_targets: z.object({
    protein_g: z.number().min(0),
    carbs_g: z.number().min(0),
    fat_g: z.number().min(0),
  }),
  // One entry per weekday, Monday first, e.g. "Upper body strength" / "Rest".
  training_split: z.array(z.string()).length(7),
  weekly_workout_days: z.number().int().min(1).max(7),
  safety_notes: z.array(z.string()),
  hand_calibration: HandCalibration,
});

export type BaselineProfileT = z.infer<typeof BaselineProfile>;

/** R6: never let a plan go below the safe calorie floor. */
export function applyCalorieFloor(
  profile: BaselineProfileT,
  sex: string
): BaselineProfileT {
  const floor =
    sex === "male"
      ? config.safety.calorieFloorKcal.male
      : config.safety.calorieFloorKcal.female;
  if (profile.target_calories >= floor) {
    return profile;
  }
  return {
    ...profile,
    target_calories: floor,
    safety_notes: [
      ...profile.safety_notes,
      `Calorie target raised to ${floor} kcal — going lower isn't safe or sustainable.`,
    ],
  };
}

// ---------------------------------------------------------------------------
// Daily plan (FR-3.1)
// ---------------------------------------------------------------------------

export const Dish = z.object({
  name: z.string(),
  // Household units: "1 katori", "2 rotis", "1 cup".
  portion: z.string(),
  calories: z.number().min(0),
  protein_g: z.number().min(0),
  carbs_g: z.number().min(0),
  fat_g: z.number().min(0),
});

export const Meal = z.object({
  slot: z.string(),
  dishes: z.array(Dish).min(1),
});

export const Exercise = z.object({
  name: z.string(),
  sets: z.number().int().min(1).max(10),
  // String so "8-10", "12 each side", "30 sec" all work.
  reps: z.string(),
  rest_seconds: z.number().int().min(0).max(600),
  note: z.string().optional(),
});

export const Workout = z.object({
  kind: z.enum(["workout", "rest", "active_recovery"]),
  title: z.string(),
  est_minutes: z.number().int().min(0).max(180),
  exercises: z.array(Exercise),
});

export const DailyPlan = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  workout: Workout,
  meals: z.array(Meal).min(2),
  targets: z.object({
    calories: z.number().min(0),
    protein_g: z.number().min(0),
    carbs_g: z.number().min(0),
    fat_g: z.number().min(0),
  }),
  rationale: z.string(),
});

export type DailyPlanT = z.infer<typeof DailyPlan>;

export const WeekPlan = z.object({
  days: z.array(DailyPlan).min(7).max(7),
});

export type WeekPlanT = z.infer<typeof WeekPlan>;

// ---------------------------------------------------------------------------
// Meal log analysis (FR-4.2 / FR-4.3)
// ---------------------------------------------------------------------------

export const MealLogResult = z.object({
  items: z
    .array(
      z.object({
        name: z.string(),
        portion: z.string(),
        calories: z.number().min(0).max(3000),
        protein_g: z.number().min(0).max(300),
        carbs_g: z.number().min(0).max(500),
        fat_g: z.number().min(0).max(300),
      })
    )
    .min(1),
  /** Best-guess meal slot from time/content: breakfast/lunch/snack/dinner. */
  slot: z.string(),
  confidence: z.enum(["low", "medium", "high"]),
  /** At most ONE clarifying question, empty string if none (FR-4.2). */
  question: z.string(),
  hand_detected: z.boolean(),
});

export type MealLogResultT = z.infer<typeof MealLogResult>;

// ---------------------------------------------------------------------------
// Live web nutrition lookup (on-demand, branded/restaurant items). Two-step:
// grounded search returns prose → this schema structures it.
// ---------------------------------------------------------------------------

export const NutritionLookup = z.object({
  name: z.string(),
  portion: z.string(),
  calories: z.number().min(0).max(5000),
  protein_g: z.number().min(0).max(500),
  carbs_g: z.number().min(0).max(800),
  fat_g: z.number().min(0).max(500),
  /** A few words on where the numbers came from, e.g. "brand label". */
  source_note: z.string(),
});

export type NutritionLookupT = z.infer<typeof NutritionLookup>;

// ---------------------------------------------------------------------------
// Weekly / monthly summaries (FR-7.2 / FR-7.3) — prose is allowed here.
// ---------------------------------------------------------------------------

export const PeriodSummary = z.object({
  headline: z.string(),
  summary: z.string().min(20),
  recommendations: z.array(z.string()).min(1).max(3),
});

export type PeriodSummaryT = z.infer<typeof PeriodSummary>;

// ---------------------------------------------------------------------------
// Grocery list (post-v1 backlog) — built from the week's meal plans.
// ---------------------------------------------------------------------------

export const GroceryList = z.object({
  categories: z
    .array(
      z.object({
        name: z.string(),
        items: z
          .array(z.object({ item: z.string(), quantity: z.string() }))
          .min(1),
      })
    )
    .min(1),
});

export type GroceryListT = z.infer<typeof GroceryList>;

// ---------------------------------------------------------------------------
// Voice action (FR-5): one Gemini call transcribes audio + classifies intent.
// ---------------------------------------------------------------------------

export const VoiceAction = z.object({
  transcript: z.string(),
  kind: z.enum([
    "meal",
    "sleep",
    "weight",
    "water",
    "workout",
    "period",
    "question",
    "unclear",
  ]),
  // The model fills only the field matching `kind` and omits the rest, so
  // each is nullish (null OR absent) and normalised to null.
  meal: z
    .object({
      slot: z.string(),
      items: z.array(
        z.object({
          name: z.string(),
          portion: z.string(),
          calories: z.number().min(0).max(3000),
          protein_g: z.number().min(0).max(300),
          carbs_g: z.number().min(0).max(500),
          fat_g: z.number().min(0).max(300),
        })
      ),
    })
    .nullish()
    .transform((v) => v ?? null),
  sleep: z
    .object({
      bed_time: z.string(),
      wake_time: z.string(),
      quality: z.number().int().min(1).max(5).nullish().transform((v) => v ?? null),
    })
    .nullish()
    .transform((v) => v ?? null),
  weight: z
    .object({ weight_kg: z.number().min(20).max(300) })
    .nullish()
    .transform((v) => v ?? null),
  water: z
    .object({ glasses: z.number().min(0).max(30) })
    .nullish()
    .transform((v) => v ?? null),
  workout: z
    .object({
      completed_all: z.boolean(),
      note: z.string(),
      // Specific exercises she named, with the numbers actually performed.
      // Null/absent when she only said she did (or didn't do) the session.
      exercises: z
        .array(
          z.object({
            name: z.string(),
            sets: z.number().int().min(1).max(30),
            reps: z.string(),
            weight_kg: z
              .number()
              .min(0)
              .max(500)
              .nullish()
              .transform((v) => v ?? null),
          })
        )
        .nullish()
        .transform((v) => v ?? null),
    })
    .nullish()
    .transform((v) => v ?? null),
  period: z
    .object({
      event: z.enum(["start", "end"]),
      flow: z.enum(["light", "medium", "heavy"]).nullish().transform((v) => v ?? null),
    })
    .nullish()
    .transform((v) => v ?? null),
  /**
   * How many days ago it happened: 0 = today, 1 = "yesterday",
   * 2 = "day before yesterday". Lets voice catch up missed days.
   */
  days_ago: z
    .number()
    .int()
    .min(0)
    .max(7)
    .nullish()
    .transform((v) => v ?? 0),
  /** For "question": the coach's spoken-style answer (prose allowed here). */
  answer: z.string().nullish().transform((v) => v ?? ""),
  /** Short human-readable confirmation of what will be logged. */
  summary: z.string().nullish().transform((v) => v ?? ""),
});

export type VoiceActionT = z.infer<typeof VoiceAction>;

/**
 * The model sometimes fills a data field but mislabels `kind` (e.g. "unclear").
 * If exactly one actionable field is populated, trust the data and fix the kind
 * so the confirmation card still appears.
 */
export function normalizeVoiceKind(action: VoiceActionT): VoiceActionT {
  const actionable: VoiceActionT["kind"][] = [
    "meal",
    "sleep",
    "weight",
    "water",
    "workout",
    "period",
  ];
  if (actionable.includes(action.kind)) return action;

  const present = (
    [
      ["meal", action.meal],
      ["sleep", action.sleep],
      ["weight", action.weight],
      ["water", action.water],
      ["workout", action.workout],
      ["period", action.period],
    ] as const
  ).filter(([, v]) => v !== null);

  if (present.length === 1) return { ...action, kind: present[0][0] };

  // Period is linguistically ambiguous ("period" = menstruation vs. timespan),
  // so the model often hedges to "unclear" even when the phrasing is explicit.
  // Recover the obvious cases from the transcript as a last resort.
  const t = action.transcript.toLowerCase();
  if (/\bperiod(s)?\b|\bmenstru/.test(t)) {
    const ended = /(end|ended|over|stopped|finished|done)/.test(t);
    const flow = /heavy/.test(t)
      ? "heavy"
      : /light/.test(t)
        ? "light"
        : /medium|moderate/.test(t)
          ? "medium"
          : null;
    return {
      ...action,
      kind: "period",
      period: { event: ended ? "end" : "start", flow: ended ? null : flow },
    };
  }

  return action;
}

// ---------------------------------------------------------------------------
// Gemini responseSchema counterparts (OpenAPI-subset format)
// ---------------------------------------------------------------------------

const num = { type: "number" };
const int = { type: "integer" };
const str = { type: "string" };

export const baselineProfileResponseSchema = {
  type: "object",
  properties: {
    summary_plain: str,
    estimated_tdee_kcal: num,
    target_calories: num,
    macro_targets: {
      type: "object",
      properties: { protein_g: num, carbs_g: num, fat_g: num },
      required: ["protein_g", "carbs_g", "fat_g"],
    },
    training_split: { type: "array", items: str },
    weekly_workout_days: int,
    safety_notes: { type: "array", items: str },
    hand_calibration: {
      type: "object",
      properties: {
        palm_width_cm: num,
        hand_length_cm: num,
        confidence: { type: "string", enum: ["low", "medium", "high"] },
        note: str,
      },
      required: ["palm_width_cm", "hand_length_cm", "confidence", "note"],
    },
  },
  required: [
    "summary_plain",
    "estimated_tdee_kcal",
    "target_calories",
    "macro_targets",
    "training_split",
    "weekly_workout_days",
    "safety_notes",
    "hand_calibration",
  ],
};

const dishSchema = {
  type: "object",
  properties: {
    name: str,
    portion: str,
    calories: num,
    protein_g: num,
    carbs_g: num,
    fat_g: num,
  },
  required: ["name", "portion", "calories", "protein_g", "carbs_g", "fat_g"],
};

const dailyPlanSchema = {
  type: "object",
  properties: {
    date: str,
    workout: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["workout", "rest", "active_recovery"] },
        title: str,
        est_minutes: int,
        exercises: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: str,
              sets: int,
              reps: str,
              rest_seconds: int,
              note: str,
            },
            required: ["name", "sets", "reps", "rest_seconds"],
          },
        },
      },
      required: ["kind", "title", "est_minutes", "exercises"],
    },
    meals: {
      type: "array",
      items: {
        type: "object",
        properties: {
          slot: str,
          dishes: { type: "array", items: dishSchema },
        },
        required: ["slot", "dishes"],
      },
    },
    targets: {
      type: "object",
      properties: { calories: num, protein_g: num, carbs_g: num, fat_g: num },
      required: ["calories", "protein_g", "carbs_g", "fat_g"],
    },
    rationale: str,
  },
  required: ["date", "workout", "meals", "targets", "rationale"],
};

export const weekPlanResponseSchema = {
  type: "object",
  properties: {
    days: { type: "array", items: dailyPlanSchema },
  },
  required: ["days"],
};

export const dailyPlanResponseSchema = dailyPlanSchema;

export const mealLogResponseSchema = {
  type: "object",
  properties: {
    items: { type: "array", items: dishSchema },
    slot: str,
    confidence: { type: "string", enum: ["low", "medium", "high"] },
    question: str,
    hand_detected: { type: "boolean" },
  },
  required: ["items", "slot", "confidence", "question", "hand_detected"],
};

export const nutritionLookupResponseSchema = {
  type: "object",
  properties: {
    name: str,
    portion: str,
    calories: num,
    protein_g: num,
    carbs_g: num,
    fat_g: num,
    source_note: str,
  },
  required: [
    "name",
    "portion",
    "calories",
    "protein_g",
    "carbs_g",
    "fat_g",
    "source_note",
  ],
};

export const periodSummaryResponseSchema = {
  type: "object",
  properties: {
    headline: str,
    summary: str,
    recommendations: { type: "array", items: str },
  },
  required: ["headline", "summary", "recommendations"],
};

export const groceryListResponseSchema = {
  type: "object",
  properties: {
    categories: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: str,
          items: {
            type: "array",
            items: {
              type: "object",
              properties: { item: str, quantity: str },
              required: ["item", "quantity"],
            },
          },
        },
        required: ["name", "items"],
      },
    },
  },
  required: ["categories"],
};

export const voiceActionResponseSchema = {
  type: "object",
  properties: {
    transcript: str,
    kind: {
      type: "string",
      enum: [
        "meal",
        "sleep",
        "weight",
        "water",
        "workout",
        "period",
        "question",
        "unclear",
      ],
    },
    meal: {
      type: "object",
      nullable: true,
      properties: {
        slot: str,
        items: { type: "array", items: dishSchema },
      },
      required: ["slot", "items"],
    },
    sleep: {
      type: "object",
      nullable: true,
      properties: {
        bed_time: str,
        wake_time: str,
        quality: { type: "integer", nullable: true },
      },
      required: ["bed_time", "wake_time", "quality"],
    },
    weight: {
      type: "object",
      nullable: true,
      properties: { weight_kg: num },
      required: ["weight_kg"],
    },
    water: {
      type: "object",
      nullable: true,
      properties: { glasses: num },
      required: ["glasses"],
    },
    workout: {
      type: "object",
      nullable: true,
      properties: {
        completed_all: { type: "boolean" },
        note: str,
        exercises: {
          type: "array",
          nullable: true,
          items: {
            type: "object",
            properties: {
              name: str,
              sets: int,
              reps: str,
              weight_kg: { type: "number", nullable: true },
            },
            required: ["name", "sets", "reps"],
          },
        },
      },
      required: ["completed_all", "note"],
    },
    period: {
      type: "object",
      nullable: true,
      properties: {
        event: { type: "string", enum: ["start", "end"] },
        flow: { type: "string", enum: ["light", "medium", "heavy"], nullable: true },
      },
      required: ["event"],
    },
    days_ago: { type: "integer", nullable: true },
    answer: str,
    summary: str,
  },
  required: ["transcript", "kind", "answer", "summary"],
};
