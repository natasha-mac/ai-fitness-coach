import Link from "next/link";
import SignOutButton from "@/components/SignOutButton";
import DataControls from "@/components/DataControls";
import CycleToggle from "@/components/CycleToggle";
import { createClient } from "@/lib/supabase/server";
import { config } from "@/lib/config";
import { todayInTz, monthStart } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone, cycle_tracking, onboarding")
    .eq("user_id", user!.id)
    .single();
  const tz = profile?.timezone || "Asia/Kolkata";
  const sex = (profile?.onboarding as { basics?: { sex?: string } } | null)
    ?.basics?.sex;
  const firstOfMonth = monthStart(todayInTz(tz));

  const { data: usage } = await supabase
    .from("ai_usage")
    .select("est_cost_inr")
    .gte("called_at", `${firstOfMonth}T00:00:00`);
  const spent =
    (usage ?? []).reduce((s, r) => s + Number(r.est_cost_inr), 0) || 0;
  const budget = config.ai.monthlyBudgetInr;
  const pct = Math.min(100, Math.round((spent / budget) * 100));

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Settings</h1>

      <div className="overflow-hidden rounded-2xl bg-card shadow-sm">
        <div className="border-b border-line p-5">
          <p className="text-sm text-muted">Signed in as</p>
          <p className="font-medium">{user?.email}</p>
        </div>
        <Link href="/onboarding?edit=1" className="flex min-h-14 items-center justify-between border-b border-line p-5 active:bg-brand-soft">
          <span className="font-medium">Edit my answers &amp; photos</span>
          <span className="text-muted" aria-hidden="true">›</span>
        </Link>
        <Link href="/settings/reminders" className="flex min-h-14 items-center justify-between border-b border-line p-5 active:bg-brand-soft">
          <span className="font-medium">Reminders &amp; notifications</span>
          <span className="text-muted" aria-hidden="true">›</span>
        </Link>
        <Link href="/photos" className="flex min-h-14 items-center justify-between border-b border-line p-5 active:bg-brand-soft">
          <span className="font-medium">My photos</span>
          <span className="text-muted" aria-hidden="true">›</span>
        </Link>
        <Link href="/grocery" className="flex min-h-14 items-center justify-between border-b border-line p-5 active:bg-brand-soft">
          <span className="font-medium">Grocery list</span>
          <span className="text-muted" aria-hidden="true">›</span>
        </Link>
        <Link href="/chat" className="flex min-h-14 items-center justify-between border-b border-line p-5 active:bg-brand-soft">
          <span className="font-medium">Ask your coach (chat)</span>
          <span className="text-muted" aria-hidden="true">›</span>
        </Link>
        <Link href="/voice-test" className="flex min-h-14 items-center justify-between p-5 active:bg-brand-soft">
          <span className="font-medium">Voice recording test</span>
          <span className="text-muted" aria-hidden="true">›</span>
        </Link>
      </div>

      {/* AI spend meter (FR-9.3) */}
      <div className="rounded-2xl bg-card p-5 shadow-sm">
        <div className="flex items-baseline justify-between">
          <p className="font-medium">AI usage this month</p>
          <p className="text-sm text-muted">
            ₹{spent.toFixed(2)} <span className="text-xs">of ₹{budget}</span>
          </p>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-brand-soft">
          <div
            className={`h-full rounded-full ${pct >= 90 ? "bg-red-500" : "bg-brand"}`}
            style={{ width: `${Math.max(2, pct)}%` }}
          />
        </div>
        <p className="mt-2 text-xs text-muted">
          Resets on the 1st. If the daily limit is ever hit, logging still works —
          the AI just catches up overnight.
        </p>
      </div>

      {sex === "female" && (
        <CycleToggle initialEnabled={Boolean(profile?.cycle_tracking)} />
      )}

      <DataControls />

      <div className="flex justify-center pt-2">
        <SignOutButton />
      </div>

      <p className="text-center text-xs text-muted">
        Coach gives informational guidance only — it&apos;s not medical advice.
      </p>
    </div>
  );
}
