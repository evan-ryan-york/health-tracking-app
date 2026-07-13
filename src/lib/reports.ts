// Report derivation: group meals into days, compare each against target.
//
// Neutral by design (PRD §15) — no scores, no "good day"/"bad day". Every
// phrase here is descriptive: within range, above target, below target.

import { clampPct, pctOf } from "./nutrition";
import { MACRO_COLORS, reportDateLabel } from "./format";
import type { MacroTotals, Meal, NutritionTargets } from "./types";

/**
 * A day counts as "within range" when calories land inside ±10% of target.
 * This threshold comes from the prototype, not the PRD (PLAN §13.5).
 */
export const WITHIN_RANGE_BAND = 0.1;

export interface ReportRow {
  label: string;
  color: string;
  consumed: number;
  target: number;
  unit: string;
  /** Bar width, clamped to 0..100. The consumed/target numbers stay unclamped. */
  barPct: number;
  varianceLabel: string;
  varianceTone: "good" | "over" | "muted";
}

export interface DayStatus {
  label: "Within target range" | "Above target" | "Below target" | "No target set";
  badgeClass: string;
}

export interface ReportDay {
  key: string;
  date: Date;
  dateLabel: string;
  totals: MacroTotals;
  status: DayStatus;
  rows: ReportRow[];
}

export interface ReportSummary {
  daysLogged: number;
  avgCalories: number;
  avgProtein: number;
  withinRange: number;
}

const isWithin = (consumed: number, target: number): boolean =>
  Math.abs(consumed - target) / (target || 1) <= WITHIN_RANGE_BAND;

function statusFor(calories: number, target: number): DayStatus {
  if (target === 0) {
    return { label: "No target set", badgeClass: "bg-muted-surface text-muted-2" };
  }
  if (isWithin(calories, target)) {
    return { label: "Within target range", badgeClass: "bg-good-bg text-good-text" };
  }
  if (calories > target) {
    return { label: "Above target", badgeClass: "bg-over-bg text-over" };
  }
  return { label: "Below target", badgeClass: "bg-below-bg text-below-text" };
}

function buildRow(
  label: string,
  consumed: number,
  target: number,
  color: string,
  unit: string,
): ReportRow {
  const variance = consumed - target;

  let varianceLabel: string;
  let varianceTone: ReportRow["varianceTone"];

  if (target === 0) {
    varianceLabel = "No target";
    varianceTone = "muted";
  } else if (isWithin(consumed, target)) {
    varianceLabel = "Within range";
    varianceTone = "good";
  } else if (variance > 0) {
    varianceLabel = `+${variance} ${unit} above`;
    varianceTone = "over";
  } else {
    // `variance` is already negative, so it reads e.g. "-320 kcal below".
    varianceLabel = `${variance} ${unit} below`;
    varianceTone = "muted";
  }

  return {
    label,
    color,
    consumed,
    target,
    unit,
    barPct: clampPct(pctOf(consumed, target)),
    varianceLabel,
    varianceTone,
  };
}

const average = (values: number[]): number =>
  values.length ? Math.round(values.reduce((a, x) => a + x, 0) / values.length) : 0;

export function buildReport(
  meals: readonly Meal[],
  targets: NutritionTargets,
  now: Date,
): { days: ReportDay[]; summary: ReportSummary } {
  const byDay = new Map<string, { date: Date; totals: MacroTotals }>();

  for (const m of meals) {
    const dt = new Date(m.consumedAt);
    const key = dt.toDateString(); // local calendar day
    const group = byDay.get(key) ?? {
      date: dt,
      totals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
    };

    group.totals = {
      calories: group.totals.calories + m.totalCalories,
      protein: group.totals.protein + m.totalProteinGrams,
      carbs: group.totals.carbs + m.totalCarbohydrateGrams,
      fat: group.totals.fat + m.totalFatGrams,
    };
    byDay.set(key, group);
  }

  const days: ReportDay[] = [...byDay.entries()]
    .sort((a, b) => b[1].date.getTime() - a[1].date.getTime())
    .map(([key, { date, totals }]) => ({
      key,
      date,
      dateLabel: reportDateLabel(date, now),
      totals,
      status: statusFor(totals.calories, targets.calories),
      rows: [
        buildRow("Calories", totals.calories, targets.calories, MACRO_COLORS.calories, "kcal"),
        buildRow("Protein", totals.protein, targets.proteinGrams, MACRO_COLORS.protein, "g"),
        buildRow("Carbs", totals.carbs, targets.carbohydrateGrams, MACRO_COLORS.carbs, "g"),
        buildRow("Fat", totals.fat, targets.fatGrams, MACRO_COLORS.fat, "g"),
      ],
    }));

  return {
    days,
    summary: {
      daysLogged: days.length,
      avgCalories: average(days.map((d) => d.totals.calories)),
      avgProtein: average(days.map((d) => d.totals.protein)),
      withinRange: days.filter((d) => isWithin(d.totals.calories, targets.calories)).length,
    },
  };
}
