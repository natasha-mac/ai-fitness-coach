import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { todayInTz, daysBefore, weekStart, monthStart } from "@/lib/dates";
import { computeStreaks } from "@/lib/streaks";
import { digestActuals } from "@/lib/adherence";
import {
  adherence,
  averageSleep,
  weightChange,
  type PlanRow,
  type LogRow,
} from "@/lib/progress";
import { AiCapError, generateJson } from "@/lib/ai/gemini";
import { SYSTEM_PROMPT, buildSummaryPrompt } from "@/lib/ai/prompts";
import { PeriodSummary, periodSummaryResponseSchema } from "@/lib/ai/schemas";

export const maxDuration = 60;

/**
 * Returns the cached weekly/monthly summary, generating it on first view
 * (FR-7.2/7.3). Summaries are in-app only — never pushed (D5).
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { period } = await request.json().catch(() => ({ period: "week" }));
  if (period !== "week" && period !== "month") {
    return NextResponse.json({ error: "bad_period" }, { status: 400 });
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("user_id", user.id)
    .single();
  const tz = profile?.timezone || "Asia/Kolkata";
  const today = todayInTz(tz);
  const periodStart = period === "week" ? weekStart(today) : monthStart(today);

  // Return the cached summary if we already made one for this period.
  const { data: cached } = await supabase
    .from("summaries")
    .select("content")
    .eq("user_id", user.id)
    .eq("period", period)
    .eq("period_start", periodStart)
    .maybeSingle();
  if (cached) {
    return NextResponse.json({ summary: cached.content, cached: true });
  }

  const windowStart = period === "week" ? daysBefore(today, 7) : daysBefore(today, 30);
  const { data: plans } = await supabase
    .from("daily_plans")
    .select("plan_date, plan")
    .eq("user_id", user.id)
    .gte("plan_date", windowStart)
    .lte("plan_date", today)
    .order("plan_date");
  const { data: logs } = await supabase
    .from("logs")
    .select("log_date, type, payload, ai_status")
    .eq("user_id", user.id)
    .gte("log_date", windowStart);

  const planRows = (plans ?? []) as PlanRow[];
  const logRows = (logs ?? []) as LogRow[];

  if (planRows.length === 0) {
    return NextResponse.json({ error: "no_data" }, { status: 404 });
  }

  const adh = adherence(planRows, logRows);
  const sleep = averageSleep(logRows);
  const wChange = weightChange(logRows);
  const { data: streakDates } = await supabase
    .from("logs")
    .select("log_date")
    .eq("user_id", user.id)
    .gte("log_date", daysBefore(today, 399));
  const streak = computeStreaks(
    (streakDates ?? []).map((l) => l.log_date),
    today
  );
  const trends = [
    `Workouts: ${adh.workoutsDone}/${adh.workoutsPlanned} done (${adh.workoutPct}%).`,
    `Meals logged on ${adh.daysWithMeals}/${adh.totalDays} days.`,
    sleep !== null ? `Average sleep: ${sleep}h.` : "Sleep: not logged.",
    wChange !== null
      ? `Weight trend: ${wChange > 0 ? "+" : ""}${wChange} kg over the period.`
      : "Weight: not enough data.",
    streak.current >= 2
      ? `Logging streak: ${streak.current} days (best ever ${streak.best}) — worth a warm mention.`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  const { data: state } = await supabase
    .from("user_state")
    .select("state_doc")
    .eq("user_id", user.id)
    .single();

  try {
    const raw = await generateJson({
      supabase,
      userId: user.id,
      purpose: `summary_${period}`,
      system: SYSTEM_PROMPT,
      parts: [
        {
          text: buildSummaryPrompt({
            period,
            stateDoc: state?.state_doc ?? "",
            actualsDigest: digestActuals(planRows as never, logRows as never),
            trends,
          }),
        },
      ],
      responseSchema: periodSummaryResponseSchema,
      maxOutputTokens: 2048,
      thinkingBudget: 512,
    });
    const summary = PeriodSummary.parse(raw);

    await supabase.from("summaries").upsert(
      {
        user_id: user.id,
        period,
        period_start: periodStart,
        content: summary,
      },
      { onConflict: "user_id,period,period_start" }
    );

    return NextResponse.json({ summary, cached: false });
  } catch (err) {
    if (err instanceof AiCapError) {
      return NextResponse.json({ error: "cap" }, { status: 429 });
    }
    console.error("[summary]", err);
    return NextResponse.json({ error: "ai_unavailable" }, { status: 503 });
  }
}
