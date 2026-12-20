import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { data: profileRow } = await supabase
    .from("profiles")
    .select("onboarding_step")
    .eq("user_id", user.id)
    .single();
  if (profileRow?.onboarding_step !== "review_profile") {
    return NextResponse.json({ error: "wrong_step" }, { status: 400 });
  }

  const { error } = await supabase
    .from("profiles")
    .update({ onboarding_step: "done" })
    .eq("user_id", user.id);
  if (error) {
    return NextResponse.json({ error: "db" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
