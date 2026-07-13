// Presentation helpers: labels, icons and date/number formatting.
// Pure and React-free so the screens stay declarative.

import type { FitnessGoal, MealType } from "./types";
import { sameDay } from "./nutrition";

export const MACRO_COLORS = {
  calories: "var(--color-cal)",
  protein: "var(--color-protein)",
  carbs: "var(--color-carbs)",
  fat: "var(--color-fat)",
} as const;

export const GOAL_LABELS: Record<FitnessGoal, string> = {
  maintain_weight: "Maintain weight",
  lose_weight_gradually: "Lose weight gradually",
  gain_muscle_gradually: "Gain muscle gradually",
  improve_general_fitness: "Improve general fitness",
};

export const GOAL_KEYS: FitnessGoal[] = [
  "maintain_weight",
  "lose_weight_gradually",
  "gain_muscle_gradually",
  "improve_general_fitness",
];

export const MEAL_ICONS: Record<MealType, string> = {
  breakfast: "🍳",
  lunch: "🥗",
  dinner: "🍽️",
  snack: "🍎",
  unspecified: "🍴",
};

/**
 * "unspecified" is an implementation detail; users see "Meal".
 * Capitalised here rather than with a CSS text-transform, so the real text —
 * the text a screen reader reads — is the text on screen.
 */
export const mealTypeLabel = (type: MealType): string =>
  type === "unspecified" ? "Meal" : type[0].toUpperCase() + type.slice(1);

export const greeting = (hour: number): string =>
  hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

/** e.g. "Monday, July 13" */
export const longDate = (d: Date): string =>
  d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });

/** e.g. "8:15 AM" */
export const timeOfDayLabel = (iso: string): string =>
  new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** "Today · Jul 13" for the current day, otherwise "Sun, Jul 12". */
export function reportDateLabel(d: Date, now: Date): string {
  if (sameDay(d.toISOString(), now)) {
    return `Today · ${d.toLocaleDateString([], { month: "short", day: "numeric" })}`;
  }
  return d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
}

/** The first three item names, with an ellipsis when there are more. */
export const mealSummary = (names: string[]): string =>
  names.slice(0, 3).join(", ") + (names.length > 3 ? "…" : "");
