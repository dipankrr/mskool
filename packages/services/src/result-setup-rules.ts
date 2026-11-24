import type { SavePassRuleInput, SaveResultSetupInput } from "@repo/contracts";
import { toHundredths } from "./exams-maths";

/** The pure half of result setup (ADR-079): checks and presets. No database. */

// ---------------------------------------------------------------------------
// Pure checks
// ---------------------------------------------------------------------------

/** Every problem with a setup, in plain words. Empty = fine. */
export function checkSetup(input: SaveResultSetupInput): string[] {
  const problems: string[] = [];
  const { kind, choice, lines } = input;
  if (kind === "term" && (!input.termId || input.examId)) problems.push("A term result names its term.");
  if (kind === "exam" && (!input.examId || input.termId)) problems.push("An exam result names its exam.");
  if (kind === "final" && (input.termId || input.examId)) problems.push("The final result names no term or exam.");
  if (input.noPassFail && input.passRuleId) problems.push("Pick a pass rule or No pass/fail, not both.");
  if (kind === "final" && !input.final) problems.push("The final result needs its 'when failed' setting.");
  if (kind !== "final" && input.final) problems.push("Only the final result has promotion settings.");
  if (input.final?.whenFailed === "compartment" && !input.final.compartmentMaxSubjects) problems.push("Compartment needs the most subjects allowed.");

  const all = lines.flatMap((l) => l.sources);
  if (lines.length === 0) problems.push("Pick at least one exam or term.");
  if (kind === "term" && all.some((s) => "termId" in s)) problems.push("A term result is made from exams.");
  if (kind === "exam") {
    if (choice !== "one_only" || all.length !== 1 || !("examId" in all[0]!) || all[0].examId !== input.examId) {
      problems.push("An exam result is that exam alone.");
    }
  }
  // The same exam may sit on two lines only for different parts (Class 11: Annual Theory, Annual Practical).
  const keys = lines.flatMap((l) => {
    const parts = l.partNames ? [...l.partNames].map((p) => p.toLowerCase()).sort().join("+") : "*";
    return l.sources.map((s) => `${"examId" in s ? `e:${s.examId}` : `t:${s.termId}`}|${parts}|${subjectsKey(l)}`);
  });
  if (new Set(keys).size !== keys.length) problems.push("The same exam or term is picked twice.");

  const weighted = lines.filter((l) => l.weight !== null);
  switch (choice) {
    case "one_only":
      if (lines.length !== 1 || lines[0]!.sources.length !== 1) problems.push("'One only' picks exactly one exam or term.");
      break;
    case "best_n": {
      const l = lines[0];
      if (lines.length !== 1 || !l || l.best === null || l.best >= l.sources.length) problems.push("'Best N' picks more sources than N.");
      break;
    }
    case "weighted":
      if (weighted.length !== lines.length) problems.push("Every source needs its weight.");
      break;
    case "average":
    case "add_up":
      if (weighted.length > 0) problems.push(`'${choice === "average" ? "Average" : "Add up"}' has no weights.`);
      break;
    case "custom":
      if (weighted.length > 0 && weighted.length !== lines.length) problems.push("Give every line a weight, or none.");
      break;
  }
  if (weighted.length > 0 && weighted.length === lines.length) {
    // Each group of subjects (a line's own subjects, or "every other subject") adds up to 100 on its own.
    const groups = new Map<string, bigint>();
    for (const l of weighted) groups.set(subjectsKey(l), (groups.get(subjectsKey(l)) ?? 0n) + toHundredths(l.weight!));
    for (const [key, sum] of groups) {
      if (sum === 10000n) continue;
      const who = groups.size === 1 ? "" : key === "*" ? " for every other subject" : " for the picked subjects";
      problems.push(`The weights${who} add up to ${Number(sum) / 100}, not 100.`);
    }
  }
  if (choice !== "custom" && lines.some((l) => l.subjectIds?.length)) problems.push("Only Lines can be limited to some subjects.");
  for (const l of lines) if (l.best !== null && choice !== "best_n" && choice !== "custom") problems.push("Best of N is only for 'Best N'.");
  return problems;
}

/** Weighted when the choice joins by weight; add up otherwise. */
export function methodOf(input: Pick<SaveResultSetupInput, "choice" | "lines">): "weighted" | "add_up" {
  if (input.choice === "custom") return input.lines.every((l) => l.weight !== null) && input.lines.length > 0 ? "weighted" : "add_up";
  return input.choice === "add_up" || input.choice === "one_only" ? "add_up" : "weighted";
}

/** The ready-made pass rules (rules page §5.3). Subjects named by the school are filled in later. */
export const PASS_RULE_PRESETS: Record<"simple_33" | "icse_9" | "isc_11" | "cbse_9_11", Omit<SavePassRuleInput, "id" | "mustPassSubjectIds">> = {
  simple_33: { name: "Simple 33%", subjectPassPercent: "33", minSubjects: null, failingGrades: [], overallPercentMin: null, grace: null, absentFailsPaper: true, exemptLeavesFullMarks: true },
  icse_9: { name: "ICSE Class 9", subjectPassPercent: "33", minSubjects: 5, failingGrades: ["E"], overallPercentMin: null, grace: null, absentFailsPaper: true, exemptLeavesFullMarks: true },
  isc_11: { name: "ISC Class 11", subjectPassPercent: "35", minSubjects: 5, failingGrades: [], overallPercentMin: null, grace: null, absentFailsPaper: true, exemptLeavesFullMarks: true },
  cbse_9_11: { name: "CBSE Class 9 / 11", subjectPassPercent: "33", minSubjects: null, failingGrades: [], overallPercentMin: "33", grace: null, absentFailsPaper: true, exemptLeavesFullMarks: true },
};


/** The subjects a line is for, as a key: "*" for every subject no other line names. */
function subjectsKey(l: { subjectIds?: string[] | null }): string {
  return l.subjectIds?.length ? [...l.subjectIds].sort().join(",") : "*";
}
