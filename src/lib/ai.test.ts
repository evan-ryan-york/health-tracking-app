// The client seam: what it sends, what it accepts back, and how it fails.
//
// The model's judgement is not under test here — a mocked fetch stands in for the
// route handlers. What is under test is everything the app depends on regardless
// of what the model says: the request shape, the validation that guards the store
// (PRD §19), and the error copy the retry UI shows.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  AI_ERRORS,
  checkClarification,
  estimateMeal,
  interpretGoal,
  recommendMeal,
} from "./ai";

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Queue a 200 with this JSON body. */
const ok = (body: unknown) =>
  fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => body });

/** Queue a route-level failure, the way aiRoute reports one. */
const fails = (status: number, error: string) =>
  fetchMock.mockResolvedValue({ ok: false, status, json: async () => ({ error }) });

/** The body of the single request that was made. */
const sentBody = (): Record<string, unknown> =>
  JSON.parse(fetchMock.mock.calls[0][1].body as string);

const sentUrl = (): string => fetchMock.mock.calls[0][0] as string;

const VALID_ITEM = {
  name: "scrambled eggs",
  quantity: 2,
  unit: "large eggs",
  preparation: "cooked with butter",
  calories: 180,
  proteinGrams: 12,
  carbohydrateGrams: 1,
  fatGrams: 14,
  confidence: "medium",
};

const VALID_ESTIMATE = {
  mealType: "breakfast",
  items: [VALID_ITEM],
  assumptions: ["Assumed 1 tsp butter"],
};

const VALID_RECO = {
  title: "Baked salmon with sweet potato",
  description: "A high-protein plate that leaves room for a snack.",
  ingredients: ["salmon fillet", "sweet potato"],
  portions: ["6 oz salmon", "1 medium sweet potato"],
  estimatedNutrition: {
    calories: 590,
    proteinGrams: 44,
    carbohydrateGrams: 48,
    fatGrams: 24,
  },
  rationale: "You have 1200 kcal and 80 g protein left today.",
};

describe("interpretGoal", () => {
  it("posts the text to the goal route and returns the structured goal", async () => {
    ok({ goal: "lose_weight_gradually" });

    await expect(interpretGoal("I want to feel lighter")).resolves.toBe(
      "lose_weight_gradually",
    );
    expect(sentUrl()).toBe("/api/ai/goal");
    expect(sentBody()).toEqual({ text: "I want to feel lighter" });
  });

  it("rejects a goal outside the four supported ones", async () => {
    ok({ goal: "become_a_wizard" });
    await expect(interpretGoal("magic")).rejects.toThrow(AI_ERRORS.badFormat);
  });
});

describe("checkClarification", () => {
  it("returns the questions the route asked for", async () => {
    ok({
      needsClarification: true,
      questions: ["How big was the portion?", "Any oil or butter?"],
    });

    const r = await checkClarification("chicken and rice");
    expect(r.needsClarification).toBe(true);
    expect(r.questions).toHaveLength(2);
    expect(sentUrl()).toBe("/api/ai/clarify");
  });

  it("never passes on more than three questions (PRD §9)", async () => {
    ok({ needsClarification: true, questions: ["a?", "b?", "c?", "d?", "e?"] });

    const r = await checkClarification("some food");
    expect(r.questions).toEqual(["a?", "b?", "c?"]);
  });

  it("treats 'needs clarification' with no questions as nothing to ask", async () => {
    ok({ needsClarification: true, questions: [] });

    await expect(checkClarification("150g chicken, 1 cup rice")).resolves.toEqual({
      needsClarification: false,
      questions: [],
    });
  });
});

describe("estimateMeal", () => {
  const base = { clarificationAnswers: "", selectedMealType: "unspecified" as const };

  it("sends the description, answers and meal type, and returns typed items", async () => {
    ok(VALID_ESTIMATE);

    const r = await estimateMeal({
      text: "  Two scrambled eggs  ",
      clarificationAnswers: "Q: Portion? A: palm-sized",
      selectedMealType: "breakfast",
    });

    expect(sentUrl()).toBe("/api/ai/estimate");
    expect(sentBody()).toEqual({
      text: "Two scrambled eggs", // trimmed
      clarificationAnswers: "Q: Portion? A: palm-sized",
      selectedMealType: "breakfast",
    });

    expect(r.mealType).toBe("breakfast");
    expect(r.items[0].name).toBe("scrambled eggs");
    expect(r.assumptions).toEqual(["Assumed 1 tsp butter"]);
  });

  it("gives every item a unique id and integer macros", async () => {
    ok({
      ...VALID_ESTIMATE,
      items: [
        { ...VALID_ITEM, calories: 180.4, proteinGrams: 12.6 },
        { ...VALID_ITEM, name: "toast" },
      ],
    });

    const r = await estimateMeal({ ...base, text: "eggs on toast" });
    const ids = r.items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every(Boolean)).toBe(true);

    for (const it of r.items) {
      expect(Number.isInteger(it.calories)).toBe(true);
      expect(Number.isInteger(it.proteinGrams)).toBe(true);
      expect(["low", "medium", "high"]).toContain(it.confidence);
    }
    expect(r.items[0].calories).toBe(180);
    expect(r.items[0].proteinGrams).toBe(13);
  });

  it("drops an empty preparation rather than showing a blank one", async () => {
    ok({ ...VALID_ESTIMATE, items: [{ ...VALID_ITEM, preparation: "" }] });

    const r = await estimateMeal({ ...base, text: "eggs" });
    expect(r.items[0].preparation).toBeUndefined();
  });

  it("rejects an estimate with no items", async () => {
    ok({ ...VALID_ESTIMATE, items: [] });
    await expect(estimateMeal({ ...base, text: "a bowl of pho" })).rejects.toThrow(
      AI_ERRORS.incomplete,
    );
  });

  it("rejects nonsense macros rather than storing them", async () => {
    ok({ ...VALID_ESTIMATE, items: [{ ...VALID_ITEM, calories: -50 }] });
    await expect(estimateMeal({ ...base, text: "eggs" })).rejects.toThrow(
      AI_ERRORS.badFormat,
    );
  });

  it("rejects an empty description without calling the route", async () => {
    await expect(estimateMeal({ ...base, text: "   " })).rejects.toThrow(AI_ERRORS.emptyMeal);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("surfaces the route's error copy", async () => {
    fails(502, AI_ERRORS.incomplete);
    await expect(estimateMeal({ ...base, text: "eggs" })).rejects.toThrow(
      AI_ERRORS.incomplete,
    );
  });

  it("reports a network failure as unreadable", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(estimateMeal({ ...base, text: "eggs" })).rejects.toThrow(
      AI_ERRORS.unreadable,
    );
  });

  it("throws on the FAILTEST token so the error/retry path stays reachable", async () => {
    await expect(estimateMeal({ ...base, text: "eggs FAILTEST" })).rejects.toThrow(
      AI_ERRORS.incomplete,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("recommendMeal", () => {
  const base = {
    remaining: { calories: 1200, protein: 80, carbs: 150, fat: 40 },
    dietaryPreferences: ["no shellfish"],
    timeOfDay: "evening" as const,
  };

  it("sends the remaining macros, preferences and time of day", async () => {
    ok(VALID_RECO);

    const r = await recommendMeal(base);

    expect(sentUrl()).toBe("/api/ai/recommend");
    expect(sentBody()).toMatchObject({
      remaining: { calories: 1200, protein: 80, carbs: 150, fat: 40 },
      dietaryPreferences: ["no shellfish"],
      timeOfDay: "evening",
      previous: null,
    });

    expect(r.id).toBeTruthy();
    expect(r.title).toBe(VALID_RECO.title);
    expect(r.rationale).toContain("1200");
    expect(r.userFeedbackHistory).toEqual([]);
  });

  it("sends the previous suggestion and feedback when refining", async () => {
    ok(VALID_RECO);
    const first = await recommendMeal(base);

    fetchMock.mockReset();
    ok({ ...VALID_RECO, title: "Vegetarian lentil bowl" });

    const refined = await recommendMeal({
      ...base,
      previous: first,
      feedback: "make it vegetarian",
    });

    expect(sentBody()).toMatchObject({
      feedback: "make it vegetarian",
      previous: { title: first.title },
    });
    expect(refined.title).not.toBe(first.title);
  });

  it("accumulates the feedback history across refinements", async () => {
    ok(VALID_RECO);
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

  it("rejects a recommendation missing its portions", async () => {
    ok({ ...VALID_RECO, portions: [] });
    await expect(recommendMeal(base)).rejects.toThrow(AI_ERRORS.badFormat);
  });

  it("throws on the FAILTEST token in feedback", async () => {
    await expect(recommendMeal({ ...base, feedback: "FAILTEST" })).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
