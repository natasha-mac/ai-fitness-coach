import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AiCapError, generateJson } from "@/lib/ai/gemini";
import { SYSTEM_PROMPT, buildVoicePrompt } from "@/lib/ai/prompts";
import {
  VoiceAction,
  voiceActionResponseSchema,
  normalizeVoiceKind,
} from "@/lib/ai/schemas";

export const maxDuration = 60;

const MAX_AUDIO_BYTES = 6 * 1024 * 1024; // ~5 min of compressed speech

/**
 * One Gemini call: audio in → transcript + parsed intent (FR-5.1).
 * Returns the action for the user to confirm; persistence happens client-side
 * after confirmation, reusing the normal log paths.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const form = await request.formData().catch(() => null);
  const audio = form?.get("audio");
  if (!(audio instanceof Blob)) {
    return NextResponse.json({ error: "no_audio" }, { status: 400 });
  }
  if (audio.size > MAX_AUDIO_BYTES) {
    return NextResponse.json({ error: "too_long" }, { status: 413 });
  }

  const mimeType = audio.type?.split(";")[0] || "audio/mp4";
  const { data: state } = await supabase
    .from("user_state")
    .select("state_doc")
    .eq("user_id", user.id)
    .single();

  const localTime = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());

  try {
    const raw = await generateJson({
      supabase,
      userId: user.id,
      purpose: "voice",
      system: SYSTEM_PROMPT,
      parts: [
        { text: buildVoicePrompt(state?.state_doc ?? "", localTime) },
        {
          inlineData: {
            mimeType,
            data: Buffer.from(await audio.arrayBuffer()).toString("base64"),
          },
        },
      ],
      responseSchema: voiceActionResponseSchema,
      maxOutputTokens: 3072,
      // A small reasoning budget markedly improves how reliably the model
      // fills the structured field that matches the spoken intent.
      thinkingBudget: 512,
    });
    return NextResponse.json({
      action: normalizeVoiceKind(VoiceAction.parse(raw)),
    });
  } catch (err) {
    if (err instanceof AiCapError) {
      return NextResponse.json({ error: "cap" }, { status: 429 });
    }
    console.error("[voice]", err);
    return NextResponse.json({ error: "ai_unavailable" }, { status: 503 });
  }
}
