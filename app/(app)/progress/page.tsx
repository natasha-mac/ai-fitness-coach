import { createClient } from "@/lib/supabase/server";
import { todayInTz, daysBefore } from "@/lib/dates";
import { PHOTOS_BUCKET } from "@/lib/photos";
import { computeStreaks } from "@/lib/streaks";
import { levelFromXp, totalXp, type XpLog } from "@/lib/xp";
import ProgressView from "@/components/ProgressView";
import type { LogRow, PlanRow } from "@/lib/progress";

export const dynamic = "force-dynamic";

export default async function ProgressPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("user_id", user!.id)
    .single();
  const tz = profile?.timezone || "Asia/Kolkata";
  const today = todayInTz(tz);
  const windowStart = daysBefore(today, 35);

  const { data: plans } = await supabase
    .from("daily_plans")
    .select("plan_date, plan")
    .eq("user_id", user!.id)
    .gte("plan_date", windowStart)
    .order("plan_date");
  const { data: logs } = await supabase
    .from("logs")
    .select("log_date, type, payload")
    .eq("user_id", user!.id)
    .gte("log_date", windowStart);

  // Long window feeds both the streak and the lifetime XP/level.
  const { data: streakLogs } = await supabase
    .from("logs")
    .select("log_date, type, payload")
    .eq("user_id", user!.id)
    .gte("log_date", daysBefore(today, 399));
  const streak = computeStreaks(
    (streakLogs ?? []).map((l) => l.log_date),
    today
  );
  const level = levelFromXp(totalXp((streakLogs ?? []) as (XpLog & { log_date: string })[]));

  // Body photos for the monthly side-by-side: earliest baseline + latest set.
  const { data: bodyPhotos } = await supabase
    .from("photos")
    .select("kind, storage_path, taken_at")
    .in("kind", ["body_front", "body_side", "body_back"])
    .order("taken_at", { ascending: true });

  const baselineUrls: Record<string, string> = {};
  let latestUrls: Record<string, string> = {};
  if (bodyPhotos && bodyPhotos.length > 0) {
    const paths = bodyPhotos.map((p) => p.storage_path);
    const { data: signed } = await supabase.storage
      .from(PHOTOS_BUCKET)
      .createSignedUrls(paths, 60 * 60);
    const urlByPath = new Map(
      (signed ?? []).flatMap((s): [string, string][] =>
        s.path && s.signedUrl ? [[s.path, s.signedUrl]] : []
      )
    );
    for (const kind of ["body_front", "body_side", "body_back"]) {
      const ofKind = bodyPhotos.filter((p) => p.kind === kind);
      if (ofKind.length > 0) {
        baselineUrls[kind] = urlByPath.get(ofKind[0].storage_path) ?? "";
        latestUrls[kind] = urlByPath.get(ofKind[ofKind.length - 1].storage_path) ?? "";
      }
    }
    // If only one set exists, don't show a misleading "after".
    if (bodyPhotos.length <= 3) latestUrls = {};
  }

  return (
    <ProgressView
      today={today}
      plans={(plans ?? []) as PlanRow[]}
      logs={(logs ?? []) as LogRow[]}
      streak={streak}
      level={level}
      baselinePhotos={baselineUrls}
      latestPhotos={latestUrls}
    />
  );
}
