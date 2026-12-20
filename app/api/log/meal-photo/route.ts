import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { todayInTz } from "@/lib/dates";
import { AiCapError, generateJson } from "@/lib/ai/gemini";
import { SYSTEM_PROMPT, buildMealPhotoPrompt } from "@/lib/ai/prompts";
import { MealLogResult, mealLogResponseSchema } from "@/lib/ai/schemas";
import { PHOTOS_BUCKET } from "@/lib/photos";
import type { MealLogPayload } from "@/lib/logs";

export const maxDuration = 60;

/**
 * Enriches an already-persisted meal log (NFR-5: the log row exists before
 * this is called) with the AI's reading of its photo.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { logId } = await request.json().catch(() => ({}));
  if (!logId) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  const { data: log } = await supabase
    .from("logs")
    .select("id, payload, photo_id, log_date")
    .eq("id", logId)
    .eq("type", "meal")
    .single();
  if (!log?.photo_id) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const { data: photo } = await supabase
    .from("photos")
    .select("storage_path")
    .eq("id", log.photo_id)
    .single();
  const { data: state } = await supabase
    .from("user_state")
    .select("state_doc")
    .eq("user_id", user.id)
    .single();
  if (!photo || !state) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const { data: blob } = await supabase.storage
    .from(PHOTOS_BUCKET)
    .download(photo.storage_path);
  if (!blob) {
    return NextResponse.json({ error: "photo_missing" }, { status: 404 });
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("user_id", user.id)
    .single();
  const tz = profile?.timezone || "Asia/Kolkata";
  const localTime = new Intl.DateTimeFormat("en-IN", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());
  const ctx = {
    localTime,
    forDate: log.log_date,
    isBackdated: log.log_date !== todayInTz(tz),
  };

  try {
    const raw = await generateJson({
      supabase,
      userId: user.id,
      purpose: "meal_photo",
      system: SYSTEM_PROMPT,
      parts: [
        { text: buildMealPhotoPrompt(state.state_doc, ctx) },
        {
          inlineData: {
            mimeType: "image/jpeg",
            data: Buffer.from(await blob.arrayBuffer()).toString("base64"),
          },
        },
      ],
      responseSchema: mealLogResponseSchema,
      maxOutputTokens: 2048,
    });
    const result = MealLogResult.parse(raw);

    const payload: MealLogPayload = {
      ...(log.payload as MealLogPayload),
      slot: result.slot,
      items: result.items,
      question: result.question || undefined,
      confirmed: false,
    };
    await supabase
      .from("logs")
      .update({ payload, ai_status: "processed" })
      .eq("id", log.id);

    return NextResponse.json({ result });
  } catch (err) {
    // The log stays 'pending' — the nightly batch will pick it up (NFR-5).
    if (err instanceof AiCapError) {
      return NextResponse.json({ error: "cap" }, { status: 429 });
    }
    console.error("[log/meal-photo]", err);
    return NextResponse.json({ error: "ai_unavailable" }, { status: 503 });
  }
}
