// The AI seam.
//
// These four functions are the *contract* for the real Claude integration. They
// have real async signatures and return validated, typed objects; today they
// resolve canned data. Replacing this file with real model calls should require
// no changes anywhere else in the app.
//
// Two affordances exist so the loading/error/retry UI stays reachable without a
// backend:
//   - every call takes an artificial delay, so spinners are visible;
//   - any input containing the literal token FAILTEST throws, so the error and
//     retry paths can be exercised by hand in the browser.

import type {
  FitnessGoal,
  FoodItem,
  MacroTotals,
  MealRecommendation,
  MealType,
  TimeOfDay,
} from "./types";

/** User-facing error copy. Ported from the prototype, which already had good strings. */
export const AI_ERRORS = {
  unreadable: "The AI response could not be read. Please retry.",
  badFormat: "The AI returned an unexpected format. Please retry.",
  incomplete: "The estimate came back incomplete. Please retry.",
  emptyMeal: "Describe what you ate first.",
  emptyGoal: "Type a goal first, or pick one below.",
} as const;

/** Dev-only escape hatch: put this token in any input to force a failure. */
const FAIL_TOKEN = "FAILTEST";

// The artificial latency exists to make loading states visible to a human. In
// tests it only slows the suite down, so it collapses to zero there.
const isTest = process.env.NODE_ENV === "test";

const delay = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, isTest ? 0 : 600 + Math.random() * 600));

const newId = (prefix: string): string =>
  `${prefix}-${globalThis.crypto.randomUUID().slice(0, 8)}`;

// ---------------------------------------------------------------------------
// 1. Interpret goal
// ---------------------------------------------------------------------------

export async function interpretGoal(text: string): Promise<FitnessGoal> {
  await delay();
  if (text.includes(FAIL_TOKEN)) throw new Error(AI_ERRORS.unreadable);

  const t = text.toLowerCase();

  if (/\b(lose|lighter|slim|leaner|drop|cut)\b/.test(t)) return "lose_weight_gradually";
  if (/\b(muscle|gain|bulk|strong|stronger|size)\b/.test(t)) return "gain_muscle_gradually";
  if (/\b(cardio|fitness|endurance|stamina|fitter|run|running)\b/.test(t)) {
    return "improve_general_fitness";
  }
  return "maintain_weight";
}

// ---------------------------------------------------------------------------
// 2. Clarification check
// ---------------------------------------------------------------------------

/** PRD §9: one round, at most three questions, only about things that move the estimate. */
const CLARIFY_QUESTIONS = [
  "Was the portion roughly palm-sized, smaller, or larger?",
  "Was anything cooked in oil or butter, or served with a sauce or dressing?",
  "Did any drinks contain sugar, cream, or alcohol?",
] as const;

const HEDGES = /\b(about|around|some|a bit|a few|roughly|maybe|couple|several|ish|large|small)\b/;
const HAS_NUMBER = /\d/;

export async function checkClarification(
  mealText: string,
): Promise<{ needsClarification: boolean; questions: string[] }> {
  await delay();
  if (mealText.includes(FAIL_TOKEN)) throw new Error(AI_ERRORS.badFormat);

  const t = mealText.toLowerCase();

  // Vague when the user gave no hard quantities, or hedged the ones they gave.
  const vague = !HAS_NUMBER.test(t) || HEDGES.test(t);
  if (!vague) return { needsClarification: false, questions: [] };

  return { needsClarification: true, questions: [...CLARIFY_QUESTIONS] };
}

// ---------------------------------------------------------------------------
// 3. Estimate meal
// ---------------------------------------------------------------------------

type EstimatedItem = Omit<FoodItem, "id">;

interface CannedEstimate {
  mealType: MealType;
  items: EstimatedItem[];
  assumptions: string[];
}

const EGGS_ESTIMATE: CannedEstimate = {
  mealType: "breakfast",
  items: [
    {
      name: "scrambled eggs",
      quantity: 2,
      unit: "large eggs",
      preparation: "cooked with ~1 tsp butter",
      calories: 180,
      proteinGrams: 12,
      carbohydrateGrams: 1,
      fatGrams: 14,
      confidence: "medium",
    },
    {
      name: "toast with butter",
      quantity: 1,
      unit: "slice",
      preparation: "buttered",
      calories: 150,
      proteinGrams: 4,
      carbohydrateGrams: 17,
      fatGrams: 7,
      confidence: "medium",
    },
    {
      name: "coffee with milk",
      quantity: 1,
      unit: "large",
      calories: 40,
      proteinGrams: 2,
      carbohydrateGrams: 3,
      fatGrams: 2,
      confidence: "high",
    },
  ],
  assumptions: ["Assumed whole milk in coffee", "Assumed 1 tsp butter for eggs"],
};

const BOWL_ESTIMATE: CannedEstimate = {
  mealType: "lunch",
  items: [
    {
      name: "white rice",
      quantity: 1,
      unit: "cup",
      calories: 200,
      proteinGrams: 4,
      carbohydrateGrams: 44,
      fatGrams: 1,
      confidence: "medium",
    },
    {
      name: "black beans",
      quantity: 0.5,
      unit: "cup",
      calories: 110,
      proteinGrams: 7,
      carbohydrateGrams: 20,
      fatGrams: 1,
      confidence: "high",
    },
    {
      name: "grilled chicken",
      quantity: 4,
      unit: "oz",
      preparation: "grilled",
      calories: 180,
      proteinGrams: 35,
      carbohydrateGrams: 0,
      fatGrams: 4,
      confidence: "medium",
    },
    {
      name: "cheese",
      quantity: 30,
      unit: "g",
      calories: 110,
      proteinGrams: 7,
      carbohydrateGrams: 1,
      fatGrams: 9,
      confidence: "medium",
    },
    {
      name: "salsa",
      quantity: 2,
      unit: "tbsp",
      calories: 20,
      proteinGrams: 1,
      carbohydrateGrams: 4,
      fatGrams: 0,
      confidence: "high",
    },
    {
      name: "guacamole",
      quantity: 2,
      unit: "tbsp",
      calories: 120,
      proteinGrams: 1,
      carbohydrateGrams: 6,
      fatGrams: 11,
      confidence: "medium",
    },
  ],
  assumptions: ["Assumed standard fast-casual portions"],
};

const GENERIC_ESTIMATE: CannedEstimate = {
  mealType: "unspecified",
  items: [
    {
      name: "main dish",
      quantity: 1,
      unit: "serving",
      calories: 420,
      proteinGrams: 24,
      carbohydrateGrams: 45,
      fatGrams: 16,
      confidence: "low",
    },
    {
      name: "side",
      quantity: 1,
      unit: "serving",
      calories: 160,
      proteinGrams: 4,
      carbohydrateGrams: 22,
      fatGrams: 6,
      confidence: "low",
    },
  ],
  assumptions: [
    "Assumed a standard restaurant-sized serving",
    "Assumed no added oil or sauce beyond what was described",
  ],
};

export async function estimateMeal(input: {
  text: string;
  clarificationAnswers: string; // "" when skipped
  selectedMealType: MealType;
}): Promise<{ mealType: MealType; items: FoodItem[]; assumptions: string[] }> {
  const text = input.text.trim();
  if (!text) throw new Error(AI_ERRORS.emptyMeal);

  await delay();
  if (text.includes(FAIL_TOKEN)) throw new Error(AI_ERRORS.incomplete);

  // "bowl" on its own is too weak a signal — a bowl of pho is not a burrito bowl —
  // so the burrito branch keys off burrito/chicken instead.
  const t = text.toLowerCase();
  const canned = /\b(eggs?|omelette?|scrambled)\b/.test(t)
    ? EGGS_ESTIMATE
    : /\b(burrito|chicken)\b/.test(t)
      ? BOWL_ESTIMATE
      : GENERIC_ESTIMATE;

  // The user's explicit choice wins; "unspecified" defers to the inferred type.
  const mealType =
    input.selectedMealType !== "unspecified" ? input.selectedMealType : canned.mealType;

  const items: FoodItem[] = canned.items.map((it) => ({
    ...it,
    id: newId("item"),
    calories: Math.round(it.calories),
    proteinGrams: Math.round(it.proteinGrams),
    carbohydrateGrams: Math.round(it.carbohydrateGrams),
    fatGrams: Math.round(it.fatGrams),
  }));

  // A real model would fold the clarification answers into the estimate. The stub
  // records that they were used so the assumption list stays honest.
  const assumptions = input.clarificationAnswers.trim()
    ? [...canned.assumptions, "Used the details you provided"]
    : [...canned.assumptions];

  if (!items.length) throw new Error(AI_ERRORS.incomplete);

  return { mealType, items, assumptions };
}

// ---------------------------------------------------------------------------
// 4. Recommend / refine meal
// ---------------------------------------------------------------------------

type CannedReco = Omit<MealRecommendation, "id" | "rationale" | "userFeedbackHistory">;

const DEFAULT_RECO: CannedReco = {
  title: "Grilled chicken with quinoa and roasted vegetables",
  description:
    "A straightforward, high-protein plate that leaves room for a snack later. Roast everything on one tray.",
  ingredients: [
    "chicken breast",
    "quinoa",
    "broccoli",
    "red pepper",
    "olive oil",
    "lemon",
  ],
  portions: [
    "6 oz chicken breast",
    "1 cup cooked quinoa",
    "2 cups roasted vegetables",
    "1 tbsp olive oil",
  ],
  estimatedNutrition: {
    calories: 620,
    proteinGrams: 52,
    carbohydrateGrams: 55,
    fatGrams: 20,
  },
};

const SALMON_RECO: CannedReco = {
  title: "Baked salmon with sweet potato and greens",
  description:
    "Since you have salmon on hand, bake it simply and pair it with a roasted sweet potato for the remaining carbohydrates.",
  ingredients: ["salmon fillet", "sweet potato", "spinach", "olive oil", "dill"],
  portions: [
    "6 oz salmon fillet",
    "1 medium sweet potato",
    "2 cups spinach, wilted",
    "1 tsp olive oil",
  ],
  estimatedNutrition: {
    calories: 590,
    proteinGrams: 44,
    carbohydrateGrams: 48,
    fatGrams: 24,
  },
};

const VEGETARIAN_RECO: CannedReco = {
  title: "Vegetarian lentil and halloumi bowl",
  description:
    "A meat-free bowl that still lands the protein: lentils for the base, seared halloumi on top, plenty of greens.",
  ingredients: ["green lentils", "halloumi", "rocket", "cherry tomatoes", "tahini", "lemon"],
  portions: [
    "1 cup cooked green lentils",
    "3 oz halloumi, seared",
    "2 cups rocket",
    "1 tbsp tahini dressing",
  ],
  estimatedNutrition: {
    calories: 600,
    proteinGrams: 38,
    carbohydrateGrams: 52,
    fatGrams: 26,
  },
};

const LIGHTER_RECO: CannedReco = {
  title: "Turkey and avocado rice bowl",
  description:
    "A lighter, quicker plate — smaller portions, still balanced, ready in about ten minutes.",
  ingredients: ["ground turkey", "brown rice", "avocado", "cucumber", "soy sauce"],
  portions: ["4 oz ground turkey", "3/4 cup brown rice", "1/2 avocado", "1 cup cucumber"],
  estimatedNutrition: {
    calories: 480,
    proteinGrams: 36,
    carbohydrateGrams: 42,
    fatGrams: 18,
  },
};

function pickReco(feedback: string, previousTitle: string | undefined): CannedReco {
  const f = feedback.toLowerCase();

  if (f.includes("salmon") || f.includes("fish")) return SALMON_RECO;
  if (f.includes("vegetarian") || f.includes("veggie") || f.includes("no meat")) {
    return VEGETARIAN_RECO;
  }
  if (!feedback.trim()) return DEFAULT_RECO;

  // Feedback we have no special case for still has to visibly change the
  // suggestion — otherwise refinement looks broken. Fall through to whichever
  // canned meal isn't the one already on screen.
  const alternatives = [LIGHTER_RECO, DEFAULT_RECO, VEGETARIAN_RECO, SALMON_RECO];
  return alternatives.find((r) => r.title !== previousTitle) ?? LIGHTER_RECO;
}

export async function recommendMeal(input: {
  remaining: MacroTotals;
  dietaryPreferences: string[];
  timeOfDay: TimeOfDay;
  previous?: MealRecommendation | null;
  feedback?: string; // present => this is a refinement
}): Promise<MealRecommendation> {
  const feedback = input.feedback ?? "";

  await delay();
  if (feedback.includes(FAIL_TOKEN)) throw new Error(AI_ERRORS.badFormat);

  const canned = pickReco(feedback, input.previous?.title);
  const { calories, protein, carbs, fat } = input.remaining;

  return {
    ...canned,
    id: newId("reco"),
    rationale:
      `You have ${calories} kcal, ${protein} g protein, ${carbs} g carbs and ${fat} g fat left today. ` +
      `This lands close on protein while leaving room to finish the day comfortably.`,
    userFeedbackHistory: feedback.trim()
      ? [...(input.previous?.userFeedbackHistory ?? []), feedback.trim()]
      : [],
  };
}
