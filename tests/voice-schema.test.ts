import { describe, expect, it } from "vitest";
import {
  VoiceAction,
  normalizeVoiceKind,
  voiceActionResponseSchema,
} from "@/lib/ai/schemas";

describe("VoiceAction schema (FR-5 intent parsing)", () => {
  it("accepts a sleep action that OMITS the unused fields (the real-world shape)", () => {
    // Gemini omits meal/weight/etc. when they don't apply — must not throw.
    const parsed = VoiceAction.parse({
      transcript: "slept eleven thirty to six forty five",
      kind: "sleep",
      sleep: { bed_time: "23:30", wake_time: "06:45", quality: 3 },
      answer: "",
      summary: "Log 7h 15m sleep?",
    });
    expect(parsed.sleep?.bed_time).toBe("23:30");
    expect(parsed.meal).toBeNull();
    expect(parsed.weight).toBeNull();
  });

  it("accepts explicit nulls too", () => {
    const parsed = VoiceAction.parse({
      transcript: "weight is 61.5",
      kind: "weight",
      meal: null,
      sleep: null,
      weight: { weight_kg: 61.5 },
      water: null,
      workout: null,
      answer: "",
      summary: "Log 61.5 kg?",
    });
    expect(parsed.weight?.weight_kg).toBe(61.5);
  });

  it("parses a meal action with items", () => {
    const parsed = VoiceAction.parse({
      transcript: "two rotis and dal",
      kind: "meal",
      meal: {
        slot: "lunch",
        items: [
          { name: "roti", portion: "2 pieces", calories: 180, protein_g: 6, carbs_g: 36, fat_g: 2 },
        ],
      },
      answer: "",
      summary: "Log lunch?",
    });
    expect(parsed.meal?.items).toHaveLength(1);
  });

  it("normalizeVoiceKind fixes a mislabeled kind when one field is populated", () => {
    // Real failure seen live: period parsed but kind came back "unclear".
    const fixed = normalizeVoiceKind(
      VoiceAction.parse({
        transcript: "my period started today, medium flow",
        kind: "unclear",
        period: { event: "start", flow: "medium" },
        answer: "",
        summary: "Log period start: medium flow?",
      })
    );
    expect(fixed.kind).toBe("period");
  });

  it("normalizeVoiceKind leaves a genuinely unclear action alone", () => {
    const same = normalizeVoiceKind(
      VoiceAction.parse({
        transcript: "uhh",
        kind: "unclear",
        answer: "",
        summary: "",
      })
    );
    expect(same.kind).toBe("unclear");
  });

  it("normalizeVoiceKind recovers period from the transcript when the model hedges", () => {
    const start = normalizeVoiceKind(
      VoiceAction.parse({
        transcript: "my period started today and the flow is heavy",
        kind: "unclear",
        answer: "",
        summary: "",
      })
    );
    expect(start.kind).toBe("period");
    expect(start.period).toMatchObject({ event: "start", flow: "heavy" });

    const end = normalizeVoiceKind(
      VoiceAction.parse({
        transcript: "my period ended today",
        kind: "unclear",
        answer: "",
        summary: "",
      })
    );
    expect(end.period?.event).toBe("end");
  });

  it("parses a workout action with specific exercises", () => {
    const parsed = VoiceAction.parse({
      transcript: "three sets of twelve squats at twenty kilos and bench press three by eight",
      kind: "workout",
      workout: {
        completed_all: false,
        note: "",
        exercises: [
          { name: "Squat", sets: 3, reps: "12", weight_kg: 20 },
          { name: "Bench press", sets: 3, reps: "8" },
        ],
      },
      answer: "",
      summary: "Log workout: squats 3×12 @20kg, bench 3×8?",
    });
    expect(parsed.workout?.exercises).toHaveLength(2);
    // weight omitted on bench press normalises to null.
    expect(parsed.workout?.exercises?.[1].weight_kg).toBeNull();
  });

  it("still accepts a workout action without exercises (just 'I did my workout')", () => {
    const parsed = VoiceAction.parse({
      transcript: "I finished my workout",
      kind: "workout",
      workout: { completed_all: true, note: "" },
      answer: "",
      summary: "Mark workout done?",
    });
    expect(parsed.workout?.completed_all).toBe(true);
    expect(parsed.workout?.exercises).toBeNull();
  });

  it("defaults days_ago to 0 and accepts explicit values (voice catch-up)", () => {
    const todayLog = VoiceAction.parse({
      transcript: "two rotis and dal",
      kind: "meal",
      meal: { slot: "lunch", items: [] },
      answer: "",
      summary: "",
    });
    expect(todayLog.days_ago).toBe(0);

    const yesterday = VoiceAction.parse({
      transcript: "I had dosa for breakfast yesterday",
      kind: "meal",
      meal: {
        slot: "breakfast",
        items: [
          { name: "dosa", portion: "2 pieces", calories: 250, protein_g: 5, carbs_g: 40, fat_g: 8 },
        ],
      },
      days_ago: 1,
      answer: "",
      summary: "Log yesterday's breakfast?",
    });
    expect(yesterday.days_ago).toBe(1);
  });

  it("keeps the Gemini responseSchema kind enum in sync with the zod enum", () => {
    // If these drift, the model is schema-blocked from emitting that intent
    // and every log of that kind has to be rescued by normalizeVoiceKind
    // (this is exactly how voice period logging silently degraded).
    const geminiKinds = (
      voiceActionResponseSchema.properties.kind as { enum: string[] }
    ).enum;
    expect([...geminiKinds].sort()).toEqual(
      [...VoiceAction.shape.kind.options].sort()
    );
  });

  it("rejects an out-of-range weight", () => {
    expect(() =>
      VoiceAction.parse({
        transcript: "x",
        kind: "weight",
        weight: { weight_kg: 5 },
        answer: "",
        summary: "",
      })
    ).toThrow();
  });
});
