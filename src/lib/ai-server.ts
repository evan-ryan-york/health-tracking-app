// The real Claude calls. Server-side only — this is the one module that touches
// ANTHROPIC_API_KEY, and the `server-only` import makes an accidental client
// import a build error rather than a leaked key.
//
// Each of the four PRD §19 operations is one non-streaming request constrained by
// a JSON Schema (`output_config.format`), so the model cannot answer in prose.
// The response is parsed and validated by ai-schema before it leaves this file.

import "server-only";

import Anthropic from "@anthropic-ai/sdk";

import {
  AI_ERRORS,
  CLARIFY_SCHEMA,
  ESTIMATE_SCHEMA,
  GOAL_SCHEMA,
  MAX_CLARIFY_QUESTIONS,
  RECOMMEND_SCHEMA,
  validateClarify,
  validateEstimate,
  validateGoal,
  validateRecommend,
  type ClarifyResult,
  type EstimateResult,
  type GoalResult,
  type RecommendResult,
} from "./ai-schema";
import type { MacroTotals, MealRecommendation, MealType, TimeOfDay } from "./types";

const MODEL = "claude-opus-4-8";

// These are short, well-specified extraction tasks, so they run without thinking
// and at low/medium effort — the user is watching a spinner, and latency is the
// thing most likely to make the app feel broken.
const EFFORT_FAST = "low" as const;
const EFFORT_CAREFUL = "medium" as const;

let client: Anthropic | null = null;

/** Lazily built so a missing key surfaces as a request error, not a boot crash. */
function anthropic(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error("ANTHROPIC_API_KEY is not set. Add it to .env.local.");
  }
  client ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  return client;
}

/**
 * One structured-output call. Returns the parsed JSON object, or throws with the
 * app's own error copy — the caller (a route handler) never sees SDK internals.
 */
async function askForJson(args: {
  system: string;
  prompt: string;
  schema: Record<string, unknown>;
  effort: "low" | "medium";
  maxTokens: number;
}): Promise<unknown> {
  const message = await anthropic().messages.create({
    model: MODEL,
    max_tokens: args.maxTokens,
    system: args.system,
    messages: [{ role: "user", content: args.prompt }],
    output_config: {
      effort: args.effort,
      format: { type: "json_schema", schema: args.schema },
    },
  });

  if (message.stop_reason === "refusal") throw new Error(AI_ERRORS.unreadable);
  // A truncated response is invalid JSON, and a partial macro estimate is worse
  // than none — surface it as the incomplete-estimate retry path.
  if (message.stop_reason === "max_tokens") throw new Error(AI_ERRORS.incomplete);

  const text = message.content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("");

  if (!text.trim()) throw new Error(AI_ERRORS.unreadable);

  try {
    return JSON.parse(text);
  } catch {
    throw new Error(AI_ERRORS.badFormat);
  }
}

const SAFETY = [
  "You are the nutrition-estimation engine inside a personal macro tracker.",
  "You produce rough, honest estimates for everyday food logging.",
  "You are not a clinician: never give medical advice, never comment on the",
  "user's body, and never suggest an extreme or restrictive intake.",
].join(" ");

// ---------------------------------------------------------------------------
// 1. Interpret goal (PRD §5)
// ---------------------------------------------------------------------------

export async function interpretGoal(text: string): Promise<GoalResult> {
  const data = await askForJson({
    system: `${SAFETY} Map the user's description of their fitness goal to exactly one of the four supported structured goals. If the description is ambiguous or does not describe a goal, choose maintain_weight.`,
    prompt: `The user described their fitness goal as:\n\n${text}`,
    schema: GOAL_SCHEMA,
    effort: EFFORT_FAST,
    maxTokens: 256,
  });

  return validateGoal(data);
}

// ---------------------------------------------------------------------------
// 2. Clarification check (PRD §9)
// ---------------------------------------------------------------------------

export async function checkClarification(mealText: string): Promise<ClarifyResult> {
  const data = await askForJson({
    system: [
      SAFETY,
      `Decide whether one round of clarification would meaningfully change the macro estimate for this meal.`,
      `Ask at most ${MAX_CLARIFY_QUESTIONS} short questions, and only about details that move the numbers:`,
      `portion size, number of servings, cooking method, high-calorie sauces/dressings/oils/toppings,`,
      `whether a drink contained sugar, cream or alcohol, and whether a quantity was cooked or uncooked weight.`,
      `If the description already carries enough detail for a reasonable estimate, set needsClarification to false and return no questions.`,
      `Never ask about the user's body, weight or goals.`,
    ].join(" "),
    prompt: `The user described their meal as:\n\n${mealText}`,
    schema: CLARIFY_SCHEMA,
    effort: EFFORT_FAST,
    maxTokens: 512,
  });

  return validateClarify(data);
}

// ---------------------------------------------------------------------------
// 3. Estimate meal (PRD §8)
// ---------------------------------------------------------------------------

export async function estimateMeal(input: {
  text: string;
  clarificationAnswers: string;
  selectedMealType: MealType;
}): Promise<EstimateResult> {
  const parts = [`The user described their meal as:\n\n${input.text}`];

  if (input.clarificationAnswers.trim()) {
    parts.push(
      `They answered these clarifying questions:\n\n${input.clarificationAnswers.trim()}\n\nFold the answers into the estimate.`,
    );
  } else {
    parts.push(
      "They gave no further detail, so use standard serving sizes and state what you assumed.",
    );
  }

  parts.push(
    input.selectedMealType === "unspecified"
      ? "Infer the meal type from the food itself."
      : `The user filed this as: ${input.selectedMealType}. Use that meal type.`,
  );

  const data = await askForJson({
    system: [
      SAFETY,
      "Break the description into individual food and drink items, one per item, with an estimated quantity,",
      "unit, preparation method where it affects the calories, and estimated calories, protein, carbohydrate and fat in grams.",
      "Set confidence per item: high when the description is specific, low when you had to guess the portion.",
      "List the assumptions you made — added fats, sauces, portion defaults — in plain language.",
      "Use common serving sizes when quantities are missing. Leave preparation as an empty string when nothing about the",
      "preparation matters. Never use the user's body weight to infer how much they ate.",
    ].join(" "),
    prompt: parts.join("\n\n"),
    schema: ESTIMATE_SCHEMA,
    effort: EFFORT_CAREFUL,
    maxTokens: 2048,
  });

  const result = validateEstimate(data);

  // The user's explicit choice always wins; "unspecified" defers to the model.
  return {
    ...result,
    mealType:
      input.selectedMealType !== "unspecified" ? input.selectedMealType : result.mealType,
  };
}

// ---------------------------------------------------------------------------
// 4. Recommend / refine meal (PRD §13, §14)
// ---------------------------------------------------------------------------

export async function recommendMeal(input: {
  remaining: MacroTotals;
  dietaryPreferences: string[];
  timeOfDay: TimeOfDay;
  previous?: MealRecommendation | null;
  feedback?: string;
}): Promise<RecommendResult> {
  const { calories, protein, carbs, fat } = input.remaining;

  const parts = [
    `Remaining today: ${calories} kcal, ${protein} g protein, ${carbs} g carbohydrate, ${fat} g fat.`,
    `It is currently ${input.timeOfDay}.`,
    input.dietaryPreferences.length
      ? `Dietary preferences and exclusions (these are hard constraints): ${input.dietaryPreferences.join(", ")}.`
      : "The user listed no dietary preferences or exclusions.",
  ];

  const feedback = input.feedback?.trim();
  if (feedback && input.previous) {
    parts.push(
      `You previously suggested "${input.previous.title}": ${input.previous.description}`,
      `The user replied: "${feedback}"`,
      "Suggest a different meal that answers that feedback while still fitting the remaining macros. Do not repeat the previous suggestion.",
    );

    if (input.previous.userFeedbackHistory.length) {
      parts.push(
        `Earlier feedback in this session, all of which still applies: ${input.previous.userFeedbackHistory.join("; ")}`,
      );
    }
  } else if (feedback) {
    parts.push(`The user asked for: "${feedback}"`);
  }

  const data = await askForJson({
    system: [
      SAFETY,
      "Suggest one practical meal the user could actually cook or order next.",
      "It does not have to hit the remaining macros exactly — land close on protein and leave the day finishable.",
      "Give a short description, the ingredients, concrete portion sizes, the estimated macros for the meal as a whole,",
      "and a rationale that refers to the remaining numbers and explains why this meal fits them.",
      "If the remaining calories are very low or negative, suggest something small and say so plainly in the rationale.",
    ].join(" "),
    prompt: parts.join("\n\n"),
    schema: RECOMMEND_SCHEMA,
    effort: EFFORT_CAREFUL,
    maxTokens: 1536,
  });

  return validateRecommend(data);
}
