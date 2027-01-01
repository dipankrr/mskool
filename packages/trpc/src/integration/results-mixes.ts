/**
 * WHICH SETTINGS MEET WHICH. A school can set exams and results in millions of
 * ways, so they can't all be tried. Nearly every fault needs one setting, or
 * two together. This makes a short list of schools in which every choice of
 * every setting meets every choice of every other one at least once.
 */
export const SETTINGS = {
  terms: [1, 2, 3, 4],
  examsPerTerm: [1, 2, 4],
  sections: [1, 2, 4],
  children: ["few", "many"],
  scale: ["two", "cbse", "decimals", "points"],
  scaleFrom: ["school", "class", "subject"],
  parts: ["one", "two", "must", "six", "ownDates", "mixed"],
  negative: ["no", "yes"],
  term: ["default", "one_only", "weighted", "average", "add_up", "best_n", "custom_parts", "custom_subjects"],
  final: ["default", "one_only", "weighted", "average", "add_up", "best_n", "custom_parts", "custom_subjects"],
  finalFrom: ["terms", "exams", "both"],
  whenFailed: ["not_promoted", "compartment", "re_exam", "promote_anyway"],
  attendance: ["none", "75"],
  rankBy: ["percent", "total", "grade_point"],
  ties: ["competition", "dense"],
  display: ["full_marks", "percent"],
  passRule: ["none", "older", "strict", "minimum", "from_papers"],
  ownRule: ["no", "another", "no_pass_fail", "class_no_pass_fail"],
  grace: ["no", "yes"],
  combined: ["no", "average", "add_up"],
  optional: ["no", "optional", "streams"],
  unlike: ["none", "graded", "once_marks", "once_grade", "extra"],
  second: ["none", "supplementary", "capped", "improvement"],
  mustPassSource: ["no", "yes"],
  setupFor: ["school", "class"],
} as const;
export type Setting = keyof typeof SETTINGS;
export type Mix = { [K in Setting]: (typeof SETTINGS)[K][number] };

const names = Object.keys(SETTINGS) as Setting[];
export const pairsOf = (m: Partial<Mix>): string[] => {
  // A setting that does nothing in this school isn't met by it.
  const idle = (n: Setting) => (m.final === "default" && (n === "finalFrom" || n === "whenFailed" || n === "attendance")) || (m.passRule === "none" && n === "grace");
  const on = names.filter((n) => m[n] !== undefined && !idle(n));
  return on.flatMap((a, i) => on.slice(i + 1).map((b) => `${a}=${m[a]} & ${b}=${m[b]}`));
};
/** Pairs no school can have. */
const cannot = (p: string) =>
  /examsPerTerm=1 & term=best_n/.test(p) ||
  /terms=1 & finalFrom=both/.test(p) ||
  // A default final has no settings of its own, and with no pass rule there is no grace to give.
  /final=default & (finalFrom|whenFailed|attendance)=/.test(p) ||
  /passRule=none & grace=/.test(p);
export const allPairs = (): string[] =>
  names.flatMap((a, i) => names.slice(i + 1).flatMap((b) => SETTINGS[a].flatMap((x) => SETTINGS[b].map((y) => `${a}=${x} & ${b}=${y}`)))).filter((p) => !cannot(p));

/** The list: always the same one. Each next school is the one, out of a few tries, with the most pairs not met yet. */
export function mixes(): Mix[] {
  let seed = 11;
  const r = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const left = new Set(allPairs());
  const out: Mix[] = [];
  while (left.size) {
    let best: Mix | null = null;
    let most = -1;
    const wanted = [...left];
    for (let i = 0; i < 25; i++) {
      const m = Object.fromEntries(names.map((n) => [n, SETTINGS[n][Math.floor(r() * SETTINGS[n].length)]])) as Mix;
      for (const half of wanted[Math.floor(r() * wanted.length)]!.split(" & ")) {
        const [n, v] = half.split("=") as [Setting, string];
        (m as Record<string, unknown>)[n] = SETTINGS[n].find((x) => String(x) === v);
      }
      if (m.examsPerTerm === 1 && m.term === "best_n") continue;
      if (m.terms === 1 && m.finalFrom === "both") continue;
      // Best of one thing is no choice: the app refuses it.
      if (m.final === "best_n" && m.terms === 1 && (m.finalFrom === "terms" || m.examsPerTerm === 1)) continue;
      const met = pairsOf(m).filter((p) => left.has(p)).length;
      if (met > most) { most = met; best = m; }
    }
    if (!best) continue;
    for (const p of pairsOf(best)) left.delete(p);
    out.push(best);
  }
  return out;
}
