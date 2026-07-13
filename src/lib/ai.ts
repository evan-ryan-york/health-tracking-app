// The AI seam.
//
// These four functions are the contract the app codes against. They run in the
// browser, so they cannot call Claude directly — the API key would ship to the
// client. Instead each one POSTs to its route handler under /api/ai, which makes
// the real, structured-output call server-side (see ai-server.ts).
//
// The signatures are unchanged from the stub era: the store, the pages and the
// error/retry UI never learned that a network appeared underneath them.
//
// Two behaviours are worth knowing about:
//   - responses are validated again here (PRD §19) — the app never stores a shape
//     it has not checked, no matter what came back over the wire;
//   - any input containing the literal token FAILTEST fails before the request is
//     made, so the error and retry paths stay exercisable by hand and in tests.

import {
  AI_ERRORS,
  validateClarify,
  validateEstimate,
  validateGoal,
  validateRecommend,
  type ClarifyResult,
} from "./ai-schema";
import type {
  FitnessGoal,
  FoodItem,
  MacroTotals,
  MealRecommendation,
  MealType,
  TimeOfDay,
} from "./types";

export { AI_ERRORS };

/** Dev-only escape hatch: put this token in any input to force a failure. */
const FAIL_TOKEN = "FAILTEST";

const newId = (prefix: string): string =>
  `${prefix}-${globalThis.crypto.randomUUID().slice(0, 8)}`;

/**
 * POST to an AI route and hand back the parsed JSON.
 *
 * Every failure — offline, non-2xx, unparseable body — becomes an Error carrying
 * user-facing copy, because that message goes straight into the UI. The route
 * sends its own copy in `{ error }`; anything else falls back to "unreadable".
 */
async function callAi(route: string, payload: unknown): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`/api/ai/${route}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    // Network-level failure: no response at all.
    throw new Error(AI_ERRORS.unreadable);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new Error(AI_ERRORS.badFormat);
  }

  if (!response.ok) {
    const message =
      typeof (body as { error?: unknown })?.error === "string"
        ? (body as { error: string }).error
        : AI_ERRORS.unreadable;
    throw new Error(message);
  }

  return body;
}

// ---------------------------------------------------------------------------
// 1. Interpret goal
// ---------------------------------------------------------------------------

export async function interpretGoal(text: string): Promise<FitnessGoal> {
  if (text.includes(FAIL_TOKEN)) throw new Error(AI_ERRORS.unreadable);

  const body = await callAi("goal", { text });
  return validateGoal(body).goal;
}

// ---------------------------------------------------------------------------
// 2. Clarification check
// ---------------------------------------------------------------------------

export async function checkClarification(mealText: string): Promise<ClarifyResult> {
  if (mealText.includes(FAIL_TOKEN)) throw new Error(AI_ERRORS.badFormat);

  const body = await callAi("clarify", { text: mealText });
  return validateClarify(body);
}

// ---------------------------------------------------------------------------
// 3. Estimate meal
// ---------------------------------------------------------------------------

export async function estimateMeal(input: {
  text: string;
  clarificationAnswers: string; // "" when skipped
  selectedMealType: MealType;
}): Promise<{ mealType: MealType; items: FoodItem[]; assumptions: string[] }> {
  const text = input.text.trim();
  if (!text) throw new Error(AI_ERRORS.emptyMeal);
  if (text.includes(FAIL_TOKEN)) throw new Error(AI_ERRORS.incomplete);

  const body = await callAi("estimate", {
    text,
    clarificationAnswers: input.clarificationAnswers,
    selectedMealType: input.selectedMealType,
  });

  const result = validateEstimate(body);

  // Ids are minted here rather than by the model: they are React keys and edit
  // handles, not data the model has any business inventing.
  return {
    mealType: result.mealType,
    items: result.items.map((it) => ({ ...it, id: newId("item") })),
    assumptions: result.assumptions,
  };
}

// ---------------------------------------------------------------------------
// 4. Recommend / refine meal
// ---------------------------------------------------------------------------

export async function recommendMeal(input: {
  remaining: MacroTotals;
  dietaryPreferences: string[];
  timeOfDay: TimeOfDay;
  previous?: MealRecommendation | null;
  feedback?: string; // present => this is a refinement
}): Promise<MealRecommendation> {
  const feedback = input.feedback ?? "";
  if (feedback.includes(FAIL_TOKEN)) throw new Error(AI_ERRORS.badFormat);

  const body = await callAi("recommend", {
    remaining: input.remaining,
    dietaryPreferences: input.dietaryPreferences,
    timeOfDay: input.timeOfDay,
    previous: input.previous ?? null,
    feedback: feedback || undefined,
  });

  const result = validateRecommend(body);

  return {
    ...result,
    id: newId("reco"),
    // The history is the app's record of the conversation, so the app keeps it —
    // it is fed back to the model on the next refinement.
    userFeedbackHistory: feedback.trim()
      ? [...(input.previous?.userFeedbackHistory ?? []), feedback.trim()]
      : [],
  };
}
