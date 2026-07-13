import { aiRoute, BadRequestError } from "@/lib/ai-route";
import { recommendMeal } from "@/lib/ai-server";
import type { MacroTotals, MealRecommendation, TimeOfDay } from "@/lib/types";

export const maxDuration = 60;

const TIMES_OF_DAY: TimeOfDay[] = ["morning", "midday", "afternoon", "evening"];

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The four remaining-macro figures. They may be negative — the user can overshoot. */
function requireRemaining(v: unknown): MacroTotals {
  if (!isRecord(v)) throw new BadRequestError('"remaining" must be an object.');

  const keys = ["calories", "protein", "carbs", "fat"] as const;
  const out = {} as MacroTotals;

  for (const key of keys) {
    const n = v[key];
    if (typeof n !== "number" || !Number.isFinite(n)) {
      throw new BadRequestError(`"remaining.${key}" must be a number.`);
    }
    out[key] = n;
  }
  return out;
}

/** Only the fields the prompt actually reads back from the previous suggestion. */
function readPrevious(v: unknown): MealRecommendation | null {
  if (!isRecord(v)) return null;

  const { title, description, userFeedbackHistory } = v;
  if (typeof title !== "string" || typeof description !== "string") return null;

  return {
    title,
    description,
    userFeedbackHistory: Array.isArray(userFeedbackHistory)
      ? userFeedbackHistory.filter((x): x is string => typeof x === "string")
      : [],
  } as MealRecommendation;
}

export const POST = aiRoute(async (body) => {
  const timeOfDay = body.timeOfDay;
  if (!TIMES_OF_DAY.includes(timeOfDay as TimeOfDay)) {
    throw new BadRequestError(`"timeOfDay" must be one of: ${TIMES_OF_DAY.join(", ")}.`);
  }

  return recommendMeal({
    remaining: requireRemaining(body.remaining),
    dietaryPreferences: Array.isArray(body.dietaryPreferences)
      ? body.dietaryPreferences.filter((x): x is string => typeof x === "string")
      : [],
    timeOfDay: timeOfDay as TimeOfDay,
    previous: readPrevious(body.previous),
    feedback: typeof body.feedback === "string" ? body.feedback : undefined,
  });
});
