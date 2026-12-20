import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { todayInTz } from "@/lib/dates";
import { AiCapError, generateJson } from "@/lib/ai/gemini";
import { SYSTEM_PROMPT, buildMealTextPrompt } from "@/lib/ai/prompts";
import { MealLogResult, mealLogResponseSchema } from "@/lib/ai/schemas";
import type { MealLogPayload } from "@/lib/logs";

export const maxDuration = 60;

/** Parses an already-persisted typed meal log (FR-4.3). */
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
    .select("id, payload, log_date")
    .eq("id", logId)
    .eq("type", "meal")
    .single();
  const rawText = (log?.payload as MealLogPayload | null)?.raw_text;
  if (!log || !rawText) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const { data: state } = await supabase
    .from("user_state")
    .select("state_doc")
    .eq("user_id", user.id)
    .single();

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
      purpose: "meal_text",
      system: SYSTEM_PROMPT,
      parts: [
        { text: buildMealTextPrompt(state?.state_doc ?? "", rawText, ctx) },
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
    if (err instanceof AiCapError) {
      return NextResponse.json({ error: "cap" }, { status: 429 });
    }
    console.error("[log/meal-text]", err);
    return NextResponse.json({ error: "ai_unavailable" }, { status: 503 });
  }
}
