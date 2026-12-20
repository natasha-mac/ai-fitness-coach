import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { config } from "@/lib/config";
import { estimateCostInr } from "@/lib/ai/cost";

/** Daily call cap reached (PRD §7) — callers show the friendly fallback. */
export class AiCapError extends Error {
  constructor() {
    super("Daily AI call cap reached");
  }
}

/** Model unreachable / bad output after retry — app must stay usable. */
export class AiUnavailableError extends Error {}

export type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

type GenerateArgs = {
  supabase: SupabaseClient;
  userId: string;
  /** Recorded in ai_usage, e.g. "onboarding_profile". */
  purpose: string;
  system: string;
  parts: GeminiPart[];
  responseSchema: object;
  maxOutputTokens?: number;
  temperature?: number;
  /**
   * Gemini 2.5 "thinking" token budget. Defaults to 0 (off): thinking tokens
   * bill at output rates and silently consume maxOutputTokens. Give the big
   * planning calls a bounded budget; keep quick parses at 0.
   */
  thinkingBudget?: number;
};

async function countCallsToday(
  supabase: SupabaseClient,
  userId: string
): Promise<number> {
  const dayStart = new Date();
  dayStart.setUTCHours(0, 0, 0, 0);
  const { count } = await supabase
    .from("ai_usage")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("called_at", dayStart.toISOString());
  return count ?? 0;
}

async function recordUsage(
  supabase: SupabaseClient,
  userId: string,
  purpose: string,
  status: "ok" | "error" | "timeout",
  inputTokens: number,
  outputTokens: number
) {
  await supabase.from("ai_usage").insert({
    user_id: userId,
    purpose,
    model: config.ai.model,
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    est_cost_inr: estimateCostInr(inputTokens, outputTokens),
    status,
  });
}

async function callOnce(
  body: object
): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    config.ai.requestTimeoutMs
  );
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${config.ai.model}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": process.env.GEMINI_API_KEY ?? "",
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      }
    );
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`Gemini HTTP ${res.status}: ${detail.slice(0, 300)}`);
    }
    const json = await res.json();
    const finishReason = json.candidates?.[0]?.finishReason;
    const parts: { text?: string }[] =
      json.candidates?.[0]?.content?.parts ?? [];
    const text = parts.map((p) => p.text ?? "").join("");
    if (!text || (finishReason && finishReason !== "STOP")) {
      throw new Error(
        `Gemini returned ${text ? "truncated/blocked" : "no"} text (finishReason: ${finishReason})`
      );
    }
    return {
      text,
      inputTokens: json.usageMetadata?.promptTokenCount ?? 0,
      // Thinking tokens bill at output rates — count them in the spend meter.
      outputTokens:
        (json.usageMetadata?.candidatesTokenCount ?? 0) +
        (json.usageMetadata?.thoughtsTokenCount ?? 0),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * One structured-output Gemini call: enforces the daily cap, retries once,
 * records every attempt in ai_usage (the spend meter), returns parsed JSON.
 */
export async function generateJson(args: GenerateArgs): Promise<unknown> {
  const {
    supabase,
    userId,
    purpose,
    system,
    parts,
    responseSchema,
    maxOutputTokens = 8192,
    temperature = 0.6,
    thinkingBudget = 0,
  } = args;

  if (!process.env.GEMINI_API_KEY) {
    throw new AiUnavailableError("GEMINI_API_KEY is not configured");
  }
  if ((await countCallsToday(supabase, userId)) >= config.ai.dailyCallCap) {
    throw new AiCapError();
  }

  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts }],
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema,
      maxOutputTokens,
      temperature,
      thinkingConfig: { thinkingBudget },
    },
  };

  let lastError: unknown;
  for (let attempt = 1; attempt <= config.ai.maxAttempts; attempt++) {
    try {
      const { text, inputTokens, outputTokens } = await callOnce(body);
      const parsed = JSON.parse(text);
      await recordUsage(supabase, userId, purpose, "ok", inputTokens, outputTokens);
      return parsed;
    } catch (err) {
      lastError = err;
      const timedOut = err instanceof Error && err.name === "AbortError";
      await recordUsage(
        supabase,
        userId,
        purpose,
        timedOut ? "timeout" : "error",
        0,
        0
      );
    }
  }
  throw new AiUnavailableError(
    lastError instanceof Error ? lastError.message : "AI call failed"
  );
}

/**
 * Free-text Gemini call for chat/conversation (PRD allows raw prose for chat).
 * Same cap + usage accounting as generateJson, but returns plain text and
 * accepts a multi-turn conversation.
 */
export async function generateText(args: {
  supabase: SupabaseClient;
  userId: string;
  purpose: string;
  system: string;
  contents: { role: "user" | "model"; parts: GeminiPart[] }[];
  maxOutputTokens?: number;
  temperature?: number;
}): Promise<string> {
  const { supabase, userId, purpose, system, contents } = args;

  if (!process.env.GEMINI_API_KEY) {
    throw new AiUnavailableError("GEMINI_API_KEY is not configured");
  }
  if ((await countCallsToday(supabase, userId)) >= config.ai.dailyCallCap) {
    throw new AiCapError();
  }

  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents,
    generationConfig: {
      maxOutputTokens: args.maxOutputTokens ?? 1024,
      temperature: args.temperature ?? 0.8,
      thinkingConfig: { thinkingBudget: 0 },
    },
  };

  let lastError: unknown;
  for (let attempt = 1; attempt <= config.ai.maxAttempts; attempt++) {
    try {
      const { text, inputTokens, outputTokens } = await callOnce(body);
      await recordUsage(supabase, userId, purpose, "ok", inputTokens, outputTokens);
      return text;
    } catch (err) {
      lastError = err;
      const timedOut = err instanceof Error && err.name === "AbortError";
      await recordUsage(supabase, userId, purpose, timedOut ? "timeout" : "error", 0, 0);
    }
  }
  throw new AiUnavailableError(
    lastError instanceof Error ? lastError.message : "AI call failed"
  );
}

/**
 * Grounded call with live Google Search (for exact branded/restaurant
 * nutrition). Returns plain text with real facts — the search tool CANNOT be
 * combined with responseSchema, so callers structure the result in a second
 * generateJson call. Same cap + usage accounting as the others.
 */
export async function generateGroundedText(args: {
  supabase: SupabaseClient;
  userId: string;
  purpose: string;
  system: string;
  prompt: string;
  maxOutputTokens?: number;
  temperature?: number;
}): Promise<string> {
  const { supabase, userId, purpose, system, prompt } = args;

  if (!process.env.GEMINI_API_KEY) {
    throw new AiUnavailableError("GEMINI_API_KEY is not configured");
  }
  if ((await countCallsToday(supabase, userId)) >= config.ai.dailyCallCap) {
    throw new AiCapError();
  }

  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    // Google Search grounding — mutually exclusive with responseSchema.
    tools: [{ google_search: {} }],
    generationConfig: {
      maxOutputTokens: args.maxOutputTokens ?? 1024,
      temperature: args.temperature ?? 0.2,
      thinkingConfig: { thinkingBudget: 0 },
    },
  };

  let lastError: unknown;
  for (let attempt = 1; attempt <= config.ai.maxAttempts; attempt++) {
    try {
      const { text, inputTokens, outputTokens } = await callOnce(body);
      await recordUsage(supabase, userId, purpose, "ok", inputTokens, outputTokens);
      return text;
    } catch (err) {
      lastError = err;
      const timedOut = err instanceof Error && err.name === "AbortError";
      await recordUsage(supabase, userId, purpose, timedOut ? "timeout" : "error", 0, 0);
    }
  }
  throw new AiUnavailableError(
    lastError instanceof Error ? lastError.message : "AI call failed"
  );
}
