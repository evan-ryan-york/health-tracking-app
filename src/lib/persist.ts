// What the app stores, and how it validates what it reads back.
//
// Two keys, not one blob:
//
//   macroEstimate.v1.meals    the durable data — the user's logged meals
//   macroEstimate.v1.session  the volatile data — an in-progress entry, an
//                             unsaved estimate, the current recommendation
//
// They are separated on purpose. The meals are written once per save; the
// session changes on every keystroke and is debounced. And a corrupt session
// record must never be able to take the meal history down with it — losing the
// half-typed sentence is a shrug, losing a month of meals is not.
//
// (The profile lives under its own key and is owned elsewhere. See
// docs/STORAGE_PLAN.md §6.)
//
// Everything below `load*` treats storage as hostile input. The rule for
// recovery differs per key and is deliberate:
//
//   meals   — salvage. Drop the meals that will not parse, keep the rest.
//   session — all or nothing. A partially reconstructed draft is worse than a
//             clean entry form.

import { sumItems } from "./nutrition";
import { readRecord, writeRecord } from "./storage";
import type {
  ClarifyRow,
  Confidence,
  DraftFoodItem,
  FoodItem,
  Meal,
  MealDraft,
  MealRecommendation,
  MealType,
  NumericInput,
  NutritionTargets,
} from "./types";

export const MEALS_KEY = "macroEstimate.v1.meals";
export const SESSION_KEY = "macroEstimate.v1.session";

/** Bumped only for a breaking shape change. A record from another version is dropped. */
const VERSION = 1;

/** The slice of store state that is worth carrying across a reload. */
export interface PersistedSession {
  entryText: string;
  entryMealType: MealType;
  entryWhen: string;
  clarifyRows: ClarifyRow[] | null;
  draft: MealDraft | null;
  reco: MealRecommendation | null;
  recoRefineCount: number;
}

// ---------------------------------------------------------------------------
// Primitives. Each returns undefined/null for "not what I expected", never throws.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;

const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);

const str = (x: unknown): string | undefined => (typeof x === "string" ? x : undefined);

const finiteNum = (x: unknown): number | undefined =>
  typeof x === "number" && Number.isFinite(x) ? x : undefined;

/** A field bound to a text input: a number, or the raw string the user is mid-typing. */
const numericInput = (x: unknown): NumericInput | undefined =>
  typeof x === "string" ? x : finiteNum(x);

const strArray = (x: unknown): string[] | undefined =>
  Array.isArray(x) && x.every((v) => typeof v === "string") ? (x as string[]) : undefined;

const isoDate = (x: unknown): string | undefined => {
  const s = str(x);
  return s && !Number.isNaN(Date.parse(s)) ? s : undefined;
};

const MEAL_TYPES: MealType[] = ["breakfast", "lunch", "dinner", "snack", "unspecified"];
const CONFIDENCES: Confidence[] = ["low", "medium", "high"];

/** An unrecognised meal type is not worth discarding a meal over — call it unspecified. */
const mealType = (x: unknown): MealType =>
  MEAL_TYPES.includes(x as MealType) ? (x as MealType) : "unspecified";

const confidence = (x: unknown): Confidence | undefined =>
  CONFIDENCES.includes(x as Confidence) ? (x as Confidence) : undefined;

/** Map over an array, failing the whole array if any element fails. */
function allOf<T>(x: unknown, each: (v: unknown) => T | null): T[] | null {
  if (!Array.isArray(x)) return null;

  const out: T[] = [];
  for (const v of x) {
    const parsed = each(v);
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Meals
// ---------------------------------------------------------------------------

function parseFoodItem(raw: unknown): FoodItem | null {
  if (!isObj(raw)) return null;

  const id = str(raw.id);
  const name = str(raw.name);
  const unit = str(raw.unit);
  const quantity = finiteNum(raw.quantity);
  const calories = finiteNum(raw.calories);
  const proteinGrams = finiteNum(raw.proteinGrams);
  const carbohydrateGrams = finiteNum(raw.carbohydrateGrams);
  const fatGrams = finiteNum(raw.fatGrams);

  if (
    id === undefined ||
    name === undefined ||
    unit === undefined ||
    quantity === undefined ||
    calories === undefined ||
    proteinGrams === undefined ||
    carbohydrateGrams === undefined ||
    fatGrams === undefined
  ) {
    return null;
  }

  return {
    id,
    name,
    quantity,
    unit,
    preparation: str(raw.preparation),
    calories,
    proteinGrams,
    carbohydrateGrams,
    fatGrams,
    confidence: confidence(raw.confidence),
    assumptions: strArray(raw.assumptions),
  };
}

function parseMeal(raw: unknown): Meal | null {
  if (!isObj(raw)) return null;

  const id = str(raw.id);
  const consumedAt = isoDate(raw.consumedAt);
  // A meal with no usable timestamp cannot be placed on a day, and every screen
  // groups by day — there is nowhere to show it.
  if (id === undefined || consumedAt === undefined) return null;

  // Items are all-or-nothing: keeping only the readable ones would silently
  // change what the meal claims the user ate.
  const items = allOf(raw.items, parseFoodItem);
  if (items === null) return null;

  // Stored totals are a cache of the items. If they disagree, the items win —
  // otherwise the dashboard could count calories no listed food accounts for.
  const t = sumItems(items);
  const createdAt = isoDate(raw.createdAt) ?? consumedAt;

  return {
    id,
    userId: str(raw.userId) ?? "u1",
    originalInput: str(raw.originalInput) ?? "",
    mealType: mealType(raw.mealType),
    consumedAt,
    items,
    totalCalories: t.calories,
    totalProteinGrams: t.protein,
    totalCarbohydrateGrams: t.carbs,
    totalFatGrams: t.fat,
    assumptions: strArray(raw.assumptions) ?? [],
    createdAt,
    updatedAt: isoDate(raw.updatedAt) ?? createdAt,
  };
}

/**
 * The stored meals, or null if there are none to restore.
 *
 * `null` (nothing stored) and `[]` (stored, and empty) are different answers and
 * the caller must keep them apart: the first means "first run, seed the app",
 * the second means "this user deleted every meal" — and re-seeding them would
 * hand back the demo data they just cleared.
 */
export function loadMeals(): Meal[] | null {
  return readRecord(MEALS_KEY, (raw) => {
    if (!isObj(raw) || raw.version !== VERSION || !Array.isArray(raw.meals)) return null;

    // Salvage: one unreadable row must not cost the user the rest of their log.
    return raw.meals.map(parseMeal).filter((m): m is Meal => m !== null);
  });
}

export function saveMeals(meals: readonly Meal[]): boolean {
  return writeRecord(MEALS_KEY, { version: VERSION, meals });
}

// ---------------------------------------------------------------------------
// Session
// ---------------------------------------------------------------------------

function parseDraftItem(raw: unknown): DraftFoodItem | null {
  if (!isObj(raw)) return null;

  const id = str(raw.id);
  const name = str(raw.name);
  const unit = str(raw.unit);
  const quantity = numericInput(raw.quantity);
  const calories = numericInput(raw.calories);
  const proteinGrams = numericInput(raw.proteinGrams);
  const carbohydrateGrams = numericInput(raw.carbohydrateGrams);
  const fatGrams = numericInput(raw.fatGrams);

  if (
    id === undefined ||
    name === undefined ||
    unit === undefined ||
    quantity === undefined ||
    calories === undefined ||
    proteinGrams === undefined ||
    carbohydrateGrams === undefined ||
    fatGrams === undefined
  ) {
    return null;
  }

  return {
    id,
    name,
    quantity,
    unit,
    preparation: str(raw.preparation),
    calories,
    proteinGrams,
    carbohydrateGrams,
    fatGrams,
    confidence: confidence(raw.confidence),
    assumptions: strArray(raw.assumptions),
  };
}

function parseDraft(raw: unknown): MealDraft | null {
  if (!isObj(raw)) return null;

  // id: null is meaningful — it marks a never-saved estimate — so it is not
  // interchangeable with a missing field.
  const id = raw.id === null ? null : str(raw.id);
  const originalInput = str(raw.originalInput);
  const consumedAt = isoDate(raw.consumedAt);
  const items = allOf(raw.items, parseDraftItem);
  const assumptions = strArray(raw.assumptions);

  if (
    id === undefined ||
    originalInput === undefined ||
    consumedAt === undefined ||
    items === null ||
    assumptions === undefined
  ) {
    return null;
  }

  return { id, originalInput, mealType: mealType(raw.mealType), consumedAt, items, assumptions };
}

function parseTargets(raw: unknown): NutritionTargets | null {
  if (!isObj(raw)) return null;

  const calories = finiteNum(raw.calories);
  const proteinGrams = finiteNum(raw.proteinGrams);
  const carbohydrateGrams = finiteNum(raw.carbohydrateGrams);
  const fatGrams = finiteNum(raw.fatGrams);

  if (
    calories === undefined ||
    proteinGrams === undefined ||
    carbohydrateGrams === undefined ||
    fatGrams === undefined
  ) {
    return null;
  }

  return { calories, proteinGrams, carbohydrateGrams, fatGrams };
}

function parseReco(raw: unknown): MealRecommendation | null {
  if (!isObj(raw)) return null;

  const id = str(raw.id);
  const title = str(raw.title);
  const description = str(raw.description);
  const rationale = str(raw.rationale);
  const ingredients = strArray(raw.ingredients);
  const portions = strArray(raw.portions);
  const userFeedbackHistory = strArray(raw.userFeedbackHistory);
  const estimatedNutrition = parseTargets(raw.estimatedNutrition);

  if (
    id === undefined ||
    title === undefined ||
    description === undefined ||
    rationale === undefined ||
    ingredients === undefined ||
    portions === undefined ||
    userFeedbackHistory === undefined ||
    estimatedNutrition === null
  ) {
    return null;
  }

  return {
    id,
    title,
    description,
    ingredients,
    portions,
    estimatedNutrition,
    rationale,
    userFeedbackHistory,
  };
}

function parseClarifyRows(raw: unknown): ClarifyRow[] | null | undefined {
  if (raw === null || raw === undefined) return null;

  return (
    allOf(raw, (v) => {
      if (!isObj(v)) return null;
      const text = str(v.text);
      const answer = str(v.answer);
      return text === undefined || answer === undefined ? null : { text, answer };
    }) ?? undefined
  );
}

/**
 * The stored in-progress work, or null if there is none to restore.
 *
 * All-or-nothing, unlike the meals: a draft rebuilt from half a record would put
 * the user on a review screen missing some of the food they described, which is
 * worse than starting them over with the text they typed.
 *
 * Note what is *not* here: `entryBusy`, `entryError`, `recoBusy`, `recoError`.
 * A spinner or an error banner restored from disk would describe a request that
 * is no longer running.
 */
export function loadSession(): PersistedSession | null {
  return readRecord(SESSION_KEY, (raw) => {
    if (!isObj(raw) || raw.version !== VERSION) return null;

    const entryText = str(raw.entryText);
    const entryWhen = str(raw.entryWhen);
    const recoRefineCount = finiteNum(raw.recoRefineCount);
    const clarifyRows = parseClarifyRows(raw.clarifyRows);
    const draft = raw.draft == null ? null : parseDraft(raw.draft);
    const reco = raw.reco == null ? null : parseReco(raw.reco);

    if (
      entryText === undefined ||
      entryWhen === undefined ||
      recoRefineCount === undefined ||
      clarifyRows === undefined ||
      (raw.draft != null && draft === null) ||
      (raw.reco != null && reco === null)
    ) {
      return null;
    }

    return {
      entryText,
      entryMealType: mealType(raw.entryMealType),
      entryWhen,
      clarifyRows,
      draft,
      reco,
      recoRefineCount,
    };
  });
}

export function saveSession(session: PersistedSession): boolean {
  return writeRecord(SESSION_KEY, { version: VERSION, ...session });
}
