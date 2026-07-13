import { describe, it, expect } from "vitest";
import { buildReport, WITHIN_RANGE_BAND } from "./reports";
import { createSeedState } from "./seed";
import type { Meal, NutritionTargets } from "./types";

const NOW = new Date(2026, 6, 13, 14, 30);

const TARGETS: NutritionTargets = {
  calories: 2960,
  proteinGrams: 160,
  carbohydrateGrams: 379,
  fatGrams: 89,
};

const meal = (
  id: string,
  consumedAt: Date,
  cal: number,
  p: number,
  c: number,
  f: number,
): Meal => ({
  id,
  userId: "u1",
  originalInput: "",
  mealType: "unspecified",
  consumedAt: consumedAt.toISOString(),
  items: [],
  totalCalories: cal,
  totalProteinGrams: p,
  totalCarbohydrateGrams: c,
  totalFatGrams: f,
  assumptions: [],
  createdAt: "",
  updatedAt: "",
});

describe("buildReport", () => {
  it("groups meals by local calendar day and sums them", () => {
    const meals = [
      meal("a", new Date(2026, 6, 13, 8, 15), 370, 18, 21, 23),
      meal("b", new Date(2026, 6, 13, 12, 45), 740, 55, 75, 26),
      meal("c", new Date(2026, 6, 12, 19, 0), 2810, 152, 340, 96),
    ];

    const { days } = buildReport(meals, TARGETS, NOW);

    expect(days).toHaveLength(2);
    expect(days[0].totals).toEqual({ calories: 1110, protein: 73, carbs: 96, fat: 49 });
    expect(days[1].totals.calories).toBe(2810);
  });

  it("orders days newest first", () => {
    const { days } = buildReport(createSeedState(NOW).meals, TARGETS, NOW);
    expect(days).toHaveLength(5); // today + four history days
    expect(days[0].dateLabel).toBe("Today · Jul 13");

    const times = days.map((d) => d.date.getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it("labels today differently from prior days", () => {
    const { days } = buildReport(createSeedState(NOW).meals, TARGETS, NOW);
    expect(days[0].dateLabel).toBe("Today · Jul 13");
    expect(days[1].dateLabel).toBe("Sun, Jul 12");
  });

  it.each([
    // |consumed - 2960| / 2960 <= 0.10  =>  2664..3256 is "within"
    [2960, "Within target range"],
    [2664, "Within target range"], // exactly -10%
    [3256, "Within target range"], // exactly +10%
    [3257, "Above target"],
    [2663, "Below target"],
  ])("badges a %i kcal day as %s", (calories, expected) => {
    const { days } = buildReport(
      [meal("x", new Date(2026, 6, 13, 12, 0), calories, 0, 0, 0)],
      TARGETS,
      NOW,
    );
    expect(days[0].status.label).toBe(expected);
  });

  it("says 'No target set' when there is no calorie target", () => {
    const { days } = buildReport(
      [meal("x", new Date(2026, 6, 13, 12, 0), 2000, 0, 0, 0)],
      { calories: 0, proteinGrams: 0, carbohydrateGrams: 0, fatGrams: 0 },
      NOW,
    );
    expect(days[0].status.label).toBe("No target set");
  });

  it("uses a ±10% band, and only calories drive the day badge", () => {
    expect(WITHIN_RANGE_BAND).toBe(0.1);

    // Calories bang on target, every other macro wildly off — still "within".
    const { days } = buildReport(
      [meal("x", new Date(2026, 6, 13, 12, 0), 2960, 0, 0, 0)],
      TARGETS,
      NOW,
    );
    expect(days[0].status.label).toBe("Within target range");
  });

  it("phrases each macro's variance neutrally (PRD §15)", () => {
    const { days } = buildReport(
      [meal("x", new Date(2026, 6, 13, 12, 0), 2640, 200, 379, 40)],
      TARGETS,
      NOW,
    );
    const rows = days[0].rows;

    // calories: 2640 vs 2960 -> -320, |−320|/2960 = 10.8% -> below
    expect(rows[0]).toMatchObject({ label: "Calories", varianceLabel: "-320 kcal below" });
    // protein: 200 vs 160 -> +40, 25% -> above
    expect(rows[1]).toMatchObject({ label: "Protein", varianceLabel: "+40 g above" });
    // carbs: exactly on target
    expect(rows[2]).toMatchObject({ label: "Carbs", varianceLabel: "Within range" });
    // fat: 40 vs 89 -> -49 -> below
    expect(rows[3]).toMatchObject({ label: "Fat", varianceLabel: "-49 g below" });
  });

  it("clamps bar widths but never the reported numbers", () => {
    const { days } = buildReport(
      [meal("x", new Date(2026, 6, 13, 12, 0), 5920, 0, 0, 0)], // 200% of target
      TARGETS,
      NOW,
    );
    const calRow = days[0].rows[0];
    expect(calRow.barPct).toBe(100);
    expect(calRow.consumed).toBe(5920);
    expect(calRow.varianceLabel).toBe("+2960 kcal above");
  });

  it("summarises days logged, averages, and days within range", () => {
    const { summary } = buildReport(createSeedState(NOW).meals, TARGETS, NOW);

    // Days: today 1110, then 2810, 2540, 3050, 2200
    expect(summary.daysLogged).toBe(5);
    expect(summary.avgCalories).toBe(2342); // round((1110+2810+2540+3050+2200)/5)
    expect(summary.avgProtein).toBe(131); // round((73+152+138+171+120)/5)

    // Within 2664..3256: 2810 and 3050 -> 2 of 5
    expect(summary.withinRange).toBe(2);
    expect(summary.daysLogged).toBe(5);
  });

  it("reports empty when there are no meals", () => {
    const { days, summary } = buildReport([], TARGETS, NOW);
    expect(days).toEqual([]);
    expect(summary.daysLogged).toBe(0);
    expect(summary.avgCalories).toBe(0);
    expect(summary.withinRange).toBe(0);
  });
});
