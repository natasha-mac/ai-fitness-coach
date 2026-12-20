import { createClient } from "@/lib/supabase/server";
import { todayInTz, daysBefore } from "@/lib/dates";
import LogView from "@/components/LogView";

export const dynamic = "force-dynamic";

export default async function LogPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const { date: dateParam } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone, cycle_tracking")
    .eq("user_id", user!.id)
    .single();
  const tz = profile?.timezone || "Asia/Kolkata";
  const today = todayInTz(tz);
  const cycleEnabled = Boolean(profile?.cycle_tracking);

  // Backdating floor: up to 13 days back. History fetch: 4 weeks for the pager.
  const earliest = daysBefore(today, 13);
  const initialDate =
    dateParam &&
    /^\d{4}-\d{2}-\d{2}$/.test(dateParam) &&
    dateParam >= earliest &&
    dateParam <= today
      ? dateParam
      : today;

  const { data: logs } = await supabase
    .from("logs")
    .select("id, log_date, type, payload, ai_status, photo_id, created_at")
    .gte("log_date", daysBefore(today, 27))
    .order("created_at", { ascending: false });

  // Recent period events for cycle management (last ~4 months).
  let periodEvents: unknown[] = [];
  if (cycleEnabled) {
    const { data } = await supabase
      .from("logs")
      .select("id, log_date, payload")
      .eq("type", "period")
      .gte("log_date", daysBefore(today, 120))
      .order("log_date", { ascending: false });
    periodEvents = data ?? [];
  }

  return (
    <LogView
      userId={user!.id}
      today={today}
      initialDate={initialDate}
      initialLogs={(logs ?? []) as never}
      cycleEnabled={cycleEnabled}
      initialPeriodEvents={periodEvents as never}
    />
  );
}
