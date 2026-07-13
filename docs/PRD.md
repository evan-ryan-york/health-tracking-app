# Product Requirements Document — Macro Estimate

> Source of truth for product scope. The frontend build plan is in `/PLAN.md`.

## Product Name

Working title: **Macro Estimate**

## 1. Product Summary

Macro Estimate is a simple responsive web application that lets users describe what they ate in natural language.

The application uses an AI model to:

1. Interpret the foods and quantities described.
2. Ask one round of clarifying questions when important details are missing.
3. Estimate calories, protein, carbohydrates, and fat.
4. Add the estimated nutrition to the user's daily food log.
5. Show the user how much remains against their estimated daily targets.
6. Recommend meals that fit their remaining targets.
7. Let the user refine recommendations through natural-language feedback.

All nutrition values and recommendations must be clearly labeled as estimates.

## 2. Product Goal

Demonstrate how an AI-powered application can turn unstructured natural-language input into structured, editable data and personalized recommendations.

The primary product loop is:

**Describe a meal → clarify once if necessary → review the estimate → save it → see remaining targets → receive or refine a meal recommendation.**

## 3. Target User

An adult who wants a simple way to estimate daily calories and macronutrients without manually searching for and entering every food item.

This product is intended for general wellness use only. It is not intended to provide medical, diagnostic, or clinical nutrition advice.

## 4. V1 Scope

V1 must support:

* User profile setup
* Daily nutrition target estimation
* Natural-language meal entry
* One round of AI clarification
* Estimated calorie and macronutrient calculation
* Review and editing before saving
* Daily nutrition dashboard
* Meal recommendations
* Natural-language recommendation refinement
* Daily and historical reports
* Local persistence or simple database persistence

## 5. User Profile

The user must be able to enter and update:

* Current weight
* Height
* Age
* Sex used for calorie estimation
* General activity level
* Fitness goal
* Dietary preferences or exclusions
* Preferred measurement system:
  * Imperial
  * Metric

### Supported Fitness Goals

V1 should provide the following structured goals:

* Maintain weight
* Lose weight gradually
* Gain muscle gradually
* Improve general fitness or cardio endurance

The interface may allow the user to describe the goal in natural language, but the AI must map the description to one of the supported structured goals.

Example:

> "I want to lose about ten pounds without feeling exhausted."

Mapped result:

> Lose weight gradually

The user must be shown the interpreted goal and be allowed to correct it.

## 6. Daily Target Estimation

The application should calculate estimated daily targets for:

* Calories
* Protein in grams
* Carbohydrates in grams
* Fat in grams

Targets should be based on the user's profile and selected fitness goal.

Use a standard calorie-estimation formula and conservative goal adjustments.

For V1:

* Maintain weight: estimated maintenance calories
* Lose weight gradually: modest calorie deficit
* Gain muscle gradually: modest calorie surplus with elevated protein
* Improve general fitness or cardio endurance: approximately maintenance calories with sufficient carbohydrates and protein

The interface must state that these are general estimates and may not be appropriate for every person.

The application must not generate extreme calorie deficits, extreme surpluses, or unsafe recommendations.

## 7. Meal Entry

### Primary Input

The main dashboard must include a large natural-language text field.

Example inputs:

* "I had two scrambled eggs, toast with butter, and a large coffee with milk."
* "Chicken burrito bowl with rice, black beans, cheese, salsa, and guacamole."
* "About half a plate of spaghetti with meat sauce and a glass of red wine."

The user may optionally select:

* Meal type: Breakfast, Lunch, Dinner, Snack
* Date and time

Defaults:

* Date and time: current local date and time
* Meal type: inferred by AI or left unspecified

## 8. Meal Interpretation

The AI must transform the user's input into structured food items.

Each interpreted food item should include:

* Food name
* Estimated quantity
* Estimated unit
* Preparation method, when relevant
* Estimated calories
* Estimated protein
* Estimated carbohydrates
* Estimated fat
* Confidence or uncertainty note, when appropriate

Example structured result:

```json
{
  "items": [
    {
      "name": "scrambled eggs",
      "quantity": 2,
      "unit": "large eggs",
      "preparation": "cooked with approximately 1 teaspoon of butter",
      "calories": 180,
      "proteinGrams": 12,
      "carbohydrateGrams": 1,
      "fatGrams": 14,
      "confidence": "medium"
    }
  ]
}
```

The application should use common serving sizes as the default when quantity information is missing.

The user's body weight must not be used to infer how much food they ate. Profile data should be used for target calculation, not consumption estimation.

## 9. Clarification Rules

The AI may ask one clarification round before generating the estimate.

A clarification round consists of one message containing no more than three concise questions.

The AI should ask only about missing details that could meaningfully change the estimate.

Prioritize questions about:

* Portion size
* Number of servings
* Cooking method
* High-calorie sauces, dressings, oils, or toppings
* Whether a beverage contained sugar, cream, or alcohol
* Whether a quantity refers to cooked or uncooked food

Example:

> A few details would improve the estimate:
>
> 1. Was the chicken breast roughly palm-sized, smaller, or larger?
> 2. Was the rice about one cup or two cups?
> 3. Did the vegetables contain added oil or butter?

After the user answers, the AI must generate the estimate without asking another round of questions.

If the user skips the questions or gives incomplete answers, the AI must use reasonable standard-serving assumptions and proceed.

## 10. Estimate Review

Before saving a meal, show a review screen or card containing:

* Original user description
* Interpreted food items
* Estimated quantities
* Total calories
* Total protein
* Total carbohydrates
* Total fat
* Any important assumptions
* Estimate disclaimer

The user must be able to:

* Edit an item name
* Edit a quantity
* Edit nutrition values
* Remove an item
* Add an item
* Save the meal
* Cancel the meal

Changing a quantity should recalculate totals when possible.

## 11. Daily Dashboard

The dashboard should display:

* Current date
* Daily calorie target
* Calories consumed
* Calories remaining
* Protein consumed and remaining
* Carbohydrates consumed and remaining
* Fat consumed and remaining
* Meals logged today

Each metric should show:

* Consumed amount
* Target amount
* Percentage of target reached

Example:

> Protein: 92 g of 150 g
> 58 g remaining

If the user exceeds a target, display the amount over the target rather than showing a negative remaining value without explanation.

Example:

> Fat: 78 g of 65 g
> 13 g over target

## 12. Meal History and Editing

The user must be able to:

* View meals logged for the current day
* Open a meal
* Edit the meal
* Delete the meal
* Change the date or meal type

Any edit or deletion must immediately update daily totals and reports.

## 13. Meal Recommendations

The dashboard should include a button labeled:

> Recommend my next meal

The recommendation should consider:

* Remaining calories
* Remaining protein
* Remaining carbohydrates
* Remaining fat
* User dietary preferences
* User exclusions
* Foods the user says are available
* Current meal type or time of day

Each recommendation should include:

* Meal name
* Short description
* Suggested portion sizes
* Estimated calories
* Estimated protein
* Estimated carbohydrates
* Estimated fat
* Explanation of why it fits the remaining targets

The recommendation does not need to match all remaining targets exactly. It should be practical and reasonably aligned.

## 14. Recommendation Refinement

The user must be able to respond to a recommendation in natural language.

Example feedback:

* "I don't eat beef."
* "I have salmon in the refrigerator."
* "That is too much food."
* "I want something vegetarian."
* "I only have fifteen minutes."
* "I want something that feels like dessert."

The AI should generate a revised recommendation that incorporates:

* The original remaining targets
* The previous recommendation
* The user's new feedback

The user may refine recommendations multiple times.

A recommendation is not automatically added to the food log. Only food the user confirms they actually ate should be logged.

## 15. Reports

The reports page must allow the user to view nutrition totals by day.

For each day, show:

* Calorie target, consumed, variance
* Protein target, consumed, variance
* Carbohydrate target, consumed, variance
* Fat target, consumed, variance

Provide:

* A recent-days summary
* A date selector or date range
* A simple daily chart or table

V1 should avoid judgmental scoring such as "good day" or "bad day."

Use neutral language such as:

* Within target range
* Below target
* Above target
* No meals logged

## 16. Empty States

### No Profile

> Set up your profile to calculate estimated daily nutrition targets.

### No Meals Logged Today

> Describe your first meal or snack to begin tracking today.

### No Report Data

> Nutrition history will appear after you log meals.

## 17. Error Handling

The application must gracefully handle:

* AI response failure
* Invalid AI response format
* Missing required profile information
* Network failure
* Meal estimate with incomplete data
* Recommendation failure
* Persistence failure

When AI interpretation fails, preserve the user's original input and allow them to retry.

Do not erase entered text after an error.

## 18. Data Model

```ts
type FitnessGoal =
  | "maintain_weight"
  | "lose_weight_gradually"
  | "gain_muscle_gradually"
  | "improve_general_fitness";

type ActivityLevel =
  | "sedentary"
  | "lightly_active"
  | "moderately_active"
  | "very_active";

type MealType =
  | "breakfast"
  | "lunch"
  | "dinner"
  | "snack"
  | "unspecified";

interface UserProfile {
  id: string;
  age: number;
  sexForCalculation: "male" | "female";
  heightCm: number;
  weightKg: number;
  activityLevel: ActivityLevel;
  fitnessGoal: FitnessGoal;
  dietaryPreferences: string[];
  measurementSystem: "imperial" | "metric";
  timezone: string;
  createdAt: string;
  updatedAt: string;
}

interface NutritionTargets {
  calories: number;
  proteinGrams: number;
  carbohydrateGrams: number;
  fatGrams: number;
}

interface FoodItem {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  preparation?: string;
  calories: number;
  proteinGrams: number;
  carbohydrateGrams: number;
  fatGrams: number;
  confidence?: "low" | "medium" | "high";
  assumptions?: string[];
}

interface Meal {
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

interface MealRecommendation {
  id: string;
  title: string;
  description: string;
  ingredients: string[];
  portions: string[];
  estimatedNutrition: NutritionTargets;
  rationale: string;
  userFeedbackHistory: string[];
}
```

## 19. AI Output Requirements

AI responses used by the application must return structured JSON that conforms to a defined schema.

Do not parse nutrition data from free-form prose when structured output is available.

Separate AI tasks into distinct operations:

1. Interpret user goal
2. Determine whether clarification is needed
3. Estimate meal nutrition
4. Generate meal recommendation
5. Refine meal recommendation

Validate every AI response before saving it.

If validation fails:

* Do not save malformed data
* Show a retry option
* Preserve the original user input

## 20. Suggested Pages

### `/`
Daily dashboard: daily target progress, meal-entry input, today's meals, meal recommendation action.

### `/profile`
Profile and goal setup.

### `/meals/:mealId`
Meal review and editing.

### `/reports`
Historical daily nutrition reports.

## 21. Responsive Design

The application should work on desktop and mobile.

Prioritize mobile usability because meal logging commonly occurs away from a desk.

On mobile:

* Keep the meal-entry field prominent
* Use stacked nutrition cards
* Keep save and submit actions easy to reach
* Avoid wide tables
* Use a scrollable or card-based report layout

## 22. Accessibility

V1 should include:

* Semantic form labels
* Keyboard-accessible controls
* Visible focus states
* Sufficient color contrast
* Text labels in addition to progress-bar colors
* Error messages associated with their related inputs

Do not communicate nutrition status using color alone.

## 23. Privacy and Safety

The application should collect only the information required for its core functionality.

Display this disclaimer in the profile setup, estimate review, and reports pages:

> Nutrition values, daily targets, and meal recommendations are estimates for general wellness purposes. They are not medical advice and may not be appropriate for people with medical conditions, eating disorders, pregnancy, or specialized dietary needs.

The application must not claim to diagnose conditions or prescribe treatment.

## 24. Out of Scope for V1

Photo-based food recognition; voice input; barcode scanning; wearable integrations; restaurant menu integrations; grocery ordering; social features; coaching/messaging with nutritionists; medical nutrition plans; micronutrient tracking; water tracking; exercise tracking; meal-plan calendars; subscription billing; push notifications; multiple household profiles; native mobile applications.

## 25. Acceptance Criteria

V1 is complete when a user can:

1. Create or update a profile.
2. Receive estimated daily calorie and macro targets.
3. Describe a meal in natural language.
4. Receive no more than one round of clarification questions.
5. Review a structured calorie and macro estimate.
6. Edit the estimate before saving.
7. Save the meal to a specific date.
8. See the meal reflected in daily totals.
9. Edit or delete a saved meal.
10. Request a meal recommendation based on remaining targets.
11. Refine the recommendation using natural-language feedback.
12. View historical target-versus-actual results by day.
13. Use the core workflow on both desktop and mobile.
14. See clear notices that all nutrition information is estimated.

## 26. Recommended Implementation Priority

### Phase 1: Core Tracking
Profile setup; target calculation; natural-language meal entry; clarification flow; structured meal estimate; review and save; daily dashboard.

### Phase 2: Corrections and History
Edit meals; delete meals; historical daily reports.

### Phase 3: Recommendations
Generate next-meal recommendation; refine recommendation conversationally; respect dietary preferences and available ingredients.

## 27. Product Principle

The application should optimize for speed and usefulness rather than false precision.

It is better to provide a transparent, editable estimate with stated assumptions than to present an uncertain result as exact.
