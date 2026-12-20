import { createClient } from "@/lib/supabase/client";
import { daysBefore } from "@/lib/dates";
import { buildVoiceWorkoutPayload, sleepHours } from "@/lib/logs";
import type { DailyPlanT, VoiceActionT } from "@/lib/ai/schemas";

/**
 * Persists a confirmed voice action (FR-5.2) using the same tables/shapes as
 * the tap and photo paths. Honors days_ago so "yesterday's lunch" lands on
 * yesterday. Returns a short confirmation, or throws on failure.
 */
export async function applyVoiceAction(
  action: VoiceActionT,
  userId: string,
  today: string
): Promise<string> {
  const supabase = createClient();
  const date =
    action.days_ago > 0 ? daysBefore(today, action.days_ago) : today;
  const dayWord =
    action.days_ago === 0 ? "" : action.days_ago === 1 ? " for yesterday" : ` for ${date}`;

  if (action.kind === "meal" && action.meal) {
    const { error } = await supabase.from("logs").insert({
      user_id: userId,
      log_date: date,
      type: "meal",
      source: "voice",
      ai_status: "processed",
      payload: {
        slot: action.meal.slot,
        items: action.meal.items,
        raw_text: action.transcript,
        confirmed: true,
      },
    });
    if (error) throw new Error(error.message);
    return `Meal logged${dayWord}.`;
  }

  if (action.kind === "sleep" && action.sleep) {
    const { bed_time, wake_time, quality } = action.sleep;
    const { error } = await supabase.from("logs").insert({
      user_id: userId,
      log_date: date,
      type: "sleep",
      source: "voice",
      ai_status: "none",
      payload: {
        bed_time,
        wake_time,
        quality: quality ?? null,
        hours: sleepHours(bed_time, wake_time),
      },
    });
    if (error) throw new Error(error.message);
    return "Sleep logged.";
  }

  if (action.kind === "weight" && action.weight) {
    const { error } = await supabase.from("logs").insert({
      user_id: userId,
      log_date: date,
      type: "weight",
      source: "voice",
      ai_status: "none",
      payload: { weight_kg: action.weight.weight_kg },
    });
    if (error) throw new Error(error.message);
    return "Weight logged.";
  }

  if (action.kind === "water" && action.water) {
    const { error } = await supabase.from("logs").insert({
      user_id: userId,
      log_date: date,
      type: "water",
      source: "voice",
      ai_status: "none",
      payload: { glasses: action.water.glasses },
    });
    if (error) throw new Error(error.message);
    return "Water logged.";
  }

  if (action.kind === "period" && action.period) {
    const { error } = await supabase.from("logs").insert({
      user_id: userId,
      log_date: date,
      type: "period",
      source: "voice",
      ai_status: "none",
      payload: { event: action.period.event, flow: action.period.flow ?? undefined },
    });
    if (error) throw new Error(error.message);
    return action.period.event === "start" ? "Period start logged." : "Period end logged.";
  }

  if (action.kind === "workout" && action.workout) {
    const { data: planRow } = await supabase
      .from("daily_plans")
      .select("plan")
      .eq("user_id", userId)
      .eq("plan_date", date)
      .single();
    const plan = planRow?.plan as DailyPlanT | undefined;
    const payload = buildVoiceWorkoutPayload({
      planTitle: plan?.workout.title,
      planExercises: plan?.workout.exercises,
      spoken: action.workout.exercises,
      completedAll: action.workout.completed_all,
      note: action.workout.note,
    });
    const { data: existing } = await supabase
      .from("logs")
      .select("id")
      .eq("user_id", userId)
      .eq("log_date", date)
      .eq("type", "workout")
      .maybeSingle();
    if (existing) {
      const { error } = await supabase
        .from("logs")
        .update({ payload })
        .eq("id", existing.id);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await supabase.from("logs").insert({
        user_id: userId,
        log_date: date,
        type: "workout",
        source: "voice",
        ai_status: "none",
        payload,
      });
      if (error) throw new Error(error.message);
    }
    const loggedCount = action.workout.exercises?.length ?? 0;
    if (loggedCount > 0) {
      return `Logged ${loggedCount} exercise${loggedCount > 1 ? "s" : ""}${dayWord}.`;
    }
    return action.workout.completed_all
      ? `Workout marked done${dayWord}.`
      : `Note added to the workout${dayWord}.`;
  }

  throw new Error("nothing_to_log");
}
