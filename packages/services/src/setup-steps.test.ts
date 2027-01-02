import { describe, expect, it } from "vitest";

import { buildSetupSteps, isMidYear, SCHOOL_STEPS, SKIPPABLE, type SetupFacts } from "./setup-steps";

const empty: SetupFacts = {
  session: null,
  answered: false,
  live: false,
  answers: {},
  school: { phone: false, address: false, logo: false, admissionFormatSet: false, classTeachersEnabled: false },
  termCount: 0,
  classCount: 0,
  classesNoSection: 0,
  subjectCount: 0,
  classesNoSubjects: 0,
  hasCalendar: false,
  staffCount: 0,
  staffWithLogin: 0,
  studentCount: 0,
  sectionCount: 0,
  teachingPairs: 0,
  teachingPairsNoTeacher: 0,
  sectionsNoClassTeacher: 0,
  feeHeadCount: 0,
  classesNoFeePlan: 0,
  feePlans: 0,
  feePlansBilling: 0,
  feePlansInUse: 0,
  feePlansInUseBilling: 0,
  feeSettingsSaved: false,
  takenBeforeCount: 0,
  billFromStart: false,
  classesPlanned: 0,
  classesPaidIn: 0,
  receiptNumberSet: false,
  someFeeTypes: 0,
  serviceStudents: 0,
  oldDuesStudents: 0,
  familiesJoined: 0,
  oldExams: 0,
  oldExamsMarked: 0,
  pastTermsLeftOut: [],
  subjectTypeCount: 0,
  gradingScaleCount: 0,
  passRuleCount: 0,
  reportCardDesigns: 0,
  sectionsBefore: 0,
  sectionsInUse: 0,
  whoMarks: "section_teachers",
  everyPeriod: false,
  timetable: "none",
  staffAttendance: null,
  payroll: null,
};
const session = { id: "y", name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31", onMskoolFrom: null };
const byKey = (f: SetupFacts, skipped: string[] = []) =>
  Object.fromEntries(buildSetupSteps(f, new Set(skipped)).map((s) => [s.key, s]));

describe("setup steps", () => {
  it("a brand-new school: sections wait on the session", () => {
    const s = byKey(empty);
    expect(s["session.sections"]!.state).toBe("wait");
    expect(s["session.sections"]!.waitsOn).toBe("Session");
    expect(s["school.admissionNumbers"]!.state).toBe("def");
    expect(s["school.admissionNumbers"]!.counted).toBe(false);
  });

  it("only one step is next", () => {
    const steps = buildSetupSteps(empty, new Set());
    expect(steps.filter((s) => s.state === "next")).toHaveLength(1);
  });

  it("a school with a bus fee is told to add who uses it, before the fees already paid", () => {
    const f = { ...empty, session: { ...session, onMskoolFrom: "2026-12-28" }, studentCount: 90, someFeeTypes: 1 };
    expect(byKey({ ...f, someFeeTypes: 0 })["fees.services"]).toBeUndefined();
    expect(["todo", "next"]).toContain(byKey(f)["fees.services"]!.state);
    expect(byKey({ ...f, serviceStudents: 12 })["fees.services"]).toMatchObject({ state: "done", fact: "12 students on it" });
    const order = buildSetupSteps(f, new Set()).map((x) => x.key);
    expect(order.indexOf("fees.services")).toBeLessThan(order.indexOf("before.oldPayments"));
  });

  it("a skipped step settles what waits on it", () => {
    const f = { ...empty, session, answered: true, school: { ...empty.school, phone: true, address: true } };
    const s = byKey(f, ["session.calendar"]);
    expect(s["session.calendar"]!.state).toBe("skip");
  });

  it("before-mskool steps show only for a school that joined partway", () => {
    expect(byKey({ ...empty, session })["before.oldDues"]).toBeUndefined();
    const mid = { ...empty, session: { ...session, onMskoolFrom: "2026-12-15" }, answers: { oldDues: "yes" as const, feesCollected: "yes" as const, attendanceBefore: "totals" as const } };
    expect(isMidYear(mid)).toBe(true);
    const s = byKey(mid);
    expect(s["before.oldDues"]!.midYear).toBe(true);
    expect(s["before.attendance"]).toMatchObject({ later: false, counted: true, waitsOn: "Bring in your students" });
  });

  it("attendance before mskool tracks sections brought in, and stays open until decided", () => {
    const at = (answer: "import" | "totals" | "leave" | "later" | "mark" | undefined, sectionsBefore: number) =>
      byKey({ ...empty, session: { ...session, onMskoolFrom: "2026-12-15" }, studentCount: 80, sectionCount: 9, sectionsInUse: 4, sectionsBefore, answers: { attendanceBefore: answer } })["before.attendance"]!;
    expect(at("import", 0)).toMatchObject({ state: "todo", fact: "Bring in each section from the paper register" });
    expect(at("totals", 1).fact).toBe("1 of 4 sections brought in from monthly totals");
    expect(at("import", 4).state).toBe("done");
    expect(at("leave", 0).state).toBe("def");
    expect(at(undefined, 0).state).toBe("todo");
    expect(at("mark", 2).fact).toBe("2 sections brought in; decide for the rest");
  });

  it("no old dues means no old dues step", () => {
    const mid = { ...empty, session: { ...session, onMskoolFrom: "2026-12-15" }, answers: { oldDues: "no" as const } };
    expect(byKey(mid)["before.oldDues"]).toBeUndefined();
  });

  it("class teachers only when the school uses them", () => {
    expect(byKey(empty)["people.classTeachers"]).toBeUndefined();
    expect(byKey({ ...empty, school: { ...empty.school, classTeachersEnabled: true } })["people.classTeachers"]).toBeDefined();
  });

  it("billing is done only when every plan bills", () => {
    const f = { ...empty, session, feePlans: 3, feePlansBilling: 2, feePlansInUse: 3, feePlansInUseBilling: 2 };
    expect(byKey(f)["fees.billing"]!.state).not.toBe("done");
    expect(byKey({ ...f, feePlansBilling: 3, feePlansInUseBilling: 3 })["fees.billing"]!.fact).toBe("Every plan is billing");
  });

  it("a class with no students doesn't hold billing open", () => {
    const f = { ...empty, session, feePlans: 3, feePlansBilling: 2, feePlansInUse: 2, feePlansInUseBilling: 2 };
    expect(byKey(f)["fees.billing"]).toMatchObject({ state: "done", fact: "Every class with students is billing" });
  });

  it("families are done once one has signed in", () => {
    const f = { ...empty, session, studentCount: 9 };
    expect(byKey(f)["golive.families"]).toMatchObject({ state: "todo", later: false, counted: true });
    expect(byKey({ ...f, familiesJoined: 1 })["golive.families"]).toMatchObject({ state: "done", fact: "1 student's family has signed in" });
  });
});

describe("setup steps: staff attendance and payroll", () => {
  const withStaff = { ...empty, staffCount: 3 };
  const att = { startsOn: "2026-11-02", leaveTakenPeople: 0, calendarChanges: 0, leaveTypes: 3, checkIn: false, teachingStartsAt: "09:00:00", officeStartsAt: "13:30:00", teachersFromTimetable: true };
  const pay = { firstMonth: "2026-11", full: true, noSalary: 2, dayBasis: "month" as const, dueDay: 1 };
  const group = (f: SetupFacts, m: string, skipped: string[] = []) => Object.values(byKey(f, skipped)).filter((s) => s.module === m);

  it("one step each until started, and it waits for staff", () => {
    expect(group(empty, "staffAttendance").map((s) => [s.key, s.state])).toEqual([["staffAttendance.start", "wait"]]);
    expect(group(withStaff, "payroll").map((s) => [s.key, s.state])).toEqual([["payroll.start", "todo"]]);
  });

  it("not now settles the whole group and stops counting it", () => {
    expect(group(withStaff, "payroll", ["payroll.start"]).map((s) => [s.state, s.counted])).toEqual([["skip", false]]);
  });

  it("starting later shows as done, even after not now", () => {
    expect(byKey({ ...withStaff, payroll: { ...pay, noSalary: 0 } }, ["payroll.start"])["payroll.start"]!.state).toBe("done");
  });

  it("asks for leave already taken only when started partway through the leave year", () => {
    expect(byKey({ ...withStaff, staffAttendance: att })["staffAttendance.leaveTaken"]!.state).toBe("todo");
    expect(byKey({ ...withStaff, staffAttendance: { ...att, startsOn: "2026-04-01" } })["staffAttendance.leaveTaken"]).toBeUndefined();
    expect(byKey({ ...withStaff, staffAttendance: { ...att, leaveTakenPeople: 1 } })["staffAttendance.leaveTaken"]!.fact).toBe("Typed for 1 person");
  });

  it("defaults don't count as work to do", () => {
    const s = byKey({ ...withStaff, staffAttendance: att, payroll: pay });
    expect(["staffAttendance.calendar", "staffAttendance.leaveTypes", "staffAttendance.startTimes", "staffAttendance.checkIn", "payroll.dayBasis", "payroll.dueDay"].map((k) => [s[k]!.state, s[k]!.counted])).toEqual(Array(6).fill(["def", false]));
    expect(s["staffAttendance.startTimes"]!.fact).toBe("Teachers by 9:00 am, office staff by 1:30 pm");
    expect(s["payroll.start"]!.fact).toBe("Full payroll from November 2026");
    expect(s["payroll.salaries"]!).toMatchObject({ state: "todo", fact: "2 people have no salary yet" });
  });

  it("just tracking payments has no day's pay to set", () => {
    expect(byKey({ ...withStaff, payroll: { ...pay, full: false } })["payroll.dayBasis"]).toBeUndefined();
  });
});

describe("setup steps: how the school runs", () => {
  const ready = { ...empty, session, answered: true, staffCount: 3, classCount: 2, sectionCount: 2, subjectCount: 4 };

  it("who marks is asked while on the default, and settled by saying it's right or by another rule", () => {
    expect(["todo", "next"]).toContain(byKey(ready)["golive.whoMarks"]!.state);
    expect(byKey(ready, ["golive.whoMarks"])["golive.whoMarks"]).toMatchObject({ state: "done", counted: true, fact: "Each section's own teachers" });
    expect(byKey({ ...ready, whoMarks: "any_teacher" })["golive.whoMarks"]!.state).toBe("done");
    expect(byKey(empty)["golive.whoMarks"]!.state).toBe("wait");
  });

  it("the defaults page is done once looked over, and for every session", () => {
    expect(byKey(ready)["golive.defaults"]).toMatchObject({ counted: true });
    expect(byKey(ready, ["golive.defaults"])["golive.defaults"]).toMatchObject({ state: "done", fact: "You looked these over" });
    expect(["golive.whoMarks", "golive.defaults"].every((k) => SKIPPABLE.has(k) && SCHOOL_STEPS.has(k))).toBe(true);
  });

  it("a timetable can wait, until attendance goes by it", () => {
    expect(byKey(ready)["people.timetable"]).toMatchObject({ later: true, counted: false });
    expect(byKey(ready)["people.timetable"]!.state).not.toBe("next");
    for (const f of [{ ...ready, everyPeriod: true }, { ...ready, whoMarks: "timetable" as const }]) {
      expect(byKey(f)["people.timetable"]).toMatchObject({ later: false, counted: true, fact: "Not made yet, and your attendance goes by it" });
    }
    expect(byKey({ ...ready, timetable: "draft" })["people.timetable"]!.fact).toBe("Started, not published yet");
    expect(byKey({ ...ready, timetable: "published" })["people.timetable"]).toMatchObject({ state: "done", later: false });
  });

  it("says the timetable also sets when teachers are due, and start times follow it once published", () => {
    const staffAttendance = { startsOn: "2026-11-02", leaveTakenPeople: 0, calendarChanges: 0, leaveTypes: 3, checkIn: true, teachingStartsAt: "09:00:00", officeStartsAt: "08:30:00", teachersFromTimetable: true };
    const fact = (over: Partial<SetupFacts>, key: string) => byKey({ ...ready, staffAttendance, ...over })[key]!.fact;
    expect(fact({}, "people.timetable")).toBe("Not made yet. It also sets when teachers are due");
    expect(fact({ staffAttendance: { ...staffAttendance, checkIn: false } }, "people.timetable")).toBe("Not made yet. Your school can run without it");
    expect(fact({}, "staffAttendance.startTimes")).toBe("Teachers by 9:00 am, office staff by 8:30 am");
    expect(fact({ timetable: "published" }, "staffAttendance.startTimes")).toBe("Teachers from the timetable, office staff by 8:30 am");
    expect(fact({ timetable: "published", staffAttendance: { ...staffAttendance, teachersFromTimetable: false } }, "staffAttendance.startTimes")).toBe("Teachers by 9:00 am, office staff by 8:30 am");
  });
});

describe("setup steps: day-one questions", () => {
  it("are next once the session exists and they're unanswered", () => {
    const s = byKey({ ...empty, session });
    expect(s["session.firstDay"]!.state).toBe("next");
    expect(s["school.details"]!.state).toBe("todo");
    expect(s["school.details"]!.fact).toBe("No phone or address yet");
  });
});

describe("setup steps: the school's logo", () => {
  it("is to do until one is added, and can be skipped for good", () => {
    expect(byKey(empty)["school.logo"]!.state).toBe("todo");
    expect(byKey(empty, ["school.logo"])["school.logo"]!.state).toBe("skip");
    expect(byKey({ ...empty, school: { ...empty.school, logo: true } })["school.logo"]!.state).toBe("done");
    expect(SKIPPABLE.has("school.logo") && SCHOOL_STEPS.has("school.logo")).toBe(true);
  });
});

describe("setup steps: a school with no session", () => {
  it("offers the session as next, ahead of school details", () => {
    const s = byKey(empty);
    expect(s["session.create"]!.state).toBe("next");
    expect(s["school.details"]!.state).toBe("todo");
  });
});

describe("setup steps: next-release steps settled by an answer", () => {
  it("Term 1 marks answered Never is a default, not next release", () => {
    const mid = { ...empty, session: { ...session, onMskoolFrom: "2026-12-15" }, answers: { examHeld: "yes" as const, termOneMarks: "never" as const } };
    const s = byKey(mid)["before.termOneMarks"]!;
    expect(s.state).toBe("def");
    expect(s.later).toBe(false);
  });

  it("old exams need no marks when every finished term is left out, unless one was made", () => {
    const mid = { ...empty, studentCount: 9, session: { ...session, onMskoolFrom: "2026-12-15" }, answers: { examHeld: "yes" as const }, pastTermsLeftOut: ["Half-yearly"] };
    expect(byKey(mid)["before.termOneMarks"]).toMatchObject({ state: "def", fact: "Left out of the final result: Half-yearly" });
    expect(byKey({ ...mid, oldExams: 1 })["before.termOneMarks"]).toMatchObject({ state: "todo", fact: "1 exam still waiting for marks" });
  });

  it("Term 1 marks are done once every old exam has its marks", () => {
    const mid = { ...empty, studentCount: 9, session: { ...session, onMskoolFrom: "2026-12-15" }, answers: { examHeld: "yes" as const, termOneMarks: "later" as const } };
    expect(byKey(mid)["before.termOneMarks"]!.state).not.toBe("done");
    expect(byKey({ ...mid, oldExams: 2, oldExamsMarked: 1 })["before.termOneMarks"]).toMatchObject({ fact: "1 exam still waiting for marks" });
    expect(byKey({ ...mid, oldExams: 2, oldExamsMarked: 2 })["before.termOneMarks"]!.state).toBe("done");
  });
});

describe("setup steps: fees already paid", () => {
  const mid = { ...empty, session: { ...session, onMskoolFrom: "2026-12-15" }, answered: true };
  const ready = { ...mid, studentCount: 90, classCount: 3, feePlans: 3, classesPlanned: 3 };

  it("shows for a school that joined partway or already took fees, and nobody else", () => {
    expect(byKey(mid)["before.oldPayments"]).toMatchObject({ midYear: true, counted: true });
    expect(byKey({ ...empty, session, answers: { feesCollected: "yes" as const } })["before.oldPayments"]).toMatchObject({ midYear: false });
    expect(byKey({ ...empty, session })["before.oldPayments"]).toBeUndefined();
  });

  it("waits for students and fee plans", () => {
    expect(byKey(mid)["before.oldPayments"]).toMatchObject({ state: "wait", waitsOn: "Bring in your students" });
    expect(byKey({ ...mid, studentCount: 90 })["before.oldPayments"]!.waitsOn).toBe("Fee plans");
    // One class has its plan and another does not: that one can begin.
    expect(["todo", "next"]).toContain(byKey({ ...mid, studentCount: 90, classesPlanned: 1 })["before.oldPayments"]!.state);
  });

  it("counts the classes, and is done when every one is", () => {
    const at = (classesPaidIn: number) => byKey({ ...ready, classesPaidIn })["before.oldPayments"]!;
    expect(at(0).fact).toBe("Enter what families have paid, then start billing");
    expect(at(1).fact).toBe("1 of 3 classes done");
    expect(at(1).state).not.toBe("done");
    expect(at(3).state).toBe("done");
  });

  it("billing comes after it, until it is skipped", () => {
    expect(byKey(ready)["fees.billing"]).toMatchObject({ state: "wait", waitsOn: "Fees already paid" });
    expect(["todo", "next"]).toContain(byKey(ready, ["before.oldPayments"])["fees.billing"]!.state);
    expect(["todo", "next"]).toContain(byKey({ ...ready, session })["fees.billing"]!.state);
  });

  it("old dues go in the same sheet, so they aren't a second thing to do", () => {
    expect(byKey(ready)["before.oldDues"]).toMatchObject({ state: "def", counted: false });
    expect(byKey({ ...ready, oldDuesStudents: 2 })["before.oldDues"]!.state).toBe("done");
    expect(byKey({ ...ready, session, answers: { oldDues: "yes" as const } })["before.oldDues"]!.state).not.toBe("def");
  });

  it("sits after the fee plans it needs, before billing", () => {
    const order = buildSetupSteps(ready, new Set()).filter((s) => s.module === "fees").map((s) => s.key);
    expect(order.indexOf("before.oldPayments")).toBeGreaterThan(order.indexOf("fees.plans"));
    expect(order.at(-1)).toBe("fees.billing");
  });

  it("is the one way to say fees were paid: the old list shows only where it was used", () => {
    const yes = { ...ready, answers: { feesCollected: "yes" as const } };
    expect(byKey(yes)["before.feesTaken"]).toBeUndefined();
    expect(byKey({ ...yes, takenBeforeCount: 2 })["before.feesTaken"]!.state).toBe("done");
    expect(byKey({ ...yes, takenBeforeCount: 2, billFromStart: true })["before.feesTaken"]).toBeUndefined();
  });
});

describe("setup steps: money from before, for a school that started with the session", () => {
  it("old dues and fees already paid show when answered yes, without the joined-partway tag", () => {
    const start = { ...empty, session, answered: true, answers: { oldDues: "yes" as const, feesCollected: "yes" as const } };
    const s = byKey(start);
    expect(s["before.oldDues"]?.midYear).toBe(false);
    expect(s["before.oldPayments"]).toBeDefined();
    expect(s["before.attendance"]).toBeUndefined();
    const no = byKey({ ...start, answers: { oldDues: "no" as const, feesCollected: "no" as const } });
    expect(no["before.oldDues"]).toBeUndefined();
    expect(no["before.oldPayments"]).toBeUndefined();
  });
});
