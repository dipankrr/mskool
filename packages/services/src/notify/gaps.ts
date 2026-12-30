/** Pushes of the same sort to one phone, about one child, are kept this far apart. */
export type PushGap = { minutes: number; across: "category" | "kind" };

/** A family never gets two homework buzzes for one child within ten minutes (ADR-129). */
export const HOMEWORK_GAP: PushGap = { minutes: 10, across: "category" };
