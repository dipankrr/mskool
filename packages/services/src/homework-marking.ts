/**
 * How the app marks a quiz answer and when a family may see the score. Pure:
 * no database, so the rules are pinned by homework-marking.test.ts.
 */

export type RevealPolicy = "never" | "after_submit" | "after_close";

/** Whether a reveal rule is open now. `closed`: the quiz's close time has passed. */
export function revealed(policy: RevealPolicy, closed: boolean): boolean {
  return policy === "after_submit" || (policy === "after_close" && closed);
}

const BANGLA_DIGITS = /[০-৯]/g;

/**
 * One spelling for what reads the same: Bangla letters typed as one key or two
 * (ড় and ড + dot), Bangla or English digits, extra spaces, and characters no
 * one can see.
 */
export function sameText(value: string, caseSensitive = false): string {
  const v = value
    .normalize("NFC")
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(BANGLA_DIGITS, (d) => String(d.charCodeAt(0) - 0x09e6))
    .replace(/\s+/g, " ")
    .trim();
  return caseSensitive ? v : v.toLowerCase();
}

/** Within the tolerance, allowing for how computers round: 1.1 is within 0.1 of 1. */
export function closeEnough(given: number, expected: number, tolerance: number): boolean {
  const slack = 1e-9 * Math.max(1, Math.abs(given), Math.abs(expected));
  return Math.abs(given - expected) <= Math.abs(tolerance) + slack;
}

export const QUESTION_TYPES = [
  "mcq_single",
  "mcq_multi",
  "true_false",
  "fill_blank",
  "numeric",
  "match",
  "short_answer",
  "long_answer",
  "file_upload",
] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const OPTION_TYPES: QuestionType[] = ["mcq_single", "mcq_multi"];

/** Stored JSONB shape for snapshot options. */
export type SnapshotOption = {
  id: number;
  text: string;
  image_object_id: string | null;
  is_correct: boolean;
};

const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

/** Order-insensitive canonical form for match pairs. */
function canonicalPairs(pairs: unknown): string | null {
  if (!Array.isArray(pairs)) return null;
  const norm = pairs
    .map((p) =>
      Array.isArray(p) && p.length === 2 ? [String(p[0]), String(p[1])] : null,
    )
    .filter((p): p is [string, string] => p !== null)
    .sort((a, b) => (a[0] + "|" + a[1]).localeCompare(b[0] + "|" + b[1]));
  return JSON.stringify(norm);
}

/**
 * THE AUTO-GRADER. Returns null marks for manual-review types; isCorrect null
 * means "not auto-decidable", never "wrong".
 */
export function gradeAutoAnswer(
  questionType: QuestionType,
  correctAnswer: unknown,
  options: SnapshotOption[] | null,
  answer: unknown,
): { isCorrect: boolean | null; needsManualReview: boolean } {
  const noAnswer = answer === null || answer === undefined || answer === "";
  switch (questionType) {
    case "mcq_single":
    case "mcq_multi": {
      const correctIds = (options ?? [])
        .filter((o) => o.is_correct)
        .map((o) => o.id)
        .sort((a, b) => a - b);
      const picked = Array.isArray((answer as { option_ids?: unknown })?.option_ids)
        ? ((answer as { option_ids: unknown[] }).option_ids
            .map((v) => num(v))
            .filter((v): v is number => v !== null) as number[]).sort((a, b) => a - b)
        : null;
      if (noAnswer || !picked) return { isCorrect: false, needsManualReview: false };
      if (questionType === "mcq_single") {
        return { isCorrect: picked.length === 1 && correctIds.includes(picked[0]!), needsManualReview: false };
      }
      return {
        isCorrect:
          picked.length === correctIds.length &&
          picked.every((id, i) => id === correctIds[i]),
        needsManualReview: false,
      };
    }
    case "true_false": {
      const expected = (correctAnswer as { value?: unknown } | null)?.value;
      if (typeof expected !== "boolean") return { isCorrect: null, needsManualReview: true };
      if (noAnswer) return { isCorrect: false, needsManualReview: false };
      return {
        isCorrect: (answer as { value?: unknown }).value === expected,
        needsManualReview: false,
      };
    }
    case "numeric": {
      const c = correctAnswer as { value?: unknown; tolerance?: unknown } | null;
      const expected = num(c?.value);
      if (expected === null) return { isCorrect: null, needsManualReview: true };
      if (noAnswer) return { isCorrect: false, needsManualReview: false };
      const given = num((answer as { value?: unknown }).value);
      if (given === null) return { isCorrect: false, needsManualReview: false };
      return { isCorrect: closeEnough(given, expected, num(c?.tolerance) ?? 0), needsManualReview: false };
    }
    case "fill_blank": {
      const c = correctAnswer as { accepted?: unknown; case_sensitive?: unknown } | null;
      const accepted = Array.isArray(c?.accepted) ? (c!.accepted as unknown[]).map(String) : null;
      if (!accepted) return { isCorrect: null, needsManualReview: true };
      if (noAnswer) return { isCorrect: false, needsManualReview: false };
      const given = String((answer as { text?: unknown }).text ?? "");
      const norm = (v: string) => sameText(v, Boolean(c?.case_sensitive));
      return { isCorrect: accepted.some((a) => norm(a) === norm(given)), needsManualReview: false };
    }
    case "match": {
      const expected = canonicalPairs((correctAnswer as { pairs?: unknown } | null)?.pairs);
      if (!expected) return { isCorrect: null, needsManualReview: true };
      if (noAnswer) return { isCorrect: false, needsManualReview: false };
      return {
        isCorrect: canonicalPairs((answer as { pairs?: unknown }).pairs) === expected,
        needsManualReview: false,
      };
    }
    case "short_answer":
    case "long_answer":
    case "file_upload":
      return { isCorrect: null, needsManualReview: true };
    default:
      return { isCorrect: null, needsManualReview: true };
  }
}
