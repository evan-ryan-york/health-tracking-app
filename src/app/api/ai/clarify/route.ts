import { aiRoute, BadRequestError, requireString } from "@/lib/ai-route";
import { checkClarification } from "@/lib/ai-server";

export const maxDuration = 60;

export const POST = aiRoute(async (body) => {
  const text = requireString(body, "text").trim();
  if (!text) throw new BadRequestError("Describe what you ate first.");
  return checkClarification(text);
});
