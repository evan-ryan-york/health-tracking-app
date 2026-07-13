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
  ClarifyRow,
  Confidence,
  DraftFoodItem,
  FitnessGoal,
  FoodItem,
  Meal,
  MealDraft,
  MealRecommendation,
  MealType,
  MeasurementSystem,
  NumericInput,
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
// The session: in-progress work, under its own key.
//
// Two keys rather than one payload, because the two halves behave differently.
// The state above is durable and written the moment it changes. The session —
// what the user is typing, the estimate they have not saved yet — changes on
// every keystroke and is debounced (see store.tsx). Keeping them apart also
// bounds the damage: a corrupt half-typed sentence must never be able to take
// the meal history down with it.
// ---------------------------------------------------------------------------

export const SESSION_KEY = `${STORAGE_KEY}.session`;

/** The in-progress work that is worth carrying across a reload. */
export interface PersistedSession {
  entryText: string;
  entryMealType: MealType;
  entryWhen: string;
  clarifyRows: ClarifyRow[] | null;
  draft: MealDraft | null;
  reco: MealRecommendation | null;
  recoRefineCount: number;
}

/** A field bound to a text input: a number, or the raw string the user is mid-typing. */
const isNumericInput = (v: unknown): v is NumericInput => isString(v) || isNumber(v);

/**
 * A food item while it is being edited. Unlike a saved one, its numeric fields
 * may still hold the raw strings the user is typing — including "" and "2." —
 * and dropping those would yank the input out from under them.
 */
function parseDraftItem(v: unknown): DraftFoodItem | null {
  if (!isObject(v)) return null;

  const ok =
    isString(v.id) &&
    isString(v.name) &&
    isNumericInput(v.quantity) &&
    isString(v.unit) &&
    isNumericInput(v.calories) &&
    isNumericInput(v.proteinGrams) &&
    isNumericInput(v.carbohydrateGrams) &&
    isNumericInput(v.fatGrams) &&
    (v.preparation === undefined || isString(v.preparation)) &&
    (v.confidence === undefined || oneOf(CONFIDENCES, v.confidence)) &&
    (v.assumptions === undefined || isStringArray(v.assumptions));

  return ok ? (v as unknown as DraftFoodItem) : null;
}

function parseDraft(v: unknown): MealDraft | null {
  if (!isObject(v)) return null;

  // `id: null` is meaningful — it marks a never-saved estimate — so it is not
  // interchangeable with a missing id.
  const shapeOk =
    (v.id === null || isString(v.id)) &&
    isString(v.originalInput) &&
    oneOf(MEAL_TYPES, v.mealType) &&
    isString(v.consumedAt) &&
    Array.isArray(v.items) &&
    isStringArray(v.assumptions);

  if (!shapeOk) return null;

  const items: DraftFoodItem[] = [];
  for (const raw of v.items as unknown[]) {
    const item = parseDraftItem(raw);
    if (!item) return null;
    items.push(item);
  }

  return { ...(v as unknown as MealDraft), items };
}

function parseTargets(v: unknown): NutritionTargets | null {
  if (!isObject(v)) return null;

  const ok =
    isNumber(v.calories) &&
    isNumber(v.proteinGrams) &&
    isNumber(v.carbohydrateGrams) &&
    isNumber(v.fatGrams);

  return ok ? (v as unknown as NutritionTargets) : null;
}

function parseReco(v: unknown): MealRecommendation | null {
  if (!isObject(v)) return null;

  const ok =
    isString(v.id) &&
    isString(v.title) &&
    isString(v.description) &&
    isStringArray(v.ingredients) &&
    isStringArray(v.portions) &&
    parseTargets(v.estimatedNutrition) !== null &&
    isString(v.rationale) &&
    isStringArray(v.userFeedbackHistory);

  return ok ? (v as unknown as MealRecommendation) : null;
}

function parseClarifyRows(v: unknown): ClarifyRow[] | null {
  if (!Array.isArray(v)) return null;

  const rows: ClarifyRow[] = [];
  for (const raw of v) {
    if (!isObject(raw) || !isString(raw.text) || !isString(raw.answer)) return null;
    rows.push({ text: raw.text, answer: raw.answer });
  }
  return rows;
}

/**
 * Read the in-progress work, or null when there is none to restore.
 *
 * All-or-nothing, unlike the meals: a draft rebuilt from half a record would put
 * the user on a review screen missing some of the food they described, which is
 * worse than starting them over with the text they typed.
 *
 * Note what is absent: `entryBusy`, `entryError`, `recoBusy`, `recoError`. A
 * spinner or an error banner restored from disk describes a request that is no
 * longer running.
 */
export function loadSession(
  storage: StorageLike | null = browserStorage(),
): PersistedSession | null {
  if (!storage) return null;

  let raw: string | null;
  try {
    raw = storage.getItem(SESSION_KEY);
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

  if (
    !isString(parsed.entryText) ||
    !oneOf(MEAL_TYPES, parsed.entryMealType) ||
    !isString(parsed.entryWhen) ||
    !isNumber(parsed.recoRefineCount)
  ) {
    return null;
  }

  let clarifyRows: ClarifyRow[] | null = null;
  if (parsed.clarifyRows !== null && parsed.clarifyRows !== undefined) {
    clarifyRows = parseClarifyRows(parsed.clarifyRows);
    if (!clarifyRows) return null;
  }

  let draft: MealDraft | null = null;
  if (parsed.draft !== null && parsed.draft !== undefined) {
    draft = parseDraft(parsed.draft);
    if (!draft) return null;
  }

  let reco: MealRecommendation | null = null;
  if (parsed.reco !== null && parsed.reco !== undefined) {
    reco = parseReco(parsed.reco);
    if (!reco) return null;
  }

  return {
    entryText: parsed.entryText,
    entryMealType: parsed.entryMealType,
    entryWhen: parsed.entryWhen,
    clarifyRows,
    draft,
    reco,
    recoRefineCount: parsed.recoRefineCount,
  };
}

export function saveSession(
  session: PersistedSession,
  storage: StorageLike | null = browserStorage(),
): boolean {
  if (!storage) return false;

  try {
    storage.setItem(SESSION_KEY, JSON.stringify({ version: STORAGE_VERSION, ...session }));
    return true;
  } catch {
    return false;
  }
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
