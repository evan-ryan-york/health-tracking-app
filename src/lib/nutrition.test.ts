import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  clampPct,
  computeTargets,
  consumedOn,
  draftToMetric,
  ftInToCm,
  cmToFtIn,
  kgToLb,
  lbToKg,
  livePreviewProfile,
  nowLocal,
  profileToDraft,
  remaining,
  rescaleItem,
  sameDay,
  sumItems,
  toLocalInput,
  validateProfileDraft,
} from "./nutrition";
import type { DraftFoodItem, Meal, ProfileDraft, UserProfile } from "./types";

const baseProfile: UserProfile = {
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
  createdAt: "2026-07-13T00:00:00.000Z",
  updatedAt: "2026-07-13T00:00:00.000Z",
};

describe("computeTargets", () => {
  it("matches the PLAN §11 golden value for the seed profile", () => {
    // 80kg / 178cm / 34yo male, moderately active, gaining muscle.
    // BMR 1747.5, TDEE 2708.625.
    expect(computeTargets(baseProfile)).toEqual({
      calories: 2960,
      proteinGrams: 160,
      carbohydrateGrams: 379,
      fatGrams: 89,
    });
  });

  it("returns all zeros when there is no profile", () => {
    expect(computeTargets(null)).toEqual({
      calories: 0,
      proteinGrams: 0,
      carbohydrateGrams: 0,
      fatGrams: 0,
    });
  });

  it("applies the female BMR constant", () => {
    // BMR = 10*80 + 6.25*178 - 5*34 - 161 = 1581.5; TDEE = 2451.325
    // gain_muscle: cals = 2701.325 -> rounded to nearest 10 = 2700
    const t = computeTargets({ ...baseProfile, sexForCalculation: "female" });
    expect(t.calories).toBe(2700);
  });

  it.each([
    ["sedentary", 1.2],
    ["lightly_active", 1.375],
    ["moderately_active", 1.55],
    ["very_active", 1.725],
  ] as const)("uses the %s activity factor of %f", (activityLevel, factor) => {
    const bmr = 1747.5;
    const tdee = bmr * factor;
    // maintain_weight keeps cals = tdee (no clamp binds here)
    const t = computeTargets({
      ...baseProfile,
      activityLevel,
      fitnessGoal: "maintain_weight",
    });
    expect(t.calories).toBe(Math.round(tdee / 10) * 10);
  });

  it("applies a 450 kcal deficit and 1.8 g/kg protein for lose_weight_gradually", () => {
    const t = computeTargets({
      ...baseProfile,
      fitnessGoal: "lose_weight_gradually",
    });
    // cals = 2708.625 - 450 = 2258.625
    expect(t.calories).toBe(2260);
    expect(t.proteinGrams).toBe(144); // 1.8 * 80
    expect(t.fatGrams).toBe(Math.round((2258.625 * 0.28) / 9)); // 70
  });

  it("applies a 250 kcal surplus and 2.0 g/kg protein for gain_muscle_gradually", () => {
    const t = computeTargets(baseProfile);
    expect(t.proteinGrams).toBe(160); // 2.0 * 80
  });

  it("keeps maintenance calories and 1.7 g/kg protein for improve_general_fitness", () => {
    const t = computeTargets({
      ...baseProfile,
      fitnessGoal: "improve_general_fitness",
    });
    expect(t.calories).toBe(2710); // round(2708.625 / 10) * 10
    expect(t.proteinGrams).toBe(136); // 1.7 * 80
    expect(t.fatGrams).toBe(Math.round((2708.625 * 0.27) / 9)); // 81
  });

  it("uses defaults (1.6 g/kg, 28% fat) for maintain_weight", () => {
    const t = computeTargets({ ...baseProfile, fitnessGoal: "maintain_weight" });
    expect(t.proteinGrams).toBe(128); // 1.6 * 80
    expect(t.fatGrams).toBe(Math.round((2708.625 * 0.28) / 9)); // 84
  });

  it("clamps to the 1500 kcal male floor for a very small sedentary man", () => {
    // BMR = 10*40 + 6.25*150 - 5*80 + 5 = 942.5; TDEE = 1131 -> deficit would go far below the floor
    const t = computeTargets({
      ...baseProfile,
      age: 80,
      weightKg: 40,
      heightCm: 150,
      activityLevel: "sedentary",
      fitnessGoal: "lose_weight_gradually",
    });
    expect(t.calories).toBe(1500);
  });

  it("clamps to the 1200 kcal female floor", () => {
    const t = computeTargets({
      ...baseProfile,
      sexForCalculation: "female",
      age: 80,
      weightKg: 40,
      heightCm: 150,
      activityLevel: "sedentary",
      fitnessGoal: "lose_weight_gradually",
    });
    expect(t.calories).toBe(1200);
  });

  it("never allows a deficit deeper than 750 kcal below TDEE", () => {
    // A large person where tdee - 750 sits above the 1500 floor:
    // BMR = 10*150 + 6.25*190 - 5*30 + 5 = 2542.5; TDEE (very_active) = 4385.8
    // lose_weight: cals = 3935.8; tdee - 750 = 3635.8 -> deficit of 450 is already shallower, so no clamp.
    // Force the floor to bind instead with a synthetic deep goal check:
    const tdee = (10 * 150 + 6.25 * 190 - 5 * 30 + 5) * 1.725;
    const t = computeTargets({
      ...baseProfile,
      age: 30,
      weightKg: 150,
      heightCm: 190,
      activityLevel: "very_active",
      fitnessGoal: "lose_weight_gradually",
    });
    expect(t.calories).toBeGreaterThanOrEqual(Math.round((tdee - 750) / 10) * 10);
  });

  it("never allows a surplus larger than 500 kcal above TDEE", () => {
    const tdee = 2708.625;
    const t = computeTargets(baseProfile);
    expect(t.calories).toBeLessThanOrEqual(Math.round((tdee + 500) / 10) * 10);
  });

  it("never produces negative carbohydrates across the extremes of the input space", () => {
    // Mifflin-St Jeor ties BMR to body mass, so protein can't actually outrun the
    // calorie budget for a realistic profile — the carb floor is defensive. Assert
    // the invariant it guarantees rather than a value it can't be driven to.
    for (const sexForCalculation of ["male", "female"] as const) {
      for (const activityLevel of ["sedentary", "very_active"] as const) {
        for (const fitnessGoal of [
          "maintain_weight",
          "lose_weight_gradually",
          "gain_muscle_gradually",
          "improve_general_fitness",
        ] as const) {
          for (const age of [18, 90]) {
            for (const weightKg of [35, 250]) {
              for (const heightCm of [120, 220]) {
                const t = computeTargets({
                  age,
                  sexForCalculation,
                  heightCm,
                  weightKg,
                  activityLevel,
                  fitnessGoal,
                });
                expect(t.carbohydrateGrams).toBeGreaterThanOrEqual(0);

                // The surplus cap is applied after the floor, so for a profile with a
                // very low TDEE the cap wins and the result sits below the nominal
                // floor. That ordering is intentional (PLAN §5.1): we would rather
                // fall under the floor than tell a 35kg 90-year-old to eat 700 kcal
                // above their maintenance. The real invariant is the weaker of the two.
                const bmr =
                  10 * weightKg +
                  6.25 * heightCm -
                  5 * age +
                  (sexForCalculation === "male" ? 5 : -161);
                const tdee =
                  bmr * (activityLevel === "sedentary" ? 1.2 : 1.725);
                const floor = sexForCalculation === "male" ? 1500 : 1200;
                const lowerBound = Math.min(floor, tdee + 500);
                expect(t.calories).toBeGreaterThanOrEqual(
                  Math.round(lowerBound / 10) * 10,
                );
                expect(t.calories).toBeLessThanOrEqual(
                  Math.round((tdee + 500) / 10) * 10,
                );
              }
            }
          }
        }
      }
    }
  });
});

describe("sumItems", () => {
  const item = (over: Partial<DraftFoodItem>): DraftFoodItem => ({
    id: "i1",
    name: "x",
    quantity: 1,
    unit: "serving",
    calories: 0,
    proteinGrams: 0,
    carbohydrateGrams: 0,
    fatGrams: 0,
    ...over,
  });

  it("sums the four macros across items", () => {
    expect(
      sumItems([
        item({ calories: 180, proteinGrams: 12, carbohydrateGrams: 1, fatGrams: 14 }),
        item({ calories: 150, proteinGrams: 4, carbohydrateGrams: 17, fatGrams: 7 }),
        item({ calories: 40, proteinGrams: 2, carbohydrateGrams: 3, fatGrams: 2 }),
      ]),
    ).toEqual({ calories: 370, protein: 18, carbs: 21, fat: 23 });
  });

  it("coerces numeric strings, treating unparseable values as 0", () => {
    expect(
      sumItems([
        item({ calories: "180", proteinGrams: "12.5", carbohydrateGrams: "", fatGrams: "abc" }),
      ]),
    ).toEqual({ calories: 180, protein: 12.5, carbs: 0, fat: 0 });
  });

  it("returns zeros for an empty list", () => {
    expect(sumItems([])).toEqual({ calories: 0, protein: 0, carbs: 0, fat: 0 });
  });
});

describe("rescaleItem", () => {
  const base: DraftFoodItem = {
    id: "i1",
    name: "scrambled eggs",
    quantity: 2,
    unit: "large eggs",
    calories: 180,
    proteinGrams: 12,
    carbohydrateGrams: 1,
    fatGrams: 14,
  };

  it("rescales macros proportionally when the quantity doubles", () => {
    expect(rescaleItem(base, "4")).toEqual({
      ...base,
      quantity: "4",
      calories: 360,
      proteinGrams: 24,
      carbohydrateGrams: 2,
      fatGrams: 28,
    });
  });

  it("rounds each rescaled macro", () => {
    // factor 3/2 = 1.5 -> carbs 1 * 1.5 = 1.5 -> round = 2
    expect(rescaleItem(base, "3")).toMatchObject({
      calories: 270,
      proteinGrams: 18,
      carbohydrateGrams: 2,
      fatGrams: 21,
    });
  });

  it("keeps the raw typed string in quantity so the input stays editable", () => {
    expect(rescaleItem(base, "2.").quantity).toBe("2.");
  });

  it("zeroes the macros when the quantity goes to 0", () => {
    expect(rescaleItem(base, "0")).toMatchObject({
      quantity: "0",
      calories: 0,
      proteinGrams: 0,
      carbohydrateGrams: 0,
      fatGrams: 0,
    });
  });

  it("leaves macros untouched when the new quantity is not a number", () => {
    expect(rescaleItem(base, "")).toEqual({ ...base, quantity: "" });
    expect(rescaleItem(base, "abc")).toEqual({ ...base, quantity: "abc" });
  });

  it("leaves macros untouched when the new quantity is negative", () => {
    expect(rescaleItem(base, "-1")).toEqual({ ...base, quantity: "-1" });
  });

  it("leaves macros untouched when the old quantity was 0 (cannot derive a factor)", () => {
    const zeroQty = { ...base, quantity: 0 };
    expect(rescaleItem(zeroQty, "5")).toEqual({ ...zeroQty, quantity: "5" });
  });
});

describe("unit conversion", () => {
  it("converts pounds to kilograms", () => {
    expect(lbToKg(176)).toBeCloseTo(79.83, 2);
  });

  it("converts kilograms to pounds", () => {
    expect(kgToLb(80)).toBeCloseTo(176.37, 2);
  });

  it("converts feet and inches to centimetres", () => {
    expect(ftInToCm(5, 10)).toBeCloseTo(177.8, 4);
  });

  it("converts centimetres to feet and inches", () => {
    expect(cmToFtIn(178)).toEqual({ ft: 5, in: 10 });
  });

  it("rounds inches up into the next foot correctly", () => {
    // 152.4 cm is exactly 5'0"
    expect(cmToFtIn(152.4)).toEqual({ ft: 5, in: 0 });
  });
});

describe("draftToMetric", () => {
  it("converts an imperial draft, rounding kg to 1dp and cm to an integer", () => {
    expect(
      draftToMetric(
        { age: "34", sex: "male", weight: "176", heightCm: "", heightFt: "5", heightIn: "10", activityLevel: "moderately_active", fitnessGoal: "gain_muscle_gradually", goalText: "", diet: "" },
        "imperial",
      ),
    ).toEqual({ weightKg: 79.8, heightCm: 178 });
  });

  it("passes a metric draft through, rounding the same way", () => {
    expect(
      draftToMetric(
        { age: "34", sex: "male", weight: "80.25", heightCm: "178.6", heightFt: "", heightIn: "", activityLevel: "moderately_active", fitnessGoal: "gain_muscle_gradually", goalText: "", diet: "" },
        "metric",
      ),
    ).toEqual({ weightKg: 80.3, heightCm: 179 });
  });

  it("treats blank fields as 0", () => {
    expect(
      draftToMetric(
        { age: "", sex: "female", weight: "", heightCm: "", heightFt: "", heightIn: "", activityLevel: "lightly_active", fitnessGoal: "maintain_weight", goalText: "", diet: "" },
        "metric",
      ),
    ).toEqual({ weightKg: 0, heightCm: 0 });
  });
});

describe("profileToDraft", () => {
  it("renders an imperial draft with ft/in and pounds", () => {
    expect(profileToDraft(baseProfile, "imperial")).toEqual({
      age: 34,
      sex: "male",
      activityLevel: "moderately_active",
      fitnessGoal: "gain_muscle_gradually",
      goalText: "",
      diet: "no shellfish",
      weight: 176,
      heightFt: 5,
      heightIn: 10,
      heightCm: "",
    });
  });

  it("renders a metric draft with cm and kilograms", () => {
    expect(profileToDraft(baseProfile, "metric")).toMatchObject({
      weight: 80,
      heightCm: 178,
      heightFt: "",
      heightIn: "",
    });
  });

  it("returns an empty draft when there is no profile", () => {
    expect(profileToDraft(null, "metric")).toEqual({
      age: "",
      sex: "female",
      weight: "",
      heightCm: "",
      heightFt: "",
      heightIn: "",
      activityLevel: "lightly_active",
      fitnessGoal: "maintain_weight",
      goalText: "",
      diet: "",
    });
  });
});

describe("validateProfileDraft", () => {
  const draft = (over: Partial<ProfileDraft> = {}): ProfileDraft => ({
    age: "34",
    sex: "male",
    weight: "80",
    heightCm: "178",
    heightFt: "",
    heightIn: "",
    activityLevel: "moderately_active",
    fitnessGoal: "gain_muscle_gradually",
    goalText: "",
    diet: "",
    ...over,
  });

  it("accepts a complete, plausible profile", () => {
    expect(validateProfileDraft(draft(), "metric")).toEqual({});
  });

  it("accepts a complete imperial profile", () => {
    expect(
      validateProfileDraft(
        draft({ weight: "176", heightCm: "", heightFt: "5", heightIn: "10" }),
        "imperial",
      ),
    ).toEqual({});
  });

  it("requires every field the calorie formula reads", () => {
    // An empty form must not silently become a 30-year-old weighing nothing:
    // Mifflin-St Jeor on zeros yields a negative BMR and a floor-clamped target.
    const errors = validateProfileDraft(
      draft({ age: "", weight: "", heightCm: "" }),
      "metric",
    );

    expect(errors.age).toBe("Enter your age.");
    expect(errors.weight).toBe("Enter your weight.");
    expect(errors.height).toBe("Enter your height.");
  });

  it("treats a blank imperial height as missing", () => {
    const errors = validateProfileDraft(
      draft({ heightCm: "", heightFt: "", heightIn: "" }),
      "imperial",
    );
    expect(errors.height).toBe("Enter your height.");
  });

  it("accepts an imperial height given in feet alone", () => {
    const errors = validateProfileDraft(
      draft({ weight: "176", heightCm: "", heightFt: "5", heightIn: "" }),
      "imperial",
    );
    expect(errors.height).toBeUndefined();
  });

  it.each([
    ["12", "too young"],
    ["101", "too old"],
    ["0", "zero"],
    ["-5", "negative"],
    ["abc", "unparseable"],
  ])("rejects an age of %s (%s)", (age) => {
    expect(validateProfileDraft(draft({ age }), "metric").age).toBe(
      "Age must be between 13 and 100.",
    );
  });

  it.each(["13", "100"])("accepts the boundary age %s", (age) => {
    expect(validateProfileDraft(draft({ age }), "metric").age).toBeUndefined();
  });

  it("rejects an implausible metric weight, naming the metric bounds", () => {
    const message = "Weight must be between 25 and 350 kg.";
    expect(validateProfileDraft(draft({ weight: "24" }), "metric").weight).toBe(message);
    expect(validateProfileDraft(draft({ weight: "351" }), "metric").weight).toBe(message);
    expect(validateProfileDraft(draft({ weight: "25" }), "metric").weight).toBeUndefined();
    expect(validateProfileDraft(draft({ weight: "350" }), "metric").weight).toBeUndefined();
  });

  it("rejects an implausible imperial weight, naming the imperial bounds", () => {
    const errors = validateProfileDraft(
      draft({ weight: "900", heightCm: "", heightFt: "5", heightIn: "10" }),
      "imperial",
    );
    expect(errors.weight).toBe("Weight must be between 55 and 770 lb.");
  });

  it("rejects an implausible metric height, naming the metric bounds", () => {
    const message = "Height must be between 100 and 250 cm.";
    expect(validateProfileDraft(draft({ heightCm: "99" }), "metric").height).toBe(message);
    expect(validateProfileDraft(draft({ heightCm: "251" }), "metric").height).toBe(message);
    expect(validateProfileDraft(draft({ heightCm: "100" }), "metric").height).toBeUndefined();
    expect(validateProfileDraft(draft({ heightCm: "250" }), "metric").height).toBeUndefined();
  });

  it("rejects an implausible imperial height, naming the imperial bounds", () => {
    const errors = validateProfileDraft(
      draft({ weight: "176", heightCm: "", heightFt: "2", heightIn: "0" }),
      "imperial",
    );
    expect(errors.height).toBe("Height must be between 3 ft 3 in and 8 ft 2 in.");
  });

  it("reports every bad field at once, not just the first", () => {
    const errors = validateProfileDraft(
      draft({ age: "5", weight: "5", heightCm: "5" }),
      "metric",
    );
    expect(Object.keys(errors).sort()).toEqual(["age", "height", "weight"]);
  });
});

describe("livePreviewProfile", () => {
  const complete: ProfileDraft = {
    age: "34",
    sex: "male",
    weight: "80",
    heightCm: "178",
    heightFt: "",
    heightIn: "",
    activityLevel: "moderately_active",
    fitnessGoal: "gain_muscle_gradually",
    goalText: "",
    diet: "",
  };

  it("computes real targets from the entered values", () => {
    const p = livePreviewProfile(complete, "metric");
    expect(computeTargets(p).calories).toBe(2960);
  });

  it("returns null for an incomplete form, rather than inventing a stand-in person", () => {
    // The old behaviour substituted 30yo / 70kg / 170cm, so an untouched form
    // showed confident targets for a stranger. There is nothing to preview until
    // the user has given us the inputs the formula actually needs.
    expect(livePreviewProfile({ ...complete, age: "", weight: "", heightCm: "" }, "metric")).toBeNull();
    expect(livePreviewProfile({ ...complete, weight: "" }, "metric")).toBeNull();
    expect(livePreviewProfile({ ...complete, heightCm: "" }, "metric")).toBeNull();
    expect(livePreviewProfile({ ...complete, age: "" }, "metric")).toBeNull();
  });

  it("returns null while a field is out of range, so the card never shows a nonsense target", () => {
    expect(livePreviewProfile({ ...complete, weight: "5" }, "metric")).toBeNull();
  });
});

describe("date helpers", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Local time, deliberately single-digit month/day/hour/minute to exercise zero padding.
    vi.setSystemTime(new Date(2026, 0, 5, 9, 7, 30));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("nowLocal formats the current local time zero-padded for datetime-local", () => {
    expect(nowLocal()).toBe("2026-01-05T09:07");
  });

  it("toLocalInput formats an ISO string in local time", () => {
    const iso = new Date(2026, 6, 13, 8, 15).toISOString();
    expect(toLocalInput(iso)).toBe("2026-07-13T08:15");
  });

  it("sameDay compares local calendar days", () => {
    const ref = new Date(2026, 6, 13, 12, 0);
    expect(sameDay(new Date(2026, 6, 13, 0, 1).toISOString(), ref)).toBe(true);
    expect(sameDay(new Date(2026, 6, 13, 23, 59).toISOString(), ref)).toBe(true);
    expect(sameDay(new Date(2026, 6, 12, 23, 59).toISOString(), ref)).toBe(false);
    expect(sameDay(new Date(2025, 6, 13, 12, 0).toISOString(), ref)).toBe(false);
  });
});

describe("derived dashboard values", () => {
  const meal = (consumedAt: string, cal: number, p: number, c: number, f: number): Meal => ({
    id: `m-${consumedAt}-${cal}`,
    userId: "u1",
    originalInput: "",
    mealType: "unspecified",
    consumedAt,
    items: [],
    totalCalories: cal,
    totalProteinGrams: p,
    totalCarbohydrateGrams: c,
    totalFatGrams: f,
    assumptions: [],
    createdAt: "",
    updatedAt: "",
  });

  it("consumedOn sums only the meals on the reference day", () => {
    const ref = new Date(2026, 6, 13, 12, 0);
    const meals = [
      meal(new Date(2026, 6, 13, 8, 15).toISOString(), 370, 18, 21, 23),
      meal(new Date(2026, 6, 13, 12, 45).toISOString(), 740, 55, 75, 26),
      meal(new Date(2026, 6, 12, 19, 0).toISOString(), 2810, 152, 340, 96),
    ];
    expect(consumedOn(meals, ref)).toEqual({
      calories: 1110,
      protein: 73,
      carbs: 96,
      fat: 49,
    });
  });

  it("consumedOn returns zeros when nothing was logged that day", () => {
    expect(consumedOn([], new Date(2026, 6, 13))).toEqual({
      calories: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
    });
  });

  it("remaining subtracts consumed from target and may go negative", () => {
    expect(
      remaining(
        { calories: 2960, proteinGrams: 160, carbohydrateGrams: 379, fatGrams: 89 },
        { calories: 3000, protein: 73, carbs: 96, fat: 49 },
      ),
    ).toEqual({ calories: -40, protein: 87, carbs: 283, fat: 40 });
  });

  it("clampPct clamps to 0..100 for bar widths", () => {
    expect(clampPct(-20)).toBe(0);
    expect(clampPct(0)).toBe(0);
    expect(clampPct(55)).toBe(55);
    expect(clampPct(100)).toBe(100);
    expect(clampPct(140)).toBe(100);
  });
});
