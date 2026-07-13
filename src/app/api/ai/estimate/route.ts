import { aiRoute, BadRequestError, requireString } from "@/lib/ai-route";
import { estimateMeal } from "@/lib/ai-server";
import { AI_ERRORS } from "@/lib/ai-schema";
import type { MealType } from "@/lib/types";

export const maxDuration = 60;

const MEAL_TYPES: MealType[] = ["breakfast", "lunch", "dinner", "snack", "unspecified"];

export const POST = aiRoute(async (body) => {
  const text = requireString(body, "text").trim();
  if (!text) throw new BadRequestError(AI_ERRORS.emptyMeal);

  const selectedMealType = requireString(body, "selectedMealType");
  if (!MEAL_TYPES.includes(selectedMealType as MealType)) {
    throw new BadRequestError(`"selectedMealType" must be one of: ${MEAL_TYPES.join(", ")}.`);
  }

  return estimateMeal({
    text,
    clarificationAnswers: requireString(body, "clarificationAnswers"),
    selectedMealType: selectedMealType as MealType,
  });
});
