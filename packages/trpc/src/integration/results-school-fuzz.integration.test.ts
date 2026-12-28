import { db } from "@repo/db";
import * as T from "@repo/db/schema";
import { classSubjectSetupService, enrollmentService, resultNotesService, resultSetupService, resultsPublishService, secondLook } from "@repo/services";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { expect, it } from "vitest";
import { school, type Comp } from "./results-world";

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
 * - correcting one child's mark changes no other child's card.
 *
 * RESULTS_FUZZ_SEED and RESULTS_FUZZ_MS run other schools, for longer.
 */
const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const found = new Map<string, string[]>();
const bug = (kind: string, detail: string) => found.set(kind, [...(found.get(kind) ?? []), detail]);
const count = { schools: 0, results: 0, publishes: 0 };
const refusals = new Map<string, number>();
const covered = new Map<string, number>();
const saw = (what: string) => covered.set(what, (covered.get(what) ?? 0) + 1);

async function run(seed: number) {
  const r = rng(seed * 7919);
  const int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const pick = <X,>(xs: readonly X[]) => xs[Math.floor(r() * xs.length)]!;
  const chance = (p: number) => r() < p;
  const S = await school();
  const c = await S.klass(["A", "B"]);
  if (chance(0.8)) await S.klass(["A"]);
  const at = `seed ${seed}`;

  // ----- subjects
  type Sub = { id: string; mapping: string; elective: boolean; graded: boolean; once: boolean; combined?: boolean };
  const subs: Sub[] = [];
  for (let i = 0; i < int(3, 5); i++) { const elective = i > 1 && chance(0.3); subs.push({ ...(await S.subject(c.id, `S${i}`, { elective })), elective, graded: false, once: false }); }
  if (chance(0.4)) subs.push({ ...(await S.subject(c.id, "Drawing", { graded: true })), elective: false, graded: true, once: false });
  if (chance(0.35)) { const graded = chance(0.6); subs.push({ ...(await S.subject(c.id, "Conduct", { graded, oncePerTerm: true })), elective: false, graded, once: true }); saw("once a term"); }
  if (chance(0.4)) {
    const members = subs.filter((s) => !s.graded && !s.once).slice(0, 2);
    const x = await S.subject(c.id, "Combined");
    await classSubjectSetupService.saveCombined(S.scope, S.userId, { mappingId: x.mapping, combine: { method: pick(["average", "add_up"] as const), memberMappingIds: members.map((m) => m.mapping) } });
    subs.push({ ...x, elective: false, graded: false, once: false, combined: true });
    saw("combined");
  }
  const own = subs.filter((s) => !s.combined && !s.graded && !s.once);
  if (chance(0.4)) { await classSubjectSetupService.saveParts(S.scope, S.userId, { mappingId: own[0]!.mapping, parts: ["Theory", "Internal"].map((name) => ({ name, defaultMaxMarks: null, defaultPassPercent: "33", mustPassOnOwn: chance(0.7), gradingScaleId: null })) } as never); saw("must-pass part"); }

  // ----- children
  const kids: { id: string; enrollment: string; sectionId: string | null; joined: string; gone?: boolean }[] = [];
  for (let i = 0; i < int(4, 9); i++) kids.push(await S.kid(c.id, pick(c.sections), chance(0.15) ? pick(["2026-06-20", "2026-10-20"]) : "2026-04-01"));
  const changes = kids.flatMap((k) => subs.filter((s) => !s.combined && (s.elective ? chance(0.6) : chance(0.03))).map((s) => ({ studentId: k.id, mappingId: s.mapping, takes: s.elective })));
  if (changes.length) await classSubjectSetupService.setStudentSubjects(S.scope, S.userId, { academicYearId: S.year.id, classId: c.id, changes });
  const taken = new Map(kids.map((k) => [k.id, new Set(subs.filter((s) => (changes.some((x) => x.studentId === k.id && x.mappingId === s.mapping) ? s.elective : !s.elective)).map((s) => s.id))]));
  if (chance(0.3)) { await db.update(T.sections).set({ stream: "Science" }).where(eq(T.sections.id, c.sections[0]!)); await db.update(T.studentEnrollments).set({ stream: "Arts" }).where(eq(T.studentEnrollments.id, kids[0]!.enrollment)); saw("streams"); }

  // ----- exams, papers, marks
  const shapes: Comp[][] = [
    [{ name: "Written", max: 100, pass: 33 }], [{ name: "Written", max: 40, pass: 13 }], [{ name: "Written", max: 150, pass: 50 }], [{ name: "Written", max: 30, pass: 10 }],
    [{ name: "Theory", max: 80, pass: 26 }, { name: "Internal", max: 20, pass: 7 }],
    [{ name: "Theory", max: 70, pass: 23, must: true }, { name: "Internal", max: 30, pass: 10, must: true }],
  ];
  type Paper = Awaited<ReturnType<typeof S.paper>>;
  type Exam = { id: string; term: number; date: string; papers: Paper[]; second?: boolean };
  const exams: Exam[] = [];
  const cell = (s: Sub, max: number, pass: number) => {
    if (s.graded) return chance(0.06) ? { isAbsent: true } : { grade: pick(["A", "B"]) };
    const z = r();
    if (z < 0.05) return { isAbsent: true };
    if (z < 0.09) return { isExempted: true, exemptionType: "other" };
    if (z < 0.11) return { isMedical: true };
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
  const dates = [["2026-05-10", "2026-07-10", "2026-09-10"], ["2026-11-10", "2026-12-10"]];
  for (const term of [0, 1]) {
    const days = dates[term]!.slice(0, int(1, dates[term]!.length));
    for (const [n, date] of days.entries()) {
      const row = await S.exam(term, { carriesTermGrades: n === days.length - 1, ...(chance(0.05) ? { examType: "mock" } : {}) });
      const e: Exam = { id: row.id, term, date, papers: [] };
      for (const s of subs.filter((x) => !x.combined && (!x.once || n === days.length - 1))) {
        if (!s.once && chance(0.06)) continue;
        const comps = s.graded ? [{ name: "Written", max: 100, pass: 33 }] : pick(shapes);
        const ownPass = !s.graded && chance(0.15) ? { passMarks: String(int(20, 60)) } : {};
        if (ownPass.passMarks) saw("own pass mark");
        if (!s.once && chance(0.15)) { for (const sectionId of c.sections) e.papers.push(await S.paper(e.id, c.id, s.id, date, chance(0.7) ? comps : pick(s.graded ? [comps] : shapes), { sectionId, ...ownPass })); saw("a paper per section"); }
        else e.papers.push(await S.paper(e.id, c.id, s.id, date, comps, { isTermGrade: s.once, ...ownPass }));
      }
      for (const p of e.papers) await type(e, p);
      if (e.papers.length) exams.push(e);
    }
  }

  // ----- second chances
  if (chance(0.45)) {
    const first = pick(exams);
    const examType = pick(["supplementary", "supplementary", "improvement"] as const);
    const row = await S.exam(first.term, { examType, linkedExamId: first.id, supplementaryCappedAtPass: chance(0.5), countsTowardTermResult: false });
    const e: Exam = { id: row.id, term: first.term, date: "2027-01-10", papers: [], second: true };
    for (const p of first.papers) {
      const s = subs.find((x) => x.id === p.subjectId)!;
      if (s.graded || s.once || p.sectionId || chance(0.4)) continue;
      const again = await S.paper(e.id, c.id, s.id, e.date, chance(0.5) ? p.comps : pick(shapes));
      e.papers.push(again);
      await type(e, again, kids.filter(() => chance(0.5)));
      saw(examType);
    }
    if (e.papers.length) exams.push(e);
  }

  // ----- pass rule, class defaults, setups
  const grace = chance(0.4) ? { perSubject: String(int(1, 6)), total: String(int(6, 12)) } : null;
  if (grace) saw("grace");
  const rule = await resultSetupService.savePassRule(S.scope, S.userId, { name: "R", subjectPassPercent: pick([null, "33", "40"]), minSubjects: pick([null, 1, 2, 3]), mustPassSubjectIds: chance(0.3) ? [pick(subs).id] : [], failingGrades: chance(0.4) ? ["B"] : [], overallPercentMin: pick([null, "35", "50", "60"]), grace, absentFailsPaper: chance(0.8), exemptLeavesFullMarks: chance(0.8) } as never);
  // Schools set up before named rules still have the older settings.
  if (chance(0.3)) {
    const old = chance(0.5);
    await db.insert(T.passCriteria).values({ ...S.base, academicYearId: S.year.id, classId: chance(0.5) ? c.id : null, minSubjectsToPass: pick([null, 2, 3]), graceMarksAllowed: old, maxGracePerSubject: old ? "4.00" : null, maxGraceTotal: old ? "7.00" : null, compartmentAllowed: chance(0.6), maxSubjectsForCompartment: int(1, 2), absentMandatoryFails: chance(0.7), exemptRenormalizes: chance(0.6) });
    saw("older settings");
  }
  if (chance(0.7)) await resultSetupService.saveClassDefaults(S.scope, S.userId, { academicYearId: S.year.id, forClassId: null, passRuleId: rule.id, gradingScaleId: null } as never);
  const sources = { term: (t: number) => exams.filter((e) => e.term === t && !e.second).map((e) => ({ examId: e.id })), final: () => [0, 1].filter((t) => exams.some((e) => e.term === t)).map((t) => ({ termId: S.terms[t]!.id })) };
  const save = async (kind: "term" | "final" | "exam", id: string | null, src: object[]) => {
    if (src.length === 0 || (kind === "exam" ? chance(0.7) : chance(0.12))) return;
    const choice = src.length === 1 ? pick(["one_only", "custom"]) : pick(["weighted", "average", "add_up", "best_n", "custom"]);
    const mustPass = kind !== "exam" && chance(0.2);
    const l = (from: object[], weight: string | null, best: number | null = null, partNames: string[] | null = null) => ({ sources: from, best, partNames, weight, mustPass });
    const weights = src.length === 1 ? ["100"] : src.length === 2 ? pick([["30", "70"], ["33.33", "66.67"], ["50", "50"]]) : ["20", "30", "50"];
    const lines =
      choice === "custom" ? (kind === "exam" || chance(0.4) ? [l(src, "100")] : [l(src, "20", src.length > 1 ? src.length - 1 : null, ["Internal"]), l([src.at(-1)!], "80", null, ["Theory", "Written"])])
      : choice === "best_n" ? [l(src, null, src.length - 1)]
      : src.map((s, i) => l([s], choice === "weighted" ? weights[i]! : null));
    try {
      await resultSetupService.saveSetup(S.scope, S.userId, {
        academicYearId: S.year.id, forClassId: chance(0.3) ? c.id : null, kind, termId: kind === "term" ? id : null, examId: kind === "exam" ? id : null, choice, lines,
        display: pick(["full_marks", "percent"]), rankBy: pick(["percent", "total"]), rankTies: pick(["competition", "dense"]), showRank: true, passRuleId: null, noPassFail: chance(0.08), confirm: true,
        final: kind === "final" ? { whenFailed: pick(["not_promoted", "compartment", "re_exam", "promote_anyway"]), compartmentMaxSubjects: pick([null, 1, 2]), minAttendancePercent: null } : null,
      } as never);
      saw(`setup ${choice}`);
    } catch (e) { refusals.set(`setup: ${(e as Error).message.slice(0, 80)}`, (refusals.get(`setup: ${(e as Error).message.slice(0, 80)}`) ?? 0) + 1); }
  };
  await save("term", S.terms[0]!.id, sources.term(0));
  await save("term", S.terms[1]!.id, sources.term(1));
  await save("final", null, sources.final());
  await save("exam", exams[0]!.id, [{ examId: exams[0]!.id }]);

  const targets = [...exams.map((e) => ({ kind: "exam" as const, examId: e.id })), ...[0, 1].filter((t) => exams.some((e) => e.term === t)).map((t) => ({ kind: "term" as const, termId: S.terms[t]!.id })), { kind: "final" as const }];
  type Target = (typeof targets)[number];
  const open = async (target: Target, when: string) => {
    const v = await S.view(c.id, target);
    count.results += v.students.length;
    for (const d of await secondLook(db, { schoolId: S.base.schoolId, academicYearId: S.year.id, classId: c.id, target }, v)) bug(`the two sums differ: ${d.what.replace(/[0-9a-f-]{36}/, "a subject")}`, `${at} ${target.kind} ${when} ${v.result.id} shown ${d.published} second ${d.second}`);
    return v;
  };
  const publish = async (target: Target, when: string) => {
    const v = await open(target, when);
    try { await S.publish(c.id, target, v.digest, { confirmDefault: true, reason: "again" }); } catch (e) { const m = (e as Error).message.replace(/\d+/g, "#").slice(0, 90); refusals.set(m, (refusals.get(m) ?? 0) + 1); if (/two didn't match|changed while publishing|every term this result uses/.test(m)) bug("publishing refused for no reason", `${at} ${target.kind} ${when} ${m}`); return; }
    count.publishes++;
    const w = await S.view(c.id, target);
    if (w.publication.cardsDiffer) bug("a card differs right after publishing", `${at} ${target.kind}`);
    const cards = await resultsPublishService.currentCards(S.scope, { academicYearId: S.year.id, classId: c.id, target });
    for (const x of w.students.filter((q) => q.subjects.length)) if ((cards.cards.find((q) => q.studentId === x.studentId)?.snapshot as { card: { percent: string | null } } | undefined)?.card.percent !== x.percent) bug("the frozen card has another number", `${at} ${target.kind}`);
  };
  for (const t of targets) await publish(t, "first");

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
      await resultsPublishService.correctMark(S.scope, S.userId, { componentResultId: row.id, marks: absent ? null : int(0, max).toFixed(2), grade: null, isAbsent: absent, isMedical: false, isExempted: false, exemptionType: null, reason: "fix", revisionType: "marks_correction" });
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
      const to = c.sections.find((x) => x !== k.sectionId)!;
      await enrollmentService.moveEnrollment(S.scope, k.enrollment, { classId: c.id, sectionId: to }, S.userId);
      k.sectionId = to;
      saw("section change");
    } else if (z < 0.85 && here.length > 2) {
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
      try { await run(seed); } catch (e) { bug("crash", `seed ${seed} ${(e as Error).message.slice(0, 200)} ${((e as Error).cause as Error | undefined)?.message ?? ""} ${String((e as Error).stack).split("\n").find((l) => l.includes("results-school-fuzz")) ?? ""}`); }
    }
  };
  await Promise.all([lane(), lane(), lane()]);
  console.log(`results: ${count.schools} schools, ${count.results} child results, ${count.publishes} publishes; refused ${JSON.stringify([...refusals])}; covered ${JSON.stringify([...covered])}`);
  expect([...found].map(([k, v]) => `${v.length} x ${k} | ${v.slice(0, 3).join(" | ")}`)).toEqual([]);
}, BUDGET + 60_000);
