import { describe, it, expect } from "vitest";
import {
  AI_ERRORS,
  checkClarification,
  estimateMeal,
  interpretGoal,
  recommendMeal,
} from "./ai";

describe("interpretGoal", () => {
  it.each([
    ["I want to lose about ten pounds without feeling exhausted", "lose_weight_gradually"],
    ["feel lighter", "lose_weight_gradually"],
    ["put on some muscle", "gain_muscle_gradually"],
    ["I want to bulk up", "gain_muscle_gradually"],
    ["gain a bit of size", "gain_muscle_gradually"],
    ["improve my cardio", "improve_general_fitness"],
    ["train for endurance", "improve_general_fitness"],
    ["general fitness please", "improve_general_fitness"],
    ["stay exactly where I am", "maintain_weight"],
    ["", "maintain_weight"],
  ])("maps %j to %s", async (text, expected) => {
    await expect(interpretGoal(text)).resolves.toBe(expected);
  });

  it("is case-insensitive", async () => {
    await expect(interpretGoal("LOSE WEIGHT")).resolves.toBe("lose_weight_gradually");
  });
});

describe("checkClarification", () => {
  it("asks for clarification when the description has no quantities", async () => {
    const r = await checkClarification("chicken and rice");
    expect(r.needsClarification).toBe(true);
    expect(r.questions.length).toBeGreaterThanOrEqual(2);
  });

  it.each(["about half a plate of spaghetti", "some pasta with 200g sauce", "a bit of steak"])(
    "asks for clarification when the description hedges: %j",
    async (text) => {
      await expect(checkClarification(text)).resolves.toMatchObject({
        needsClarification: true,
      });
    },
  );

  it("never asks more than three questions (PRD §9)", async () => {
    const r = await checkClarification("some food");
    expect(r.questions.length).toBeLessThanOrEqual(3);
  });

  it("skips clarification when the description is already specific", async () => {
    const r = await checkClarification("150g grilled chicken breast and 1 cup of white rice");
    expect(r).toEqual({ needsClarification: false, questions: [] });
  });

  it("returns non-empty question strings when it does ask", async () => {
    const r = await checkClarification("some chicken");
    expect(r.questions.every((q) => typeof q === "string" && q.trim().length > 0)).toBe(true);
  });
});

describe("estimateMeal", () => {
  const base = { clarificationAnswers: "", selectedMealType: "unspecified" as const };

  it("returns the egg breakfast items when the text mentions eggs", async () => {
    const r = await estimateMeal({
      ...base,
      text: "Two scrambled eggs, toast with butter, and a large coffee with milk",
    });
    expect(r.mealType).toBe("breakfast");
    expect(r.items.map((i) => i.name)).toContain("scrambled eggs");
    expect(r.assumptions.length).toBeGreaterThan(0);
  });

  it("returns the burrito-bowl items when the text mentions a burrito bowl", async () => {
    const r = await estimateMeal({
      ...base,
      text: "Chicken burrito bowl with rice, black beans, cheese, salsa, and guacamole",
    });
    expect(r.mealType).toBe("lunch");
    expect(r.items.map((i) => i.name)).toContain("grilled chicken");
  });

  it("falls back to a generic multi-item estimate for anything else", async () => {
    const r = await estimateMeal({ ...base, text: "a bowl of pho" });
    expect(r.items.length).toBeGreaterThanOrEqual(2);
    expect(r.items.length).toBeLessThanOrEqual(3);
  });

  it("gives every item a unique id and integer macros", async () => {
    const r = await estimateMeal({ ...base, text: "a plate of spaghetti" });
    const ids = r.items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const it of r.items) {
      expect(Number.isInteger(it.calories)).toBe(true);
      expect(Number.isInteger(it.proteinGrams)).toBe(true);
      expect(Number.isInteger(it.carbohydrateGrams)).toBe(true);
      expect(Number.isInteger(it.fatGrams)).toBe(true);
      expect(["low", "medium", "high"]).toContain(it.confidence);
    }
  });

  it("lets an explicit meal-type selection win over the inferred one", async () => {
    const r = await estimateMeal({
      ...base,
      text: "Two scrambled eggs on toast", // would infer breakfast
      selectedMealType: "dinner",
    });
    expect(r.mealType).toBe("dinner");
  });

  it("rejects an empty description with the plan's copy", async () => {
    await expect(estimateMeal({ ...base, text: "   " })).rejects.toThrow(AI_ERRORS.emptyMeal);
  });

  it("throws on the FAILTEST token so the error/retry path stays reachable", async () => {
    await expect(
      estimateMeal({ ...base, text: "eggs FAILTEST" }),
    ).rejects.toThrow(AI_ERRORS.incomplete);
  });
});

describe("recommendMeal", () => {
  const remaining = { calories: 1200, protein: 80, carbs: 150, fat: 40 };
  const base = {
    remaining,
    dietaryPreferences: ["no shellfish"],
    timeOfDay: "evening" as const,
  };

  it("returns a fully populated recommendation", async () => {
    const r = await recommendMeal(base);
    expect(r.id).toBeTruthy();
    expect(r.title).toBeTruthy();
    expect(r.description).toBeTruthy();
    expect(r.ingredients.length).toBeGreaterThan(0);
    expect(r.portions.length).toBeGreaterThan(0);
    expect(r.rationale).toBeTruthy();
    expect(r.estimatedNutrition.calories).toBeGreaterThan(0);
  });

  it("references the remaining macros in its rationale", async () => {
    const r = await recommendMeal(base);
    expect(r.rationale).toContain("1200");
    expect(r.rationale).toContain("80");
  });

  it("returns a visibly different meal when feedback mentions salmon", async () => {
    const first = await recommendMeal(base);
    const refined = await recommendMeal({
      ...base,
      previous: first,
      feedback: "I have salmon in the fridge",
    });
    expect(refined.title).not.toBe(first.title);
    expect(refined.title.toLowerCase()).toContain("salmon");
  });

  it("returns a vegetarian meal when feedback asks for one", async () => {
    const first = await recommendMeal(base);
    const refined = await recommendMeal({
      ...base,
      previous: first,
      feedback: "make it vegetarian",
    });
    expect(refined.title).not.toBe(first.title);
    expect(refined.ingredients.join(" ").toLowerCase()).not.toContain("chicken");
  });

  it("still changes the suggestion for feedback it has no special case for", async () => {
    const first = await recommendMeal(base);
    const refined = await recommendMeal({
      ...base,
      previous: first,
      feedback: "that is too much food",
    });
    expect(refined.title).not.toBe(first.title);
  });

  it("records the feedback history across refinements", async () => {
    const first = await recommendMeal(base);
    expect(first.userFeedbackHistory).toEqual([]);

    const refined = await recommendMeal({
      ...base,
      previous: first,
      feedback: "make it vegetarian",
    });
    expect(refined.userFeedbackHistory).toEqual(["make it vegetarian"]);

    const again = await recommendMeal({
      ...base,
      previous: refined,
      feedback: "I have salmon",
    });
    expect(again.userFeedbackHistory).toEqual(["make it vegetarian", "I have salmon"]);
  });

  it("throws on the FAILTEST token in feedback", async () => {
    await expect(
      recommendMeal({ ...base, feedback: "FAILTEST" }),
    ).rejects.toThrow();
  });
});
