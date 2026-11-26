import type { Response } from "express";

/**
 * The public (session-less) routes answer strangers, so an unexpected error
 * must never reach them as raw text: a database message can name tables,
 * columns or data. Known refusals pass through as 400; anything else is
 * logged here and answered with one generic sentence and a 500.
 */
export const PUBLIC_GENERIC_ERROR = "Something went wrong. Try again.";

/** setUserPassword's own length refusal. It names no record, so it is safe. */
export const PASSWORD_LENGTH_RE = /between \d+ and \d+ characters/;

export function answerPublicError(
  res: Response,
  route: string,
  error: unknown,
  knownMessages: readonly string[],
): void {
  const message = error instanceof Error ? error.message : "";
  if (knownMessages.includes(message) || PASSWORD_LENGTH_RE.test(message)) {
    res.status(400).json({ error: message });
    return;
  }
  console.error(`[${route}] unexpected error`, error);
  res.status(500).json({ error: PUBLIC_GENERIC_ERROR });
}
