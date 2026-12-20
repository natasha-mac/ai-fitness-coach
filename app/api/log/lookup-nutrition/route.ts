import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  AiCapError,
  generateGroundedText,
  generateJson,
} from "@/lib/ai/gemini";
import {
  SYSTEM_PROMPT,
  buildNutritionLookupPrompt,
  buildNutritionStructurePrompt,
} from "@/lib/ai/prompts";
import {
  NutritionLookup,
  nutritionLookupResponseSchema,
} from "@/lib/ai/schemas";

export const maxDuration = 60;

const LOOKUP_SYSTEM =
  "You are a precise nutrition lookup assistant. Use web search to find real, published nutrition facts for the exact product named. Never invent numbers.";

/**
 * On-demand exact nutrition for a branded/restaurant item (FR accuracy,
 * client request 2026-07-14). Two calls because Google Search grounding can't
 * return structured JSON: (1) grounded web lookup → prose, (2) structure it.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { query, portion, context } = await request.json().catch(() => ({}));
  if (typeof query !== "string" || !query.trim()) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  try {
    // Step 1: grounded web lookup (plain text — grounding forbids responseSchema).
    const facts = await generateGroundedText({
      supabase,
      userId: user.id,
      purpose: "nutrition_lookup",
      system: LOOKUP_SYSTEM,
      prompt: buildNutritionLookupPrompt(
        query.trim(),
        typeof portion === "string" ? portion : undefined,
        typeof context === "string" ? context : undefined
      ),
      maxOutputTokens: 1024,
    });

    // Step 2: structure the facts into the app's item shape.
    const raw = await generateJson({
      supabase,
      userId: user.id,
      purpose: "nutrition_structure",
      system: SYSTEM_PROMPT,
      parts: [{ text: buildNutritionStructurePrompt(query.trim(), facts) }],
      responseSchema: nutritionLookupResponseSchema,
      maxOutputTokens: 1024,
    });

    return NextResponse.json({ item: NutritionLookup.parse(raw) });
  } catch (err) {
    if (err instanceof AiCapError) {
      return NextResponse.json({ error: "cap" }, { status: 429 });
    }
    console.error("[log/lookup-nutrition]", err);
    return NextResponse.json({ error: "ai_unavailable" }, { status: 503 });
  }
}
