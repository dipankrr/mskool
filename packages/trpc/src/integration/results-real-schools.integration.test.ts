import { db } from "@repo/db";
import * as T from "@repo/db/schema";
import { classSubjectSetupService, resultSetupService, secondLook } from "@repo/services";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { school, type Band, type Comp } from "./results-world";

/**
 * SCHOOLS AS THEY REALLY RUN. The random schools (results-school-fuzz) prove
 * the app's two sums agree. They can't prove both follow what a school does on
 * paper. Here each school's scheme is written as its office would work it out in
 * a register: a few lines of plain arithmetic for that school only. A class of
 * thirty is typed in, and every child's percentage, pass, outcome and rank must
 * be the register's. Nothing here may come from the app's own calculation.
 */
const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
type World = Awaited<ReturnType<typeof school>>;
type Paper = Awaited<ReturnType<World["paper"]>>;
type Cell = { marks?: string; grade?: string; isAbsent?: boolean };
type Child = { id: string; no: number; sectionId: string; joined: string; ability: number };
const scale = (rows: [string, number][]): Band[] => rows.map(([gradeLabel, min], i) => ({ gradeLabel, minMarks: String(min), maxMarks: i === 0 ? "100" : String(rows[i - 1]![1]) }));
const CBSE = scale([["A1", 91], ["A2", 81], ["B1", 71], ["B2", 61], ["C1", 51], ["C2", 41], ["D", 33], ["E", 0]]);
const WB = scale([["AA", 90], ["A+", 80], ["A", 60], ["B+", 45], ["B", 35], ["C", 25], ["D", 0]]);
const FIVE = scale([["A", 80], ["B", 60], ["C", 45], ["D", 33], ["E", 0]]);
const gradeIn = (bands: Band[], p: number) => bands.find((b) => p >= Number(b.minMarks))!.gradeLabel;

async function open(o: { terms?: 1 | 2 | 3 | 4; bands: Band[]; sections?: string[]; seed: number; children?: number }) {
  const S = await school(o);
  const c = await S.klass(o.sections ?? ["A", "B"]);
  await S.klass(["A"]); // a higher class, so passing is being promoted
  const r = rng(o.seed);
  const kids: Child[] = [];
  for (let no = 0; no < (o.children ?? 30); no++) {
    const joined = no === 7 ? "2026-08-20" : "2026-04-01";
    const sectionId = c.sections[no % c.sections.length]!;
    kids.push({ ...(await S.kid(c.id, sectionId, joined)), no, sectionId, joined, ability: 0.12 + r() * 0.85 });
  }
  const got = new Map<string, number>();
  /** Types a paper for everyone who was there. Child 3 is absent now and then; marks go in quarter and half marks. */
  const fill = async (p: Paper, who = kids) => {
    for (const sec of c.sections) {
      const cells = who.filter((k) => k.sectionId === sec && k.joined <= p.date).flatMap((k) => {
        const away = k.no === 3 && r() < 0.3;
        return p.comps.map((q) => {
          const m = away ? 0 : Math.min(q.max, Math.round(q.max * Math.min(1, Math.max(0, k.ability + (r() - 0.5) * 0.3)) * 2) / 2);
          got.set(`${k.id}/${p.id}/${q.name}`, m);
          return { studentId: k.id, componentId: q.id, ...(away ? { isAbsent: true } : { marks: m.toFixed(2) }) };
        });
      });
      if (cells.length) expect((await S.enter(p, sec, cells)).failed).toEqual([]);
    }
  };
  /** What the register holds: undefined when the child wasn't there yet. */
  const mark = (k: Child, p: Paper, part?: string): number | undefined => {
    const xs = p.comps.filter((q) => !part || q.name === part).map((q) => got.get(`${k.id}/${p.id}/${q.name}`));
    return xs.length === 0 || xs.some((x) => x === undefined) ? undefined : xs.reduce((a, b) => a! + b!, 0);
  };
  const out = (p: Paper, part?: string) => p.comps.filter((q) => !part || q.name === part).reduce((a, q) => a + q.max, 0);
  const pct = (k: Child, p: Paper, part?: string) => { const m = mark(k, p, part); return m === undefined ? undefined : (100 * m) / out(p, part); };
  const rule = (x: object) => resultSetupService.savePassRule(S.scope, S.userId, { name: "Rule", subjectPassPercent: "33", minSubjects: null, mustPassSubjectIds: [], failingGrades: [], overallPercentMin: null, grace: null, absentFailsPaper: true, exemptLeavesFullMarks: true, ...x } as never);
  const defaults = (passRuleId: string) => resultSetupService.saveClassDefaults(S.scope, S.userId, { academicYearId: S.year.id, forClassId: null, passRuleId, gradingScaleId: null });
  type L = { exams?: string[]; terms?: number[]; weight?: number; best?: number; parts?: string[]; only?: string[]; must?: boolean };
  const setup = (kind: "term" | "final", term: number | null, choice: string, lines: L[], x: { whenFailed?: string; most?: number; attendance?: string } & Record<string, unknown> = {}) => {
    const { whenFailed = "not_promoted", most = null, attendance = null, ...rest } = x;
    return resultSetupService.saveSetup(S.scope, S.userId, {
      academicYearId: S.year.id, forClassId: null, kind, termId: term === null ? null : S.terms[term]!.id, examId: null, choice,
      lines: lines.map((l) => ({ sources: [...(l.exams ?? []).map((examId) => ({ examId })), ...(l.terms ?? []).map((t) => ({ termId: S.terms[t]!.id }))], best: l.best ?? null, partNames: l.parts ?? null, subjectIds: l.only ?? null, weight: l.weight === undefined ? null : String(l.weight), mustPass: !!l.must })),
      display: "full_marks", rankBy: "percent", rankTies: "competition", showRank: true, passRuleId: null, noPassFail: false, confirm: true,
      final: kind === "final" ? { whenFailed, compartmentMaxSubjects: most, minAttendancePercent: attendance } : null, ...rest,
    } as never);
  };
  /** Publishes everything in order, the way an office does, and gives back the last result. */
  const year = async (exams: { id: string }[], terms = S.terms.map((_, i) => i)) => {
    for (const e of exams) await finish({ kind: "exam", examId: e.id });
    for (const t of terms) await finish({ kind: "term", termId: S.terms[t]!.id });
    return finish({ kind: "final" });
  };
  const finish = async (target: { kind: "exam"; examId: string } | { kind: "term"; termId: string } | { kind: "final" }) => {
    const v = await S.view(c.id, target);
    expect(await secondLook(db, { schoolId: S.base.schoolId, academicYearId: S.year.id, classId: c.id, target }, v)).toEqual([]);
    await S.publish(c.id, target, v.digest, { confirmDefault: true });
    return S.view(c.id, target);
  };
  return { S, c, kids, fill, mark, out, pct, rule, defaults, setup, year, finish, r };
}
type View = Awaited<ReturnType<World["view"]>>;
type Said = { subjects: Record<string, number | undefined>; percent: number; passed: boolean; outcome?: string };

/** Every child against the register. Pass goes by the number printed on the card, so the register's lines use `at`. */
function same(v: View, kids: Child[], register: (k: Child) => Said, o: { bands?: Band[]; names?: Record<string, string> } = {}) {
  const wrong: string[] = [];
  const tally: Record<string, number> = {};
  const near = (a: string | null | undefined, b: number, slack = 0.0051) => a != null && Math.abs(Number(a) - b) <= slack;
  for (const k of kids) {
    const s = v.students.find((x) => x.studentId === k.id)!;
    const want = register(k);
    for (const [id, p] of Object.entries(want.subjects)) {
      const x = s.subjects.find((y) => y.subjectId === id);
      if (p === undefined ? x?.percent != null : !near(x?.percent, p)) wrong.push(`child ${k.no} subject ${o.names?.[id] ?? id}: app ${x?.percent}, register ${p}`);
      if (p !== undefined && o.bands && x?.percent && Math.abs(Number(x.percent) - p) < 0.001 && x.grade !== gradeIn(o.bands, p)) wrong.push(`child ${k.no} grade: app ${x.grade}, register ${gradeIn(o.bands, p)}`);
    }
    if (!near(s.percent, want.percent)) wrong.push(`child ${k.no} percent: app ${s.percent}, register ${want.percent}`);
    if (s.passed !== want.passed) wrong.push(`child ${k.no} pass: app ${s.passed}, register ${want.passed} ${JSON.stringify(want)}`);
    if (want.outcome && s.outcome !== want.outcome) wrong.push(`child ${k.no} outcome: app ${s.outcome}, register ${want.outcome}`);
    tally[want.outcome ?? String(want.passed)] = (tally[want.outcome ?? String(want.passed)] ?? 0) + 1;
    const better = kids.filter((q) => register(q).percent > want.percent + 0.0101).length;
    const tied = kids.filter((q) => Math.abs(register(q).percent - want.percent) <= 0.0101).length;
    if (s.ranks.class === null || s.ranks.class <= better || s.ranks.class > better + tied) wrong.push(`child ${k.no} rank: app ${s.ranks.class}, register ${better + 1}`);
  }
  expect(wrong).toEqual([]);
  // A class where everybody passes proves little.
  expect(Object.keys(tally).length).toBeGreaterThan(1);
}
/** Weighted, over what the child has: a late joiner's missing part drops out and the rest is scaled back to 100. */
const weigh = (xs: [number | undefined, number][]) => { const has = xs.filter((x): x is [number, number] => x[0] !== undefined); return has.length ? has.reduce((a, [p, w]) => a + p * w, 0) / has.reduce((a, [, w]) => a + w, 0) : undefined; };
/** On or above the line, by the two decimals a card prints. */
const at = (p: number, line: number) => Math.round(p * 100 + 1e-7) >= line * 100;
const mean = (xs: (number | undefined)[]) => weigh(xs.map((x) => [x, 1]));
/** The card's own total: each subject's marks as printed (out of `full`, two decimals), added up. */
const overall = (xs: (number | undefined)[], full: number) => { const has = known(xs); return (100 * has.reduce((a, p) => a + Math.round(p * full + 1e-7) / 100, 0)) / (has.length * full); };
const known = (xs: (number | undefined)[]) => xs.filter((x): x is number => x !== undefined);
const written = (max: number, pass = Math.ceil(max * 0.33)): Comp[] => [{ name: "Written", max, pass }];
const count = (xs: number[], ok: (x: number) => boolean) => xs.filter(ok).length;

describe("schools as they really run", { timeout: 120_000 }, () => {
  it("CBSE Class 4: periodic test 20 + term exam 80, two terms averaged, nobody held back", async () => {
    const w = await open({ bands: CBSE, seed: 1 });
    const subs = await Promise.all(["English", "Hindi", "Maths", "EVS"].map((n) => w.S.subject(w.c.id, n)));
    await w.defaults((await w.rule({})).id);
    const exams = [], papers: Record<string, Paper[]> = {};
    for (const [t, pt, te] of [[0, "2026-06-10", "2026-09-10"], [1, "2026-12-10", "2027-03-05"]] as const) {
      const a = await w.S.exam(t), b = await w.S.exam(t);
      exams.push(a, b);
      for (const s of subs) for (const [e, d, m] of [[a, pt, 40], [b, te, 80]] as const) { const p = await w.S.paper(e.id, w.c.id, s.id, d, written(m)); await w.fill(p); (papers[s.id] ??= []).push(p); }
      await w.setup("term", t, "weighted", [{ exams: [a.id], weight: 20 }, { exams: [b.id], weight: 80 }]);
    }
    await w.setup("final", null, "average", [{ terms: [0] }, { terms: [1] }], { whenFailed: "promote_anyway" });
    same(await w.year(exams), w.kids, (k) => {
      const subjects = Object.fromEntries(subs.map((s) => { const [p1, t1, p2, t2] = papers[s.id]!; return [s.id, mean([weigh([[w.pct(k, p1!), 20], [w.pct(k, t1!), 80]]), weigh([[w.pct(k, p2!), 20], [w.pct(k, t2!), 80]])])]; }));
      const passed = known(Object.values(subjects)).every((p) => at(p, 33));
      return { subjects, percent: overall(Object.values(subjects), 80), passed, outcome: passed ? "promoted" : "promoted_needs_support" };
    }, { bands: CBSE });
  });

  it("CBSE Class 9: best two of three periodic tests 5, internal 15, annual 80; two failed is compartment", async () => {
    const w = await open({ terms: 1, bands: CBSE, seed: 2 });
    const subs = await Promise.all(["English", "Hindi", "Maths", "Science", "Social"].map((n) => w.S.subject(w.c.id, n)));
    await w.defaults((await w.rule({ overallPercentMin: "33" })).id);
    const exams = [], papers: Record<string, Paper[]> = {};
    for (const [d, m] of [["2026-05-20", 40], ["2026-08-25", 40], ["2026-12-10", 40], ["2027-02-10", 15], ["2027-03-05", 80]] as const) {
      const e = await w.S.exam(0);
      exams.push(e);
      for (const s of subs) { const p = await w.S.paper(e.id, w.c.id, s.id, d, m === 15 ? [{ name: "Portfolio", max: 5, pass: 1 }, { name: "Enrichment", max: 5, pass: 2 }, { name: "Multiple", max: 5, pass: 2 }] : written(m)); await w.fill(p); (papers[s.id] ??= []).push(p); }
    }
    const [a, b, c, i, y] = exams.map((e) => e.id) as [string, string, string, string, string];
    await w.setup("final", null, "custom", [{ exams: [a, b, c], best: 2, weight: 5 }, { exams: [i], weight: 15 }, { exams: [y], weight: 80 }], { whenFailed: "compartment", most: 2 });
    same(await w.year(exams), w.kids, (k) => {
      const subjects = Object.fromEntries(subs.map((s) => { const ps = papers[s.id]!; const best = known(ps.slice(0, 3).map((p) => w.pct(k, p))).sort((x, z) => z - x).slice(0, 2); return [s.id, weigh([[mean(best), 5], [w.pct(k, ps[3]!), 15], [w.pct(k, ps[4]!), 80]])]; }));
      const all = known(Object.values(subjects)), failed = count(all, (p) => !at(p, 33)), percent = overall(all, 80);
      const passed = failed === 0 && at(percent, 33);
      return { subjects, percent, passed, outcome: passed ? "promoted" : failed <= 2 && at(percent, 33) ? "compartment" : "not_promoted" };
    }, { bands: CBSE });
  });

  it("KVS Class 7: a term is a periodic test 10 and a six-part exam 90, each part with its own marks", async () => {
    const w = await open({ bands: CBSE, seed: 3, sections: ["A"] });
    const subs = await Promise.all(["English", "Hindi", "Maths"].map((n) => w.S.subject(w.c.id, n)));
    await w.defaults((await w.rule({})).id);
    const parts: Comp[] = [["Notebook", 5], ["Enrichment", 5], ["Division", 10], ["Project", 10], ["Written", 60]].map(([name, max]) => ({ name: name as string, max: max as number, pass: Math.round((max as number) * 33) / 100 }));
    const exams = [], papers: Record<string, Paper[]> = {};
    for (const [t, d1, d2] of [[0, "2026-07-10", "2026-09-10"], [1, "2026-12-10", "2027-03-05"]] as const) {
      const a = await w.S.exam(t), b = await w.S.exam(t);
      exams.push(a, b);
      for (const s of subs) for (const [e, d, comps] of [[a, d1, written(40)], [b, d2, parts]] as const) { const p = await w.S.paper(e.id, w.c.id, s.id, d, comps); await w.fill(p); (papers[s.id] ??= []).push(p); }
      await w.setup("term", t, "weighted", [{ exams: [a.id], weight: 10 }, { exams: [b.id], weight: 90 }]);
    }
    await w.setup("final", null, "average", [{ terms: [0] }, { terms: [1] }]);
    same(await w.year(exams), w.kids, (k) => {
      const subjects = Object.fromEntries(subs.map((s) => { const [p1, t1, p2, t2] = papers[s.id]!; return [s.id, mean([weigh([[w.pct(k, p1!), 10], [w.pct(k, t1!), 90]]), weigh([[w.pct(k, p2!), 10], [w.pct(k, t2!), 90]])])]; }));
      const passed = known(Object.values(subjects)).every((p) => at(p, 33));
      return { subjects, percent: overall(Object.values(subjects), 90), passed, outcome: passed ? "promoted" : "not_promoted" };
    });
  });

  it("ICSE Class 9: Science from three papers, English must pass, five of six, SUPW not E, attendance 75%", async () => {
    const w = await open({ bands: FIVE, seed: 4 });
    const [eng, hin, his, mat, com] = await Promise.all(["English", "Hindi", "History", "Maths", "Computer"].map((n) => w.S.subject(w.c.id, n)));
    const [phy, che, bio] = await Promise.all(["Physics", "Chemistry", "Biology"].map((n) => w.S.subject(w.c.id, n)));
    const sci = await w.S.subject(w.c.id, "Science");
    const supw = await w.S.subject(w.c.id, "SUPW", { graded: true });
    await classSubjectSetupService.saveCombined(w.S.scope, w.S.userId, { mappingId: sci.mapping, combine: { method: "average", memberMappingIds: [phy!.mapping, che!.mapping, bio!.mapping] } });
    await w.defaults((await w.rule({ minSubjects: 5, mustPassSubjectIds: [eng!.id, supw.id], failingGrades: ["E"] })).id);
    const plain = [eng!, hin!, his!, mat!, com!], members = [phy!, che!, bio!];
    const exams = [], papers: Record<string, Paper[]> = {}, letter = new Map<string, string>();
    for (const [t, d, pr] of [[0, "2026-09-10", 100], [1, "2027-03-05", 100]] as const) {
      const e = await w.S.exam(t);
      exams.push(e);
      for (const s of [...plain, ...members]) { const p = await w.S.paper(e.id, w.c.id, s.id, d, written(pr)); await w.fill(p); (papers[s.id] ??= []).push(p); }
      const g = await w.S.paper(e.id, w.c.id, supw.id, d, written(100));
      for (const sec of w.c.sections) await w.S.enter(g, sec, w.kids.filter((k) => k.sectionId === sec && k.joined <= d).map((k) => { const x = k.no % 9 === 2 ? "E" : "B"; letter.set(k.id, x); return { studentId: k.id, componentId: g.comps[0]!.id, grade: x }; }));
    }
    await w.setup("final", null, "weighted", [{ terms: [0], weight: 40 }, { terms: [1], weight: 60 }], { attendance: "75" });
    // Twenty school days. Child 5 came on 14 of them, child 6 on exactly 15.
    const days = Array.from({ length: 20 }, (_, i) => `2026-06-${String(i + 1).padStart(2, "0")}`), came = (k: Child) => (k.no === 5 ? 14 : k.no === 6 ? 15 : 19);
    await db.insert(T.academicCalendar).values(days.map((date) => ({ ...w.S.base, academicYearId: w.S.year.id, date, dayType: "working" as const })));
    await db.insert(T.dailyAttendanceStatus).values(w.kids.filter((k) => k.no !== 7).flatMap((k) => days.map((date, i) => ({ ...w.S.base, studentId: k.id, academicYearId: w.S.year.id, classId: w.c.id, sectionId: k.sectionId, date, status: i < came(k) ? ("present" as const) : ("absent" as const), derivationMode: "direct" as const }))));
    same(await w.year(exams), w.kids, (k) => {
      const over = (at: (i: number) => number | undefined) => weigh([[at(0), 40], [at(1), 60]]);
      const subjects: Said["subjects"] = Object.fromEntries(plain.map((s) => [s.id, over((i) => w.pct(k, papers[s.id]![i]!))]));
      subjects[sci.id] = over((i) => mean(members.map((s) => w.pct(k, papers[s.id]![i]!))));
      const all = known(Object.values(subjects));
      const passed = count(all, (p) => at(p, 33)) >= 5 && at(subjects[eng!.id]!, 33) && letter.get(k.id) !== "E";
      return { subjects, percent: overall(all, 100), passed, outcome: k.no === 5 ? "not_promoted_attendance" : passed ? "promoted" : "not_promoted" };
    });
  });

  it("ISC Class 11: theory and practical joined separately, English its own way, streams, optional subjects, 35%", async () => {
    const w = await open({ bands: FIVE, seed: 5 });
    const eng = await w.S.subject(w.c.id, "English");
    const science = await Promise.all(["Physics", "Chemistry"].map((n) => w.S.subject(w.c.id, n, { elective: true })));
    const commerce = await Promise.all(["Accounts", "Economics"].map((n) => w.S.subject(w.c.id, n, { elective: true })));
    const mat = await w.S.subject(w.c.id, "Maths", { elective: true });
    await db.update(T.sections).set({ stream: "Science" }).where(eq(T.sections.id, w.c.sections[0]!));
    await db.update(T.sections).set({ stream: "Commerce" }).where(eq(T.sections.id, w.c.sections[1]!));
    const inScience = (k: Child) => k.sectionId === w.c.sections[0];
    const takes = (k: Child) => [eng, ...(inScience(k) ? science : commerce), ...(k.no % 3 ? [mat] : [])];
    await classSubjectSetupService.setStudentSubjects(w.S.scope, w.S.userId, { academicYearId: w.S.year.id, classId: w.c.id, changes: w.kids.flatMap((k) => takes(k).filter((s) => s !== eng).map((s) => ({ studentId: k.id, mappingId: s.mapping, takes: true }))) });
    const bar = (max: number) => (max * 33) / 100;
    for (const s of science) await classSubjectSetupService.saveParts(w.S.scope, w.S.userId, { mappingId: s.mapping, parts: ["Theory", "Practical"].map((name) => ({ name, defaultMaxMarks: null, defaultPassPercent: "33", mustPassOnOwn: true, gradingScaleId: null })) });
    await w.defaults((await w.rule({ subjectPassPercent: "35", mustPassSubjectIds: [eng.id] })).id);
    const exams = [], papers: Record<string, Paper[]> = {};
    const others = [eng, ...commerce, mat];
    for (const [t, d, kind] of [[0, "2026-07-10", "pt"], [0, "2026-09-10", "half"], [1, "2027-03-05", "annual"]] as const) {
      const e = await w.S.exam(t);
      exams.push(e);
      for (const s of [...others, ...science]) {
        const [th, pr] = science.includes(s) ? [70, 30] : [80, 20];
        const comps: Comp[] = kind === "pt" ? [{ name: "Theory", max: 40, pass: bar(40) }] : kind === "half" ? [{ name: "Theory", max: th, pass: bar(th) }] : [{ name: "Theory", max: th, pass: bar(th) }, { name: "Practical", max: pr, pass: bar(pr) }];
        const p = await w.S.paper(e.id, w.c.id, s.id, d, comps);
        await w.fill(p, w.kids.filter((k) => takes(k).includes(s)));
        (papers[s.id] ??= []).push(p);
      }
    }
    const [pt, half, annual] = exams.map((e) => e.id) as [string, string, string];
    const only = science.map((s) => s.id);
    await w.setup("final", null, "custom", [
      { exams: [pt], parts: ["Theory"], weight: 14, only }, { exams: [half], parts: ["Theory"], weight: 21, only }, { exams: [annual], parts: ["Theory"], weight: 35, only }, { exams: [annual], parts: ["Practical"], weight: 30, only },
      { exams: [pt], weight: 10 }, { exams: [half], weight: 30 }, { exams: [annual], weight: 60 },
    ], { whenFailed: "compartment", most: 1 });
    const v = await w.year(exams);
    const register = (k: Child) => {
      const subjects: Said["subjects"] = {};
      let failed = 0;
      for (const s of takes(k)) {
        const [a, b, c] = papers[s.id]! as [Paper, Paper, Paper];
        if (science.includes(s)) {
          const theory = weigh([[w.pct(k, a, "Theory"), 14], [w.pct(k, b, "Theory"), 21], [w.pct(k, c, "Theory"), 35]])!;
          const practical = w.pct(k, c, "Practical")!;
          subjects[s.id] = weigh([[w.pct(k, a, "Theory"), 14], [w.pct(k, b, "Theory"), 21], [w.pct(k, c, "Theory"), 35], [practical, 30]]);
          if (!at(subjects[s.id]!, 35) || !at(theory, 33) || !at(practical, 33)) failed++;
        } else { subjects[s.id] = weigh([[w.pct(k, a), 10], [w.pct(k, b), 30], [w.pct(k, c), 60]]); if (!at(subjects[s.id]!, 35)) failed++; }
      }
      return { subjects, percent: overall(Object.values(subjects), 100), passed: failed === 0, outcome: failed === 0 ? "promoted" : failed === 1 ? "compartment" : "not_promoted" };
    };
    same(v, w.kids, register);
    // Ranked inside the stream too.
    for (const k of w.kids) {
      const mine = w.kids.filter((q) => inScience(q) === inScience(k)).map((q) => register(q).percent);
      expect(v.students.find((s) => s.studentId === k.id)!.ranks.stream).toBe(1 + count(mine, (p) => p > register(k).percent + 0.01));
    }
  });

  it("West Bengal Class 7: three evaluations of formative 20 with summative 15, 25 and 70, all marks added, pass 25%", async () => {
    const w = await open({ terms: 3, bands: WB, seed: 6 });
    const subs = await Promise.all(["Bengali", "English", "Maths", "Science", "History"].map((n) => w.S.subject(w.c.id, n)));
    await w.defaults((await w.rule({ subjectPassPercent: "25" })).id);
    const exams = [], papers: Record<string, Paper[]> = {};
    for (const [t, d, m] of [[0, "2026-05-05", 15], [1, "2026-08-25", 25], [2, "2026-12-05", 70]] as const) {
      const e = await w.S.exam(t);
      exams.push(e);
      for (const s of subs) { const p = await w.S.paper(e.id, w.c.id, s.id, d, [{ name: "Formative", max: 20, pass: 5 }, { name: "Summative", max: m, pass: m / 4 }]); await w.fill(p); (papers[s.id] ??= []).push(p); }
    }
    await w.setup("final", null, "add_up", [{ terms: [0] }, { terms: [1] }, { terms: [2] }]);
    same(await w.year(exams), w.kids, (k) => {
      let got = 0, full = 0;
      const subjects = Object.fromEntries(subs.map((s) => { const here = papers[s.id]!.filter((p) => w.mark(k, p) !== undefined); const g = here.reduce((a, p) => a + w.mark(k, p)!, 0), f = here.reduce((a, p) => a + w.out(p), 0); got += g; full += f; return [s.id, (100 * g) / f]; }));
      const passed = Object.values(subjects).every((p) => at(p, 25));
      return { subjects, percent: (100 * got) / full, passed, outcome: passed ? "promoted" : "not_promoted" };
    }, { bands: WB });
  });

  it("West Bengal Class 9: 50, 50 and 100, but Maths and a language with other totals; ranked by total", async () => {
    const w = await open({ terms: 3, bands: WB, seed: 7, sections: ["A", "B", "C"] });
    const subs = await Promise.all(["Bengali", "English", "Maths", "Physical Science"].map((n) => w.S.subject(w.c.id, n)));
    await w.defaults((await w.rule({ subjectPassPercent: "25", minSubjects: 3, mustPassSubjectIds: [subs[0]!.id] })).id);
    const exams = [], papers: Record<string, Paper[]> = {};
    for (const [t, d, m] of [[0, "2026-05-05", 40], [1, "2026-08-25", 40], [2, "2026-12-05", 90]] as const) {
      const e = await w.S.exam(t);
      exams.push(e);
      for (const [i, s] of subs.entries()) { const x = i === 0 ? m * 2 : m; const p = await w.S.paper(e.id, w.c.id, s.id, d, [{ name: "Summative", max: x, pass: x / 4 }, { name: "Formative", max: 10, pass: 2.5 }]); await w.fill(p); (papers[s.id] ??= []).push(p); }
    }
    await w.setup("final", null, "add_up", [{ terms: [0] }, { terms: [1] }, { terms: [2] }], { rankBy: "total" });
    const v = await w.year(exams);
    const sum = (k: Child, id: string) => { const here = papers[id]!.filter((p) => w.mark(k, p) !== undefined); return [here.reduce((a, p) => a + w.mark(k, p)!, 0), here.reduce((a, p) => a + w.out(p), 0)] as const; };
    const wrong = w.kids.flatMap((k) => {
      const s = v.students.find((x) => x.studentId === k.id)!;
      const each = subs.map((x) => sum(k, x.id)), total = each.reduce((a, [g]) => a + g, 0), full = each.reduce((a, [, f]) => a + f, 0);
      const ok = each.map(([g, f]) => (100 * g) / f >= 25), passed = ok[0]! && count(ok.map(Number), Boolean) >= 3;
      const rank = 1 + w.kids.filter((q) => subs.reduce((a, x) => a + sum(q, x.id)[0], 0) > total).length;
      return Number(s.total) === total && Number(s.fullMarks) === full && s.passed === passed && s.ranks.class === rank ? [] : [`child ${k.no}: app ${s.total}/${s.fullMarks} ${s.passed} ${s.ranks.class}, register ${total}/${full} ${passed} ${rank}`];
    });
    expect(wrong).toEqual([]);
  });

  it("West Bengal Class 11: each semester passed on its own, theory and practical both, 30%, five subjects", async () => {
    const w = await open({ bands: WB, seed: 8, sections: ["A"] });
    const subs = await Promise.all(["Bengali", "English", "Physics", "Chemistry", "Maths", "Biology"].map((n) => w.S.subject(w.c.id, n)));
    await w.defaults((await w.rule({ subjectPassPercent: null, minSubjects: 5 })).id);
    const exams = [], papers: Record<string, Paper[]> = {};
    for (const [t, d] of [[0, "2026-09-10"], [1, "2027-03-05"]] as const) {
      const e = await w.S.exam(t);
      exams.push(e);
      for (const s of subs) { const p = await w.S.paper(e.id, w.c.id, s.id, d, t === 0 ? [{ name: "Theory", max: 35, pass: 10.5, must: true }] : [{ name: "Theory", max: 35, pass: 10.5, must: true }, { name: "Practical", max: 30, pass: 9, must: true }]); await w.fill(p); (papers[s.id] ??= []).push(p); }
    }
    // The result of a semester is its exam, so the exam's own rule (each part passed) decides it.
    await w.setup("final", null, "custom", [{ exams: [exams[0]!.id], must: true }, { exams: [exams[1]!.id], must: true }]);
    same(await w.year(exams), w.kids, (k) => {
      let got = 0, full = 0;
      const subjects = Object.fromEntries(subs.map((s) => { const here = papers[s.id]!.filter((p) => w.mark(k, p) !== undefined); const g = here.reduce((a, p) => a + w.mark(k, p)!, 0), f = here.reduce((a, p) => a + w.out(p), 0); got += g; full += f; return [s.id, (100 * g) / f]; }));
      const semester = (i: number) => w.mark(k, papers[subs[0]!.id]![i]!) === undefined || count(subs.map((s) => Number(papers[s.id]![i]!.comps.every((q) => w.mark(k, papers[s.id]![i]!, q.name)! >= q.max * 0.3))), Boolean) >= 5;
      const passed = semester(0) && semester(1) && count(Object.values(subjects), (p) => at(p, 30)) >= 5;
      return { subjects, percent: (100 * got) / full, passed, outcome: passed ? "promoted" : "not_promoted" };
    });
  });

  it("a small private school: four quarters, monthly tests best two, grace 5, ranked 1-1-2", async () => {
    const w = await open({ terms: 4, bands: FIVE, seed: 9, sections: ["A"], children: 24 });
    const subs = await Promise.all(["English", "Hindi", "Maths"].map((n) => w.S.subject(w.c.id, n)));
    await w.defaults((await w.rule({ subjectPassPercent: "40", grace: { perSubject: "5", total: "8" } })).id);
    const exams = [], papers: Paper[][][] = [];
    const months = [["2026-04-10", "2026-05-10", "2026-06-10"], ["2026-07-10", "2026-08-10", "2026-09-10"], ["2026-10-10", "2026-11-10", "2026-12-10"], ["2027-01-10", "2027-02-10", "2027-03-05"]];
    for (const [t, days] of months.entries()) {
      const here = [];
      for (const [n, d] of days.entries()) {
        const e = await w.S.exam(t);
        here.push(e);
        for (const [i, s] of subs.entries()) { const p = await w.S.paper(e.id, w.c.id, s.id, d, written(n === 1 ? 20 : 25)); await w.fill(p); ((papers[t] ??= [])[i] ??= []).push(p); }
      }
      exams.push(...here);
      await w.setup("term", t, "best_n", [{ exams: here.map((e) => e.id), best: 2 }], { noPassFail: true });
    }
    await w.setup("final", null, "weighted", [20, 20, 20, 40].map((weight, t) => ({ terms: [t], weight })), { rankTies: "dense" });
    // Grace is given at the year end only: the terms here have no pass or fail. (A term with its own grace hands it on to the final today; the rules do not say.)
    const v = await w.year(exams);
    const wrong = w.kids.flatMap((k) => {
      const s = v.students.find((x) => x.studentId === k.id)!;
      const raw = subs.map((_, i) => weigh([0, 1, 2, 3].map((t) => { const best = known(papers[t]![i]!.map((p) => w.pct(k, p))).sort((a, b) => b - a).slice(0, 2); return [mean(best), t === 3 ? 40 : 20] as [number | undefined, number]; }))!);
      let left = 8;
      const order = raw.map((p, i) => ({ p, i })).filter((x) => x.p < 40).sort((a, b) => a.p - b.p);
      for (const x of order) { const give = Math.min(40 - x.p, 5, left); left -= give; raw[x.i]! += give; }
      return Math.abs(Number(s.percent) - overall(raw, 25)) < 0.0051 && s.passed === raw.every((p) => at(p, 40)) ? [] : [`child ${k.no}: app ${s.percent} ${s.passed}, register ${overall(raw, 25)} ${raw}`];
    });
    expect(wrong).toEqual([]);
  });

  it("a grades-only Class 1: letters all the way, nothing to add or rank, everyone moves up", async () => {
    const w = await open({ bands: FIVE, seed: 10, children: 12 });
    const subs = await Promise.all(["Reading", "Numbers", "Drawing"].map((n) => w.S.subject(w.c.id, n, { graded: true })));
    await w.defaults((await w.rule({ failingGrades: [] })).id);
    const exams = [], last = new Map<string, string>();
    for (const [t, d] of [[0, "2026-09-10"], [1, "2027-03-05"]] as const) {
      const e = await w.S.exam(t);
      exams.push(e);
      for (const s of subs) {
        const p = await w.S.paper(e.id, w.c.id, s.id, d, written(100));
        for (const sec of w.c.sections) await w.S.enter(p, sec, w.kids.filter((k) => k.sectionId === sec && k.joined <= d).map((k) => { const x = ["A", "B", "C", "D", "E"][Math.floor(w.r() * 5)]!; last.set(`${k.id}/${s.id}`, x); return { studentId: k.id, componentId: p.comps[0]!.id, grade: x }; }));
      }
    }
    await w.setup("final", null, "one_only", [{ terms: [1] }], { whenFailed: "promote_anyway" });
    const v = await w.year(exams);
    for (const s of v.students) {
      expect([s.percent, s.total, s.outcome, s.ranks.class]).toEqual([null, null, "promoted", null]);
      for (const x of s.subjects) expect(x.grade).toBe(last.get(`${s.studentId}/${x.subjectId}`));
    }
    expect(v.students).toHaveLength(12);
  });

  it("Class 8 with no detention: the failed sit again, capped at the pass mark, and the year is worked out afresh", async () => {
    const w = await open({ terms: 1, bands: CBSE, seed: 11 });
    const subs = await Promise.all(["English", "Hindi", "Maths", "Science"].map((n) => w.S.subject(w.c.id, n)));
    await w.defaults((await w.rule({ subjectPassPercent: null })).id);
    const e = await w.S.exam(0), papers: Paper[] = [];
    for (const s of subs) { const p = await w.S.paper(e.id, w.c.id, s.id, "2027-03-01", written(100, 33)); await w.fill(p); papers.push(p); }
    await w.setup("final", null, "one_only", [{ terms: [0] }], { whenFailed: "re_exam" });
    const before = (k: Child) => papers.map((p) => w.mark(k, p)!);
    same(await w.year([e]), w.kids, (k) => { const m = before(k), passed = m.every((x) => x >= 33); return { subjects: Object.fromEntries(subs.map((s, i) => [s.id, m[i]])), percent: mean(m)!, passed, outcome: passed ? "promoted" : "re_exam" }; }, { bands: CBSE });
    const again = await w.S.exam(0, { examType: "supplementary", linkedExamId: e.id, supplementaryCappedAtPass: true, countsTowardTermResult: false });
    const second = new Map<string, number>();
    for (const [i, s] of subs.entries()) {
      const p = await w.S.paper(again.id, w.c.id, s.id, "2027-03-25", written(50, 17));
      for (const sec of w.c.sections) { const cells = w.kids.filter((k) => k.sectionId === sec && before(k)[i]! < 33).map((k) => { const m = k.no % 2 ? 40 : 10; second.set(`${k.id}/${i}`, m); return { studentId: k.id, componentId: p.comps[0]!.id, marks: String(m) }; }); if (cells.length) expect((await w.S.enter(p, sec, cells)).failed).toEqual([]); }
    }
    expect(second.size).toBeGreaterThan(3);
    // 40 of 50 is 80, held at the pass mark of 33 (the first paper's); 10 of 50 is 20 and stands, even if the first try was better.
    const after = (k: Child) => before(k).map((m, i) => { const x = second.get(`${k.id}/${i}`); return x === undefined ? m : Math.min(x * 2, 33); });
    same(await w.S.view(w.c.id, { kind: "final" }), w.kids, (k) => { const m = after(k), passed = m.every((x) => x >= 33); return { subjects: Object.fromEntries(subs.map((s, i) => [s.id, m[i]])), percent: mean(m)!, passed, outcome: passed ? "promoted" : "re_exam" }; });
  });
});
