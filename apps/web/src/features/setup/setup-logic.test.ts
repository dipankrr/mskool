import { DEFAULT_TEMPLATE_ANSWERS, buildTemplateDraft, templateDraftSchema } from "@repo/contracts/setup-template";
import { describe, expect, it } from "vitest";

import { isUntouched, nextAfter } from "./guide/logic";
import { STEPS } from "./hub/copy";
import { withRights, type SetupStepRow } from "./hub/rights";
import { firstSessions, liveList, monthBefore, sessionName, viewOf, yearFrom } from "./start/logic";
import {
  addClass,
  addGrade,
  forCreate,
  moveClass,
  removeClass,
  setSections,
  schoolDays,
  freshTypeName,
  addType,
  addDay,
  addTerm,
  addWeekChange,
  countingSubjects,
  removeSubject,
  toggleMustPass,
  toggleNoPassFail,
  mustPassInUse,
  setMinSubjects,
  toggleSubject,
  updatePassRule,
  updateWeekChange,
  countTerm,
  draftProblem,
  finalBy,
  finishedTerms,
  lastTerm,
  setFinalBy,
  leaveOutTerm,
  gradeRange,
  removeGrade,
  removeTerm,
  removeType,
  renameClass,
  renameSection,
  renameSubject,
  renameType,
  setSubjectType,
  termProblems,
  typeOfSubject,
  updateGrade,
  updateDay,
  updateTerm,
  updateType,
} from "./template/logic";
import {
  cellNote,
  classesWithoutFees,
  feeRows,
  fillColumn,
  plansMade,
  renameFeeType,
  canBeAdmission,
  setAdmission,
  setAmount,
  setWhoPays,
  toggleMonth,
  updateFeeType,
  yearTotals,
} from "./template/fees-logic";

const step = (key: string, module: string, state: SetupStepRow["state"], later = false) =>
  ({ key, module, state, later }) as unknown as SetupStepRow;

describe("the setup guide's next step", () => {
  it("stays in the same group, then goes where setup is up to", () => {
    const steps = [
      step("school.details", "school", "next"),
      step("exams.subjectTypes", "exams", "done"),
      step("exams.marks", "exams", "todo", true),
      step("exams.grading", "exams", "todo"),
    ];
    expect(nextAfter(steps, "exams.subjectTypes")?.key).toBe("exams.grading");
    expect(nextAfter(steps, "exams.grading")?.key).toBe("school.details");
  });

  it("is nothing once every step is settled", () => {
    expect(nextAfter([step("a", "x", "done"), step("b", "x", "skip"), step("c", "x", "def")], "a")).toBeNull();
  });
});

describe("steps a person has no right to do", () => {
  it("are marked, and the next thing they can do is offered instead", () => {
    const steps = [step("fees.heads", "fees", "next"), step("exams.grading", "exams", "todo"), step("exams.passRules", "exams", "todo")];
    const out = withRights(steps, () => false);
    expect(out.map((s) => [s.state, Boolean(s.locked)])).toEqual([["todo", true], ["next", false], ["todo", false]]);
    expect(nextAfter(out, "exams.grading")?.key).toBe("exams.passRules");
    expect(withRights(steps, () => true)).toEqual(steps);
  });
});

describe("a branch nobody has started on", () => {
  const session = { id: "s" } as never;
  const fresh = { answered: false, hidden: false, session: null, steps: [step("session.classes", "session", "todo")] };

  it("opens on the first questions, with or without a session", () => {
    expect(isUntouched(fresh, 0)).toBe(true);
    expect(isUntouched({ ...fresh, session }, 1)).toBe(true);
  });

  it("leaves everyone else on the hub", () => {
    expect(isUntouched({ ...fresh, answered: true }, 0)).toBe(false);
    expect(isUntouched({ ...fresh, hidden: true }, 0)).toBe(false);
    expect(isUntouched({ ...fresh, session, steps: [step("session.classes", "session", "done")] }, 1)).toBe(false);
    expect(isUntouched(fresh, 2)).toBe(false);
  });
});

describe("the hub's buttons", () => {
  it("only the overview links may open a page without naming the action", () => {
    const bare = Object.entries(STEPS).filter(([, s]) => s.act({ warn: false }) === "/exams/setup" || s.act({ warn: false }) === "/fees/setup");
    expect(bare).toEqual([]);
  });
});

describe("a new school's session", () => {
  it("names and ends the year from its first day", () => {
    expect(yearFrom("2026-04-01")).toBe("2027-03-31");
    expect(yearFrom("2027-01-01")).toBe("2027-12-31");
    expect(sessionName("2026-04-01", "2027-03-31")).toBe("2026-27");
    expect(sessionName("2027-01-01", "2027-12-31")).toBe("2027");
  });
});

describe("the template draft", () => {
  const session = { startDate: "2026-04-01", endDate: "2027-03-31" };
  const draft = buildTemplateDraft(
    { ...DEFAULT_TEMPLATE_ANSWERS, from: 1, to: 2, sectionsPerClass: 2 },
    session,
  );
  const ok = (e: ReturnType<typeof renameClass>) => {
    if ("error" in e) throw new Error(e.error);
    return e.draft;
  };

  it("renames a class, a section and a subject everywhere it's used", () => {
    const one = draft.classes[0]!;
    expect(ok(renameClass(draft, one.name, " I ")).classes[0]!.name).toBe("I");
    expect(ok(renameSection(draft, one.name, "A", "Rose")).classes[0]!.sections).toEqual(["Rose", "B"]);
    const from = one.subjects[0]!;
    const out = ok(renameSubject(draft, from, "Eng"));
    expect(out.subjects).toContain("Eng");
    expect(out.classes.some((c) => c.subjects.includes(from))).toBe(false);
  });

  it("refuses a name already taken, whatever its capitals", () => {
    const [a, b] = draft.classes;
    expect(renameClass(draft, a!.name, b!.name.toUpperCase())).toHaveProperty("error");
    expect(renameSection(draft, a!.name, "A", "b")).toHaveProperty("error");
    expect(renameSubject(draft, draft.subjects[0]!, draft.subjects[1]!.toLowerCase())).toHaveProperty("error");
  });

  it("adds and drops terms without gaps, sharing the weights out again", () => {
    const three = addTerm(draft);
    expect(three.terms.map((x) => x.name)).toEqual(["Term 1", "Term 2", "Term 3"]);
    expect(termProblems(three)).toMatchObject({ weightOff: false, overlap: false, badDates: false });
    expect(three.terms[2]!.endDate).toBe("2027-03-31");
    const back = removeTerm(three, 0);
    expect(back.terms[0]!.startDate).toBe("2026-04-01");
    expect(termProblems(back).sum).toBe(100);
    expect(removeTerm(removeTerm(back, 0), 0).terms).toHaveLength(1);
    // One that overlapped its neighbour leaves the neighbour's dates alone.
    const clash = { ...draft, terms: [...draft.terms, { name: "Extra", startDate: "2026-10-28", endDate: "2026-11-12", weightage: 0 }] };
    expect(removeTerm(clash, 2).terms.map((x) => x.endDate)).toEqual(["2026-09-30", "2027-03-31"]);
  });

  it("edits the grading scale and says what's wrong with it, and where", () => {
    const none = { terms: false, grading: false, calendar: false };
    expect(gradeRange(draft, 0)).toBe("91–100");
    expect(gradeRange(draft, 7)).toBe("0–32");
    expect(gradeRange(updateGrade(draft, 0, { minMarks: 90 }), 1)).toBe("81–89");
    const added = addGrade(draft);
    expect(added.grading.bands).toHaveLength(9);
    expect(draftProblem(added, none, session)?.tab).toBe("grading"); // it has no name yet
    expect(draftProblem(added, { ...none, grading: true }, session)).toBeNull();
    expect(removeGrade(draft, 7).grading.bands.at(-1)).toMatchObject({ gradeLabel: "D", minMarks: 0 });
    expect(draftProblem(updateGrade(draft, 1, { minMarks: 95 }), none, session)?.tab).toBe("grading");
  });

  it("keeps subjects on their type through renames, kind changes and removals", () => {
    expect(typeOfSubject(draft, "Art")).toBe("Co-curricular");
    const moved = setSubjectType(draft, "Computer", "Co-curricular");
    const named = ok(renameType(moved, "Co-curricular", "Activities"));
    expect(typeOfSubject(named, "Computer")).toBe("Activities");
    expect(typeOfSubject(updateType(named, "Main Subjects", { counts: false }), "English")).toBe("Main Subjects");
    expect(typeOfSubject(removeType(named, "Activities"), "Art")).toBe("Main Subjects");
    expect(typeOfSubject(ok(renameSubject(moved, "Computer", "IT")), "IT")).toBe("Co-curricular");
    expect(renameType(named, "Activities", "main subjects")).toHaveProperty("error");
  });

  it("leaves a finished term out of the final result, and counts it again", () => {
    const weights = (d: typeof draft) => d.terms.map((x) => x.weightage);
    expect(finishedTerms(draft, null)).toEqual([false, false]);
    expect(finishedTerms(draft, "2026-09-30")).toEqual([false, false]); // its last day isn't over
    expect(finishedTerms(draft, "2026-12-01")).toEqual([true, false]);
    const out = leaveOutTerm(draft, 0);
    expect(weights(out)).toEqual([0, 100]);
    expect(termProblems(out).weightOff).toBe(false);
    expect(leaveOutTerm(out, 1)).toBe(out); // the only one that counts stays
    expect(weights(countTerm(out, 0))).toEqual([50, 50]);
    // Three terms, 30/30/40: the rest keep their proportions and still make 100.
    const three = { ...draft, terms: [30, 30, 40].map((weightage, i) => ({ ...draft.terms[0]!, name: `T${i}`, weightage })) };
    expect(weights(leaveOutTerm(three, 0))).toEqual([0, 42, 58]);
    expect(weights(countTerm(leaveOutTerm(three, 0), 0))).toEqual([33, 28, 39]);
    // A term added or removed later doesn't bring it back in.
    expect(weights(addTerm(out))).toEqual([0, 50, 50]);
    expect(weights(removeTerm(addTerm(out), 2))).toEqual([0, 100]);
  });

  it("flags weights that don't add up to 100", () => {
    expect(termProblems(draft).weightOff).toBe(false);
    expect(termProblems(updateTerm(draft, 0, { weightage: 50 }))).toMatchObject({ weightOff: true, sum: 110 });
  });

  it("asks how the year's result is made, and checks the weights only when they're used", () => {
    expect(finalBy(draft)).toBe("weighted"); // a draft saved before the question
    const off = updateTerm(draft, 0, { weightage: 50 });
    for (const by of ["average", "last", "later"] as const) expect(termProblems(setFinalBy(off, by)).weightOff).toBe(false);
    const back = setFinalBy(setFinalBy(off, "later"), "weighted");
    expect(back.terms.map((x) => x.weightage)).toEqual([50, 50]);
    // Weights that were fine come back as typed.
    expect(setFinalBy(setFinalBy(draft, "last"), "weighted").terms).toEqual(draft.terms);
    expect(lastTerm({ ...draft, terms: [...draft.terms].reverse() })?.name).toBe(draft.terms[1]!.name);
  });

  it("never lets a grade count, and names new types apart", () => {
    const graded = updateType(draft, "Main Subjects", { marks: "grade" });
    expect(graded.subjectTypes[0]).toMatchObject({ marks: "grade", counts: false });
    const two = ok(addType(ok(addType(draft, freshTypeName(draft))), "X"));
    expect(freshTypeName(two)).toBe("New type 2");
  });

  it("sends a wrong final result to the results tab, not to terms", () => {
    const none = { terms: false, grading: false, calendar: false };
    expect(draftProblem(draft, none, session)).toBeNull();
    expect(draftProblem(updateTerm(draft, 0, { weightage: 50 }), none, session)?.tab).toBe("grading");
  });

  it("edits the calendar and counts the school days", () => {
    const none = { terms: false, grading: false, calendar: false };
    expect(draft.calendar.days.map((d) => d.from)).toEqual(["2026-08-15", "2026-10-02", "2027-01-26"]);
    const before = schoolDays(draft, session);
    const added = addDay(draft, session);
    expect(draftProblem(added, none, session)?.tab).toBe("calendar"); // no name yet
    // Monday to Sunday: six school days, Sunday was off anyway.
    const named = updateDay(updateDay(added, 3, { name: "Diwali break", from: "2026-11-09" }), 3, { to: "2026-11-15" });
    expect(named.calendar.days[3]).toMatchObject({ from: "2026-11-09", to: "2026-11-15" });
    expect(schoolDays(named, session)).toBe(before - 6);
    expect(draftProblem(named, none, session)).toBeNull();
    expect(draftProblem(updateDay(named, 3, { to: "2027-04-02" }), none, session)?.tab).toBe("calendar");
  });

  it("builds fee plans from the amounts typed, and adds up the year", () => {
    const [tuition, admission] = draft.fees.types;
    const row = (d: typeof draft, i = 0) => feeRows(d)[i]!;
    expect(plansMade(draft)).toBe(0);
    let d = setAmount(draft, row(draft), tuition!, 900);
    d = setAmount(d, row(d), admission!, 5000);
    expect(row(d).key).toBe(row(draft).key); // the cursor stays put
    expect(yearTotals(d.fees.plans[0], d, session)).toEqual({ everyone: 10800, fresh: 5000 });
    expect(yearTotals(d.fees.plans[0], toggleMonth(d, 1, 12), session).everyone).toBe(9900);
    expect(classesWithoutFees(d)).toBe(1);
    const full = fillColumn(d, tuition!);
    expect(classesWithoutFees(full)).toBe(0);
    expect(full.fees.plans[1]).toMatchObject({ className: "Class 2", lines: [{ type: "Tuition Fee", amount: 900 }] });
    // Renaming and removing a class or a fee takes its amounts along.
    expect(ok(renameClass(full, "Class 2", "II")).fees.plans[1]!.className).toBe("II");
    expect(removeClass(full, "Class 2").fees.plans).toHaveLength(1);
    expect(ok(renameFeeType(full, "Tuition Fee", "Tuition")).fees.plans[0]!.lines.some((l) => l.type === "Tuition")).toBe(true);
    const quarterly = updateFeeType(full, "Tuition Fee", { frequency: "quarterly" });
    expect(yearTotals(quarterly.fees.plans[1], quarterly, session).everyone).toBe(3600);
    // Cleared again: no plan is made for it.
    expect(plansMade(setAmount(full, row(full, 1), tuition!, null))).toBe(1);
  });

  it("keeps months set by hand while an amount is typed over", () => {
    const [tuition] = draft.fees.types;
    const line = { type: "Tuition Fee", frequency: "monthly" as const, whoPays: "everyone" as const, amount: 900, periods: [900, null, ...Array<number>(9).fill(900), 1100] };
    let d = { ...draft, fees: { ...draft.fees, plans: [{ className: "Class 1", name: "Class 1 fees", sections: [], lines: [line] }] } };
    expect(cellNote(line, tuition!)).toBe("1 amount set by hand");
    for (const typed of [1, 11, 110, 1100, 11000]) d = setAmount(d, feeRows(d)[0]!, tuition!, typed, line) as typeof d;
    expect(d.fees.plans[0]!.lines[0]!.periods).toEqual([11000, null, ...Array<number>(9).fill(11000), 1100]);
  });

  it("a box goes from not taught, to core, to elective, and round again", () => {
    const name = draft.classes[0]!.name;
    const at = (d: typeof draft) => [d.classes[0]!.subjects.includes("Mathematics"), d.classes[0]!.electives?.includes("Mathematics") ?? false];
    const elective = toggleSubject(draft, name, "Mathematics");
    const none = toggleSubject(elective, name, "Mathematics");
    expect([draft, elective, none, toggleSubject(none, name, "Mathematics")].map(at)).toEqual([[true, false], [true, true], [false, false], [true, false]]);
  });

  it("must-pass subjects follow a rename and go with a removed subject", () => {
    const name = draft.classes[0]!.name;
    const none = toggleNoPassFail(draft, name);
    expect(none.classes.filter((c) => c.noPassFail).map((c) => c.name)).toEqual([name]);
    expect(toggleNoPassFail(none, name).classes.some((c) => c.noPassFail)).toBe(false);
    // "Every subject" already holds the ones that count; a grade-only one isn't among them.
    const some = toggleMustPass(toggleMustPass(setMinSubjects(draft, 3), "Mathematics"), "Art");
    expect(mustPassInUse(some)).toEqual(["Mathematics", "Art"]);
    expect(setMinSubjects(some, null).passRule.mustPass).toEqual(["Art"]);
    const must = toggleMustPass(draft, "Mathematics");
    expect(ok(renameSubject(must, "Mathematics", "Maths")).passRule.mustPass).toEqual(["Maths"]);
    expect(removeSubject(must, "Mathematics").passRule.mustPass).toEqual([]);
    expect(countingSubjects(draft)).not.toContain("Art"); // a grade never decides a pass
  });

  it("stops at grace marks, a late fee or a week change that can't be saved", () => {
    const none = { terms: false, grading: false, calendar: false };
    expect(draftProblem(updatePassRule(draft, { grace: { perSubject: 5, total: 3 } }), none, session)?.tab).toBe("grading");
    const late = { calculationType: "flat" as const, value: 0, gracePeriodDays: 5, maxLateFee: null, applyPer: "month" as const };
    expect(draftProblem({ ...draft, fees: { ...draft.fees, lateFee: late } }, none, session)?.tab).toBe("fees");
    const changed = addWeekChange(draft, session, "2026-12-13");
    expect(changed.calendar.weekChanges[0]).toMatchObject({ from: "2026-12-13", to: "2027-03-31" });
    expect(draftProblem(changed, none, session)).toBeNull();
    expect(draftProblem(updateWeekChange(changed, 0, { to: "2026-11-01" }), none, session)?.tab).toBe("calendar");
  });

  it("a fee only some pay stays off every class's plan, and keeps its amounts if changed back", () => {
    const type = draft.fees.types[0]!;
    const priced = setAmount(draft, feeRows(draft)[0]!, type, 800);
    expect(plansMade(priced)).toBe(1);
    const some = setWhoPays(priced, type.name, "some");
    expect([plansMade(some), yearTotals(some.fees.plans[0], some, session).everyone]).toEqual([0, 0]);
    const back = setWhoPays(some, type.name, "everyone");
    expect([plansMade(back), yearTotals(back.fees.plans[0], back, session).everyone]).toEqual([1, 9600]);
  });

  it("the admission tick is for fees paid once, and goes when that changes", () => {
    const named = (d: typeof draft, name: string) => d.fees.types.find((x) => x.name === name)!;
    expect(named(draft, "Admission Fee").partOfAdmission).toBe(true);
    expect(named(updateFeeType(draft, "Admission Fee", { frequency: "monthly" }), "Admission Fee").partOfAdmission).toBe(false);
    const once = updateFeeType(draft, "Tuition Fee", { frequency: "once" });
    expect([canBeAdmission(named(draft, "Tuition Fee")), canBeAdmission(named(once, "Tuition Fee"))]).toEqual([false, true]);
    expect(named(setAdmission(once, "Tuition Fee", true), "Tuition Fee")).toMatchObject({ partOfAdmission: true, category: "one_time" });
  });

  it("a month switched off and on again changes nothing", () => {
    const only = (...on: number[]) => Array.from({ length: 12 }, (_, i) => (on.includes(i) ? 300 : null));
    const line = (type: string, periods: (number | null)[]) => ({ type, frequency: "monthly" as const, whoPays: "everyone" as const, amount: 300, periods });
    const lines = [line("Exam", only(5, 11)), line("Tuition Fee", [...Array<number>(11).fill(300), 450])];
    const d = { ...draft, fees: { ...draft.fees, plans: [{ className: "Class 1", name: "x", sections: [], lines }] } };
    const periods = (x: typeof draft) => x.fees.plans[0]!.lines.map((l) => l.periods);
    let t = d as typeof draft;
    for (const i of [5, 2, 11]) t = toggleMonth(toggleMonth(t, i, 12), i, 12);
    expect(periods(t)).toEqual(periods(d));
    expect(t.fees.months).toEqual([]);
  });

  it("a plan for one section follows that section", () => {
    const line = { type: "Tuition Fee", frequency: "monthly" as const, whoPays: "everyone" as const, amount: 300, periods: null };
    const d = { ...draft, fees: { ...draft.fees, plans: [{ className: "Class 1", name: "x", sections: ["B"], lines: [line] }] } } as typeof draft;
    // Nobody planned for A: it has a row of its own, so it can't be missed.
    expect(feeRows(d).filter((r) => r.className === "Class 1").map((r) => [r.sections, r.plan])).toEqual([[["B"], 0], [["A"], null]]);
    const typed = setAmount(d, feeRows(d)[1]!, draft.fees.types[0]!, 500);
    expect(typed.fees.plans[1]!.sections).toEqual(["A"]);
    expect(ok(renameSection(d, "Class 1", "B", "Blue")).fees.plans[0]!.sections).toEqual(["Blue"]);
    // B gone: its plan goes too, and never turns into the whole class's.
    expect(setSections(d, "Class 1", 1).fees.plans).toEqual([]);
  });

  it("minus takes one section away, however many were copied", () => {
    const many = { ...draft, classes: draft.classes.map((c, i) => (i ? c : { ...c, sections: [..."ABCDEFGHIJ"] })) };
    expect(setSections(many, "Class 1", 9).classes[0]!.sections).toHaveLength(9);
  });

  it("a new class goes where its name says, and classes can be moved", () => {
    const d = ok(addClass(draft, "Play Group", 1));
    expect(d.classes[0]!.name).toBe("Play Group");
    expect("error" in addClass(draft, "Class I", 1)).toBe(true); // Class 1 again
    const moved = moveClass(d, "Play Group", 1);
    expect(moved.classes.map((c) => c.name).slice(0, 2)).toEqual([d.classes[1]!.name, "Play Group"]);
    expect(new Set(moved.classes.map((c) => c.order)).size).toBe(moved.classes.length);
  });

  it("something hidden because the school has it never stops Create", () => {
    const have = { terms: true, calendar: true, scale: true, rule: true };
    const bad = updateGrade(updateTerm(draft, 0, { name: "" }), 0, { gradeLabel: "" });
    const sent = forCreate(bad, have, session);
    expect(templateDraftSchema.safeParse(sent).success).toBe(true);
    // One the school doesn't have is left as it is, to be fixed on its tab.
    expect(forCreate(bad, { ...have, scale: false }, session).grading).toEqual(bad.grading);
  });
});

describe("a new school's first session", () => {
  const april = (y: number) => ({ startDate: `${y}-04-01`, endDate: `${y + 1}-03-31` });
  const january = (y: number) => ({ startDate: `${y}-01-01`, endDate: `${y}-12-31` });

  it("offers April and January sessions, and picks none from January to March", () => {
    expect(firstSessions("2027-04-05")).toEqual({ usual: april(2027), sure: true, choices: [january(2027), april(2027)] });
    expect(firstSessions("2027-03-25")).toEqual({ usual: april(2026), sure: false, choices: [april(2026), january(2027), april(2027)] });
  });

  it("offers a January school its next session from October", () => {
    expect(firstSessions("2026-12-28")).toEqual({ usual: april(2026), sure: true, choices: [january(2026), april(2026), january(2027)] });
  });
});

describe("the first questions", () => {
  const at = (firstDay: string, a = {}) => viewOf(a, "2027-01-01", firstDay);

  it("asks about fees already collected only when they start with the session", () => {
    expect(at("2027-01-01").left).toBe(2);
    expect(at("2027-01-01", { oldDues: "no", feesCollected: "yes" }).left).toBe(0);
    // Partway: old dues and exams held.
    expect(at("2027-05-10").left).toBe(2);
    expect(at("2027-05-10", { oldDues: "no", examHeld: "no" }).left).toBe(0);
    // Yes asks nothing more: the marks wait on the setup list.
    expect(at("2027-05-10", { oldDues: "no", examHeld: "yes" }).left).toBe(0);
    expect(liveList({ examHeld: "yes" }, at("2027-05-10"), "2027-01-01", "2027-05-10").map((x) => x.key)).toContain("marks");
  });

  it("always lists the fees already paid sheet for a school joining partway", () => {
    const keys = (firstDay: string, a = {}) => liveList(a, at(firstDay, a), "2027-01-01", firstDay).map((x) => x.key);
    expect(keys("2027-05-10")).toContain("feesPaid");
    expect(keys("2027-01-01", { feesCollected: "no" })).not.toContain("feesPaid");
    expect(keys("2027-01-01", { feesCollected: "yes" })).toContain("feesPaid");
  });

  it("names the month before the session starts", () => {
    expect(monthBefore("2027-01-01")).toBe("December");
    expect(monthBefore("2027-04-01")).toBe("March");
  });
});
