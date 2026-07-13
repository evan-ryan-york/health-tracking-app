import { aiRoute, requireString } from "@/lib/ai-route";
import { interpretGoal } from "@/lib/ai-server";

// LLM calls run well past a serverless platform's default budget.
export const maxDuration = 60;

export const POST = aiRoute(async (body) => interpretGoal(requireString(body, "text")));
