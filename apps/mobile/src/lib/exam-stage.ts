/**
 * Pure helpers for the exam screens after setup (ADR-078): which stage the
 * exam is in as people see it, when a paper counts as ready, and what a
 * student's result is and WHY. No React here, so all of it is unit-tested.
 */

export type ProgressLike = {
  scheduleId: string;
  sectionId: string | null;
  students: number;
  entered: number;
  verified: number;
};

/** A paper is ready when everyone is entered, and checked if the exam asks. */
export function paperReady(row: ProgressLike, checkMarks: boolean): boolean {
  if (row.students <= 0) return false;
  return checkMarks ? row.verified >= row.students : row.entered >= row.students;
}

/** Entered by everyone but not all checked (only meaningful with checking on). */
export function paperWaitingCheck(row: ProgressLike): boolean {
  return row.students > 0 && row.entered >= row.students && row.verified < row.students;
}

export type PaperState = "checked" | "entered" | "partial" | "notStarted" | "notWritten";

export function paperState(
  row: ProgressLike,
  opts: { checkMarks: boolean; written: boolean },
): PaperState {
  if (!opts.written) return "notWritten";
  if (row.students > 0 && opts.checkMarks && row.verified >= row.students) return "checked";
  if (row.students > 0 && row.entered >= row.students) return opts.checkMarks ? "entered" : "checked";
  if (row.entered > 0) return "partial";
  return "notStarted";
}

/** `YYYY-MM-DD` of a Date in local time. */
export function isoDay(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** A paper is written once its date is today or past. */
export function isWritten(examDate: string, today: string): boolean {
  return examDate.slice(0, 10) <= today;
}

export type StageKey = "papers" | "examDays" | "marks" | "results" | "published";

export type BeadState = { key: StageKey; kind: "done" | "now" | "nowIndigo" | "todo"; pct?: number };

/**
 * The five beads. `examDaysPct` is the share of papers written; `marksPct`
 * the share of (written) papers ready; `resultsPct` the share of classes
 * ready; `publishedPct` the share of classes out.
 */
export function stageBeads(args: {
  status: string;
  /** Some papers are still to be written. */
  unwritten: boolean;
  examDaysPct: number;
  marksPct: number;
  resultsPct: number;
  publishedPct: number;
  /** At least one class published while the exam is still in Results. */
  anyPublished: boolean;
}): BeadState[] {
  const { status } = args;
  const pre = status === "draft" || status === "scheduled";
  const all: StageKey[] = ["papers", "examDays", "marks", "results", "published"];
  const kinds: Record<StageKey, BeadState> = {
    papers: { key: "papers", kind: "todo" },
    examDays: { key: "examDays", kind: "todo" },
    marks: { key: "marks", kind: "todo" },
    results: { key: "results", kind: "todo" },
    published: { key: "published", kind: "todo" },
  };
  if (pre) {
    kinds.papers = { key: "papers", kind: "now", pct: status === "scheduled" ? 100 : 50 };
  } else if (status === "ongoing") {
    kinds.papers.kind = "done";
    kinds.examDays = { key: "examDays", kind: "nowIndigo", pct: args.examDaysPct };
  } else if (status === "marks_entry") {
    kinds.papers.kind = "done";
    kinds.examDays = args.unwritten
      ? { key: "examDays", kind: "nowIndigo", pct: args.examDaysPct }
      : { key: "examDays", kind: "done" };
    kinds.marks = { key: "marks", kind: "now", pct: args.marksPct };
  } else if (status === "under_verification") {
    kinds.papers.kind = "done";
    kinds.examDays.kind = "done";
    kinds.marks.kind = "done";
    if (args.anyPublished) {
      kinds.results.kind = "done";
      kinds.published = { key: "published", kind: "now", pct: args.publishedPct };
    } else {
      kinds.results = { key: "results", kind: "now", pct: args.resultsPct };
    }
  } else {
    for (const key of all) kinds[key].kind = "done";
  }
  return all.map((key) => kinds[key]);
}

// ---------------------------------------------------------------------------
// Results: what a student's result is, and why
// ---------------------------------------------------------------------------

export type PassPolicy = {
  minSubjectsToPass: number | null;
  mandatoryPassSubjectIds: string[];
  graceMarksAllowed: boolean;
  compartmentAllowed: boolean;
  maxSubjectsForCompartment: number | null;
};

/** The jsonb snapshot, read defensively. */
export function readPolicy(raw: unknown): PassPolicy | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  return {
    minSubjectsToPass: typeof r.minSubjectsToPass === "number" ? r.minSubjectsToPass : null,
    mandatoryPassSubjectIds: Array.isArray(r.mandatoryPassSubjectIds)
      ? r.mandatoryPassSubjectIds.filter((id): id is string => typeof id === "string")
      : [],
    graceMarksAllowed: r.graceMarksAllowed === true,
    compartmentAllowed: r.compartmentAllowed === true,
    maxSubjectsForCompartment: typeof r.maxSubjectsForCompartment === "number" ? r.maxSubjectsForCompartment : null,
  };
}

export type SubjectLike = {
  subjectId: string;
  finalMarks: string | null;
  maxMarks: string;
  graceMarksApplied: string;
  isPassed: boolean;
  isAbsent: boolean;
  isExempted: boolean;
  countsTowardResult: boolean;
};

export type TermLike = {
  isPassed: boolean;
  subjectsFailed: string[];
  passPolicySnapshot?: unknown;
};

export type Outcome =
  | { kind: "pass" }
  | { kind: "grace"; subjectId: string; grace: number; before: number }
  | { kind: "compartment"; subjectIds: string[] }
  | { kind: "fail"; reason: FailReason }
  | { kind: "absent"; subjectIds: string[] }
  | { kind: "none" };

export type FailReason =
  | { kind: "subjects"; subjectIds: string[] }
  | { kind: "mustPassAbsent"; subjectId: string }
  | { kind: "mustPass"; subjectId: string }
  | { kind: "rule"; needed: number; counted: number }
  | { kind: "tooMany"; failed: number; cap: number };

const num = (value: string | null | undefined) => (value == null ? 0 : Number(value));

/**
 * One student's outcome, read from the stored term result plus this exam's
 * subject rows. The server decides pass or fail; this only names the reason.
 */
export function studentOutcome(term: TermLike | null, subjects: SubjectLike[]): Outcome {
  if (!term) return { kind: "none" };
  const policy = readPolicy(term.passPolicySnapshot);
  const counted = subjects.filter((s) => s.countsTowardResult && !s.isExempted);
  const absent = counted.filter((s) => s.isAbsent).map((s) => s.subjectId);
  if (term.isPassed) {
    const graced = counted.find((s) => num(s.graceMarksApplied) > 0 && !s.isAbsent && !s.isExempted);
    if (graced) {
      const grace = num(graced.graceMarksApplied);
      return { kind: "grace", subjectId: graced.subjectId, grace, before: num(graced.finalMarks) - grace };
    }
    if (absent.length > 0) return { kind: "absent", subjectIds: absent };
    return { kind: "pass" };
  }
  const failed = term.subjectsFailed.length > 0
    ? term.subjectsFailed
    : counted.filter((s) => !s.isPassed).map((s) => s.subjectId);
  const mustPass = policy?.mandatoryPassSubjectIds ?? [];
  const mustAbsent = counted.find((s) => s.isAbsent && mustPass.includes(s.subjectId));
  if (mustAbsent) return { kind: "fail", reason: { kind: "mustPassAbsent", subjectId: mustAbsent.subjectId } };
  // Compartment: allowed, and the failed subjects fit under the cap.
  if (policy?.compartmentAllowed && failed.length >= 1) {
    const cap = policy.maxSubjectsForCompartment ?? 0;
    if (failed.length <= cap) return { kind: "compartment", subjectIds: failed };
    return { kind: "fail", reason: { kind: "tooMany", failed: failed.length, cap } };
  }
  if (failed.length > 0) return { kind: "fail", reason: { kind: "subjects", subjectIds: failed } };
  const mustFailed = mustPass.find((id) => failed.includes(id));
  if (mustFailed) return { kind: "fail", reason: { kind: "mustPass", subjectId: mustFailed } };
  // Nothing failed and still not passed: the rule asks for more subjects than count.
  const needed = policy?.minSubjectsToPass ?? counted.length;
  return { kind: "fail", reason: { kind: "rule", needed, counted: counted.length } };
}

/**
 * A pass rule this exam cannot meet: more subjects to pass than count here,
 * or a must-pass subject the exam does not have. Warns; never blocks.
 */
export function ruleProblem(
  policies: unknown[],
  countedSubjectIds: string[],
): { kind: "needsMore"; needed: number; counted: number } | { kind: "missingMustPass"; subjectIds: string[] } | null {
  const policy = policies.map(readPolicy).find((p) => p !== null) ?? null;
  if (!policy || countedSubjectIds.length === 0) return null;
  if (policy.minSubjectsToPass !== null && policy.minSubjectsToPass > countedSubjectIds.length) {
    return { kind: "needsMore", needed: policy.minSubjectsToPass, counted: countedSubjectIds.length };
  }
  const missing = policy.mandatoryPassSubjectIds.filter((id) => !countedSubjectIds.includes(id));
  if (missing.length > 0 && missing.length === policy.mandatoryPassSubjectIds.length) {
    return { kind: "missingMustPass", subjectIds: missing };
  }
  return null;
}

export type ClassTally = { pass: number; compartment: number; fail: number; absent: number; total: number };

export function tally(outcomes: Outcome[]): ClassTally {
  const t: ClassTally = { pass: 0, compartment: 0, fail: 0, absent: 0, total: 0 };
  for (const o of outcomes) {
    if (o.kind === "none") continue;
    t.total += 1;
    if (o.kind === "pass" || o.kind === "grace") t.pass += 1;
    else if (o.kind === "compartment") t.compartment += 1;
    else if (o.kind === "absent") t.absent += 1;
    else t.fail += 1;
  }
  return t;
}

/** Group papers by date: `[{ date, papers }]`, oldest first. */
export function byDay<T extends { examDate: string }>(papers: T[]): { date: string; papers: T[] }[] {
  const map = new Map<string, T[]>();
  for (const paper of papers) {
    const day = paper.examDate.slice(0, 10);
    const list = map.get(day);
    if (list) list.push(paper);
    else map.set(day, [paper]);
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, list]) => ({ date, papers: list }));
}
