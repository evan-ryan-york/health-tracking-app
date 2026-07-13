import type { Page } from "@playwright/test";

// Canned answers for the four /api/ai routes.
//
// The acceptance suite is about the screens: does a clarification round appear,
// does editing a quantity rescale the totals, does a refinement visibly change
// the suggestion. Pointing it at the live model would make those assertions
// depend on what Claude happened to say — and bill a few cents per run — so the
// browser talks to a stub instead. The route handlers' real contract with Claude
// is covered by the seam's unit tests and by driving the endpoints directly.
//
// These payloads are the *wire* shape (no ids, no feedback history): exactly what
// the routes return, so the client seam under test does its real parsing and
// validation work.

const EGGS = {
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
      preparation: "",
      calories: 40,
      proteinGrams: 2,
      carbohydrateGrams: 3,
      fatGrams: 2,
      confidence: "high",
    },
  ],
  assumptions: ["Assumed whole milk in coffee", "Assumed 1 tsp butter for eggs"],
};

const PLATE = {
  mealType: "lunch",
  items: [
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
      name: "white rice",
      quantity: 1,
      unit: "cup",
      preparation: "",
      calories: 200,
      proteinGrams: 4,
      carbohydrateGrams: 44,
      fatGrams: 1,
      confidence: "medium",
    },
  ],
  assumptions: ["Assumed no added oil"],
};

const DEFAULT_RECO = {
  title: "Grilled chicken with quinoa and roasted vegetables",
  description:
    "A straightforward, high-protein plate that leaves room for a snack later. Roast everything on one tray.",
  ingredients: ["chicken breast", "quinoa", "broccoli", "red pepper", "olive oil", "lemon"],
  portions: [
    "6 oz chicken breast",
    "1 cup cooked quinoa",
    "2 cups roasted vegetables",
    "1 tbsp olive oil",
  ],
  estimatedNutrition: { calories: 620, proteinGrams: 52, carbohydrateGrams: 55, fatGrams: 20 },
};

const VEGETARIAN_RECO = {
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
  estimatedNutrition: { calories: 600, proteinGrams: 38, carbohydrateGrams: 52, fatGrams: 26 },
};

const HEDGES = /\b(about|around|some|a bit|a few|roughly|maybe|couple|several|ish|large|small)\b/;

/** Intercept the AI routes so the browser never calls Claude during a test run. */
export async function stubAi(page: Page): Promise<void> {
  await page.route("**/api/ai/**", async (route) => {
    const url = new URL(route.request().url());
    const task = url.pathname.split("/").pop();
    const body = route.request().postDataJSON() ?? {};

    const json = (data: unknown) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(data) });

    switch (task) {
      case "goal": {
        const t = String(body.text ?? "").toLowerCase();
        if (/\b(muscle|gain|bulk|strong|size)\b/.test(t)) return json({ goal: "gain_muscle_gradually" });
        if (/\b(lose|lighter|slim|leaner|drop|cut)\b/.test(t)) return json({ goal: "lose_weight_gradually" });
        if (/\b(cardio|fitness|endurance|stamina|run)\b/.test(t)) return json({ goal: "improve_general_fitness" });
        return json({ goal: "maintain_weight" });
      }

      case "clarify": {
        // Vague when the description carries no hard quantity, or hedges the one
        // it gives — the same judgement the model is asked to make.
        const t = String(body.text ?? "").toLowerCase();
        const vague = !/\d/.test(t) || HEDGES.test(t);
        return json(
          vague
            ? {
                needsClarification: true,
                questions: [
                  "Was the portion roughly palm-sized, smaller, or larger?",
                  "Was anything cooked in oil or butter, or served with a sauce?",
                  "Did any drinks contain sugar, cream, or alcohol?",
                ],
              }
            : { needsClarification: false, questions: [] },
        );
      }

      case "estimate": {
        const t = String(body.text ?? "").toLowerCase();
        const canned = /\b(eggs?|omelette?|scrambled)\b/.test(t) ? EGGS : PLATE;
        const selected = String(body.selectedMealType ?? "unspecified");

        return json({
          ...canned,
          mealType: selected !== "unspecified" ? selected : canned.mealType,
          assumptions: String(body.clarificationAnswers ?? "").trim()
            ? [...canned.assumptions, "Used the details you provided"]
            : canned.assumptions,
        });
      }

      case "recommend": {
        const feedback = String(body.feedback ?? "").toLowerCase();
        const canned = /vegetarian|veggie|no meat/.test(feedback) ? VEGETARIAN_RECO : DEFAULT_RECO;
        const { calories, protein, carbs, fat } = body.remaining ?? {};

        return json({
          ...canned,
          rationale:
            `You have ${calories} kcal, ${protein} g protein, ${carbs} g carbs and ${fat} g fat left today. ` +
            `This lands close on protein while leaving room to finish the day comfortably.`,
        });
      }

      default:
        return route.fulfill({ status: 404, body: "unknown AI route" });
    }
  });
}
