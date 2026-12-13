import { describe, expect, it } from "vitest";

import { buildSetupSteps, isMidYear, type SetupFacts } from "./setup-steps";

const empty: SetupFacts = {
  session: null,
  answered: false,
  live: false,
  answers: {},
  school: { phone: false, address: false, admissionFormatSet: false, classTeachersEnabled: false },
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
  feeSettingsSaved: false,
  takenBeforeCount: 0,
  receiptNumberSet: false,
  oldDuesStudents: 0,
  subjectTypeCount: 0,
  gradingScaleCount: 0,
  passRuleCount: 0,
  reportCardDesigns: 0,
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
    expect(s["before.feesTaken"]).toBeDefined();
    expect(s["before.attendance"]!.later).toBe(true);
    expect(s["before.attendance"]!.counted).toBe(false);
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
    const f = { ...empty, session, feePlans: 3, feePlansBilling: 2 };
    expect(byKey(f)["fees.billing"]!.state).not.toBe("done");
    expect(byKey({ ...f, feePlansBilling: 3 })["fees.billing"]!.state).toBe("done");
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
});

describe("setup steps: money from before, for a school that started with the session", () => {
  it("old dues and fees taken show when answered yes, without the joined-partway tag", () => {
    const start = { ...empty, session, answered: true, answers: { oldDues: "yes" as const, feesCollected: "yes" as const } };
    const s = byKey(start);
    expect(s["before.oldDues"]?.midYear).toBe(false);
    expect(s["before.feesTaken"]).toBeDefined();
    expect(s["before.attendance"]).toBeUndefined();
    const no = byKey({ ...start, answers: { oldDues: "no" as const, feesCollected: "no" as const } });
    expect(no["before.oldDues"]).toBeUndefined();
    expect(no["before.feesTaken"]).toBeUndefined();
  });
});
