import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { config } from "@/lib/config";
import { todayInTz, weekDatesFrom } from "@/lib/dates";
import {
  AiCapError,
  AiUnavailableError,
  generateJson,
  type GeminiPart,
} from "@/lib/ai/gemini";
import {
  SYSTEM_PROMPT,
  buildProfilePrompt,
  buildStateDoc,
  buildWeekPlanPrompt,
} from "@/lib/ai/prompts";
import {
  BaselineProfile,
  WeekPlan,
  applyCalorieFloor,
  baselineProfileResponseSchema,
  weekPlanResponseSchema,
} from "@/lib/ai/schemas";
import type { OnboardingPayload, PhotoSlot } from "@/lib/onboarding";
import { PHOTOS_BUCKET } from "@/lib/photos";

// Two sequential AI calls can take a while on a slow day.
export const maxDuration = 300;

const PHOTO_ORDER: PhotoSlot[] = [
  "body_front",
  "body_side",
  "body_back",
  "calibration",
];

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { data: allowed } = await supabase.rpc("is_allowed");
  if (!allowed) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const { corrections } = await request
    .json()
    .catch(() => ({ corrections: undefined }));

  const { data: profileRow } = await supabase
    .from("profiles")
    .select("onboarding, onboarding_step, timezone")
    .eq("user_id", user.id)
    .single();
  if (
    !profileRow ||
    !["review", "review_profile"].includes(profileRow.onboarding_step)
  ) {
    return NextResponse.json({ error: "wrong_step" }, { status: 400 });
  }
  const payload = profileRow.onboarding as OnboardingPayload;

  // Latest photo of each kind, downloaded server-side for the AI call.
  const { data: photoRows } = await supabase
    .from("photos")
    .select("kind, storage_path, taken_at")
    .in("kind", PHOTO_ORDER)
    .order("taken_at", { ascending: false });
  const photoParts: GeminiPart[] = [];
  const photoKinds: string[] = [];
  for (const kind of PHOTO_ORDER) {
    const row = photoRows?.find((r) => r.kind === kind);
    if (!row) continue;
    const { data: blob } = await supabase.storage
      .from(PHOTOS_BUCKET)
      .download(row.storage_path);
    if (!blob) continue;
    photoParts.push({
      inlineData: {
        mimeType: "image/jpeg",
        data: Buffer.from(await blob.arrayBuffer()).toString("base64"),
      },
    });
    photoKinds.push(kind);
  }
  if (!photoKinds.includes("calibration")) {
    return NextResponse.json({ error: "missing_calibration" }, { status: 400 });
  }

  try {
    // Call 1: baseline profile + hand calibration (photos attached).
    const profileRaw = await generateJson({
      supabase,
      userId: user.id,
      purpose: "onboarding_profile",
      system: SYSTEM_PROMPT,
      parts: [
        {
          text:
            buildProfilePrompt(payload, photoKinds) +
            (corrections
              ? `\n\nUSER CORRECTIONS — these override anything above:\n${corrections}`
              : ""),
        },
        ...photoParts,
      ],
      responseSchema: baselineProfileResponseSchema,
      maxOutputTokens: 8192,
      temperature: 0.4,
      thinkingBudget: 2048,
    });
    const baseline = applyCalorieFloor(
      BaselineProfile.parse(profileRaw),
      payload.basics.sex
    );

    // Call 2: the first 7 daily plans, starting today in the user's timezone.
    const dates = weekDatesFrom(
      todayInTz(profileRow.timezone || "Asia/Kolkata")
    );
    const weekRaw = await generateJson({
      supabase,
      userId: user.id,
      purpose: "onboarding_week_plan",
      system: SYSTEM_PROMPT,
      parts: [
        { text: buildWeekPlanPrompt({ payload, baseline, dates, corrections }) },
      ],
      responseSchema: weekPlanResponseSchema,
      maxOutputTokens: 32768,
      temperature: 0.7,
      thinkingBudget: 2048,
    });
    const week = WeekPlan.parse(weekRaw);

    // Persist: plans first, then state doc, then advance the step.
    const { error: plansError } = await supabase.from("daily_plans").upsert(
      week.days.map((day, i) => ({
        user_id: user.id,
        plan_date: dates[i],
        plan: day,
        rationale: day.rationale,
        status: "active",
        model: config.ai.model,
      })),
      { onConflict: "user_id,plan_date" }
    );
    if (plansError) {
      throw new Error(plansError.message);
    }

    await supabase.from("user_state").upsert(
      {
        user_id: user.id,
        state_doc: buildStateDoc(payload, baseline),
        hand_calibration: baseline.hand_calibration,
      },
      { onConflict: "user_id" }
    );

    await supabase
      .from("profiles")
      .update({
        onboarding: { ...payload, baseline },
        onboarding_step: "review_profile",
      })
      .eq("user_id", user.id);

    return NextResponse.json({ baseline, firstDay: week.days[0] });
  } catch (err) {
    if (err instanceof AiCapError) {
      return NextResponse.json({ error: "cap" }, { status: 429 });
    }
    if (err instanceof AiUnavailableError) {
      return NextResponse.json({ error: "ai_unavailable" }, { status: 503 });
    }
    console.error("[onboarding/complete]", err);
    return NextResponse.json({ error: "ai_invalid" }, { status: 503 });
  }
}
