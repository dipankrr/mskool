/**
 * NAMED PASS RULES (ADR-079, rules page §5.3) — the words a rule reads as,
 * and the editor's form in and out. Pure: the screen and the tests share it.
 */

export type PassRule = {
  id: string;
  name: string;
  subjectPassPercent: string | null;
  minSubjects: number | null;
  mustPassSubjectIds: string[];
  failingGrades: string[];
  overallPercentMin: string | null;
  grace: { perSubject: string; total: string } | null;
  absentFailsPaper: boolean;
  exemptLeavesFullMarks: boolean;
  isActive: boolean;
};

const n = (v: string | null) => (v === null ? null : String(Number(v)));

/** The rule in short lines, as the list and the editor's read-back show it. */
/** The one rule a school set before named rules, in words. Results still read it until a named rule is chosen. */
export function olderRuleLine(r: { minSubjectsToPass: number | null; graceMarksAllowed: boolean; maxGracePerSubject: string | null; maxGraceTotal: string | null }): string {
  const parts = [r.minSubjectsToPass ? `pass in ${r.minSubjectsToPass} subjects` : "pass every subject"];
  if (r.graceMarksAllowed && r.maxGracePerSubject && r.maxGraceTotal) parts.push(`grace up to ${Number(r.maxGracePerSubject)} a subject, ${Number(r.maxGraceTotal)} in all`);
  return parts.join("; ");
}

export function ruleLines(rule: Omit<PassRule, "id" | "isActive">, subjectName: (id: string) => string | null): string[] {
  const lines: string[] = [];
  const pass = n(rule.subjectPassPercent);
  lines.push(pass ? `Pass a subject at ${pass}%` : "Each subject's own pass mark");
  lines.push(rule.minSubjects ? `Pass at least ${rule.minSubjects} subjects` : "Pass every subject");
  if (rule.mustPassSubjectIds.length > 0) {
    const names = rule.mustPassSubjectIds.map((id) => subjectName(id) ?? "a subject");
    lines.push(`Must pass ${names.join(", ")}`);
  }
  if (rule.overallPercentMin) lines.push(`Overall at least ${n(rule.overallPercentMin)}%`);
  if (rule.failingGrades.length > 0) lines.push(`Grade ${rule.failingGrades.join(", ")} fails a graded subject`);
  if (rule.grace) lines.push(`Grace up to ${n(rule.grace.perSubject)} a subject, ${n(rule.grace.total)} in all`);
  if (!rule.absentFailsPaper) lines.push("Absent doesn't fail a must-pass part");
  if (!rule.exemptLeavesFullMarks) lines.push("Exempt counts as zero");
  return lines;
}

/** The grades to tick: every one on the school's scales, then any the rule keeps that no scale has now. */
export function gradeChoices(scales: readonly { isActive: boolean; bands: readonly { gradeLabel: string }[] }[], kept: readonly string[]): string[] {
  return [...new Set([...scales.filter((s) => s.isActive).flatMap((s) => s.bands.map((b) => b.gradeLabel)), ...kept])];
}

export type RuleForm = {
  name: string;
  subjectPassPercent: string;
  everySubject: boolean;
  minSubjects: string;
  mustPassSubjectIds: string[];
  failingGrades: string[];
  overallPercentMin: string;
  graceOn: boolean;
  gracePerSubject: string;
  graceTotal: string;
  absentFailsPaper: boolean;
  exemptLeavesFullMarks: boolean;
};

export function emptyRuleForm(): RuleForm {
  return {
    name: "",
    subjectPassPercent: "33",
    everySubject: true,
    minSubjects: "",
    mustPassSubjectIds: [],
    failingGrades: [],
    overallPercentMin: "",
    graceOn: false,
    gracePerSubject: "",
    graceTotal: "",
    absentFailsPaper: true,
    exemptLeavesFullMarks: true,
  };
}

export function formOf(rule: PassRule): RuleForm {
  return {
    name: rule.name,
    subjectPassPercent: n(rule.subjectPassPercent) ?? "",
    everySubject: rule.minSubjects === null,
    minSubjects: rule.minSubjects === null ? "" : String(rule.minSubjects),
    mustPassSubjectIds: [...rule.mustPassSubjectIds],
    failingGrades: [...rule.failingGrades],
    overallPercentMin: n(rule.overallPercentMin) ?? "",
    graceOn: rule.grace !== null,
    gracePerSubject: rule.grace ? (n(rule.grace.perSubject) ?? "") : "",
    graceTotal: rule.grace ? (n(rule.grace.total) ?? "") : "",
    absentFailsPaper: rule.absentFailsPaper,
    exemptLeavesFullMarks: rule.exemptLeavesFullMarks,
  };
}

const PERCENT = /^\d{1,3}(\.\d{1,2})?$/;
const MARKS = /^\d{1,4}(\.\d{1,2})?$/;

export type RuleFormErrors = Partial<Record<"name" | "subjectPassPercent" | "minSubjects" | "overallPercentMin" | "grace", string>>;

/** The form as the server's input, or the field errors in words. */
export function parseRuleForm(form: RuleForm):
  | { ok: true; value: Omit<PassRule, "id" | "isActive"> }
  | { ok: false; errors: RuleFormErrors } {
  const errors: RuleFormErrors = {};
  const name = form.name.trim();
  if (!name) errors.name = "Give the rule a name, like Classes 1-8.";
  const pass = form.subjectPassPercent.trim();
  if (pass && (!PERCENT.test(pass) || Number(pass) > 100)) errors.subjectPassPercent = "A percentage from 0 to 100.";
  let minSubjects: number | null = null;
  if (!form.everySubject) {
    const v = Number(form.minSubjects.trim());
    if (!Number.isInteger(v) || v < 1 || v > 30) errors.minSubjects = "A number of subjects, 1 or more.";
    else minSubjects = v;
  }
  const overall = form.overallPercentMin.trim();
  if (overall && (!PERCENT.test(overall) || Number(overall) > 100)) errors.overallPercentMin = "A percentage from 0 to 100.";
  let grace: { perSubject: string; total: string } | null = null;
  if (form.graceOn) {
    const per = form.gracePerSubject.trim();
    const total = form.graceTotal.trim();
    if (!MARKS.test(per) || !MARKS.test(total) || Number(per) <= 0 || Number(total) < Number(per)) {
      errors.grace = "Marks a subject, and a total at least that much.";
    } else grace = { perSubject: per, total };
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name,
      subjectPassPercent: pass || null,
      minSubjects,
      mustPassSubjectIds: form.mustPassSubjectIds,
      failingGrades: form.failingGrades,
      overallPercentMin: overall || null,
      grace,
      absentFailsPaper: form.absentFailsPaper,
      exemptLeavesFullMarks: form.exemptLeavesFullMarks,
    },
  };
}
