import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import ReminderSettings from "@/components/ReminderSettings";

export const dynamic = "force-dynamic";

type Prefs = {
  morning_plan: boolean;
  workout: boolean;
  meal_nudge: boolean;
  evening: boolean;
};

export default async function RemindersPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: row } = await supabase
    .from("reminder_prefs")
    .select("prefs, quiet_start, quiet_end, workout_time")
    .eq("user_id", user!.id)
    .maybeSingle();

  const onboarding = (
    await supabase
      .from("profiles")
      .select("onboarding")
      .eq("user_id", user!.id)
      .single()
  ).data?.onboarding as { lifestyle?: { workout_time?: string } } | null;

  const defaultPrefs: Prefs = {
    morning_plan: true,
    workout: true,
    meal_nudge: true,
    evening: true,
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Link href="/settings" className="p-1 text-muted" aria-label="Back">
          ‹
        </Link>
        <h1 className="text-2xl font-semibold">Reminders</h1>
      </div>
      <ReminderSettings
        initialPrefs={(row?.prefs as Prefs) ?? defaultPrefs}
        initialQuietStart={row?.quiet_start?.slice(0, 5) ?? "22:00"}
        initialQuietEnd={row?.quiet_end?.slice(0, 5) ?? "07:00"}
        initialWorkoutTime={row?.workout_time?.slice(0, 5) ?? ""}
        onboardingWorkoutPref={onboarding?.lifestyle?.workout_time ?? ""}
      />
    </div>
  );
}
