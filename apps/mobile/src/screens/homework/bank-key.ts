import { copy } from "../../lib/copy";
import type { BankItemRow } from "../../lib/homework";

export type KeyLine = { text: string; right: boolean };

/** A question's answer as lines to read. Empty for one the teacher marks. */
export function answerKeyLines(item: Pick<BankItemRow, "questionType" | "options" | "correctAnswer">): KeyLine[] {
  if (item.options.length) return item.options.map((o) => ({ text: o.optionText, right: o.isCorrect }));
  const key = (item.correctAnswer ?? {}) as { value?: unknown; tolerance?: unknown; accepted?: unknown };
  if (item.questionType === "true_false" && typeof key.value === "boolean") {
    return [{ text: key.value ? copy.homework.questions.true : copy.homework.questions.false, right: true }];
  }
  if (item.questionType === "numeric" && typeof key.value === "number") {
    const give = typeof key.tolerance === "number" && key.tolerance > 0 ? ` (± ${key.tolerance})` : "";
    return [{ text: `${key.value}${give}`, right: true }];
  }
  if (Array.isArray(key.accepted)) return key.accepted.map((a) => ({ text: String(a), right: true }));
  return [];
}
