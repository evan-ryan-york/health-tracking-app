// The persistence layer: a small, versioned localStorage database.
//
// Two rules govern everything here.
//
//   1. Reading can never crash the app. The key is world-writable — a stale
//      payload from an older build, a half-finished write, or a user poking at
//      devtools all reach us as untrusted input. Every field is checked on the
//      way in; anything unreadable degrades to "no saved state" rather than
//      handing React a malformed Meal.
//
//   2. Derived data is re-derived on load. We store the targets and each meal's
//      totals so the UI can render straight from the payload, but on load they
//      are recomputed from the raw inputs they came from (the profile, and the
//      meal's items). A change to the macro formula therefore corrects existing
//      users on their next visit instead of serving them stale numbers forever.
//
// Storage is injected rather than reached for, so tests use a fake and the
// server (where there is no `window`) simply gets `null` and does nothing.

import { computeTargets, sumItems } from "./nutrition";
import type {
  ActivityLevel,
  Confidence,
  FitnessGoal,
  FoodItem,
  Meal,
  MealType,
  MeasurementSystem,
  NutritionTargets,
  Sex,
  UserProfile,
} from "./types";

export const STORAGE_KEY = "macroEstimate.v1";

/** Bump when the persisted shape changes incompatibly; old payloads are then discarded. */
export const STORAGE_VERSION = 1;

/** The slice of app state that outlives a refresh. Transient UI state is never persisted. */
export interface PersistedState {
  profile: UserProfile | null;
  targets: NutritionTargets;
  meals: Meal[];
  unit: MeasurementSystem;
}

/** The part of the Web Storage API we use — narrow enough to fake in a test. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * The browser's localStorage, or null when it is unavailable: on the server, and
 * in browsers that throw on access (Safari private mode, storage blocked by policy).
 */
export function browserStorage(): StorageLike | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Validation — everything below treats the payload as untrusted input.
// ---------------------------------------------------------------------------

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isString = (v: unknown): v is string => typeof v === "string";

/** JSON has no Infinity or NaN, so a non-finite number is by definition corrupt. */
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every(isString);

const oneOf = <T extends string>(values: readonly T[], v: unknown): v is T =>
  isString(v) && (values as readonly string[]).includes(v);

const SEXES: readonly Sex[] = ["male", "female"];
const UNITS: readonly MeasurementSystem[] = ["imperial", "metric"];
const ACTIVITY_LEVELS: readonly ActivityLevel[] = [
  "sedentary",
  "lightly_active",
  "moderately_active",
  "very_active",
];
const GOALS: readonly FitnessGoal[] = [
  "maintain_weight",
  "lose_weight_gradually",
  "gain_muscle_gradually",
  "improve_general_fitness",
];
const MEAL_TYPES: readonly MealType[] = [
  "breakfast",
  "lunch",
  "dinner",
  "snack",
  "unspecified",
];
const CONFIDENCES: readonly Confidence[] = ["low", "medium", "high"];

function parseProfile(v: unknown): UserProfile | null {
  if (!isObject(v)) return null;

  const ok =
    isString(v.id) &&
    isNumber(v.age) &&
    oneOf(SEXES, v.sexForCalculation) &&
    isNumber(v.heightCm) &&
    isNumber(v.weightKg) &&
    oneOf(ACTIVITY_LEVELS, v.activityLevel) &&
    oneOf(GOALS, v.fitnessGoal) &&
    isStringArray(v.dietaryPreferences) &&
    oneOf(UNITS, v.measurementSystem) &&
    isString(v.timezone) &&
    isString(v.createdAt) &&
    isString(v.updatedAt);

  return ok ? (v as unknown as UserProfile) : null;
}

function parseItem(v: unknown): FoodItem | null {
  if (!isObject(v)) return null;

  const ok =
    isString(v.id) &&
    isString(v.name) &&
    isNumber(v.quantity) &&
    isString(v.unit) &&
    isNumber(v.calories) &&
    isNumber(v.proteinGrams) &&
    isNumber(v.carbohydrateGrams) &&
    isNumber(v.fatGrams) &&
    (v.preparation === undefined || isString(v.preparation)) &&
    (v.confidence === undefined || oneOf(CONFIDENCES, v.confidence)) &&
    (v.assumptions === undefined || isStringArray(v.assumptions));

  return ok ? (v as unknown as FoodItem) : null;
}

/**
 * Validate one meal and re-derive its totals from its items. Returns null for a
 * meal we cannot trust; the caller drops it and keeps the rest, so one bad row
 * never costs the user their profile and history.
 */
function parseMeal(v: unknown): Meal | null {
  if (!isObject(v)) return null;

  const shapeOk =
    isString(v.id) &&
    isString(v.userId) &&
    isString(v.originalInput) &&
    oneOf(MEAL_TYPES, v.mealType) &&
    isString(v.consumedAt) &&
    Array.isArray(v.items) &&
    isStringArray(v.assumptions) &&
    isString(v.createdAt) &&
    isString(v.updatedAt);

  if (!shapeOk) return null;

  const items: FoodItem[] = [];
  for (const raw of v.items as unknown[]) {
    const item = parseItem(raw);
    if (!item) return null; // a meal with an unreadable item has unreadable totals
    items.push(item);
  }

  const totals = sumItems(items);

  return {
    ...(v as unknown as Meal),
    items,
    totalCalories: totals.calories,
    totalProteinGrams: totals.protein,
    totalCarbohydrateGrams: totals.carbs,
    totalFatGrams: totals.fat,
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Read the saved state. Returns null when there is nothing saved, or when what
 * is saved cannot be trusted — the caller then starts the user fresh.
 */
export function loadState(storage: StorageLike | null = browserStorage()): PersistedState | null {
  if (!storage) return null;

  let raw: string | null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!isObject(parsed)) return null;
  if (parsed.version !== STORAGE_VERSION) return null;
  if (!oneOf(UNITS, parsed.unit)) return null;
  if (!Array.isArray(parsed.meals)) return null;

  // A profile that is present but malformed is fatal — every target on every
  // screen is derived from it, so there is nothing safe to show.
  let profile: UserProfile | null = null;
  if (parsed.profile !== null && parsed.profile !== undefined) {
    profile = parseProfile(parsed.profile);
    if (!profile) return null;
  }

  const meals = (parsed.meals as unknown[])
    .map(parseMeal)
    .filter((m): m is Meal => m !== null);

  return { profile, targets: computeTargets(profile), meals, unit: parsed.unit };
}

/**
 * Write the state. Returns false when the browser refused the write (quota
 * exceeded, private mode) — the app keeps working, it just will not survive a
 * refresh, which is strictly better than throwing mid-action.
 */
export function saveState(
  state: PersistedState,
  storage: StorageLike | null = browserStorage(),
): boolean {
  if (!storage) return false;

  try {
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: STORAGE_VERSION,
        ...state,
        updatedAt: new Date().toISOString(),
      }),
    );
    return true;
  } catch {
    return false;
  }
}

export function clearState(storage: StorageLike | null = browserStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing useful to do — the caller cannot fix a storage the browser refuses.
  }
}
