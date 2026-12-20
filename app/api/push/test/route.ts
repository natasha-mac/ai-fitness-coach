import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { sendPush, type PushSub } from "@/lib/webpush";

/** Sends a test notification to all of the user's devices (Settings button). */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { data: subs } = await supabase
    .from("push_subscriptions")
    .select("endpoint, keys")
    .eq("user_id", user.id);
  if (!subs?.length) {
    return NextResponse.json({ error: "no_subscription" }, { status: 404 });
  }

  let delivered = 0;
  for (const sub of subs) {
    const result = await sendPush(sub as PushSub, {
      title: "Coach",
      body: "Test notification — reminders are working! 🎉",
      url: "/today",
    });
    if (result === "ok") delivered++;
    if (result === "gone") {
      await supabase
        .from("push_subscriptions")
        .delete()
        .eq("endpoint", sub.endpoint);
    }
  }

  return NextResponse.json({ delivered });
}
