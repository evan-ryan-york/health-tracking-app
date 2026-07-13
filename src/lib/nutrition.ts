// Pure nutrition/profile math. No React, no I/O — everything here is testable
// in isolation. Ported from the design prototype (macro-estimate.dc.html,
// lines 586-644); the formulas are the product spec, not an approximation of it.

import type {
  ActivityLevel,
  DraftFoodItem,
  MacroBearing,
  MacroTotals,
  Meal,
  MeasurementSystem,
  NumericInput,
  NutritionTargets,
  ProfileDraft,
  UserProfile,
} from "./types";

/** Coerce a possibly-mid-edit input value to a number; anything unparseable is 0. */
const num = (x: NumericInput | undefined | null): number => Number(x) || 0;

const ZERO_TARGETS: NutritionTargets = {
  calories: 0,
  proteinGrams: 0,
  carbohydrateGrams: 0,
  fatGrams: 0,
};

const ACTIVITY_FACTORS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  lightly_active: 1.375,
  moderately_active: 1.55,
  very_active: 1.725,
};

const DEFAULT_ACTIVITY_FACTOR = 1.375;

// Enough of a profile to compute targets from — lets the live profile preview
// feed in unsaved form values without fabricating ids and timestamps.
export type TargetInputs = Pick<
  UserProfile,
  "age" | "sexForCalculation" | "heightCm" | "weightKg" | "activityLevel" | "fitnessGoal"
>;

/**
 * Mifflin–St Jeor BMR → activity multiplier → goal adjustment → safety clamps.
 * The clamps (PRD §6) are what keep the app from ever producing an extreme
 * deficit or surplus, so they must run after every goal adjustment.
 */
export function computeTargets(p: TargetInputs | null): NutritionTargets {
  if (!p) return { ...ZERO_TARGETS };

  const bmr =
    10 * p.weightKg +
    6.25 * p.heightCm -
    5 * p.age +
    (p.sexForCalculation === "male" ? 5 : -161);

  const tdee = bmr * (ACTIVITY_FACTORS[p.activityLevel] ?? DEFAULT_ACTIVITY_FACTOR);

  let cals = tdee;
  let proteinPerKg = 1.6;
  let fatPct = 0.28;

  if (p.fitnessGoal === "lose_weight_gradually") {
    cals = tdee - 450;
    proteinPerKg = 1.8;
  } else if (p.fitnessGoal === "gain_muscle_gradually") {
    cals = tdee + 250;
    proteinPerKg = 2.0;
    fatPct = 0.27;
  } else if (p.fitnessGoal === "improve_general_fitness") {
    cals = tdee;
    proteinPerKg = 1.7;
    fatPct = 0.27;
  }

  // Order matters: the surplus cap runs last and can pull the result back under
  // the floor for a profile whose TDEE is very low. That is deliberate — better
  // to sit below the floor than to prescribe 700 kcal over someone's maintenance.
  const floor = p.sexForCalculation === "male" ? 1500 : 1200;
  cals = Math.max(cals, floor, tdee - 750);
  cals = Math.min(cals, tdee + 500);

  const protein = Math.round(proteinPerKg * p.weightKg);
  const fat = Math.round((cals * fatPct) / 9);
  const carbs = Math.max(0, Math.round((cals - protein * 4 - fat * 9) / 4));

  return {
    calories: Math.round(cals / 10) * 10,
    proteinGrams: protein,
    carbohydrateGrams: carbs,
    fatGrams: fat,
  };
}

/** Sum the four macros across items, tolerating raw strings from in-progress edits. */
export function sumItems(items: readonly MacroBearing[]): MacroTotals {
  return items.reduce<MacroTotals>(
    (acc, it) => ({
      calories: acc.calories + num(it.calories),
      protein: acc.protein + num(it.proteinGrams),
      carbs: acc.carbs + num(it.carbohydrateGrams),
      fat: acc.fat + num(it.fatGrams),
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0 },
  );
}

/**
 * Apply a new quantity to an item, rescaling its macros by the ratio of new to
 * old quantity (PRD §10). The raw string the user typed is preserved verbatim
 * so the input stays controlled while they are still typing; when it cannot be
 * read as a usable quantity, only the string moves and the macros are left alone.
 */
export function rescaleItem(item: DraftFoodItem, rawQuantity: string): DraftFoodItem {
  const oldQ = num(item.quantity);
  const newQ = Number(rawQuantity);

  if (oldQ > 0 && rawQuantity.trim() !== "" && !Number.isNaN(newQ) && newQ >= 0) {
    const f = newQ / oldQ;
    return {
      ...item,
      quantity: rawQuantity,
      calories: Math.round(num(item.calories) * f),
      proteinGrams: Math.round(num(item.proteinGrams) * f),
      carbohydrateGrams: Math.round(num(item.carbohydrateGrams) * f),
      fatGrams: Math.round(num(item.fatGrams) * f),
    };
  }

  return { ...item, quantity: rawQuantity };
}

// ---------------------------------------------------------------------------
// Unit conversion
// ---------------------------------------------------------------------------

const LB_TO_KG = 0.453592;
const IN_TO_CM = 2.54;

export const lbToKg = (lb: number): number => lb * LB_TO_KG;
export const kgToLb = (kg: number): number => kg / LB_TO_KG;
export const ftInToCm = (ft: number, inches: number): number => (ft * 12 + inches) * IN_TO_CM;

export function cmToFtIn(cm: number): { ft: number; in: number } {
  const totalIn = cm / IN_TO_CM;
  const ft = Math.floor(totalIn / 12);
  return { ft, in: Math.round(totalIn - ft * 12) };
}

/** Read the profile form's height/weight in metric, whichever system it is displaying. */
export function draftToMetric(
  pd: ProfileDraft,
  unit: MeasurementSystem,
): { weightKg: number; heightCm: number } {
  const weightKg =
    unit === "imperial" ? lbToKg(num(pd.weight)) : num(pd.weight);
  const heightCm =
    unit === "imperial"
      ? ftInToCm(num(pd.heightFt), num(pd.heightIn))
      : num(pd.heightCm);

  return {
    weightKg: Math.round(weightKg * 10) / 10,
    heightCm: Math.round(heightCm),
  };
}

const EMPTY_DRAFT: ProfileDraft = {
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
};

/** Seed the profile form from a saved profile, rendered in the requested unit system. */
export function profileToDraft(
  p: UserProfile | null,
  unit: MeasurementSystem,
): ProfileDraft {
  if (!p) return { ...EMPTY_DRAFT };

  const common = {
    age: p.age,
    sex: p.sexForCalculation,
    activityLevel: p.activityLevel,
    fitnessGoal: p.fitnessGoal,
    goalText: "",
    diet: (p.dietaryPreferences ?? []).join(", "),
  };

  if (unit === "imperial") {
    const { ft, in: inches } = cmToFtIn(p.heightCm);
    return {
      ...common,
      weight: Math.round(kgToLb(p.weightKg)),
      heightFt: ft,
      heightIn: inches,
      heightCm: "",
    };
  }

  return {
    ...common,
    weight: p.weightKg,
    heightCm: p.heightCm,
    heightFt: "",
    heightIn: "",
  };
}

/**
 * Convert the profile form's values into the *other* unit system, so switching
 * the toggle converts what the user has entered rather than clearing it.
 */
export function convertDraftUnits(
  pd: ProfileDraft,
  from: MeasurementSystem,
  to: MeasurementSystem,
): ProfileDraft {
  if (from === to) return pd;
  const { weightKg, heightCm } = draftToMetric(pd, from);

  if (to === "imperial") {
    const { ft, in: inches } = cmToFtIn(heightCm);
    return {
      ...pd,
      weight: weightKg ? Math.round(kgToLb(weightKg)) : "",
      heightFt: heightCm ? ft : "",
      heightIn: heightCm ? inches : "",
      heightCm: "",
    };
  }

  return {
    ...pd,
    weight: weightKg || "",
    heightCm: heightCm || "",
    heightFt: "",
    heightIn: "",
  };
}

// ---------------------------------------------------------------------------
// Profile validation
// ---------------------------------------------------------------------------

// Mifflin–St Jeor is happy to take a 0 kg 0 cm person and hand back a negative
// BMR, which the safety clamps then dress up as a respectable-looking 1200 kcal
// target. Nothing downstream can tell that apart from a real answer, so the
// inputs have to be guarded here, before the formula ever sees them.

const AGE_MIN = 13;
const AGE_MAX = 100;
const WEIGHT_KG_MIN = 25;
const WEIGHT_KG_MAX = 350;
const HEIGHT_CM_MIN = 100;
const HEIGHT_CM_MAX = 250;

/** One message per field the calorie formula reads. An empty object means valid. */
export interface ProfileErrors {
  age?: string;
  weight?: string;
  height?: string;
}

const blank = (v: NumericInput | undefined): boolean => String(v ?? "").trim() === "";

/** Is a form field empty across both height inputs? Imperial spreads height over two. */
const heightBlank = (pd: ProfileDraft, unit: MeasurementSystem): boolean =>
  unit === "imperial" ? blank(pd.heightFt) && blank(pd.heightIn) : blank(pd.heightCm);

const inRange = (v: number, min: number, max: number): boolean => v >= min && v <= max;

/**
 * Check the profile form against the bounds the target math needs. Every bad
 * field is reported at once, so the user fixes the form in one pass rather than
 * discovering the problems one at a time.
 */
export function validateProfileDraft(
  pd: ProfileDraft,
  unit: MeasurementSystem,
): ProfileErrors {
  const errors: ProfileErrors = {};
  const { weightKg, heightCm } = draftToMetric(pd, unit);
  const imperial = unit === "imperial";

  if (blank(pd.age)) errors.age = "Enter your age.";
  else if (!inRange(num(pd.age), AGE_MIN, AGE_MAX))
    errors.age = `Age must be between ${AGE_MIN} and ${AGE_MAX}.`;

  if (blank(pd.weight)) errors.weight = "Enter your weight.";
  else if (!inRange(weightKg, WEIGHT_KG_MIN, WEIGHT_KG_MAX))
    errors.weight = imperial
      ? "Weight must be between 55 and 770 lb."
      : `Weight must be between ${WEIGHT_KG_MIN} and ${WEIGHT_KG_MAX} kg.`;

  if (heightBlank(pd, unit)) errors.height = "Enter your height.";
  else if (!inRange(heightCm, HEIGHT_CM_MIN, HEIGHT_CM_MAX))
    errors.height = imperial
      ? "Height must be between 3 ft 3 in and 8 ft 2 in."
      : `Height must be between ${HEIGHT_CM_MIN} and ${HEIGHT_CM_MAX} cm.`;

  return errors;
}

export const hasProfileErrors = (errors: ProfileErrors): boolean =>
  Object.keys(errors).length > 0;

/**
 * The targets preview on the profile screen tracks the *unsaved* form, so it
 * recomputes on every keystroke. It returns null until the form holds a usable
 * person — a half-filled form has no honest target to show, and inventing
 * stand-in values would put a stranger's numbers on the card.
 */
export function livePreviewProfile(
  pd: ProfileDraft,
  unit: MeasurementSystem,
): TargetInputs | null {
  if (hasProfileErrors(validateProfileDraft(pd, unit))) return null;

  const m = draftToMetric(pd, unit);
  return {
    age: num(pd.age),
    sexForCalculation: pd.sex,
    weightKg: m.weightKg,
    heightCm: m.heightCm,
    activityLevel: pd.activityLevel,
    fitnessGoal: pd.fitnessGoal,
  };
}

// ---------------------------------------------------------------------------
// Date helpers
// ---------------------------------------------------------------------------

const pad = (x: number): string => String(x).padStart(2, "0");

const formatLocalInput = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Current local time as a `<input type="datetime-local">` value. */
export const nowLocal = (): string => formatLocalInput(new Date());

/** An ISO timestamp as a `<input type="datetime-local">` value, in local time. */
export const toLocalInput = (iso: string): string => formatLocalInput(new Date(iso));

/** Do an ISO timestamp and a reference Date fall on the same local calendar day? */
export function sameDay(iso: string, ref: Date): boolean {
  const a = new Date(iso);
  return (
    a.getFullYear() === ref.getFullYear() &&
    a.getMonth() === ref.getMonth() &&
    a.getDate() === ref.getDate()
  );
}

// ---------------------------------------------------------------------------
// Derived dashboard values
// ---------------------------------------------------------------------------

/** Total macros consumed on the reference day. */
export function consumedOn(meals: readonly Meal[], ref: Date): MacroTotals {
  return meals
    .filter((m) => sameDay(m.consumedAt, ref))
    .reduce<MacroTotals>(
      (acc, m) => ({
        calories: acc.calories + m.totalCalories,
        protein: acc.protein + m.totalProteinGrams,
        carbs: acc.carbs + m.totalCarbohydrateGrams,
        fat: acc.fat + m.totalFatGrams,
      }),
      { calories: 0, protein: 0, carbs: 0, fat: 0 },
    );
}

/** Target minus consumed, per macro. May go negative; the UI decides how to phrase it. */
export function remaining(
  targets: NutritionTargets,
  consumed: MacroTotals,
): MacroTotals {
  return {
    calories: targets.calories - consumed.calories,
    protein: targets.proteinGrams - consumed.protein,
    carbs: targets.carbohydrateGrams - consumed.carbs,
    fat: targets.fatGrams - consumed.fat,
  };
}

/** Clamp a percentage into 0..100. Bar widths only — displayed percentages stay unclamped. */
export const clampPct = (x: number): number => Math.max(0, Math.min(100, x));

/** Percentage of target consumed, unclamped. 0 when there is no target. */
export const pctOf = (consumed: number, target: number): number =>
  target ? Math.round((consumed / target) * 100) : 0;
