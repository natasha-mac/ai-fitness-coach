import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { emptyPayload, type OnboardingPayload } from "@/lib/onboarding";
import Wizard from "@/components/onboarding/Wizard";

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string }>;
}) {
  const { edit } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Ensure the profile row exists even if the user lands here first.
  await supabase.from("profiles").upsert(
    { user_id: user!.id, email: user!.email ?? "" },
    { onConflict: "user_id", ignoreDuplicates: true }
  );

  const { data: profileRow } = await supabase
    .from("profiles")
    .select("onboarding, onboarding_step")
    .eq("user_id", user!.id)
    .single();

  const step = profileRow?.onboarding_step ?? "not_started";
  if (step === "done" && !edit) {
    redirect("/today");
  }

  const saved = (profileRow?.onboarding ?? {}) as Partial<OnboardingPayload> & {
    baseline?: unknown;
  };
  const initialPayload: OnboardingPayload = {
    basics: { ...emptyPayload.basics, ...saved.basics },
    lifestyle: { ...emptyPayload.lifestyle, ...saved.lifestyle },
    food: { ...emptyPayload.food, ...saved.food },
    goals: { ...emptyPayload.goals, ...saved.goals },
    measurements: { ...emptyPayload.measurements, ...saved.measurements },
  };

  const { data: photoRows } = await supabase
    .from("photos")
    .select("kind")
    .in("kind", ["body_front", "body_side", "body_back", "calibration"]);
  const existingKinds = [...new Set((photoRows ?? []).map((r) => r.kind))];

  return (
    <Wizard
      initialPayload={initialPayload}
      initialStep={step === "done" ? "basics" : step}
      existingPhotoKinds={existingKinds}
      userId={user!.id}
    />
  );
}
