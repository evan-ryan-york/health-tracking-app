// Shared plumbing for the four AI route handlers.
//
// Route handlers are public HTTP endpoints — anything can POST to them, not just
// our own UI — so each one re-checks its input rather than trusting the client.
// Failures come back as `{ error }` carrying the app's user-facing copy, which is
// what the client seam surfaces in the retry UI.

import "server-only";

import { AI_ERRORS } from "./ai-schema";

export interface ErrorBody {
  error: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Thrown for a bad request body: answered 400 rather than 500. */
export class BadRequestError extends Error {}

export const requireString = (body: Record<string, unknown>, key: string): string => {
  const v = body[key];
  if (typeof v !== "string") throw new BadRequestError(`"${key}" must be a string.`);
  return v;
};

/**
 * Wrap a handler: parse the JSON body, run it, and turn anything thrown into a
 * JSON error response. The message is already user-facing copy (AI_ERRORS) when
 * it came from the AI layer; anything else — a missing key, an SDK failure — is
 * logged server-side and reported generically, so we never leak internals to the
 * browser.
 */
export function aiRoute<T>(
  handler: (body: Record<string, unknown>) => Promise<T>,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: "Expected a JSON body." } satisfies ErrorBody, {
        status: 400,
      });
    }

    if (!isRecord(body)) {
      return Response.json({ error: "Expected a JSON object." } satisfies ErrorBody, {
        status: 400,
      });
    }

    try {
      return Response.json(await handler(body));
    } catch (e) {
      if (e instanceof BadRequestError) {
        return Response.json({ error: e.message } satisfies ErrorBody, { status: 400 });
      }

      const known = Object.values(AI_ERRORS).find(
        (copy) => e instanceof Error && e.message === copy,
      );

      console.error("AI route failed:", e);
      return Response.json({ error: known ?? AI_ERRORS.unreadable } satisfies ErrorBody, {
        status: 502,
      });
    }
  };
}
