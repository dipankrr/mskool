import { writeFileSync } from "node:fs";
import { db } from "@repo/db";
import * as T from "@repo/db/schema";
import { classSubjectSetupService, enrollmentService, examConfigService, resultNotesService, resultSetupService, resultsPublishService, secondLook } from "@repo/services";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { expect, it } from "vitest";
import { allPairs, mixes, pairsOf, type Mix } from "./results-mixes";
import { printedFaults } from "./results-printed";
import { school, type Band, type Comp } from "./results-world";

/**
 * WHOLE SCHOOLS AT RANDOM, for results (docs/design/exam-result-rules.md).
 *
 * Every school gets its own subjects (optional, combined, grade-only, once a
 * term), papers (parts, own pass marks, a paper per section), pass rule (grace,
 * must-pass, failing grades), setups (weights, averages, best of, part lines)
 * and children (late joiners, absent, exempt, medical). Every result is opened,
 * published, disturbed and published again. After each step:
 *
 * - the second sum (result-second-look.ts) agrees with every number shown;
 * - the frozen card is the one that was on screen, and none differs right after;
 * - the marksheet printed from it, in a random design, shows the same numbers;
 * - correcting one child's mark changes no other child's card.
 *
 * The settings come from results-mixes.ts, where every choice meets every other
 * choice at least once; everything else is random. The run says which pairs it
 * really met, so a setting that was asked for and refused doesn't count.
 *
 * RESULTS_FUZZ_SEED and RESULTS_FUZZ_MS run other schools, for longer.
 */
const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const found = new Map<string, string[]>();
const bug = (kind: string, detail: string) => found.set(kind, [...(found.get(kind) ?? []), detail]);
const count = { schools: 0, results: 0, publishes: 0, printed: 0 };
const refusals = new Map<string, number>();
const covered = new Map<string, number>();
const saw = (what: string) => covered.set(what, (covered.get(what) ?? 0) + 1);

const LIST = mixes();
const met = new Set<string>();
const band = (rows: [string, string, string | null][]): Band[] => rows.map(([gradeLabel, minMarks, gradePoint], i) => ({ gradeLabel, minMarks, gradePoint, maxMarks: i === 0 ? "100" : rows[i - 1]![1] }));
const SCALES: Record<string, Band[]> = {
  two: band([["A", "50", null], ["B", "0", null]]),
  cbse: band([["A1", "91", "10"], ["A2", "81", "9"], ["B1", "71", "8"], ["B2", "61", "7"], ["C1", "51", "6"], ["C2", "41", "5"], ["D", "33", "4"], ["E", "0", "0"]]),
  decimals: band([["AA", "89.50", null], ["A+", "79.50", null], ["A", "59.50", null], ["B+", "44.50", null], ["B", "34.50", null], ["C", "24.50", null], ["D", "0", null]]),
  points: band([["O", "90", "4.00"], ["E", "75.25", "3.67"], ["A", "60", "3.33"], ["B", "45", "2.50"], ["C", "33.33", "1.15"], ["F", "0", "0"]]),
};
/** The most columns a class has: 6 parts x 45 children is one batch's limit. */
const MANY = 45;

async function run(seed: number) {
  const r = rng(seed * 7919);
  const int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const pick = <X,>(xs: readonly X[]) => xs[Math.floor(r() * xs.length)]!;
  const chance = (p: number) => r() < p;
  const mix: Mix = LIST[seed % LIST.length]!;
  // What this school really had. A choice that couldn't be made is taken out.
  const real: Partial<Mix> = { ...mix };
  const bands = SCALES[mix.scale]!;
  const S = await school({ terms: mix.terms, bands: mix.scaleFrom === "school" ? bands : SCALES.two });
  const c = await S.klass(["A", "B", "C", "D"].slice(0, mix.sections));
  if (chance(0.8)) await S.klass(["A"]);
  const at = `seed ${seed}`;
  const termIndexes = S.terms.map((_, i) => i);

  // ----- subjects
  type Sub = { id: string; mapping: string; elective: boolean; graded: boolean; once: boolean; combined?: boolean };
  const subs: Sub[] = [];
  const plenty = mix.children === "few" ? int(3, 7) : int(3, 5);
  for (let i = 0; i < plenty; i++) { const elective = mix.optional !== "no" && i > 1 && chance(0.5); subs.push({ ...(await S.subject(c.id, `S${i}`, { elective })), elective, graded: false, once: false }); }
  if (mix.unlike === "graded") subs.push({ ...(await S.subject(c.id, "Drawing", { graded: true })), elective: false, graded: true, once: false });
  if (mix.unlike === "extra") subs.push({ ...(await S.subject(c.id, "GK", { extra: true })), elective: false, graded: false, once: false });
  if (mix.unlike === "once_marks" || mix.unlike === "once_grade") { const graded = mix.unlike === "once_grade"; subs.push({ ...(await S.subject(c.id, "Conduct", { graded, oncePerTerm: true })), elective: false, graded, once: true }); }
  if (mix.combined !== "no") {
    const members = subs.filter((s) => !s.graded && !s.once).slice(0, int(2, 3));
    const x = await S.subject(c.id, "Combined");
    await classSubjectSetupService.saveCombined(S.scope, S.userId, { mappingId: x.mapping, combine: { method: mix.combined, memberMappingIds: members.map((m) => m.mapping) } });
    subs.push({ ...x, elective: false, graded: false, once: false, combined: true });
  }
  const own = subs.filter((s) => !s.combined && !s.graded && !s.once);
  if (chance(0.4)) { await classSubjectSetupService.saveParts(S.scope, S.userId, { mappingId: own[0]!.mapping, parts: ["Theory", "Internal"].map((name) => ({ name, defaultMaxMarks: null, defaultPassPercent: "33", mustPassOnOwn: chance(0.7), gradingScaleId: null })) } as never); saw("must-pass part"); }
  // The scale: the school's, the class's, or some subjects' own.
  const scaleId = mix.scaleFrom === "school" ? S.scaleId : (await examConfigService.createGradingScale(S.scope, { name: "Own", isDefault: false, bands: bands.map((b) => ({ ...b, gradePoint: b.gradePoint ?? null })) })).id;
  const ownScale = new Set(mix.scaleFrom === "subject" ? subs.filter((s, i) => i === 0 || s.graded || chance(0.5)).map((s) => s.id) : []);
  for (const s of subs) if (ownScale.has(s.id)) await classSubjectSetupService.saveSubjectScale(S.scope, S.userId, { mappingId: s.mapping, gradingScaleId: scaleId });
  const labels = (s: Sub) => (mix.scaleFrom !== "subject" || ownScale.has(s.id) ? bands : SCALES.two!).map((b) => b.gradeLabel);

  // ----- pass rule and class defaults
  const grace = mix.grace === "yes" ? { perSubject: pick(["1", "2.5", "5", "6"]), total: String(int(6, 12)) } : null;
  const saveRule = (name: string, x: object) => resultSetupService.savePassRule(S.scope, S.userId, { name, subjectPassPercent: null, minSubjects: null, mustPassSubjectIds: [], failingGrades: chance(0.4) ? [bands.at(-1)!.gradeLabel] : [], overallPercentMin: null, grace, absentFailsPaper: chance(0.8), exemptLeavesFullMarks: chance(0.8), ...x } as never);
  const rule =
    mix.passRule === "strict" ? await saveRule("Strict", { subjectPassPercent: pick(["33", "35", "40", "33.33"]), overallPercentMin: pick(["33", "35", "50", "60"]), mustPassSubjectIds: [pick(subs).id, ...(chance(0.5) ? [subs[0]!.id] : [])].filter((x, i, a) => a.indexOf(x) === i) })
    : mix.passRule === "minimum" ? await saveRule("Minimum", { subjectPassPercent: pick(["33", "35"]), minSubjects: int(1, plenty), mustPassSubjectIds: chance(0.6) ? [pick(subs).id] : [] })
    : mix.passRule === "from_papers" ? await saveRule("From papers", { overallPercentMin: pick([null, "40"]) })
    : null;
  // Schools set up before named rules still have the older settings.
  if (mix.passRule === "older") await db.insert(T.passCriteria).values({ ...S.base, academicYearId: S.year.id, classId: chance(0.5) ? c.id : null, minSubjectsToPass: pick([null, 2, 3]), graceMarksAllowed: !!grace, maxGracePerSubject: grace ? "4.00" : null, maxGraceTotal: grace ? "7.00" : null, compartmentAllowed: chance(0.6), maxSubjectsForCompartment: int(1, 2), absentMandatoryFails: chance(0.7), exemptRenormalizes: chance(0.6) });
  if (mix.passRule === "none") delete real.grace;
  if (rule || mix.scaleFrom === "class") await resultSetupService.saveClassDefaults(S.scope, S.userId, { academicYearId: S.year.id, forClassId: chance(0.5) ? c.id : null, passRuleId: rule?.id ?? null, gradingScaleId: mix.scaleFrom === "class" ? scaleId : null });
  // The class itself has no pass or fail, whatever the school's rule and the result's own rule say.
  if (mix.ownRule === "class_no_pass_fail") {
    const was = (await resultSetupService.listClassDefaults(S.scope, S.year.id)).find((d) => d.classId === c.id);
    await resultSetupService.saveClassDefaults(S.scope, S.userId, { academicYearId: S.year.id, forClassId: c.id, passRuleId: null, noPassFail: true, gradingScaleId: was?.gradingScaleId ?? null });
  }
  const otherRule = mix.ownRule === "another" || (mix.ownRule === "class_no_pass_fail" && chance(0.5)) ? await saveRule("Another", { subjectPassPercent: pick([null, "45"]), minSubjects: pick([null, 2]) }) : null;

  // ----- children
  const kids: { id: string; enrollment: string; sectionId: string | null; joined: string; gone?: boolean }[] = [];
  const size = mix.children === "few" ? int(4, 9) : MANY;
  for (let i = 0; i < size; i++) kids.push(await S.kid(c.id, pick(c.sections), chance(0.15) ? pick(["2026-05-12", "2026-08-20", "2026-11-20", "2027-01-20"]) : "2026-04-01"));
  const changes = kids.flatMap((k) => subs.filter((s) => !s.combined && (s.elective ? chance(0.6) : chance(0.03))).map((s) => ({ studentId: k.id, mappingId: s.mapping, takes: s.elective })));
  if (changes.length) await classSubjectSetupService.setStudentSubjects(S.scope, S.userId, { academicYearId: S.year.id, classId: c.id, changes });
  const taken = new Map(kids.map((k) => [k.id, new Set(subs.filter((s) => (changes.some((x) => x.studentId === k.id && x.mappingId === s.mapping) ? s.elective : !s.elective)).map((s) => s.id))]));
  if (mix.optional === "streams") { await db.update(T.sections).set({ stream: "Science" }).where(eq(T.sections.id, c.sections[0]!)); for (const k of kids.filter((_, i) => i === 0 || chance(0.3))) await db.update(T.studentEnrollments).set({ stream: pick(["Arts", "Commerce"]) }).where(eq(T.studentEnrollments.id, k.enrollment)); }

  // ----- attendance: twenty school days, all marked; some children exactly on 75%
  const days = Array.from({ length: 20 }, (_, i) => `2026-06-${String(i + 1).padStart(2, "0")}`);
  const present = new Map<string, number>();
  if (mix.attendance === "75") {
    await db.insert(T.academicCalendar).values(days.map((date) => ({ ...S.base, academicYearId: S.year.id, date, dayType: "working" as const })));
    const rows = kids.filter((k) => k.joined === "2026-04-01").flatMap((k) => {
      const n = pick([20, 19, 16, 15, 15, 14, 8]);
      present.set(k.id, n);
      return days.map((date, i) => ({ ...S.base, studentId: k.id, academicYearId: S.year.id, classId: c.id, sectionId: k.sectionId!, date, status: i < n ? ("present" as const) : ("absent" as const), derivationMode: "direct" as const }));
    });
    if (rows.length) await db.insert(T.dailyAttendanceStatus).values(rows);
  }

  // ----- exams, papers, marks
  const one: Comp[][] = [[{ name: "Written", max: 100, pass: 33 }], [{ name: "Written", max: 40, pass: 13 }], [{ name: "Written", max: 150, pass: 50 }], [{ name: "Written", max: 25, pass: 8.25 }], [{ name: "Written", max: 30, pass: 10 }]];
  const two: Comp[] = [{ name: "Theory", max: 80, pass: 26 }, { name: "Internal", max: 20, pass: 7 }];
  const must: Comp[] = [{ name: "Theory", max: 70, pass: 23, must: true }, { name: "Internal", max: 30, pass: 10, must: true }];
  const six: Comp[] = [["Theory", 60, 20], ["Periodic", 10, 3], ["Notebook", 5, 2], ["Enrichment", 5, 2], ["Practical", 15, 5], ["Internal", 5, 0]].map(([name, max, pass]) => ({ name, max, pass }) as Comp);
  const shapes: Comp[][] = mix.parts === "one" ? one : mix.parts === "two" ? [two] : mix.parts === "must" ? [must] : mix.parts === "six" ? [six] : [...one, two, must, six];
  const dated = (cs: Comp[], date: string) => (mix.parts === "ownDates" ? cs.map((x, i) => ({ ...x, date: `${date.slice(0, 8)}${String(Number(date.slice(8)) + i).padStart(2, "0")}` })) : cs);
  type Paper = Awaited<ReturnType<typeof S.paper>>;
  type Exam = { id: string; term: number; date: string; papers: Paper[]; second?: boolean };
  const exams: Exam[] = [];
  const cell = (s: Sub, max: number, pass: number) => {
    if (s.graded) return chance(0.06) ? { isAbsent: true } : { grade: pick(labels(s)) };
    const z = r();
    if (z < 0.05) return { isAbsent: true };
    if (z < 0.09) return { isExempted: true, exemptionType: "other" };
    if (z < 0.11) return { isMedical: true };
    if (mix.negative === "yes" && z > 0.9) return { marks: (-int(1, Math.max(1, Math.floor(max / 5))) - 0.25).toFixed(2) };
    // Exactly on the line, and a quarter mark under it: where pass and fail are argued about.
    if (z < 0.2) return { marks: pass.toFixed(2) };
    if (z < 0.24) return { marks: Math.max(0, pass - 0.25).toFixed(2) };
    return { marks: (Math.round((chance(0.25) ? int(0, max) : max * (0.2 + r() * 0.8)) * 4) / 4).toFixed(2) };
  };
  const type = async (e: Exam, p: Paper, who = kids) => {
    const s = subs.find((x) => x.id === p.subjectId)!;
    for (const sec of p.sectionId ? [p.sectionId] : c.sections) {
      const cells = who.filter((k) => !k.gone && k.sectionId === sec && taken.get(k.id)!.has(s.id) && k.joined <= e.date).flatMap((k) => p.comps.map((q) => ({ studentId: k.id, componentId: q.id, ...cell(s, q.max, q.pass) })));
      if (cells.length === 0) continue;
      const out = await S.enter(p, sec, cells as never);
      if (out.failed.length) bug("a good mark was refused", `${at} ${out.failed[0]!.reason}`);
    }
  };
  // Exam days spread over each term, never past the 20th so parts can have later days.
  const inTerm = (term: number, n: number, of: number) => {
    const from = Date.parse(S.terms[term]!.startDate);
    const to = Date.parse(S.terms[term]!.endDate);
    return new Date(from + ((to - from) * (n + 1)) / (of + 1)).toISOString().slice(0, 8) + String(5 + n * 3).padStart(2, "0");
  };
  for (const term of termIndexes) {
    const days = Array.from({ length: mix.examsPerTerm }, (_, n) => inTerm(term, n, mix.examsPerTerm));
    for (const [n, date] of days.entries()) {
      const carries = n === days.length - 1 || (n === 0 && chance(0.3));
      const row = await S.exam(term, { carriesTermGrades: carries, allowsNegativeMarking: mix.negative === "yes", ...(days.length > 2 && n === 1 && chance(0.2) ? { examType: "mock" } : {}) });
      const e: Exam = { id: row.id, term, date, papers: [] };
      for (const s of subs.filter((x) => !x.combined && (!x.once || carries))) {
        if (!s.once && chance(0.06)) continue;
        const comps = dated(s.graded ? [{ name: "Written", max: 100, pass: 33 }] : pick(shapes), date);
        const ownPass = !s.graded && chance(0.15) ? { passMarks: String(int(20, 60)) } : {};
        if (ownPass.passMarks) saw("own pass mark");
        if (!s.once && chance(0.15)) { for (const sectionId of c.sections) e.papers.push(await S.paper(e.id, c.id, s.id, date, chance(0.7) ? comps : dated(pick(s.graded ? [comps] : shapes), date), { sectionId, ...ownPass })); saw("a paper per section"); }
        else e.papers.push(await S.paper(e.id, c.id, s.id, date, comps, { isTermGrade: s.once, ...ownPass }));
      }
      for (const p of e.papers) await type(e, p);
      if (e.papers.length) exams.push(e);
    }
  }

  // ----- second chances
  if (mix.second !== "none") {
    delete real.second;
    const first = pick(exams.filter((e) => e.papers.some((p) => !p.sectionId && own.some((s) => s.id === p.subjectId)))) ?? exams[0]!;
    const examType = mix.second === "improvement" ? "improvement" : "supplementary";
    const row = await S.exam(first.term, { examType, linkedExamId: first.id, supplementaryCappedAtPass: mix.second === "capped", allowsNegativeMarking: mix.negative === "yes", countsTowardTermResult: false });
    const e: Exam = { id: row.id, term: first.term, date: "2027-03-22", papers: [], second: true };
    for (const p of first.papers) {
      const s = subs.find((x) => x.id === p.subjectId)!;
      if (s.graded || s.once || p.sectionId || chance(0.4)) continue;
      const again = await S.paper(e.id, c.id, s.id, e.date, (chance(0.5) ? p.comps : pick(shapes)).map(({ date: _, ...x }) => x));
      e.papers.push(again);
      await type(e, again, kids.filter(() => chance(0.5)));
      saw(examType);
      real.second = mix.second;
    }
    if (e.papers.length) exams.push(e);
  }

  // ----- setups
  const counting = (t: number) => exams.filter((e) => e.term === t && !e.second);
  const withExams = termIndexes.filter((t) => counting(t).length > 0);
  type Source = { examId: string } | { termId: string };
  type Plan = Mix["term"] | "exam";
  /** Weights to 100 with two decimals, as a school might type them. */
  const share100 = (n: number) => { const cuts = Array.from({ length: n }, () => int(5, 40) * (chance(0.3) ? 1.01 : 1)); const sum = cuts.reduce((a, b) => a + b, 0); const w = cuts.map((x) => Math.floor((x / sum) * 10000)); w[0]! += 10000 - w.reduce((a, b) => a + b, 0); return w.map((x) => (x / 100).toFixed(2)); };
  const partSets = mix.parts === "six" ? [["Theory", "Written"], ["Periodic", "Notebook", "Enrichment", "Practical", "Internal"]] : [["Theory", "Written"], ["Internal"]];
  const save = async (kind: "term" | "final" | "exam", id: string | null, src: Source[], plan: Plan) => {
    if (src.length === 0 || plan === "default") return plan === "default";
    const n = src.length;
    const from = (sources: Source[], weight: string | null = null, x: object = {}) => ({ sources, best: null, partNames: null, subjectIds: null, weight, mustPass: false, ...x });
    const each = (weights: string[] | null, x: object = {}) => src.map((s, i) => from([s], weights?.[i] ?? null, x));
    let lines: ReturnType<typeof from>[] = [];
    if (plan === "exam") lines = [from(src)];
    else if (plan === "one_only") lines = [from([pick(src)])];
    else if (plan === "weighted") lines = each(share100(n));
    else if (plan === "average" || plan === "add_up") lines = each(null);
    else if (plan === "best_n") lines = [from(src, null, { best: int(1, Math.max(1, n - 1)) })];
    else if (plan === "custom_parts") {
      const w = chance(0.75) ? share100(2) : null;
      lines = partSets.map((partNames, i) => from(i === 0 && chance(0.5) ? [src.at(-1)!] : src, w?.[i] ?? null, { partNames, best: i === 1 && n > 1 && chance(0.4) ? n - 1 : null }));
    } else {
      // Some subjects are joined in their own way: Maths 20/80, the rest the other way about.
      const only = subs.filter((_, i) => i === 0 || chance(0.3)).slice(0, subs.length - 1).map((s) => s.id);
      const weighted = chance(0.75);
      lines = [...each(weighted ? share100(n) : null, { subjectIds: only }), ...each(weighted ? share100(n) : null)];
    }
    if (kind !== "exam" && mix.mustPassSource === "yes") lines[chance(0.6) ? lines.length - 1 : 0]!.mustPass = true;
    const own = kind === "exam" ? chance(0.7) : true;
    try {
      await resultSetupService.saveSetup(S.scope, S.userId, {
        academicYearId: S.year.id, forClassId: mix.setupFor === "class" ? c.id : null, kind, termId: kind === "term" ? id : null, examId: kind === "exam" ? id : null, choice: plan === "exam" ? "one_only" : plan.startsWith("custom") ? "custom" : plan, lines,
        display: mix.display, rankBy: mix.rankBy, rankTies: mix.ties, showRank: true, passRuleId: own ? otherRule?.id ?? null : null, noPassFail: own && mix.ownRule === "no_pass_fail" && (kind !== "final" || chance(0.4)), confirm: true,
        final: kind === "final" ? { whenFailed: mix.whenFailed, compartmentMaxSubjects: mix.whenFailed === "compartment" ? int(1, 3) : null, minAttendancePercent: mix.attendance === "75" ? "75" : null } : null,
      } as never);
      saw(`setup ${plan}`);
      return true;
    } catch (e) { const m = `setup ${plan} of ${n}: ${(e as Error).message.slice(0, 80)}`; refusals.set(m, (refusals.get(m) ?? 0) + 1); return false; }
  };
  const termsDone = [];
  for (const t of withExams) termsDone.push(await save("term", S.terms[t]!.id, counting(t).filter((e) => chance(0.92) || e === counting(t)[0]).map((e) => ({ examId: e.id })), mix.term));
  if (!termsDone.some(Boolean)) delete real.term;
  const all = withExams.map((t) => ({ termId: S.terms[t]!.id }));
  const finalSources: Source[] = mix.finalFrom === "terms" ? all : mix.finalFrom === "exams" ? exams.filter((e) => !e.second).slice(-10).map((e) => ({ examId: e.id })) : [...all.slice(1), ...counting(withExams[0]!).map((e) => ({ examId: e.id }))];
  const finalDone = await save("final", null, finalSources, mix.final);
  if (!finalDone) delete real.final;
  if (mix.final === "default" || !finalDone) for (const x of ["finalFrom", "whenFailed", "attendance"] as const) delete real[x];
  await save("exam", exams[0]!.id, [{ examId: exams[0]!.id }], "exam");

  const targets = [...exams.map((e) => ({ kind: "exam" as const, examId: e.id })), ...withExams.map((t) => ({ kind: "term" as const, termId: S.terms[t]!.id })), { kind: "final" as const }];
  type Target = (typeof targets)[number];
  const open = async (target: Target, when: string) => {
    const v = await S.view(c.id, target);
    count.results += v.students.length;
    for (const d of await secondLook(db, { schoolId: S.base.schoolId, academicYearId: S.year.id, classId: c.id, target }, v)) bug(`the two sums differ: ${d.what.replace(/[0-9a-f-]{36}/, "a subject")}`, `${at} ${target.kind} ${when} ${v.result.id} shown ${d.published} second ${d.second}`);
    // Attendance is given to both sums, so it is counted here a third way.
    if (target.kind === "final" && when === "first") for (const x of v.students) { const n = present.get(x.studentId); if (n !== undefined && Number(x.attendancePercent) !== n * 5) bug("attendance is another number", `${at} ${x.attendancePercent} not ${n * 5}`); }
    return v;
  };
  // The marksheet, printed from the frozen cards. Its own dice: the schools stay the ones each seed always made.
  const dice = rng(seed * 104729);
  let designId: string | undefined;
  const print = async (target: Target, view: Awaited<ReturnType<typeof S.view>>) => {
    if (dice() < 0.5) return; // half of them: printing is the slow part
    const out = await printedFaults({ scope: S.scope, userId: S.userId, academicYearId: S.year.id, classId: c.id, target, view, termIds: S.terms.map((t) => t.id), r: dice, designId });
    designId = out.id;
    count.printed += out.cards;
    for (const f of out.faults) bug(`the marksheet is wrong: ${f.replace(/"[^"]*"/g, "…").replace(/ my9\w+/g, "")}`, `${at} ${f}`);
  };
  const publish = async (target: Target, when: string) => {
    const v = await open(target, when);
    try { await S.publish(c.id, target, v.digest, { confirmDefault: true, reason: "again" }); } catch (e) { const m = (e as Error).message.replace(/\d+/g, "#").slice(0, 90); refusals.set(m, (refusals.get(m) ?? 0) + 1); if (/two didn't match|changed while publishing|every term this result uses/.test(m)) bug("publishing refused for no reason", `${at} ${target.kind} ${when} ${m}`); return; }
    count.publishes++;
    const w = await S.view(c.id, target);
    if (w.publication.cardsDiffer) bug("a card differs right after publishing", `${at} ${target.kind}`);
    const cards = await resultsPublishService.currentCards(S.scope, { academicYearId: S.year.id, classId: c.id, target });
    for (const x of w.students.filter((q) => q.subjects.length)) if ((cards.cards.find((q) => q.studentId === x.studentId)?.snapshot as { card: { percent: string | null } } | undefined)?.card.percent !== x.percent) bug("the frozen card has another number", `${at} ${target.kind}`);
    await print(target, w);
  };
  for (const t of targets) await publish(t, "first");
  for (const p of pairsOf(real)) met.add(p);

  // ----- things that happen afterwards
  for (let i = 0; i < 5; i++) {
    const here = kids.filter((k) => !k.gone);
    const k = pick(here);
    const z = r();
    if (z < 0.4) {
      const e = pick(exams);
      const [row] = await db.select().from(T.studentComponentResults).where(and(eq(T.studentComponentResults.studentId, k.id), eq(T.studentComponentResults.examId, e.id), eq(T.studentComponentResults.resultStatus, "published"), isNotNull(T.studentComponentResults.marksObtained))).limit(1);
      if (!row) continue;
      const before = new Map((await S.view(c.id, { kind: "exam", examId: e.id })).students.map((x) => [x.studentId, x.cardDigest]));
      const absent = chance(0.2);
      const max = e.papers.flatMap((p) => p.comps).find((q) => q.id === row.componentId)!.max;
      await resultsPublishService.correctMark(S.scope, S.userId, { componentResultId: row.id, marks: absent ? null : (mix.negative === "yes" && chance(0.3) ? -int(1, 5) : int(0, max)).toFixed(2), grade: null, isAbsent: absent, isMedical: false, isExempted: false, exemptionType: null, reason: "fix", revisionType: "marks_correction" });
      saw("correction");
      const after = await S.view(c.id, { kind: "exam", examId: e.id });
      if (after.students.some((x) => x.studentId !== k.id && x.cardDigest !== before.get(x.studentId) && x.ranks.class === null)) bug("another child's card changed", at);
    } else if (z < 0.6) {
      const target = pick(targets);
      const s = pick(own);
      const kind = target.kind;
      try {
        await resultNotesService.setAdjustment(S.scope, S.userId, { academicYearId: S.year.id, classId: c.id, target, studentId: k.id, subjectId: s.id, marks: String(int(-3, 5) || 1), reason: "moderation" } as never);
        saw(`adjustment ${kind}`);
      } catch { /* out of range or no marks: refused is right */ }
    } else if (z < 0.75) {
      const to = c.sections.find((x) => x !== k.sectionId);
      if (!to) continue;
      await enrollmentService.moveEnrollment(S.scope, k.enrollment, { classId: c.id, sectionId: to }, S.userId);
      k.sectionId = to;
      saw("section change");
    } else if (z < 0.85 && here.length > 2 && k.joined < "2026-12-20") {
      await enrollmentService.leaveEnrollment(S.scope, S.userId, k.enrollment, { to: "withdrawn", leftOn: "2026-12-20" } as never);
      k.gone = true;
    } else {
      const late = await S.kid(c.id, pick(c.sections));
      kids.push(late);
      taken.set(late.id, new Set(subs.filter((s) => !s.elective).map((s) => s.id)));
      // Marks for a child added after publishing.
      for (const e of exams.filter((x) => !x.second)) for (const p of e.papers) if (!p.sectionId || p.sectionId === late.sectionId) await type(e, p, [late]);
      saw("added after publishing");
    }
  }
  for (const t of targets) await publish(t, "after changes");
  // Nothing changed since: publishing again issues nothing.
  const v = await S.view(c.id, targets[0]);
  if (v.publication.cardsDiffer === 0 && v.students.every((x) => !x.incomplete)) {
    const out = await S.publish(c.id, targets[0], v.digest, { confirmDefault: true, reason: "again" }).catch(() => ({ issued: 0 }));
    if (out.issued) bug("publishing again issued cards", at);
  }
  // Every mark ever typed is still there.
  const lost = await db.select({ id: T.studentComponentResults.id }).from(T.studentComponentResults).where(and(eq(T.studentComponentResults.schoolId, S.base.schoolId), isNull(T.studentComponentResults.marksObtained), isNull(T.studentComponentResults.gradeObtained), eq(T.studentComponentResults.isAbsent, false), eq(T.studentComponentResults.isMedical, false), eq(T.studentComponentResults.isExempted, false)));
  if (lost.length) bug("a mark disappeared", at);
  count.schools++;
}

const BUDGET = Number(process.env.RESULTS_FUZZ_MS ?? 25_000);
it("random schools: both sums agree and cards hold", async () => {
  const start = Date.now();
  let next = Number(process.env.RESULTS_FUZZ_SEED ?? 1);
  const lane = async () => {
    while (Date.now() - start < BUDGET) {
      const seed = next++;
      const from = Date.now();
      try { await run(seed); if (process.env.RESULTS_FUZZ_TIMES) console.log(`seed ${seed}: ${Date.now() - from} ms`); } catch (e) { bug("crash", `seed ${seed} ${(e as Error).message.slice(0, 200)} ${((e as Error).cause as Error | undefined)?.message ?? ""} ${String((e as Error).stack).split("\n").find((l) => l.includes("results-school-fuzz")) ?? ""}`); }
    }
  };
  await Promise.all([lane(), lane(), lane()]);
  console.log(`results: ${count.schools} schools, ${count.results} child results, ${count.publishes} publishes, ${count.printed} marksheets read back; refused ${JSON.stringify([...refusals])}; covered ${JSON.stringify([...covered])}`);
  const every = allPairs();
  const missed = every.filter((p) => !met.has(p));
  console.log(`pairs of settings: ${every.length - missed.length} of ${every.length} met, ${LIST.length} schools in the list`);
  if (process.env.RESULTS_FUZZ_OUT) writeFileSync(process.env.RESULTS_FUZZ_OUT, JSON.stringify({ count, met: [...met], refusals: [...refusals] }));
  expect([...found].map(([k, v]) => `${v.length} x ${k} | ${v.slice(0, 3).join(" | ")}`)).toEqual([]);
}, BUDGET + 60_000);
