/**
 * The onboarding payload (FR-2.1–2.6), stored as `profiles.onboarding` jsonb
 * after every step so the wizard is resumable (FR-2 / acceptance #2).
 */

export type OnboardingPayload = {
  basics: {
    height_cm: number | null;
    weight_kg: number | null;
    age: number | null;
    sex: "female" | "male" | "";
    body_fat_pct: number | null;
    injuries: string;
    medications: string;
  };
  lifestyle: {
    occupation_activity: string;
    sleep_time: string;
    wake_time: string;
    workout_days_per_week: number | null;
    workout_time: string;
    locations: string[];
    equipment: string[];
    equipment_other: string;
    current_activity: string;
  };
  food: {
    dietary_pattern: string;
    cuisines: string[];
    allergies: string;
    dislikes: string;
    meals_per_day: number | null;
    cooking: string;
    food_context: string;
    eating_out_per_week: string;
    water_habit: string;
    supplements: string;
  };
  goals: {
    primary_goal: string;
    target_note: string;
    timeline: string;
    motivation: string;
    non_negotiables: string;
    strictness: "strict" | "flexible" | "nudge" | "";
  };
  measurements: {
    waist_cm: number | null;
    hip_cm: number | null;
    chest_cm: number | null;
    arm_cm: number | null;
  };
};

export const emptyPayload: OnboardingPayload = {
  basics: {
    height_cm: null,
    weight_kg: null,
    age: null,
    sex: "",
    body_fat_pct: null,
    injuries: "",
    medications: "",
  },
  lifestyle: {
    occupation_activity: "",
    sleep_time: "23:00",
    wake_time: "07:00",
    workout_days_per_week: null,
    workout_time: "",
    locations: [],
    equipment: [],
    equipment_other: "",
    current_activity: "",
  },
  food: {
    dietary_pattern: "",
    cuisines: [],
    allergies: "",
    dislikes: "",
    meals_per_day: null,
    cooking: "",
    food_context: "",
    eating_out_per_week: "",
    water_habit: "",
    supplements: "",
  },
  goals: {
    primary_goal: "",
    target_note: "",
    timeline: "",
    motivation: "",
    non_negotiables: "",
    strictness: "",
  },
  measurements: {
    waist_cm: null,
    hip_cm: null,
    chest_cm: null,
    arm_cm: null,
  },
};

export const STEP_ORDER = [
  "basics",
  "lifestyle",
  "food",
  "goals",
  "measurements",
  "photos",
  "review",
] as const;

export type StepId = (typeof STEP_ORDER)[number];

export type PhotoSlot = "body_front" | "body_side" | "body_back" | "calibration";

export const PHOTO_SLOTS: { kind: PhotoSlot; label: string; hint: string }[] = [
  {
    kind: "body_front",
    label: "Front",
    hint: "Stand facing the camera, arms slightly out, full body in frame.",
  },
  {
    kind: "body_side",
    label: "Side",
    hint: "Turn 90° to your right, arms relaxed, full body in frame.",
  },
  {
    kind: "body_back",
    label: "Back",
    hint: "Back to the camera, arms slightly out, full body in frame.",
  },
  {
    kind: "calibration",
    label: "Hand + ₹1 coin",
    hint: "Hand flat on a table, palm down, fingers together, with a ₹1 coin placed right beside your palm. Shoot from directly above.",
  },
];
