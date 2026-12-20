"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { config } from "@/lib/config";
import { downscaleImage } from "@/lib/images";
import { buildPhotoPath, PHOTOS_BUCKET } from "@/lib/photos";
import {
  PHOTO_SLOTS,
  STEP_ORDER,
  type OnboardingPayload,
  type PhotoSlot,
  type StepId,
} from "@/lib/onboarding";
import type { BaselineProfileT, DailyPlanT } from "@/lib/ai/schemas";

// ---------------------------------------------------------------------------
// Small touch-friendly primitives
// ---------------------------------------------------------------------------

function Chips({
  options,
  value,
  onChange,
}: {
  options: { v: string; label: string; hint?: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          onClick={() => onChange(o.v)}
          className={`min-h-11 rounded-xl border px-4 text-sm transition ${
            value === o.v
              ? "border-brand bg-brand-soft font-medium text-foreground"
              : "border-line bg-card text-muted"
          }`}
        >
          {o.label}
          {o.hint && value === o.v && (
            <span className="block text-xs font-normal text-muted">{o.hint}</span>
          )}
        </button>
      ))}
    </div>
  );
}

function MultiChips({
  options,
  value,
  onChange,
}: {
  options: string[];
  value: string[];
  onChange: (v: string[]) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = value.includes(o);
        return (
          <button
            key={o}
            type="button"
            onClick={() =>
              onChange(on ? value.filter((x) => x !== o) : [...value, o])
            }
            className={`min-h-11 rounded-xl border px-4 text-sm transition ${
              on
                ? "border-brand bg-brand-soft font-medium text-foreground"
                : "border-line bg-card text-muted"
            }`}
          >
            {o}
          </button>
        );
      })}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  // min-w-0 lets fields shrink inside grid columns (iOS time inputs are
  // intrinsically wide and otherwise force horizontal scroll).
  return (
    <label className="flex min-w-0 flex-col gap-2">
      <span className="text-sm font-medium">{label}</span>
      {children}
    </label>
  );
}

function NumInput({
  value,
  onChange,
  unit,
  placeholder,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  unit?: string;
  placeholder?: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <input
        type="number"
        inputMode="decimal"
        value={value ?? ""}
        placeholder={placeholder}
        onChange={(e) =>
          onChange(e.target.value === "" ? null : Number(e.target.value))
        }
        className="min-h-12 w-28 rounded-xl border border-line bg-card px-3"
      />
      {unit && <span className="text-sm text-muted">{unit}</span>}
    </div>
  );
}

const textAreaCls =
  "min-h-20 w-full min-w-0 rounded-xl border border-line bg-card p-3 text-base";
const textCls =
  "min-h-12 w-full min-w-0 appearance-none rounded-xl border border-line bg-card px-3";

// ---------------------------------------------------------------------------
// The wizard
// ---------------------------------------------------------------------------

type Phase = "form" | "building" | "review_profile";

const BUILDING_MESSAGES = [
  "Reading everything you told me…",
  "Studying your photos and hand calibration…",
  "Estimating your daily energy needs…",
  "Designing your training split…",
  "Planning a week of meals you'll actually enjoy…",
  "Almost there — putting it all together…",
];

export default function Wizard({
  initialPayload,
  initialStep,
  existingPhotoKinds,
  userId,
}: {
  initialPayload: OnboardingPayload;
  initialStep: string;
  existingPhotoKinds: string[];
  userId: string;
}) {
  const router = useRouter();
  const [payload, setPayload] = useState(initialPayload);
  const [step, setStep] = useState<StepId>(
    (STEP_ORDER as readonly string[]).includes(initialStep)
      ? (initialStep as StepId)
      : "basics"
  );
  const [phase, setPhase] = useState<Phase>(
    initialStep === "review_profile" ? "review_profile" : "form"
  );
  const [photoDone, setPhotoDone] = useState<Record<string, boolean>>(
    Object.fromEntries(existingPhotoKinds.map((k) => [k, true]))
  );
  const [busySlot, setBusySlot] = useState<PhotoSlot | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [baseline, setBaseline] = useState<BaselineProfileT | null>(null);
  const [firstDay, setFirstDay] = useState<DailyPlanT | null>(null);
  const [corrections, setCorrections] = useState("");
  const [buildingMsg, setBuildingMsg] = useState(0);
  const fileInputs = useRef<Partial<Record<PhotoSlot, HTMLInputElement | null>>>({});

  const stepIndex = STEP_ORDER.indexOf(step);

  function set<S extends keyof OnboardingPayload>(
    section: S,
    patch: Partial<OnboardingPayload[S]>
  ) {
    setPayload((p) => ({ ...p, [section]: { ...p[section], ...patch } }));
  }

  async function persist(nextStep: string) {
    const supabase = createClient();
    const { error } = await supabase
      .from("profiles")
      .update({ onboarding: payload, onboarding_step: nextStep })
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
  }

  function validate(): string | null {
    if (step === "basics") {
      const b = payload.basics;
      if (!b.height_cm || !b.weight_kg || !b.age || !b.sex)
        return "Height, weight, age and sex help me get your numbers right.";
    }
    if (step === "lifestyle" && !payload.lifestyle.workout_days_per_week)
      return "Pick how many days a week you want to train.";
    if (step === "food" && !payload.food.dietary_pattern)
      return "Pick your dietary pattern.";
    if (step === "goals") {
      if (!payload.goals.primary_goal) return "Pick your main goal.";
      if (!payload.goals.strictness)
        return "Pick how strict you want me to be.";
    }
    if (step === "photos") {
      const missing = PHOTO_SLOTS.filter((s) => !photoDone[s.kind]);
      if (missing.length)
        return `Still needed: ${missing.map((m) => m.label).join(", ")}.`;
    }
    return null;
  }

  async function next() {
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      if (step === "measurements") {
        await saveMeasurements();
      }
      const nextStep = STEP_ORDER[stepIndex + 1] ?? "review";
      await persist(nextStep);
      setStep(nextStep as StepId);
      window.scrollTo(0, 0);
    } catch {
      setError("Couldn't save — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  function back() {
    setError(null);
    if (stepIndex > 0) setStep(STEP_ORDER[stepIndex - 1]);
  }

  async function saveMeasurements() {
    const m = payload.measurements;
    if (!m.waist_cm && !m.hip_cm && !m.chest_cm && !m.arm_cm) return;
    const supabase = createClient();
    const today = new Date().toISOString().slice(0, 10);
    await supabase
      .from("measurements")
      .delete()
      .eq("user_id", userId)
      .eq("taken_on", today);
    await supabase.from("measurements").insert({
      user_id: userId,
      taken_on: today,
      weight_kg: payload.basics.weight_kg,
      waist_cm: m.waist_cm,
      hip_cm: m.hip_cm,
      chest_cm: m.chest_cm,
      arm_cm: m.arm_cm,
      body_fat_pct: payload.basics.body_fat_pct,
    });
  }

  async function capturePhoto(kind: PhotoSlot, file: File) {
    setBusySlot(kind);
    setError(null);
    const supabase = createClient();
    try {
      const blob = await downscaleImage(
        file,
        config.images.maxDimensionPx,
        config.images.jpegQuality
      );
      // Replace any previous photo of this kind (retake support).
      const { data: old } = await supabase
        .from("photos")
        .select("id, storage_path")
        .eq("kind", kind);
      const path = buildPhotoPath(userId, kind);
      const { error: upErr } = await supabase.storage
        .from(PHOTOS_BUCKET)
        .upload(path, blob, { contentType: "image/jpeg" });
      if (upErr) throw upErr;
      const { error: insErr } = await supabase.from("photos").insert({
        user_id: userId,
        kind,
        storage_path: path,
        meta: { bytes: blob.size },
      });
      if (insErr) throw insErr;
      if (old?.length) {
        await supabase.storage
          .from(PHOTOS_BUCKET)
          .remove(old.map((o) => o.storage_path));
        await supabase
          .from("photos")
          .delete()
          .in("id", old.map((o) => o.id));
      }
      setPhotoDone((d) => ({ ...d, [kind]: true }));
    } catch {
      setError("That photo didn't upload — try again.");
    } finally {
      setBusySlot(null);
    }
  }

  async function build(withCorrections?: string) {
    setPhase("building");
    setError(null);
    const ticker = setInterval(
      () => setBuildingMsg((i) => (i + 1) % BUILDING_MESSAGES.length),
      4000
    );
    try {
      const res = await fetch("/api/onboarding/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ corrections: withCorrections || undefined }),
      });
      if (!res.ok) {
        const { error: code } = await res.json().catch(() => ({ error: "" }));
        if (code === "cap") {
          throw new Error(
            "I've hit today's AI limit. Your answers are all saved — come back tomorrow and tap the button again."
          );
        }
        throw new Error(
          "I couldn't reach the AI just now. Your answers are all saved — try again in a few minutes."
        );
      }
      const data = await res.json();
      setBaseline(data.baseline);
      setFirstDay(data.firstDay);
      setPhase("review_profile");
      window.scrollTo(0, 0);
    } catch (err) {
      setPhase(withCorrections ? "review_profile" : "form");
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      clearInterval(ticker);
    }
  }

  async function confirm() {
    setSaving(true);
    try {
      const res = await fetch("/api/onboarding/confirm", { method: "POST" });
      if (!res.ok) throw new Error();
      router.push("/today");
      router.refresh();
    } catch {
      setSaving(false);
      setError("Couldn't save — try again.");
    }
  }

  // -------------------------------------------------------------------------
  // Phases
  // -------------------------------------------------------------------------

  if (phase === "building") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-brand-soft border-t-brand" />
        <p className="font-medium">{BUILDING_MESSAGES[buildingMsg]}</p>
        <p className="text-sm text-muted">
          This takes a minute or so — please keep the app open.
        </p>
      </div>
    );
  }

  if (phase === "review_profile") {
    return (
      <div className="flex flex-col gap-5">
        <h1 className="text-2xl font-semibold">Here&apos;s what I learned about you</h1>
        {baseline ? (
          <>
            <div className="rounded-2xl bg-card p-5 leading-relaxed shadow-sm">
              {baseline.summary_plain}
            </div>
            <div className="grid grid-cols-2 gap-3 text-center">
              <Stat label="Daily calories" value={`${Math.round(baseline.target_calories)} kcal`} />
              <Stat label="Protein / day" value={`${Math.round(baseline.macro_targets.protein_g)} g`} />
              <Stat label="Training days" value={`${baseline.weekly_workout_days}/week`} />
              <Stat label="Burn estimate" value={`${Math.round(baseline.estimated_tdee_kcal)} kcal`} />
            </div>
            <div className="rounded-2xl bg-card p-5 shadow-sm">
              <p className="mb-2 text-sm font-medium">Your week at a glance</p>
              {baseline.training_split.map((d, i) => (
                <p key={i} className="text-sm text-muted">
                  <span className="inline-block w-12 font-medium text-foreground">
                    {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][i]}
                  </span>
                  {d}
                </p>
              ))}
            </div>
            {baseline.safety_notes.length > 0 && (
              <div className="rounded-2xl bg-brand-soft p-4 text-sm">
                <p className="mb-1 font-medium">Looking after you</p>
                {baseline.safety_notes.map((n, i) => (
                  <p key={i}>• {n}</p>
                ))}
              </div>
            )}
            {firstDay && (
              <p className="text-sm text-muted">
                Your first day&apos;s full plan (workout + meals) is ready and
                waiting on the Today screen.
              </p>
            )}
          </>
        ) : (
          <p className="text-muted">
            Your profile was already generated. Confirm to start, or add
            corrections below to regenerate it.
          </p>
        )}

        <Field label="Anything I got wrong? (optional)">
          <textarea
            className={textAreaCls}
            placeholder="e.g. I can't train on Wednesdays, and I don't like oats"
            value={corrections}
            onChange={(e) => setCorrections(e.target.value)}
          />
        </Field>

        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

        <button
          onClick={confirm}
          disabled={saving}
          className="btn-3d min-h-14 rounded-2xl bg-brand font-bold text-white disabled:opacity-60"
        >
          {saving ? "Starting…" : "Looks right — let's begin!"}
        </button>
        <button
          onClick={() => build(corrections)}
          disabled={!corrections.trim() || saving}
          className="min-h-12 rounded-2xl border border-line bg-card font-medium disabled:opacity-50"
        >
          Fix it with my notes
        </button>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Form steps
  // -------------------------------------------------------------------------

  return (
    <div className="flex flex-col gap-5 pb-10">
      <div>
        <p className="text-sm text-muted">
          Step {stepIndex + 1} of {STEP_ORDER.length}
        </p>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-brand-soft">
          <div
            className="h-full rounded-full bg-brand transition-all"
            style={{ width: `${((stepIndex + 1) / STEP_ORDER.length) * 100}%` }}
          />
        </div>
      </div>

      {step === "basics" && (
        <section className="flex flex-col gap-4">
          <h1 className="text-2xl font-semibold">Let&apos;s get to know you</h1>
          <p className="-mt-2 text-sm text-muted">
            I&apos;m your coach, not your doctor — my guidance is informational,
            not medical advice. Your answers stay private to you.
          </p>
          <Field label="Height">
            <NumInput value={payload.basics.height_cm} unit="cm" placeholder="160"
              onChange={(v) => set("basics", { height_cm: v })} />
          </Field>
          <Field label="Current weight">
            <NumInput value={payload.basics.weight_kg} unit="kg" placeholder="60"
              onChange={(v) => set("basics", { weight_kg: v })} />
          </Field>
          <Field label="Age">
            <NumInput value={payload.basics.age} unit="years" placeholder="25"
              onChange={(v) => set("basics", { age: v })} />
          </Field>
          <Field label="Sex">
            <Chips
              options={[{ v: "female", label: "Female" }, { v: "male", label: "Male" }]}
              value={payload.basics.sex}
              onChange={(v) => set("basics", { sex: v as "female" | "male" })}
            />
          </Field>
          <Field label="Body fat estimate (optional — skip if unsure)">
            <NumInput value={payload.basics.body_fat_pct} unit="%" placeholder="25"
              onChange={(v) => set("basics", { body_fat_pct: v })} />
          </Field>
          <Field label="Any injuries or health conditions I should work around?">
            <textarea className={textAreaCls} placeholder="e.g. lower-back pain, knee clicks on squats — or 'none'"
              value={payload.basics.injuries}
              onChange={(e) => set("basics", { injuries: e.target.value })} />
          </Field>
          <Field label="Medications that affect diet or exercise (optional)">
            <input className={textCls} value={payload.basics.medications}
              onChange={(e) => set("basics", { medications: e.target.value })} />
          </Field>
        </section>
      )}

      {step === "lifestyle" && (
        <section className="flex flex-col gap-4">
          <h1 className="text-2xl font-semibold">Your days</h1>
          <Field label="How active is your typical day?">
            <Chips
              options={[
                { v: "sedentary", label: "Mostly at a desk" },
                { v: "light", label: "Some moving around" },
                { v: "moderate", label: "On my feet a lot" },
                { v: "heavy", label: "Physically demanding" },
              ]}
              value={payload.lifestyle.occupation_activity}
              onChange={(v) => set("lifestyle", { occupation_activity: v })}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Usual bedtime">
              <input type="time" className={textCls} value={payload.lifestyle.sleep_time}
                onChange={(e) => set("lifestyle", { sleep_time: e.target.value })} />
            </Field>
            <Field label="Usual wake time">
              <input type="time" className={textCls} value={payload.lifestyle.wake_time}
                onChange={(e) => set("lifestyle", { wake_time: e.target.value })} />
            </Field>
          </div>
          <Field label="Workout days per week">
            <Chips
              options={[2, 3, 4, 5, 6].map((n) => ({ v: String(n), label: String(n) }))}
              value={String(payload.lifestyle.workout_days_per_week ?? "")}
              onChange={(v) => set("lifestyle", { workout_days_per_week: Number(v) })}
            />
          </Field>
          <Field label="Preferred workout time">
            <Chips
              options={[
                { v: "morning", label: "Morning" },
                { v: "afternoon", label: "Afternoon" },
                { v: "evening", label: "Evening" },
              ]}
              value={payload.lifestyle.workout_time}
              onChange={(v) => set("lifestyle", { workout_time: v })}
            />
          </Field>
          <Field label="Where will you work out? (pick all that apply)">
            <MultiChips
              options={["Home", "Gym", "Outdoors"]}
              value={payload.lifestyle.locations}
              onChange={(v) => set("lifestyle", { locations: v })}
            />
          </Field>
          <Field label="Equipment you have access to">
            <MultiChips
              options={["None / bodyweight", "Dumbbells", "Resistance bands", "Barbell", "Gym machines", "Treadmill/cycle"]}
              value={payload.lifestyle.equipment}
              onChange={(v) => set("lifestyle", { equipment: v })}
            />
          </Field>
          <Field label="Anything else? (optional)">
            <input className={textCls} placeholder="e.g. skipping rope, yoga mat"
              value={payload.lifestyle.equipment_other}
              onChange={(e) => set("lifestyle", { equipment_other: e.target.value })} />
          </Field>
          <Field label="What movement do you already do? (optional)">
            <textarea className={textAreaCls} placeholder="e.g. evening walks, yoga on Sundays"
              value={payload.lifestyle.current_activity}
              onChange={(e) => set("lifestyle", { current_activity: e.target.value })} />
          </Field>
        </section>
      )}

      {step === "food" && (
        <section className="flex flex-col gap-4">
          <h1 className="text-2xl font-semibold">How you eat</h1>
          <Field label="Dietary pattern">
            <Chips
              options={[
                { v: "vegetarian", label: "Vegetarian" },
                { v: "eggetarian", label: "Eggetarian" },
                { v: "non-vegetarian", label: "Non-veg" },
                { v: "vegan", label: "Vegan" },
              ]}
              value={payload.food.dietary_pattern}
              onChange={(v) => set("food", { dietary_pattern: v })}
            />
          </Field>
          <Field label="Cuisines you usually eat">
            <MultiChips
              options={["North Indian", "South Indian", "Continental", "Chinese", "Salads & bowls", "Street food"]}
              value={payload.food.cuisines}
              onChange={(v) => set("food", { cuisines: v })}
            />
          </Field>
          <Field label="Allergies (very important — I'll never include these)">
            <input className={textCls} placeholder="e.g. peanuts — or 'none'"
              value={payload.food.allergies}
              onChange={(e) => set("food", { allergies: e.target.value })} />
          </Field>
          <Field label="Foods you just don't like (optional)">
            <input className={textCls} placeholder="e.g. lauki, raw onion"
              value={payload.food.dislikes}
              onChange={(e) => set("food", { dislikes: e.target.value })} />
          </Field>
          <Field label="Meals per day">
            <Chips
              options={[2, 3, 4, 5].map((n) => ({ v: String(n), label: String(n) }))}
              value={String(payload.food.meals_per_day ?? "")}
              onChange={(v) => set("food", { meals_per_day: Number(v) })}
            />
          </Field>
          <Field label="Who cooks?">
            <Chips
              options={[
                { v: "self", label: "I do" },
                { v: "family", label: "Family / cook" },
                { v: "pg_mess", label: "PG / mess food" },
                { v: "mixed", label: "Mix of both" },
                { v: "order", label: "Mostly order in" },
              ]}
              value={payload.food.cooking}
              onChange={(v) => set("food", { cooking: v })}
            />
          </Field>
          <Field label="Anything about your food setup I should know? (optional)">
            <textarea
              className={textAreaCls}
              placeholder="e.g. my PG serves fixed breakfast and lunch, but I choose my own dinner"
              value={payload.food.food_context}
              onChange={(e) => set("food", { food_context: e.target.value })}
            />
          </Field>
          <Field label="Eating out / ordering per week">
            <Chips
              options={[
                { v: "0-1", label: "0–1 times" },
                { v: "2-3", label: "2–3 times" },
                { v: "4+", label: "4+ times" },
              ]}
              value={payload.food.eating_out_per_week}
              onChange={(v) => set("food", { eating_out_per_week: v })}
            />
          </Field>
          <Field label="Water habit">
            <Chips
              options={[
                { v: "low", label: "Often forget" },
                { v: "ok", label: "A few glasses" },
                { v: "good", label: "2L+ most days" },
              ]}
              value={payload.food.water_habit}
              onChange={(v) => set("food", { water_habit: v })}
            />
          </Field>
          <Field label="Supplements you take (optional)">
            <input className={textCls} placeholder="e.g. whey, vitamin D"
              value={payload.food.supplements}
              onChange={(e) => set("food", { supplements: e.target.value })} />
          </Field>
        </section>
      )}

      {step === "goals" && (
        <section className="flex flex-col gap-4">
          <h1 className="text-2xl font-semibold">What we&apos;re working towards</h1>
          <Field label="Main goal">
            <Chips
              options={[
                { v: "fat_loss", label: "Fat loss" },
                { v: "muscle_gain", label: "Muscle gain" },
                { v: "recomposition", label: "Tone up (recomposition)" },
                { v: "endurance", label: "Endurance" },
                { v: "general_health", label: "General health" },
              ]}
              value={payload.goals.primary_goal}
              onChange={(v) => set("goals", { primary_goal: v })}
            />
          </Field>
          <Field label="A target, if you have one (optional)">
            <input className={textCls} placeholder="e.g. 58 kg, or fit into my old jeans"
              value={payload.goals.target_note}
              onChange={(e) => set("goals", { target_note: e.target.value })} />
          </Field>
          <Field label="Rough timeline">
            <Chips
              options={[
                { v: "3 months", label: "~3 months" },
                { v: "6 months", label: "~6 months" },
                { v: "1 year", label: "~1 year" },
                { v: "no rush", label: "No rush" },
              ]}
              value={payload.goals.timeline}
              onChange={(v) => set("goals", { timeline: v })}
            />
          </Field>
          <Field label="Why does this matter to you? (I'll keep it in mind on tough days)">
            <textarea className={textAreaCls} placeholder="in your own words…"
              value={payload.goals.motivation}
              onChange={(e) => set("goals", { motivation: e.target.value })} />
          </Field>
          <Field label="Non-negotiables — foods or habits you won't give up">
            <textarea className={textAreaCls}
              placeholder="e.g. chai with sugar twice a day, Sunday biryani. I'll plan around these, never against them."
              value={payload.goals.non_negotiables}
              onChange={(e) => set("goals", { non_negotiables: e.target.value })} />
          </Field>
          <Field label="How strict should I be?">
            <Chips
              options={[
                { v: "strict", label: "Strict", hint: "precise portions, firm corrections" },
                { v: "flexible", label: "Flexible", hint: "guidelines with easy swaps" },
                { v: "nudge", label: "Just nudge me", hint: "gentle suggestions only" },
              ]}
              value={payload.goals.strictness}
              onChange={(v) => set("goals", { strictness: v as OnboardingPayload["goals"]["strictness"] })}
            />
          </Field>
        </section>
      )}

      {step === "measurements" && (
        <section className="flex flex-col gap-4">
          <h1 className="text-2xl font-semibold">Baseline measurements</h1>
          <p className="-mt-2 text-sm text-muted">
            Use a soft tape, relaxed (not pulled tight). These make your monthly
            progress visible even when the scale doesn&apos;t move. Optional but
            worth the two minutes — I&apos;ll re-ask monthly.
          </p>
          <Field label="Waist (at the navel)">
            <NumInput value={payload.measurements.waist_cm} unit="cm"
              onChange={(v) => set("measurements", { waist_cm: v })} />
          </Field>
          <Field label="Hip (widest point)">
            <NumInput value={payload.measurements.hip_cm} unit="cm"
              onChange={(v) => set("measurements", { hip_cm: v })} />
          </Field>
          <Field label="Chest (nipple line)">
            <NumInput value={payload.measurements.chest_cm} unit="cm"
              onChange={(v) => set("measurements", { chest_cm: v })} />
          </Field>
          <Field label="Upper arm (relaxed)">
            <NumInput value={payload.measurements.arm_cm} unit="cm"
              onChange={(v) => set("measurements", { arm_cm: v })} />
          </Field>
        </section>
      )}

      {step === "photos" && (
        <section className="flex flex-col gap-4">
          <h1 className="text-2xl font-semibold">Photos</h1>
          <p className="-mt-2 text-sm text-muted">
            Three body photos become your private baseline for monthly progress
            comparisons, and the hand photo is my measuring tape for portion
            sizes. All four stay in your private vault — only you can ever see
            them.
          </p>
          <div className="rounded-2xl bg-brand-soft p-4 text-sm">
            <p className="font-medium">For the hand photo</p>
            <p className="mt-1">
              Use a current <span className="font-medium">₹1 coin</span> (the
            small silver one, 2011 or newer). Hand flat on a table, coin right
              beside your palm, photo from directly above.
            </p>
          </div>
          {PHOTO_SLOTS.map((slot) => (
            <div key={slot.kind} className="rounded-2xl bg-card p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-medium">
                    {slot.label}{" "}
                    {photoDone[slot.kind] && <span className="text-brand">✓</span>}
                  </p>
                  <p className="mt-1 text-xs text-muted">{slot.hint}</p>
                </div>
                <button
                  type="button"
                  onClick={() => fileInputs.current[slot.kind]?.click()}
                  disabled={busySlot !== null}
                  className="ml-3 min-h-11 shrink-0 rounded-xl bg-brand px-4 text-sm font-medium text-white disabled:opacity-60"
                >
                  {busySlot === slot.kind
                    ? "Uploading…"
                    : photoDone[slot.kind]
                      ? "Retake"
                      : "Take photo"}
                </button>
              </div>
              <input
                ref={(el) => {
                  fileInputs.current[slot.kind] = el;
                }}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void capturePhoto(slot.kind, f);
                }}
              />
            </div>
          ))}
        </section>
      )}

      {step === "review" && (
        <section className="flex flex-col gap-4">
          <h1 className="text-2xl font-semibold">Ready to build your plan</h1>
          <p className="-mt-2 text-sm text-muted">
            Here&apos;s what I&apos;ll work from. Tap any step above the button
            to go back and change it.
          </p>
          <div className="rounded-2xl bg-card p-5 text-sm shadow-sm">
            <Row k="You" v={`${payload.basics.sex || "—"}, ${payload.basics.age ?? "—"}y · ${payload.basics.height_cm ?? "—"}cm · ${payload.basics.weight_kg ?? "—"}kg`} />
            <Row k="Goal" v={`${payload.goals.primary_goal.replaceAll("_", " ") || "—"} · ${payload.goals.timeline || "no timeline"}`} />
            <Row k="Training" v={`${payload.lifestyle.workout_days_per_week ?? "—"} days/week · ${payload.lifestyle.locations.join(", ") || "—"}`} />
            <Row k="Food" v={`${payload.food.dietary_pattern || "—"} · ${payload.food.meals_per_day ?? "—"} meals/day`} />
            <Row k="Non-negotiables" v={payload.goals.non_negotiables || "none"} />
            <Row k="Coaching style" v={payload.goals.strictness || "—"} />
          </div>
          <div className="flex flex-wrap gap-2">
            {STEP_ORDER.slice(0, 6).map((s, i) => (
              <button key={s} type="button" onClick={() => setStep(s)}
                className="min-h-10 rounded-lg border border-line bg-card px-3 text-xs text-muted">
                {i + 1}. {s === "measurements" ? "measure" : s}
              </button>
            ))}
          </div>
          <button
            onClick={() => build()}
            className="btn-3d min-h-14 rounded-2xl bg-brand text-base font-bold text-white"
          >
            Build my plan ✨
          </button>
          <p className="text-center text-xs text-muted">
            Takes about a minute. One reminder: I&apos;m a coach, not a doctor.
          </p>
        </section>
      )}

      {error && (
        <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}

      {step !== "review" && (
        <div className="flex gap-3">
          {stepIndex > 0 && (
            <button onClick={back}
              className="min-h-13 flex-1 rounded-2xl border border-line bg-card font-medium">
              Back
            </button>
          )}
          <button onClick={next} disabled={saving}
            className="btn-3d min-h-13 flex-[2] rounded-2xl bg-brand font-bold text-white disabled:opacity-60">
            {saving ? "Saving…" : "Next"}
          </button>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-card p-4 shadow-sm">
      <p className="text-lg font-semibold">{value}</p>
      <p className="text-xs text-muted">{label}</p>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <p className="border-b border-line py-2 last:border-0">
      <span className="font-medium">{k}: </span>
      <span className="text-muted">{v}</span>
    </p>
  );
}
