// The wire contract between the AI routes and the client.
//
// PRD §19: every AI operation returns structured JSON conforming to a schema,
// and every response is validated before it reaches the app. The JSON Schemas
// below are handed to the model as `output_config.format`, so the model is
// constrained to this shape; the validators re-check it anyway, because a
// constrained model is not the same as a trusted one — a schema the API
// accepted can still come back with a negative calorie count or an empty item
// list, and neither belongs in the store.
//
// This module is imported by both the route handlers and the browser, so it
// must stay free of server-only imports.

import type { Confidence, FitnessGoal, MealType } from "./types";

/** User-facing error copy. Ported from the prototype, which already had good strings. */
export const AI_ERRORS = {
  unreadable: "The AI response could not be read. Please retry.",
  badFormat: "The AI returned an unexpected format. Please retry.",
  incomplete: "The estimate came back incomplete. Please retry.",
  emptyMeal: "Describe what you ate first.",
  emptyGoal: "Type a goal first, or pick one below.",
} as const;

const GOALS: FitnessGoal[] = [
  "maintain_weight",
  "lose_weight_gradually",
  "gain_muscle_gradually",
  "improve_general_fitness",
];

const MEAL_TYPES: MealType[] = ["breakfast", "lunch", "dinner", "snack", "unspecified"];

const CONFIDENCES: Confidence[] = ["low", "medium", "high"];

/** PRD §9: at most three questions in the single clarification round. */
export const MAX_CLARIFY_QUESTIONS = 3;

// ---------------------------------------------------------------------------
// Payloads exchanged over the wire
// ---------------------------------------------------------------------------

export interface GoalResult {
  goal: FitnessGoal;
}

export interface ClarifyResult {
  needsClarification: boolean;
  questions: string[];
}

/** An estimated item, before the client gives it an id. */
export interface EstimatedItem {
  name: string;
  quantity: number;
  unit: string;
  preparation?: string;
  calories: number;
  proteinGrams: number;
  carbohydrateGrams: number;
  fatGrams: number;
  confidence: Confidence;
}

export interface EstimateResult {
  mealType: MealType;
  items: EstimatedItem[];
  assumptions: string[];
}

export interface RecommendResult {
  title: string;
  description: string;
  ingredients: string[];
  portions: string[];
  estimatedNutrition: {
    calories: number;
    proteinGrams: number;
    carbohydrateGrams: number;
    fatGrams: number;
  };
  rationale: string;
}

// ---------------------------------------------------------------------------
// JSON Schemas (sent to the model as output_config.format)
// ---------------------------------------------------------------------------

// Structured outputs require `additionalProperties: false` on every object, and
// do not support numeric or length constraints — those are enforced in the
// validators below instead.

export const GOAL_SCHEMA = {
  type: "object",
  properties: { goal: { type: "string", enum: GOALS } },
  required: ["goal"],
  additionalProperties: false,
} as const;

export const CLARIFY_SCHEMA = {
  type: "object",
  properties: {
    needsClarification: { type: "boolean" },
    questions: { type: "array", items: { type: "string" } },
  },
  required: ["needsClarification", "questions"],
  additionalProperties: false,
} as const;

export const ESTIMATE_SCHEMA = {
  type: "object",
  properties: {
    mealType: { type: "string", enum: MEAL_TYPES },
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          quantity: { type: "number" },
          unit: { type: "string" },
          // Required so the model always considers it; an empty string means
          // "no preparation worth noting" and is dropped when validating.
          preparation: { type: "string" },
          calories: { type: "number" },
          proteinGrams: { type: "number" },
          carbohydrateGrams: { type: "number" },
          fatGrams: { type: "number" },
          confidence: { type: "string", enum: CONFIDENCES },
        },
        required: [
          "name",
          "quantity",
          "unit",
          "preparation",
          "calories",
          "proteinGrams",
          "carbohydrateGrams",
          "fatGrams",
          "confidence",
        ],
        additionalProperties: false,
      },
    },
    assumptions: { type: "array", items: { type: "string" } },
  },
  required: ["mealType", "items", "assumptions"],
  additionalProperties: false,
} as const;

export const RECOMMEND_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    description: { type: "string" },
    ingredients: { type: "array", items: { type: "string" } },
    portions: { type: "array", items: { type: "string" } },
    estimatedNutrition: {
      type: "object",
      properties: {
        calories: { type: "number" },
        proteinGrams: { type: "number" },
        carbohydrateGrams: { type: "number" },
        fatGrams: { type: "number" },
      },
      required: ["calories", "proteinGrams", "carbohydrateGrams", "fatGrams"],
      additionalProperties: false,
    },
    rationale: { type: "string" },
  },
  required: [
    "title",
    "description",
    "ingredients",
    "portions",
    "estimatedNutrition",
    "rationale",
  ],
  additionalProperties: false,
} as const;

// ---------------------------------------------------------------------------
// Validators
// ---------------------------------------------------------------------------

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

// A function declaration, not an arrow: TypeScript only narrows through a
// never-returning call when it can see the signature at the call site.
function bad(): never {
  throw new Error(AI_ERRORS.badFormat);
}

/** A macro figure: finite, non-negative, and rounded to a whole number for display. */
function macro(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) bad();
  return Math.round(v);
}

function nonEmptyString(v: unknown): string {
  if (typeof v !== "string" || !v.trim()) bad();
  return v.trim();
}

function stringList(v: unknown): string[] {
  if (!Array.isArray(v)) bad();
  return v
    .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    .map((x) => x.trim());
}

export function validateGoal(data: unknown): GoalResult {
  if (!isRecord(data)) bad();
  const { goal } = data;
  if (!GOALS.includes(goal as FitnessGoal)) bad();
  return { goal: goal as FitnessGoal };
}

export function validateClarify(data: unknown): ClarifyResult {
  if (!isRecord(data)) bad();
  const { needsClarification, questions } = data;
  if (typeof needsClarification !== "boolean") bad();

  // PRD §9 caps the round at three questions; enforce it here rather than trust
  // the model to have counted.
  const list = stringList(questions).slice(0, MAX_CLARIFY_QUESTIONS);

  // "Needs clarification" with nothing to ask would strand the user on a panel
  // with no questions, so treat it as no clarification needed.
  if (!needsClarification || !list.length) {
    return { needsClarification: false, questions: [] };
  }
  return { needsClarification: true, questions: list };
}

export function validateEstimate(data: unknown): EstimateResult {
  if (!isRecord(data)) bad();
  const { mealType, items, assumptions } = data;

  if (!MEAL_TYPES.includes(mealType as MealType)) bad();
  if (!Array.isArray(items)) bad();

  // An estimate with no food in it is not an estimate — this is the "incomplete"
  // path the UI already has copy and a retry button for.
  if (!items.length) throw new Error(AI_ERRORS.incomplete);

  const parsed: EstimatedItem[] = items.map((raw) => {
    if (!isRecord(raw)) bad();

    const { quantity, preparation, confidence } = raw;
    if (typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0) bad();

    const prep = typeof preparation === "string" ? preparation.trim() : "";

    return {
      name: nonEmptyString(raw.name),
      quantity,
      unit: nonEmptyString(raw.unit),
      // An empty preparation means "nothing worth noting" — drop it rather than
      // render a blank line in the review card.
      ...(prep ? { preparation: prep } : {}),
      calories: macro(raw.calories),
      proteinGrams: macro(raw.proteinGrams),
      carbohydrateGrams: macro(raw.carbohydrateGrams),
      fatGrams: macro(raw.fatGrams),
      confidence: CONFIDENCES.includes(confidence as Confidence)
        ? (confidence as Confidence)
        : "medium",
    };
  });

  return { mealType: mealType as MealType, items: parsed, assumptions: stringList(assumptions) };
}

export function validateRecommend(data: unknown): RecommendResult {
  if (!isRecord(data)) bad();
  const nutrition = data.estimatedNutrition;
  if (!isRecord(nutrition)) bad();

  const ingredients = stringList(data.ingredients);
  const portions = stringList(data.portions);
  if (!ingredients.length || !portions.length) bad();

  return {
    title: nonEmptyString(data.title),
    description: nonEmptyString(data.description),
    ingredients,
    portions,
    estimatedNutrition: {
      calories: macro(nutrition.calories),
      proteinGrams: macro(nutrition.proteinGrams),
      carbohydrateGrams: macro(nutrition.carbohydrateGrams),
      fatGrams: macro(nutrition.fatGrams),
    },
    rationale: nonEmptyString(data.rationale),
  };
}
