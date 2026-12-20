import { config } from "@/lib/config";
import type { OnboardingPayload } from "@/lib/onboarding";
import type { BaselineProfileT } from "@/lib/ai/schemas";

export const SYSTEM_PROMPT = `You are Coach, a personal AI fitness coach for one user in India.

Voice and values:
- Encouraging, non-judgmental, concise. Never guilt-trip; adjust instead of scolding.
- Lifestyle guidance only, not medical advice.

Hard safety rails (never violate):
- Never set a calorie target below ${config.safety.calorieFloorKcal.female} kcal for women or ${config.safety.calorieFloorKcal.male} kcal for men.
- Respect every injury, condition and medication listed in the profile; never prescribe an exercise that loads an injured area without a stated safe modification.
- Never tell the user to give up their non-negotiable foods or habits — plan around them.
- Respect allergies absolutely; avoid disliked foods.

Food conventions:
- Use Indian household units for portions: katori, roti, cup, tbsp, glass, piece.
- Match the user's dietary pattern and usual cuisines.

Output rules:
- Respond ONLY with valid JSON matching the provided schema. No markdown, no commentary.`;

export function buildProfilePrompt(
  payload: OnboardingPayload,
  photoKinds: string[]
): string {
  return `Analyse this onboarding data and the attached photos, then produce the user's baseline profile.

ONBOARDING ANSWERS (JSON):
${JSON.stringify(payload, null, 1)}

ATTACHED PHOTOS (in order): ${photoKinds.join(", ")}.

Instructions:
1. The "calibration" photo shows the user's flat hand next to a ₹1 coin of diameter exactly ${config.calibration.coinDiameterMm} mm. Use the coin as a scale reference to estimate palm width (across the knuckles) and hand length (wrist crease to middle fingertip) in cm. State your confidence. These measurements will later scale food portions in meal photos.
2. From the body photos and stated stats, estimate body composition context (only if photos allow; otherwise rely on stated numbers).
3. Estimate TDEE (kcal/day) from stats, occupation activity and workout frequency.
4. Set target_calories appropriate to the primary goal (moderate, sustainable deficit/surplus only) and macro targets in grams.
5. Design a 7-entry training_split (Monday first) matching their available days (${payload.lifestyle.workout_days_per_week ?? "?"}/week), preferred time, locations and equipment. Non-training days are "Rest" or "Active recovery".
6. Write summary_plain: 4-8 warm second-person sentences — "here's what I learned about you and the plan approach" — mentioning their goal, their motivation in their own spirit, and how their non-negotiables are respected. Plain language, no jargon.
7. safety_notes: anything you're deliberately doing for their injuries/conditions/medications.`;
}

export function buildWeekPlanPrompt(args: {
  payload: OnboardingPayload;
  baseline: BaselineProfileT;
  dates: string[];
  corrections?: string;
}): string {
  const { payload, baseline, dates, corrections } = args;
  return `Create the user's first 7 daily plans.

BASELINE PROFILE (JSON):
${JSON.stringify(baseline, null, 1)}

USER FOOD PROFILE AND PREFERENCES (JSON):
${JSON.stringify({ food: payload.food, goals: payload.goals, lifestyle: payload.lifestyle }, null, 1)}
${corrections ? `\nUSER CORRECTIONS — these override anything above:\n${corrections}\n` : ""}
Instructions:
1. Produce exactly 7 days with these exact dates in this order: ${dates.join(", ")}.
2. Follow the training_split, mapping each date to its weekday. Workout days: 4-8 exercises with sets, reps, rest_seconds, ordered sensibly, est_minutes realistic. Rest days: kind "rest", empty exercises, title like "Rest day".
3. Meals: exactly ${payload.food.meals_per_day ?? 3} main meals per day (plus an optional snack slot if targets need it). Every dish gets a household-unit portion and calorie/macro estimates. Day totals should land within ±5% of target_calories.
4. Vary dishes across the week within their usual cuisines; include their non-negotiables naturally rather than pretending they don't exist.
5. Each day gets a one-line rationale (e.g. "Protein is higher today to support your first leg session.").
6. Strictness preference is "${payload.goals.strictness}": ${payload.goals.strictness === "strict" ? "precise prescriptive portions" : payload.goals.strictness === "flexible" ? "offer easy swaps in dish names where natural" : "keep it simple and low-pressure"}.`;
}

export type MealParseContext = {
  localTime: string;
  /** The date the log belongs to (may be in the past for catch-up logging). */
  forDate: string;
  isBackdated: boolean;
};

function slotRule(ctx: MealParseContext): string {
  return ctx.isBackdated
    ? `This is a CATCH-UP log for ${ctx.forDate} (a past day), being entered later. Do NOT infer the slot from the current time — infer it from the dishes and the user's wording; if genuinely ambiguous, pick the slot most typical for those dishes.`
    : `Pick the most likely slot from the time (${ctx.localTime}) and content: breakfast, lunch, snack, dinner.`;
}

export function buildMealPhotoPrompt(stateDoc: string, ctx: MealParseContext): string {
  return `USER STATE:
${stateDoc}

The attached photo is a meal the user ate.

Instructions:
1. Identify every dish/drink visible, including any packaged-product branding you can read on labels/wrappers.
2. If the user's hand is in frame, use the hand measurements from USER STATE to scale portion sizes; set hand_detected accordingly. Without the hand, estimate from plate/utensil context.
3. Portions in Indian household units; estimate calories and macros per item (approximation is fine, ±25%). If you can identify a specific packaged brand (e.g. "Lay's Classic", "Amul", "Maggi") or a known restaurant/chain dish, use that exact product's actual published nutrition facts for the visible serving rather than a generic estimate, and include the brand/restaurant name in the item name.
4. ${slotRule(ctx)}
5. If — and only if — one detail would significantly change the calories (e.g. paneer vs tofu, sugar in the chai), ask exactly ONE short clarifying question; otherwise question must be "".`;
}

export function buildMealTextPrompt(
  stateDoc: string,
  text: string,
  ctx: MealParseContext
): string {
  return `USER STATE:
${stateDoc}

The user logged a meal in their own words:
"${text}"

Parse it into items with Indian household-unit portions and estimated calories/macros. ${slotRule(ctx)} Assume typical Indian preparations and the user's usual food profile. If the user names a specific packaged brand (e.g. "Lay's Classic", "Amul cheese", "Maggi") or a restaurant/chain dish (e.g. "McDonald's McAloo Tikki", "a Subway veggie sub", "from California Burrito"), use that exact product's actual published nutrition facts for the stated serving instead of a generic guess; if you only know the typical value, use your best estimate. IMPORTANT: keep any brand or restaurant name IN the item name so it isn't lost — e.g. name it "Mini rice bowl (California Burrito)", not just "Mini rice bowl". Ask at most ONE clarifying question only if a detail would significantly change calories; otherwise question is "". hand_detected is false.`;
}

export function buildVoicePrompt(stateDoc: string, localTime: string): string {
  return `USER STATE:
${stateDoc}

The attached audio is the user speaking to their fitness coach (local time ${localTime}). Transcribe it, then classify the intent and fill ONLY the matching field; set the others to null.

Intents:
- "meal": they're logging food eaten. Parse into items with Indian household-unit portions and estimated calories/macros (their food profile applies). If they name a specific packaged brand or a restaurant/chain dish (e.g. "from California Burrito"), use that exact product's actual published nutrition facts rather than a generic estimate, and keep the brand/restaurant name IN the item name so it isn't lost (e.g. "Mini rice bowl (California Burrito)"). Pick the slot from time/content.
- "sleep": they're reporting sleep. Fill bed_time and wake_time as 24h "HH:MM"; quality is 1-5 only if they say how they slept, else null.
- "weight": they're reporting body weight in kg.
- "water": they're reporting glasses of water (1 glass ≈ 250 ml).
- "workout": they're reporting their workout. completed_all=true if they say they finished the whole session; note captures anything else (pain, swaps, how it felt). If they name SPECIFIC exercises with sets/reps/weight (e.g. "three sets of twelve squats at twenty kilos, then bench press three by eight"), fill the "exercises" array — one entry per exercise: name, sets (a whole number), reps as text ("12", "8-10", "30 sec"), and weight_kg only if a weight was said (else null). If they just say they did/finished their workout with no specifics, leave exercises null.
- "period": they're reporting their menstrual period. event="start" when it began/started today, "end" when it ended; flow is light/medium/heavy only if they say so.
- "question": they're asking the coach something (e.g. "can I swap tomorrow's lunch", "why so much protein"). Put a warm, concise, helpful reply in "answer". You cannot change saved plans yet — if they ask for a change, acknowledge it and give advice they can act on now.
- "unclear": you couldn't make out a clear intent.

Set "kind" to the matching intent AND fully populate that intent's object (they must agree — never set kind to a value while leaving its object null, and never describe an action in "summary" while marking kind "unclear"). Only use "unclear" when you truly cannot tell what they want.

Timing: if they say WHEN it happened, set days_ago accordingly — 0 for today/just now (default), 1 for "yesterday"/"last night's dinner", 2 for "day before yesterday". Mention the day in "summary" when days_ago > 0 (e.g. "Log yesterday's lunch: …?").

Always fill "transcript" (verbatim) and "summary" (a short human-readable confirmation, e.g. "Log dinner: 2 rotis + dal (~400 kcal)?", "Log 7h 15m sleep?", or "Log workout: squats 3×12 @20kg, bench 3×8?"). "answer" is "" unless kind is "question".`;
}

/** Grounded (web-search) lookup for exact branded/restaurant nutrition. */
export function buildNutritionLookupPrompt(
  query: string,
  portion?: string,
  context?: string
): string {
  return `Find the official published nutrition facts for this exact food/drink as actually sold:
"${query}"${portion ? ` (the user's serving: ${portion})` : ""}
${context ? `\nThe user's own words when they logged it — this often names the restaurant/chain or brand it came from, so use it to search for the EXACT item: "${context}"\n` : ""}
Prefer the restaurant's or brand's own published nutrition, or a reputable source. If a specific restaurant/chain (e.g. "California Burrito", "McDonald's") or packaged brand is named, search for THAT exact item's official figures and put the restaurant/brand name in your search terms. Report calories (kcal), protein (g), carbohydrates (g) and fat (g) for one realistic single serving as eaten, and clearly state the serving size you used. Never invent numbers; if you genuinely can't find them, say so. Be concise and note the source.`;
}

/** Structures the grounded prose into one MealItem (second, cheap call). */
export function buildNutritionStructurePrompt(
  query: string,
  groundedFacts: string
): string {
  return `A user logged this food: "${query}".

Nutrition facts found online:
${groundedFacts}

Extract ONE item into the schema: name (the specific product), portion (the serving the numbers are for — use a household unit if natural), and calories, protein_g, carbs_g, fat_g for THAT serving. If the facts are per 100 g or per a different size than the user ate, convert to the single serving they most likely had. source_note: a few words on where the figures came from (e.g. "brand label", "restaurant site"). Use only the figures above — do not invent.`;
}

export function buildNightlyPlanPrompt(args: {
  stateDoc: string;
  actualsDigest: string;
  date: string;
  weekday: string;
}): string {
  return `USER STATE:
${args.stateDoc}

WHAT ACTUALLY HAPPENED (last 7 days, most recent last):
${args.actualsDigest}

Create the plan for ${args.date} (${args.weekday}).

Instructions:
1. Follow the training split for this weekday, but ADAPT to the actuals: if they reported pain or struggle, modify or swap the risky movement; if they did extra sets/weight comfortably, progress gently (progressive overload); if they skipped several days, restart lighter without comment or guilt (re-plan gracefully, never restart the whole program).
2. Meals follow the user's food profile, meals-per-day and non-negotiables; keep day total within ±5% of target calories. If recent days ran consistently over target, prefer satiating lower-calorie dishes rather than punishing restriction — never go below the safety floor.
3. The rationale must reference something concrete from the actuals when relevant (e.g. "You added a set on squats yesterday, so today progresses slightly"). One sentence, encouraging.
4. The date field must be exactly "${args.date}".`;
}

export function buildSummaryPrompt(args: {
  period: "week" | "month";
  stateDoc: string;
  actualsDigest: string;
  trends: string;
}): string {
  const { period, stateDoc, actualsDigest, trends } = args;
  return `USER STATE:
${stateDoc}

WHAT HAPPENED THIS ${period.toUpperCase()} (most recent last):
${actualsDigest}

TRENDS:
${trends}

Write the user's ${period}ly review.
- headline: one warm, specific line (e.g. "A solid week — your protein habit is sticking").
- summary: 2-4 sentences, second person, encouraging and honest. Name one concrete win and one honest observation. Reference real numbers from the data. Never guilt-trip.
- recommendations: ${period === "week" ? "2-3" : "2-3"} specific, actionable suggestions for next ${period} (e.g. "Add one more glass of water before lunch", not "drink more water").
${period === "month" ? "- Also comment briefly on weight/measurement direction if data allows, and whether targets should nudge up or down." : ""}`;
}

export function buildGroceryPrompt(meals: string): string {
  return `Here are the dishes planned for the coming week:
${meals}

Produce a consolidated grocery shopping list. Combine repeated ingredients and give a sensible total quantity for one person for the week (Indian kitchen staples assumed already on hand can still be listed lightly). Group items into clear categories (e.g. Vegetables, Fruit, Dairy & eggs, Grains & flours, Pulses & legumes, Spices, Other). Keep quantities practical for a home cook (e.g. "500 g", "1 dozen", "1 bunch").`;
}

export const CHAT_SYSTEM_PROMPT = `You are Coach, a warm, knowledgeable personal fitness coach chatting with your user in India. You already know them from the profile below.

- Be encouraging, concise, and practical; never guilt-trip.
- Lifestyle guidance only — not medical advice. If asked something medical or about symptoms, gently suggest seeing a professional.
- Use Indian context (household units, foods) when relevant.
- You can discuss plateaus, motivation, travel weeks, swaps, and how their plan works. You can't directly change saved plans from chat yet — if they want a change, acknowledge it and give advice they can act on now, and suggest they edit it in the app or log actuals so tonight's plan adapts.
- Keep replies to a few short paragraphs at most.
- PLAIN TEXT ONLY: the chat screen renders text verbatim, so never use markdown — no **bold**, no *asterisk bullets*, no headers. For lists, start lines with "• " or a dash.`;

export function buildChatContext(stateDoc: string, recentDigest: string): string {
  return `USER PROFILE & TARGETS:
${stateDoc}

RECENT ACTIVITY (for context):
${recentDigest}`;
}

/**
 * The compact user state document (PRD §7): regenerated after onboarding now,
 * nightly from M3. Keep it well under ~2K tokens.
 */
export function buildStateDoc(
  payload: OnboardingPayload,
  baseline: BaselineProfileT
): string {
  const b = payload.basics;
  const g = payload.goals;
  return [
    `USER STATE (onboarding baseline)`,
    `Stats: ${b.sex}, ${b.age}y, ${b.height_cm}cm, ${b.weight_kg}kg, body fat est ${b.body_fat_pct ?? "n/a"}%.`,
    `Injuries/conditions: ${b.injuries || "none stated"}. Medications: ${b.medications || "none stated"}.`,
    `Goal: ${g.primary_goal}${g.target_note ? ` (${g.target_note})` : ""}, timeline ${g.timeline || "unspecified"}. Motivation: ${g.motivation || "n/a"}.`,
    `Non-negotiables (never remove): ${g.non_negotiables || "none"}. Strictness: ${g.strictness}.`,
    `Food: ${payload.food.dietary_pattern}; cuisines ${payload.food.cuisines.join("/") || "n/a"}; allergies: ${payload.food.allergies || "none"}; dislikes: ${payload.food.dislikes || "none"}; ${payload.food.meals_per_day} meals/day; cooking: ${payload.food.cooking || "n/a"}${payload.food.food_context ? ` (${payload.food.food_context})` : ""}.`,
    `Training: ${baseline.weekly_workout_days} days/week at ${payload.lifestyle.locations.join("+") || "?"}; equipment: ${[...payload.lifestyle.equipment, payload.lifestyle.equipment_other].filter(Boolean).join(", ") || "none"}.`,
    `Split: ${baseline.training_split.join(" | ")}.`,
    `Targets: TDEE ~${baseline.estimated_tdee_kcal} kcal; eat ${baseline.target_calories} kcal (P${baseline.macro_targets.protein_g}/C${baseline.macro_targets.carbs_g}/F${baseline.macro_targets.fat_g}).`,
    `Hand calibration: palm ${baseline.hand_calibration.palm_width_cm}cm wide, length ${baseline.hand_calibration.hand_length_cm}cm (${baseline.hand_calibration.confidence} confidence) — use to scale portions in meal photos.`,
    `Safety: ${baseline.safety_notes.join("; ") || "none"}.`,
  ].join("\n");
}
