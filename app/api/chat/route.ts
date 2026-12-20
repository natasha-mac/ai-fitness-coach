import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { todayInTz, daysBefore } from "@/lib/dates";
import { digestActuals } from "@/lib/adherence";
import { AiCapError, generateText, type GeminiPart } from "@/lib/ai/gemini";
import { CHAT_SYSTEM_PROMPT, buildChatContext } from "@/lib/ai/prompts";

export const maxDuration = 60;

/** Free-form coach chat (backlog item 3). History persisted in chat_messages. */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { message } = await request.json().catch(() => ({}));
  if (typeof message !== "string" || !message.trim()) {
    return NextResponse.json({ error: "empty" }, { status: 400 });
  }

  // Persist the user's message first (so nothing is lost if the AI fails).
  await supabase.from("chat_messages").insert({
    user_id: user.id,
    role: "user",
    content: message.trim(),
  });

  // Last ~10 messages for continuity (oldest first for the model).
  const { data: history } = await supabase
    .from("chat_messages")
    .select("role, content")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(10);
  const ordered = (history ?? []).reverse();

  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("user_id", user.id)
    .single();
  const tz = profile?.timezone || "Asia/Kolkata";
  const today = todayInTz(tz);

  const { data: state } = await supabase
    .from("user_state")
    .select("state_doc")
    .eq("user_id", user.id)
    .single();
  const { data: plans } = await supabase
    .from("daily_plans")
    .select("plan_date, plan")
    .eq("user_id", user.id)
    .gte("plan_date", daysBefore(today, 7))
    .lte("plan_date", today)
    .order("plan_date");
  const { data: logs } = await supabase
    .from("logs")
    .select("log_date, type, payload, ai_status")
    .eq("user_id", user.id)
    .gte("log_date", daysBefore(today, 7));

  const context = buildChatContext(
    state?.state_doc ?? "",
    digestActuals((plans ?? []) as never, (logs ?? []) as never)
  );

  const contents: { role: "user" | "model"; parts: GeminiPart[] }[] = [
    { role: "user", parts: [{ text: context }] },
    { role: "model", parts: [{ text: "Got it — I have your latest context. How can I help?" }] },
    ...ordered.map((m) => ({
      role: (m.role === "assistant" ? "model" : "user") as "user" | "model",
      parts: [{ text: m.content }] as GeminiPart[],
    })),
  ];

  try {
    const raw = await generateText({
      supabase,
      userId: user.id,
      purpose: "chat",
      system: CHAT_SYSTEM_PROMPT,
      contents,
      maxOutputTokens: 1024,
    });
    // Belt-and-braces: the chat screen renders verbatim text, so strip any
    // markdown the model sneaks in (seen live: **bold** and * bullets).
    const reply = raw
      .replace(/\*\*(.+?)\*\*/g, "$1")
      .replace(/^[ \t]*\*[ \t]+/gm, "• ")
      .replace(/^#+[ \t]+/gm, "");
    await supabase.from("chat_messages").insert({
      user_id: user.id,
      role: "assistant",
      content: reply,
    });
    return NextResponse.json({ reply });
  } catch (err) {
    if (err instanceof AiCapError) {
      return NextResponse.json({ error: "cap" }, { status: 429 });
    }
    console.error("[chat]", err);
    return NextResponse.json({ error: "ai_unavailable" }, { status: 503 });
  }
}
