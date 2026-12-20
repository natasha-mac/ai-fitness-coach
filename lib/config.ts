export const config = {
  appName: "Coach",
  ai: {
    // Model string is config, not code (PRD §7) — swappable without a deploy.
    model: process.env.GEMINI_MODEL ?? "gemini-2.5-flash",
    dailyCallCap: Number(process.env.AI_DAILY_CALL_CAP ?? 40),
    monthlyBudgetInr: 1000,
    requestTimeoutMs: 60_000,
    // PRD §7: every AI call has timeout + one retry.
    maxAttempts: 2,
    // Flash-class list pricing per million tokens; tunables for the spend meter.
    pricing: {
      inputUsdPerMTok: 0.3,
      outputUsdPerMTok: 2.5,
      usdToInr: 90,
    },
  },
  safety: {
    // R6: hard floor — the server clamps any AI calorie target below this.
    calorieFloorKcal: { female: 1200, male: 1500 },
  },
  images: {
    maxDimensionPx: 768,
    jpegQuality: 0.85,
  },
  calibration: {
    // ₹1 coin, 2011 series onward. Onboarding shows a picture of this exact coin.
    coinDiameterMm: 21.93,
  },
  retention: {
    mealPhotoArchiveDays: 90,
  },
} as const;
