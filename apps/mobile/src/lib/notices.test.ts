import type { NoticeOptions } from "@repo/contracts";

import {
  NOBODY,
  acceptFiles,
  alertWaitsForMorning,
  audienceLine,
  audienceOf,
  classOn,
  groupMessage,
  midSentence,
  noticeTime,
  pickFrom,
  pickedLabels,
  publishAtOf,
  reachLines,
  rowLine,
  sendKind,
  startingPick,
  startingWhen,
  toggleClass,
  toggleSection,
  toggleWholeSchool,
  viewsFor,
} from "./notices";

const seven = { id: "c7", name: "Class 7", whole: true, sections: [{ id: "7a", name: "A" }, { id: "7b", name: "B" }, { id: "7c", name: "C" }] };
const eight = { id: "c8", name: "Class 8", whole: true, sections: [{ id: "8a", name: "A" }] };
const office: NoticeOptions = { mayWholeSchool: true, mayStaff: true, needsApproval: false, hasSession: true, classes: [seven, eight] };
const teacher: NoticeOptions = {
  mayWholeSchool: false,
  mayStaff: false,
  needsApproval: false,
  hasSession: true,
  classes: [{ ...seven, whole: false, sections: [seven.sections[0]!] }],
};

describe("who gets it", () => {
  it("picks a teacher's only section, and nothing for the office", () => {
    expect(startingPick(teacher).sectionIds).toEqual(["7a"]);
    expect(startingPick({ ...office, classes: [eight] })).toEqual(NOBODY);
    expect(startingPick({ ...teacher, classes: [...teacher.classes, { ...eight, whole: false }] })).toEqual(NOBODY);
  });

  it("swaps between the whole school and classes", () => {
    const picked = toggleClass(toggleWholeSchool(NOBODY), seven);
    expect(picked).toEqual({ ...NOBODY, classIds: ["c7"] });
    expect(toggleWholeSchool(picked)).toEqual({ ...NOBODY, wholeSchool: true });
  });

  it("keeps the other sections when one leaves a whole class", () => {
    const picked = toggleSection({ ...NOBODY, classIds: ["c7"] }, seven, "7b");
    expect(picked).toEqual({ ...NOBODY, sectionIds: ["7a", "7c"] });
    expect(toggleClass(picked, seven)).toEqual({ ...NOBODY, classIds: ["c7"] });
  });

  it("picks a teacher's own sections for a class they may not pick whole", () => {
    const own = teacher.classes[0]!;
    const picked = toggleClass(NOBODY, own);
    expect(picked).toEqual({ ...NOBODY, sectionIds: ["7a"] });
    expect(classOn(picked, own)).toBe(true);
    expect(toggleClass(picked, own)).toEqual(NOBODY);
  });

  it("drops what an editor can't pick", () => {
    const notice = { audience: { toFamilies: true, toStaff: true, wholeSchool: false }, picked: { classIds: ["c7"], sectionIds: ["7a", "9z"] } };
    expect(pickFrom(notice, teacher)).toEqual({ ...NOBODY, sectionIds: ["7a"] });
  });

  it("is null with nobody, and never sends classes with no families", () => {
    expect(audienceOf(NOBODY)).toBeNull();
    expect(audienceOf({ ...NOBODY, staff: true })).toEqual({ toFamilies: false, toStaff: true, wholeSchool: false, classIds: [], sectionIds: [] });
  });

  it("says it in words", () => {
    const labels = pickedLabels({ ...NOBODY, classIds: ["c8"], sectionIds: ["7a", "7b"] }, office);
    expect(labels).toEqual(["Class 7 A", "Class 7 B", "Class 8"]);
    const a = { toFamilies: true, toStaff: false, wholeSchool: false, labels };
    expect(audienceLine(a)).toBe("Class 7 A, Class 7 B and 1 more");
    expect(audienceLine({ ...a, wholeSchool: true, labels: [], toStaff: true })).toBe("Whole school, all staff");
    expect(audienceLine({ ...a, toFamilies: false, labels: [], toStaff: true })).toBe("All staff");
    expect(audienceLine({ ...a, toFamilies: false, labels: [] })).toBeNull();
  });
});

describe("reach", () => {
  it("names those who miss out", () => {
    const families = { toFamilies: true, toStaff: false };
    expect(reachLines({ students: 38, studentsWithApp: 31, staff: 0 }, families)).toEqual({
      lines: ["38 students, 31 have the app"],
      missing: "The 7 without the app won't get it.",
    });
    expect(reachLines({ students: 5, studentsWithApp: 5, staff: 9 }, { toFamilies: true, toStaff: true })).toEqual({
      lines: ["5 students, all have the app", "9 staff"],
      missing: null,
    });
  });
});

describe("when", () => {
  it("starts a new one at now, with tomorrow at 8 ready", () => {
    const when = startingWhen(null, new Date(2026, 11, 31, 15, 0));
    expect(when).toEqual({ later: false, day: "2027-01-01", time: "08:00" });
    expect(publishAtOf(when)).toBeNull();
  });

  it("keeps a future time and drops one that has passed", () => {
    const now = new Date(2026, 11, 28, 15, 0);
    const at = new Date(2026, 11, 30, 9, 5).toISOString();
    const when = startingWhen(at, now);
    expect(when).toEqual({ later: true, day: "2026-12-30", time: "09:05" });
    expect(publishAtOf(when)).toBe(at);
    expect(startingWhen(new Date(2026, 11, 1).toISOString(), now).later).toBe(false);
  });

  it("holds alerts from 22:00 to 07:00 India time", () => {
    const ist = (time: string) => new Date(`2026-12-28T${time}:00+05:30`);
    expect(alertWaitsForMorning(ist("21:59"))).toBe(false);
    expect(alertWaitsForMorning(ist("22:00"))).toBe(true);
    expect(alertWaitsForMorning(ist("00:30"))).toBe(true);
    expect(alertWaitsForMorning(ist("06:59"))).toBe(true);
    expect(alertWaitsForMorning(ist("07:00"))).toBe(false);
    // The instant decides, however its zone is written.
    expect(alertWaitsForMorning(new Date("2026-12-28T17:00:00Z"))).toBe(true);
    expect(alertWaitsForMorning(new Date("2026-12-28T05:00:00Z"))).toBe(false);
  });

  it("reads near days as words", () => {
    const now = new Date(2026, 11, 28, 15, 0);
    expect(noticeTime(new Date(2026, 11, 28, 10, 30).toISOString(), now)).toBe("Today, 10:30 am");
    expect(noticeTime(new Date(2026, 11, 27, 16, 0).toISOString(), now)).toBe("Yesterday, 4:00 pm");
    expect(noticeTime(new Date(2026, 11, 21, 8, 0).toISOString(), now)).toBe("Mon 21 Dec, 8:00 am");
    expect(noticeTime(new Date(2025, 11, 21, 8, 0).toISOString(), now)).toBe("21 Dec 2025, 8:00 am");
    expect(midSentence("Tomorrow, 8:00 am")).toBe("tomorrow, 8:00 am");
    expect(midSentence("Mon 21 Dec, 8:00 am")).toBe("Mon 21 Dec, 8:00 am");
  });
});

describe("the button", () => {
  const base = { editing: null, needsApproval: false, later: false };
  it("says what the server will do", () => {
    expect(sendKind(base)).toBe("now");
    expect(sendKind({ ...base, later: true })).toBe("schedule");
    expect(sendKind({ ...base, needsApproval: true, later: true })).toBe("approval");
    expect(sendKind({ ...base, editing: { state: "sent", mine: true } })).toBe("save");
    expect(sendKind({ ...base, needsApproval: true, editing: { state: "returned", mine: true } })).toBe("approval");
    expect(sendKind({ ...base, needsApproval: true, editing: { state: "waiting", mine: true } })).toBe("save");
    expect(sendKind({ ...base, editing: { state: "waiting", mine: false } })).toBe("save");
    // Approval was switched off while it waited: saving sends it.
    expect(sendKind({ ...base, editing: { state: "waiting", mine: true } })).toBe("now");
    expect(sendKind({ ...base, later: true, editing: { state: "scheduled", mine: true } })).toBe("save");
    expect(sendKind({ ...base, editing: { state: "scheduled", mine: true } })).toBe("now");
  });
});

it("gives lists only to those who can fill them", () => {
  expect(viewsFor({ write: false, approve: false })).toEqual(["all"]);
  expect(viewsFor({ write: true, approve: false })).toEqual(["all", "mine", "scheduled", "need_answer"]);
  expect(viewsFor({ write: true, approve: true })).toContain("to_approve");
});

it("takes what fits and says why the rest stayed out", () => {
  const small = { sizeBytes: 100 };
  const big = { sizeBytes: 9 * 1024 * 1024 };
  expect(acceptFiles([small, small], 4)).toEqual({ take: [small], message: "A notice takes up to 5 files." });
  expect(acceptFiles([big, small], 0)).toEqual({ take: [small], message: "Each file can be up to 8 MB." });
  expect(acceptFiles([small], 0).message).toBeNull();
});

it("leaves the writer's name off their own row and keeps the time in one piece", () => {
  const now = new Date(2026, 11, 28, 15, 0);
  const row = {
    audience: { toFamilies: true, toStaff: false, wholeSchool: true, labels: [] },
    mine: false,
    authorName: "Farah Khan",
    publishAt: new Date(2026, 11, 29, 8, 0).toISOString(),
    createdAt: now.toISOString(),
    state: "scheduled" as const,
  };
  expect(rowLine(row, now)).toBe("Whole school · Farah Khan · goes tomorrow,\u00a08:00\u00a0am");
  expect(rowLine({ ...row, mine: true, state: "sent", publishAt: null }, now)).toBe("Whole school · Today,\u00a03:00\u00a0pm");
});

it("writes a group message", () => {
  expect(groupMessage({ title: "Holiday ", body: "School is closed." }, "Test School")).toBe("*Holiday*\n\nSchool is closed.\n\nTest School");
});
