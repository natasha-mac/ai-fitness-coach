import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { todayInTz } from "@/lib/dates";
import { AiCapError, generateJson } from "@/lib/ai/gemini";
import { SYSTEM_PROMPT, buildGroceryPrompt } from "@/lib/ai/prompts";
import { GroceryList, groceryListResponseSchema, type DailyPlanT } from "@/lib/ai/schemas";

export const maxDuration = 60;

/** Builds a grocery list from the next 7 days of planned meals (backlog item 2). */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("user_id", user.id)
    .single();
  const today = todayInTz(profile?.timezone || "Asia/Kolkata");

  const { data: plans } = await supabase
    .from("daily_plans")
    .select("plan_date, plan")
    .eq("user_id", user.id)
    .gte("plan_date", today)
    .order("plan_date")
    .limit(7);

  if (!plans?.length) {
    return NextResponse.json({ error: "no_plans" }, { status: 404 });
  }

  const mealsText = plans
    .map((p) => {
      const plan = p.plan as DailyPlanT;
      const dishes = plan.meals
        .flatMap((m) => m.dishes.map((d) => `${d.name} (${d.portion})`))
        .join(", ");
      return `${p.plan_date}: ${dishes}`;
    })
    .join("\n");

  try {
    const raw = await generateJson({
      supabase,
      userId: user.id,
      purpose: "grocery",
      system: SYSTEM_PROMPT,
      parts: [{ text: buildGroceryPrompt(mealsText) }],
      responseSchema: groceryListResponseSchema,
      maxOutputTokens: 4096,
      thinkingBudget: 512,
    });
    return NextResponse.json({ list: GroceryList.parse(raw), days: plans.length });
  } catch (err) {
    if (err instanceof AiCapError) {
      return NextResponse.json({ error: "cap" }, { status: 429 });
    }
    console.error("[grocery]", err);
    return NextResponse.json({ error: "ai_unavailable" }, { status: 503 });
  }
}
