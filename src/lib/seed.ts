// A test fixture, not app data.
//
// The app no longer starts from this — a user with nothing in localStorage is a
// new user, and sees the "set up your profile" empty state (PRD §16). What lives
// here is the returning user the tests need: a profile and a few days of meals,
// planted in storage before the store hydrates (see store.test.tsx and e2e/seed.ts).
//
// The values are ported verbatim from the design prototype (lines 542-583) and
// the expectations are pinned to them, so don't retune them casually. Unlike the
// prototype, ids are stable (`m1`, `h1`, ...) rather than random, so `/meals/m1`
// resolves to the same meal on every reload.

import { computeTargets, sumItems } from "./nutrition";
import type { FoodItem, Meal, NutritionTargets, UserProfile } from "./types";

export interface SeedState {
  profile: UserProfile;
  targets: NutritionTargets;
  meals: Meal[];
}

/** A food item as authored below — ids are assigned when the meal is built. */
type SeedItem = Omit<FoodItem, "id" | "confidence"> & Pick<FoodItem, "confidence">;

const at = (day: Date, hours: number, minutes: number): string => {
  const d = new Date(day);
  d.setHours(hours, minutes, 0, 0);
  return d.toISOString();
};

const daysBefore = (ref: Date, n: number): Date => {
  const d = new Date(ref);
  d.setDate(d.getDate() - n);
  return d;
};

const BREAKFAST_ITEMS: SeedItem[] = [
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
];

const LUNCH_ITEMS: SeedItem[] = [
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
];

/** Prior days, so Reports has content. One rolled-up meal each. */
const HISTORY: { daysAgo: number; calories: number; protein: number; carbs: number; fat: number }[] =
  [
    { daysAgo: 1, calories: 2810, protein: 152, carbs: 340, fat: 96 },
    { daysAgo: 2, calories: 2540, protein: 138, carbs: 300, fat: 82 },
    { daysAgo: 3, calories: 3050, protein: 171, carbs: 372, fat: 101 },
    { daysAgo: 4, calories: 2200, protein: 120, carbs: 250, fat: 70 },
  ];

function buildMeal(
  id: string,
  mealType: Meal["mealType"],
  consumedAt: string,
  originalInput: string,
  seedItems: SeedItem[],
  assumptions: string[],
  createdAt: string,
): Meal {
  const items: FoodItem[] = seedItems.map((it, i) => ({ id: `${id}-i${i + 1}`, ...it }));
  const t = sumItems(items);

  return {
    id,
    userId: "u1",
    originalInput,
    mealType,
    consumedAt,
    items,
    totalCalories: t.calories,
    totalProteinGrams: t.protein,
    totalCarbohydrateGrams: t.carbs,
    totalFatGrams: t.fat,
    assumptions,
    createdAt,
    updatedAt: createdAt,
  };
}

/**
 * Build the app's starting state.
 *
 * `now` is injected rather than read from the clock so the result is
 * deterministic in tests, and so the caller controls *when* the clock is read
 * (it must not be read during render — see store.tsx).
 */
export function createSeedState(now: Date = new Date()): SeedState {
  const profile: UserProfile = {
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
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  const createdAt = now.toISOString();

  const meals: Meal[] = [
    buildMeal(
      "m1",
      "breakfast",
      at(now, 8, 15),
      "Two scrambled eggs, toast with butter, and a large coffee with milk",
      BREAKFAST_ITEMS,
      ["Assumed whole milk in coffee", "Assumed 1 tsp butter for eggs"],
      createdAt,
    ),
    buildMeal(
      "m2",
      "lunch",
      at(now, 12, 45),
      "Chicken burrito bowl with rice, black beans, cheese, salsa, and guacamole",
      LUNCH_ITEMS,
      ["Assumed standard fast-casual portions"],
      createdAt,
    ),
    ...HISTORY.map((h) =>
      buildMeal(
        `h${h.daysAgo}`,
        "unspecified",
        at(daysBefore(now, h.daysAgo), 19, 0),
        "Logged meals",
        [
          {
            name: "Day total",
            quantity: 1,
            unit: "day",
            calories: h.calories,
            proteinGrams: h.protein,
            carbohydrateGrams: h.carbs,
            fatGrams: h.fat,
            confidence: "medium",
          },
        ],
        [],
        createdAt,
      ),
    ),
  ];

  return { profile, targets: computeTargets(profile), meals };
}
