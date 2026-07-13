// Domain model. The first block is PRD §18 verbatim; the rest are app-level
// types the frontend needs on top of it.

export type FitnessGoal =
  | "maintain_weight"
  | "lose_weight_gradually"
  | "gain_muscle_gradually"
  | "improve_general_fitness";

export type ActivityLevel =
  | "sedentary"
  | "lightly_active"
  | "moderately_active"
  | "very_active";

export type MealType = "breakfast" | "lunch" | "dinner" | "snack" | "unspecified";

export type Confidence = "low" | "medium" | "high";

export type Sex = "male" | "female";

export type MeasurementSystem = "imperial" | "metric";

export interface UserProfile {
  id: string;
  age: number;
  sexForCalculation: Sex;
  heightCm: number;
  weightKg: number;
  activityLevel: ActivityLevel;
  fitnessGoal: FitnessGoal;
  dietaryPreferences: string[];
  measurementSystem: MeasurementSystem;
  timezone: string;
  createdAt: string;
  updatedAt: string;
}

export interface NutritionTargets {
  calories: number;
  proteinGrams: number;
  carbohydrateGrams: number;
  fatGrams: number;
}

export interface FoodItem {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  preparation?: string;
  calories: number;
  proteinGrams: number;
  carbohydrateGrams: number;
  fatGrams: number;
  confidence?: Confidence;
  assumptions?: string[];
}

export interface Meal {
  id: string;
  userId: string;
  originalInput: string;
  mealType: MealType;
  consumedAt: string;
  items: FoodItem[];
  totalCalories: number;
  totalProteinGrams: number;
  totalCarbohydrateGrams: number;
  totalFatGrams: number;
  assumptions: string[];
  createdAt: string;
  updatedAt: string;
}

export interface MealRecommendation {
  id: string;
  title: string;
  description: string;
  ingredients: string[];
  portions: string[];
  estimatedNutrition: NutritionTargets;
  rationale: string;
  userFeedbackHistory: string[];
}

// ---------------------------------------------------------------------------
// App-level types
// ---------------------------------------------------------------------------

/**
 * A numeric field that is bound to a text input. While the user is mid-edit the
 * field holds the raw string they typed (including transient values like "" or
 * "2."), which is what keeps the input controlled and editable. Values are
 * coerced back to numbers on save.
 */
export type NumericInput = number | string;

/** A FoodItem while it is being edited: numeric fields may hold raw input strings. */
export interface DraftFoodItem {
  id: string;
  name: string;
  quantity: NumericInput;
  unit: string;
  preparation?: string;
  calories: NumericInput;
  proteinGrams: NumericInput;
  carbohydrateGrams: NumericInput;
  fatGrams: NumericInput;
  confidence?: Confidence;
  assumptions?: string[];
}

/** Anything carrying the four macro fields — a saved FoodItem or one being edited. */
export type MacroBearing = Pick<
  DraftFoodItem,
  "calories" | "proteinGrams" | "carbohydrateGrams" | "fatGrams"
>;

/**
 * A meal being edited or reviewed but not yet committed.
 * id === null means it is a new, never-saved estimate.
 */
export interface MealDraft {
  id: string | null;
  originalInput: string;
  mealType: MealType;
  consumedAt: string; // ISO
  items: DraftFoodItem[];
  assumptions: string[];
}

/** Consumed/remaining totals use these short keys throughout. */
export interface MacroTotals {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

/** The profile form's working state. Every user-editable field is string-friendly. */
export interface ProfileDraft {
  age: NumericInput;
  sex: Sex;
  weight: NumericInput;
  heightCm: NumericInput;
  heightFt: NumericInput;
  heightIn: NumericInput;
  activityLevel: ActivityLevel;
  fitnessGoal: FitnessGoal;
  goalText: string;
  diet: string;
}

/** One clarification question plus the (optional) answer the user typed. */
export interface ClarifyRow {
  text: string;
  answer: string;
}

export type TimeOfDay = "morning" | "midday" | "afternoon" | "evening";
