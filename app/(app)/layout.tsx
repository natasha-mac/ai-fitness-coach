import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hasSupabaseEnv } from "@/lib/env";
import { todayInTz } from "@/lib/dates";
import BottomNav from "@/components/BottomNav";
import InstallHint from "@/components/InstallHint";
import MicButton from "@/components/MicButton";
import SetupNotice from "@/components/SetupNotice";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (!hasSupabaseEnv()) {
    return <SetupNotice />;
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/login");
  }

  const { data: allowed } = await supabase.rpc("is_allowed");
  if (!allowed) {
    redirect("/not-allowed");
  }

  // First allowed visit creates the profile row; later visits are a no-op.
  await supabase.from("profiles").upsert(
    { user_id: user.id, email: user.email ?? "" },
    { onConflict: "user_id", ignoreDuplicates: true }
  );

  const { data: profile } = await supabase
    .from("profiles")
    .select("onboarding_step, timezone")
    .eq("user_id", user.id)
    .single();
  if (profile?.onboarding_step !== "done") {
    redirect("/onboarding");
  }

  const today = todayInTz(profile?.timezone || "Asia/Kolkata");

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col">
      <main className="flex-1 px-4 pb-28 pt-6">
        <InstallHint />
        {children}
      </main>
      <MicButton userId={user.id} today={today} />
      <BottomNav />
    </div>
  );
}
