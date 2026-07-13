import { describe, it, expect } from "vitest";
import { createSeedState } from "./seed";
import { sumItems, sameDay } from "./nutrition";

const NOW = new Date(2026, 6, 13, 14, 30); // Mon 13 Jul 2026, local

describe("createSeedState", () => {
  it("seeds the 80kg/178cm/34yo male profile from the plan", () => {
    const { profile } = createSeedState(NOW);
    expect(profile).toMatchObject({
      id: "u1",
      age: 34,
      sexForCalculation: "male",
      heightCm: 178,
      weightKg: 80,
      activityLevel: "moderately_active",
      fitnessGoal: "gain_muscle_gradually",
      dietaryPreferences: ["no shellfish"],
      measurementSystem: "imperial",
      timezone: "local",
    });
  });

  it("derives targets from the profile rather than hardcoding them", () => {
    const { targets } = createSeedState(NOW);
    expect(targets).toEqual({
      calories: 2960,
      proteinGrams: 160,
      carbohydrateGrams: 379,
      fatGrams: 89,
    });
  });

  it("creates six meals: two today plus four days of history", () => {
    const { meals } = createSeedState(NOW);
    expect(meals).toHaveLength(6);
    expect(meals.filter((m) => sameDay(m.consumedAt, NOW))).toHaveLength(2);
  });

  it("uses stable ids so /meals/:id is reproducible across reloads", () => {
    const a = createSeedState(NOW);
    const b = createSeedState(NOW);
    expect(a.meals.map((m) => m.id)).toEqual(["m1", "m2", "h1", "h2", "h3", "h4"]);
    expect(a.meals.map((m) => m.id)).toEqual(b.meals.map((m) => m.id));

    const allItemIds = a.meals.flatMap((m) => m.items.map((i) => i.id));
    expect(new Set(allItemIds).size).toBe(allItemIds.length); // unique
    expect(allItemIds).toEqual(b.meals.flatMap((m) => m.items.map((i) => i.id)));
  });

  it("seeds breakfast at 08:15 today with the three plan items and derived totals", () => {
    const breakfast = createSeedState(NOW).meals.find((m) => m.id === "m1")!;

    expect(breakfast.mealType).toBe("breakfast");
    expect(breakfast.originalInput).toBe(
      "Two scrambled eggs, toast with butter, and a large coffee with milk",
    );
    expect(breakfast.assumptions).toEqual([
      "Assumed whole milk in coffee",
      "Assumed 1 tsp butter for eggs",
    ]);

    const at = new Date(breakfast.consumedAt);
    expect([at.getHours(), at.getMinutes()]).toEqual([8, 15]);
    expect(sameDay(breakfast.consumedAt, NOW)).toBe(true);

    expect(breakfast.items.map((i) => i.name)).toEqual([
      "scrambled eggs",
      "toast with butter",
      "coffee with milk",
    ]);
    expect(breakfast.items[0]).toMatchObject({
      quantity: 2,
      unit: "large eggs",
      preparation: "cooked with ~1 tsp butter",
      calories: 180,
      proteinGrams: 12,
      carbohydrateGrams: 1,
      fatGrams: 14,
      confidence: "medium",
    });

    // Totals are summed from items, not hardcoded.
    const t = sumItems(breakfast.items);
    expect(t).toEqual({ calories: 370, protein: 18, carbs: 21, fat: 23 });
    expect(breakfast.totalCalories).toBe(t.calories);
    expect(breakfast.totalProteinGrams).toBe(t.protein);
    expect(breakfast.totalCarbohydrateGrams).toBe(t.carbs);
    expect(breakfast.totalFatGrams).toBe(t.fat);
  });

  it("seeds lunch at 12:45 today with the six burrito-bowl items and derived totals", () => {
    const lunch = createSeedState(NOW).meals.find((m) => m.id === "m2")!;

    expect(lunch.mealType).toBe("lunch");
    expect(lunch.originalInput).toBe(
      "Chicken burrito bowl with rice, black beans, cheese, salsa, and guacamole",
    );
    expect(lunch.assumptions).toEqual(["Assumed standard fast-casual portions"]);

    const at = new Date(lunch.consumedAt);
    expect([at.getHours(), at.getMinutes()]).toEqual([12, 45]);

    expect(lunch.items).toHaveLength(6);
    expect(lunch.items.map((i) => i.name)).toEqual([
      "white rice",
      "black beans",
      "grilled chicken",
      "cheese",
      "salsa",
      "guacamole",
    ]);
    expect(lunch.items[1]).toMatchObject({ quantity: 0.5, unit: "cup", confidence: "high" });

    const t = sumItems(lunch.items);
    expect(t).toEqual({ calories: 740, protein: 55, carbs: 75, fat: 26 });
    expect(lunch.totalCalories).toBe(740);
  });

  it("seeds four history days at 19:00 with the plan's day totals", () => {
    const { meals } = createSeedState(NOW);
    const history = meals.filter((m) => m.id.startsWith("h"));

    expect(history).toHaveLength(4);

    const expected = [
      { daysAgo: 1, calories: 2810, protein: 152, carbs: 340, fat: 96 },
      { daysAgo: 2, calories: 2540, protein: 138, carbs: 300, fat: 82 },
      { daysAgo: 3, calories: 3050, protein: 171, carbs: 372, fat: 101 },
      { daysAgo: 4, calories: 2200, protein: 120, carbs: 250, fat: 70 },
    ];

    expected.forEach((e, i) => {
      const m = history[i];
      expect(m.mealType).toBe("unspecified");
      expect(m.originalInput).toBe("Logged meals");
      expect(m.totalCalories).toBe(e.calories);
      expect(m.totalProteinGrams).toBe(e.protein);
      expect(m.totalCarbohydrateGrams).toBe(e.carbs);
      expect(m.totalFatGrams).toBe(e.fat);

      expect(m.items).toHaveLength(1);
      expect(m.items[0]).toMatchObject({ name: "Day total", quantity: 1, unit: "day" });

      const at = new Date(m.consumedAt);
      expect(at.getHours()).toBe(19);
      const ref = new Date(NOW);
      ref.setDate(ref.getDate() - e.daysAgo);
      expect(sameDay(m.consumedAt, ref)).toBe(true);
    });
  });

  it("attributes every meal to the hardcoded u1 user", () => {
    const { meals } = createSeedState(NOW);
    expect(meals.every((m) => m.userId === "u1")).toBe(true);
  });
});
