// Ported from apps/mobile/src/lib/result-setup-form.ts (unit-tested there); keep the two in step.
/**
 * HOW A TERM OR THE FINAL IS MADE (ADR-079, rules page §4) — the setup
 * screen's form, in and out. A term is made from its exams; the final from
 * the terms. Five plain choices cover most schools; "custom" lines cover the
 * rest (Class 11: Annual Theory 70 + Annual Practical 30), one source and an
 * optional part per line. Pure: the screen and the tests share it.
 */

export type Choice = "weighted" | "average" | "add_up" | "one_only" | "best_n" | "custom";
export type WhenFailed = "not_promoted" | "compartment" | "re_exam" | "promote_anyway";
export type TargetKind = "term" | "final";

export type Source = { examId: string } | { termId: string };
export type Line = { sources: Source[]; best: number | null; partNames: string[] | null; subjectIds?: string[] | null; weight: string | null; mustPass: boolean };

export type SavedSetup = {
  choice: Choice;
  display: "full_marks" | "percent";
  rankBy: "percent" | "total" | "grade_point";
  rankTies: "competition" | "dense";
  showRank: boolean;
  passRuleId: string | null;
  noPassFail: boolean;
  whenFailed: WhenFailed | null;
  compartmentMaxSubjects: number | null;
  minAttendancePercent: string | null;
  lines: Line[];
};

/** `subjectIds`: only these subjects use the line; null = every subject no other line names. */
export type CustomLine = { key: string; sourceId: string; part: string; weight: string; mustPass: boolean; subjectIds?: string[] | null };

export type SetupForm = {
  choice: Choice;
  /** Sources picked, in order (exam ids for a term, term ids for the final). */
  picked: string[];
  weights: Record<string, string>;
  best: string;
  custom: CustomLine[];
  display: "full_marks" | "percent";
  showRank: boolean;
  rankTies: "competition" | "dense";
  /** "default" = the class's (or school's) default rule; "none" = no pass or fail. */
  rule: string;
  whenFailed: WhenFailed;
  compartmentMax: string;
  minAttendance: string;
};

const idOf = (s: Source) => ("examId" in s ? s.examId : s.termId);
const strip = (v: string | null) => (v === null ? "" : String(Number(v)));

/** The form for a saved setup, or the default one (the last source alone). */
export function formOf(saved: SavedSetup | null, sourceIds: string[]): SetupForm {
  if (!saved) {
    const last = sourceIds[sourceIds.length - 1];
    return {
      choice: "one_only",
      picked: last ? [last] : [],
      weights: {},
      best: "",
      custom: [],
      display: "full_marks",
      showRank: true,
      rankTies: "competition",
      rule: "default",
      whenFailed: "not_promoted",
      compartmentMax: "",
      minAttendance: "",
    };
  }
  const plain = saved.choice !== "custom";
  const picked = plain ? saved.lines.flatMap((l) => l.sources.map(idOf)) : [];
  const weights: Record<string, string> = {};
  if (saved.choice === "weighted") for (const l of saved.lines) for (const s of l.sources) weights[idOf(s)] = strip(l.weight);
  return {
    choice: saved.choice,
    picked,
    weights,
    best: saved.choice === "best_n" ? String(saved.lines[0]?.best ?? "") : "",
    custom: plain
      ? []
      : saved.lines.map((l, i) => ({ key: `l${i}`, sourceId: l.sources[0] ? idOf(l.sources[0]) : "", part: l.partNames?.[0] ?? "", weight: strip(l.weight), mustPass: l.mustPass, subjectIds: l.subjectIds ?? null })),
    display: saved.display,
    showRank: saved.showRank,
    rankTies: saved.rankTies,
    rule: saved.noPassFail ? "none" : (saved.passRuleId ?? "default"),
    whenFailed: saved.whenFailed ?? "not_promoted",
    compartmentMax: saved.compartmentMaxSubjects ? String(saved.compartmentMaxSubjects) : "",
    minAttendance: strip(saved.minAttendancePercent),
  };
}

const PERCENT = /^\d{1,3}(\.\d{1,2})?$/;

export type BuiltSetup = {
  choice: Choice;
  lines: Line[];
  display: "full_marks" | "percent";
  rankBy: "percent";
  rankTies: "competition" | "dense";
  showRank: boolean;
  passRuleId: string | null;
  noPassFail: boolean;
  final: { whenFailed: WhenFailed; compartmentMaxSubjects: number | null; minAttendancePercent: string | null } | null;
};

/** The form as the server's input, or what is wrong in words. */
/** `examIds`: on a final, a Lines source that is an exam (Class 11: Annual Theory) rather than a term. */
export function buildSetup(form: SetupForm, kind: TargetKind, examIds: ReadonlySet<string> = new Set()): { ok: true; value: BuiltSetup } | { ok: false; problem: string } {
  const src = (id: string): Source => (kind === "term" || examIds.has(id) ? { examId: id } : { termId: id });
  const line = (ids: string[], weight: string | null, best: number | null = null): Line => ({ sources: ids.map(src), best, partNames: null, weight, mustPass: false });
  let lines: Line[];
  switch (form.choice) {
    case "one_only":
      if (form.picked.length !== 1) return { ok: false, problem: `Pick one ${kind === "term" ? "exam" : "term"}.` };
      lines = [line(form.picked, null)];
      break;
    case "average":
    case "add_up":
      if (form.picked.length < 2) return { ok: false, problem: `Pick at least two ${kind === "term" ? "exams" : "terms"}.` };
      lines = form.picked.map((id) => line([id], null));
      break;
    case "weighted": {
      if (form.picked.length < 2) return { ok: false, problem: `Pick at least two ${kind === "term" ? "exams" : "terms"}.` };
      const ws = form.picked.map((id) => (form.weights[id] ?? "").trim());
      if (ws.some((w) => !PERCENT.test(w))) return { ok: false, problem: "Give each one its weight, like 20 or 80." };
      const sum = ws.reduce((a, w) => a + Math.round(Number(w) * 100), 0);
      if (sum !== 10000) return { ok: false, problem: `The weights add up to ${sum / 100}, not 100.` };
      lines = form.picked.map((id, i) => line([id], ws[i]!));
      break;
    }
    case "best_n": {
      const n = Number(form.best.trim());
      if (!Number.isInteger(n) || n < 1 || n >= form.picked.length) return { ok: false, problem: "Pick more than N, and N of at least 1." };
      lines = [line(form.picked, null, n)];
      break;
    }
    case "custom": {
      if (form.custom.length === 0 || form.custom.some((l) => !l.sourceId)) return { ok: false, problem: "Every line needs its exam or term." };
      const anyWeight = form.custom.some((l) => l.weight.trim());
      if (anyWeight && form.custom.some((l) => !PERCENT.test(l.weight.trim()))) return { ok: false, problem: "Give every line a weight, or none." };
      if (anyWeight) {
        // Each group of subjects adds up to 100 on its own (the sciences' part lines, every other subject's lines).
        const groups = new Map<string, number>();
        for (const l of form.custom) {
          const k = l.subjectIds?.length ? [...l.subjectIds].sort().join(",") : "*";
          groups.set(k, (groups.get(k) ?? 0) + Math.round(Number(l.weight) * 100));
        }
        for (const [k, sum] of groups) {
          if (sum === 10000) continue;
          const who = groups.size === 1 ? "" : k === "*" ? " for every other subject" : " for the picked subjects";
          return { ok: false, problem: `The weights${who} add up to ${sum / 100}, not 100.` };
        }
      }
      lines = form.custom.map((l) => ({ sources: [src(l.sourceId)], best: null, partNames: l.part.trim() ? [l.part.trim()] : null, weight: anyWeight ? l.weight.trim() : null, mustPass: l.mustPass, subjectIds: l.subjectIds?.length ? l.subjectIds : null }));
      break;
    }
  }
  let final: BuiltSetup["final"] = null;
  if (kind === "final") {
    let compartmentMaxSubjects: number | null = null;
    if (form.whenFailed === "compartment") {
      const c = Number(form.compartmentMax.trim());
      if (!Number.isInteger(c) || c < 1 || c > 10) return { ok: false, problem: "Compartment needs the most subjects allowed, 1 to 10." };
      compartmentMaxSubjects = c;
    }
    const att = form.minAttendance.trim();
    if (att && (!PERCENT.test(att) || Number(att) > 100)) return { ok: false, problem: "Attendance is a percentage from 0 to 100." };
    final = { whenFailed: form.whenFailed, compartmentMaxSubjects, minAttendancePercent: att || null };
  }
  return {
    ok: true,
    value: {
      choice: form.choice,
      lines,
      display: form.display,
      rankBy: "percent",
      rankTies: form.rankTies,
      showRank: form.showRank,
      passRuleId: form.rule === "default" || form.rule === "none" ? null : form.rule,
      noPassFail: form.rule === "none",
      final,
    },
  };
}

/** One line for the screen's read-back: "Unit Test 20% + Half-yearly 80%". */
export function setupSentence(form: SetupForm, nameOf: (id: string) => string): string {
  const names = form.picked.map(nameOf);
  switch (form.choice) {
    case "one_only":
      return names[0] ? `${names[0]} alone` : "Nothing picked yet";
    case "average":
      return `Average of ${names.join(", ")}`;
    case "add_up":
      return `${names.join(" + ")}, added up`;
    case "weighted":
      return form.picked.map((id) => `${nameOf(id)} ${form.weights[id] || "?"}%`).join(" + ");
    case "best_n":
      return `Best ${form.best || "?"} of ${names.join(", ")}`;
    case "custom":
      return form.custom.map((l) => `${nameOf(l.sourceId)}${l.part ? ` ${l.part}` : ""}${l.weight ? ` ${l.weight}%` : ""}`).join(" + ");
  }
}
