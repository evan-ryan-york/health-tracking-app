import { describe, it, expect, beforeEach } from "vitest";
import {
  MEALS_KEY,
  SESSION_KEY,
  loadMeals,
  loadSession,
  saveMeals,
  saveSession,
  type PersistedSession,
} from "./persist";
import type { Meal, MealRecommendation } from "./types";

const meal = (over: Partial<Meal> = {}): Meal => ({
  id: "m1",
  userId: "u1",
  originalInput: "two eggs",
  mealType: "breakfast",
  consumedAt: "2026-07-13T08:15:00.000Z",
  items: [
    {
      id: "m1-i1",
      name: "scrambled eggs",
      quantity: 2,
      unit: "large eggs",
      calories: 180,
      proteinGrams: 12,
      carbohydrateGrams: 1,
      fatGrams: 14,
      confidence: "medium",
    },
  ],
  totalCalories: 180,
  totalProteinGrams: 12,
  totalCarbohydrateGrams: 1,
  totalFatGrams: 14,
  assumptions: ["Assumed 1 tsp butter"],
  createdAt: "2026-07-13T08:20:00.000Z",
  updatedAt: "2026-07-13T08:20:00.000Z",
  ...over,
});

const reco: MealRecommendation = {
  id: "r1",
  title: "Greek yoghurt bowl",
  description: "High protein, quick",
  ingredients: ["yoghurt", "berries"],
  portions: ["200 g", "100 g"],
  estimatedNutrition: {
    calories: 300,
    proteinGrams: 25,
    carbohydrateGrams: 30,
    fatGrams: 8,
  },
  rationale: "Fills your remaining 1850 kcal",
  userFeedbackHistory: [],
};

const session = (over: Partial<PersistedSession> = {}): PersistedSession => ({
  entryText: "two eggs",
  entryMealType: "breakfast",
  entryWhen: "2026-07-13T08:15",
  clarifyRows: [{ text: "How were they cooked?", answer: "scrambled" }],
  draft: {
    id: null,
    originalInput: "two eggs",
    mealType: "breakfast",
    consumedAt: "2026-07-13T08:15:00.000Z",
    items: [
      {
        id: "item-1",
        name: "eggs",
        quantity: "2", // mid-edit values stay raw strings
        unit: "large eggs",
        calories: 180,
        proteinGrams: "12",
        carbohydrateGrams: 1,
        fatGrams: 14,
        confidence: "medium",
      },
    ],
    assumptions: ["Assumed butter"],
  },
  reco: null,
  recoRefineCount: 0,
  ...over,
});

/** Write a raw value under a key, bypassing the validators. */
const rawWrite = (key: string, value: unknown): void =>
  localStorage.setItem(key, JSON.stringify(value));

beforeEach(() => {
  localStorage.clear();
});

describe("meals", () => {
  it("round-trips saved meals", () => {
    saveMeals([meal()]);
    expect(loadMeals()).toEqual([meal()]);
  });

  it("distinguishes 'nothing stored' from 'stored, but empty'", () => {
    // The difference decides whether the store seeds. A user who deleted every
    // meal must not have the seed handed back to them on reload.
    expect(loadMeals()).toBeNull();

    saveMeals([]);
    expect(loadMeals()).toEqual([]);
  });

  it("writes a version so a future shape change has something to branch on", () => {
    saveMeals([meal()]);
    const raw = JSON.parse(localStorage.getItem(MEALS_KEY)!);
    expect(raw.version).toBe(1);
  });

  it("ignores a record written by a future version", () => {
    rawWrite(MEALS_KEY, { version: 99, meals: [meal()] });
    expect(loadMeals()).toBeNull();
  });

  it("ignores corrupt JSON", () => {
    localStorage.setItem(MEALS_KEY, "{{{");
    expect(loadMeals()).toBeNull();
  });

  it("ignores a record whose meals are not an array", () => {
    rawWrite(MEALS_KEY, { version: 1, meals: { nope: true } });
    expect(loadMeals()).toBeNull();
  });

  it("drops only the malformed meals and keeps the good ones", () => {
    rawWrite(MEALS_KEY, {
      version: 1,
      meals: [meal({ id: "good" }), { id: "bad", items: "not an array" }, meal({ id: "good2" })],
    });

    const loaded = loadMeals()!;
    expect(loaded.map((m) => m.id)).toEqual(["good", "good2"]);
  });

  it("drops a meal with an unusable consumedAt — every screen groups by day", () => {
    rawWrite(MEALS_KEY, { version: 1, meals: [meal({ consumedAt: "not-a-date" })] });
    expect(loadMeals()).toEqual([]);
  });

  it("drops a meal whose items are malformed rather than half-loading it", () => {
    // Keeping the readable items would silently change the meal's totals.
    rawWrite(MEALS_KEY, {
      version: 1,
      meals: [
        meal({
          id: "half",
          items: [meal().items[0], { id: "x", name: "mystery" }],
        } as unknown as Partial<Meal>),
      ],
    });
    expect(loadMeals()).toEqual([]);
  });

  it("recomputes totals from the items rather than trusting the stored ones", () => {
    // Stored totals are a cache of the items. If a hand-edited file disagrees,
    // the items win — otherwise the dashboard rings would count calories that
    // no listed food accounts for.
    rawWrite(MEALS_KEY, { version: 1, meals: [meal({ totalCalories: 99999 })] });

    const loaded = loadMeals()!;
    expect(loaded[0].totalCalories).toBe(180);
    expect(loaded[0].totalProteinGrams).toBe(12);
  });

  it("coerces an unrecognised meal type instead of dropping the meal", () => {
    rawWrite(MEALS_KEY, {
      version: 1,
      meals: [meal({ mealType: "brunch" as Meal["mealType"] })],
    });
    expect(loadMeals()![0].mealType).toBe("unspecified");
  });

  it("fills in missing optional fields", () => {
    const bare: Record<string, unknown> = { ...meal() };
    delete bare.assumptions;
    delete bare.originalInput;
    rawWrite(MEALS_KEY, { version: 1, meals: [bare] });

    const loaded = loadMeals()!;
    expect(loaded[0].assumptions).toEqual([]);
    expect(loaded[0].originalInput).toBe("");
  });
});

describe("session", () => {
  it("round-trips the in-progress entry, clarification rows and draft", () => {
    saveSession(session());
    expect(loadSession()).toEqual(session());
  });

  it("keeps a draft item's mid-edit string values as strings", () => {
    saveSession(session());
    const item = loadSession()!.draft!.items[0];
    expect(item.quantity).toBe("2");
    expect(item.proteinGrams).toBe("12");
  });

  it("round-trips a recommendation", () => {
    saveSession(session({ reco, recoRefineCount: 2 }));
    expect(loadSession()!.reco).toEqual(reco);
    expect(loadSession()!.recoRefineCount).toBe(2);
  });

  it("returns null when nothing is stored", () => {
    expect(loadSession()).toBeNull();
  });

  it("is all-or-nothing: a malformed draft discards the whole session", () => {
    // Half a draft is not worth reconstructing; a clean entry form is better
    // than a meal review screen missing its items.
    rawWrite(SESSION_KEY, {
      version: 1,
      ...session(),
      draft: { id: null, items: "not an array" },
    });
    expect(loadSession()).toBeNull();
  });

  it("ignores corrupt JSON and future versions", () => {
    localStorage.setItem(SESSION_KEY, "}}}");
    expect(loadSession()).toBeNull();

    rawWrite(SESSION_KEY, { version: 99, ...session() });
    expect(loadSession()).toBeNull();
  });

  it("ignores a malformed recommendation", () => {
    rawWrite(SESSION_KEY, {
      version: 1,
      ...session(),
      reco: { ...reco, estimatedNutrition: null },
    });
    expect(loadSession()).toBeNull();
  });

  it("does not persist transient flags, even if they somehow land in storage", () => {
    // Busy/error state must never survive a reload — a spinner or an error
    // banner restored from disk describes a request that is no longer running.
    rawWrite(SESSION_KEY, {
      version: 1,
      ...session(),
      entryBusy: true,
      entryError: "AI is down",
    });

    const loaded = loadSession()! as PersistedSession & Record<string, unknown>;
    expect(loaded.entryBusy).toBeUndefined();
    expect(loaded.entryError).toBeUndefined();
  });
});
