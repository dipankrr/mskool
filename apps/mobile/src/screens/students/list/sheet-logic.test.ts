import {
  attendanceTile,
  feeTile,
  isGone,
  metaLine,
  mobileDigits,
  sectionChoices,
  sheetActions,
  sheetParents,
  studentName,
  tileLabel,
} from "./sheet-logic";

const student = {
  status: "active",
  enrollmentStatus: "studying" as string | null,
  className: "Class 6" as string | null,
  sectionName: "A" as string | null,
  rollNumber: "1" as string | null,
  admissionNumber: "GV-1728",
  leftOn: null as string | null,
};

describe("studentName", () => {
  it("skips the names a student doesn't have", () => {
    expect(studentName({ firstName: "Aarav", middleName: null, lastName: "Mehta" })).toBe(
      "Aarav Mehta",
    );
    expect(studentName({ firstName: "Aarav", middleName: null, lastName: null })).toBe("Aarav");
  });
});

describe("metaLine", () => {
  it("gives the class and section, roll and admission number", () => {
    expect(metaLine(student)).toBe("Class 6-A, Roll 1, GV-1728");
  });

  it("separates a long section name instead of hyphenating it", () => {
    expect(metaLine({ ...student, sectionName: "Srinivasa Ramanujan" })).toBe(
      "Class 6, Srinivasa Ramanujan, Roll 1, GV-1728",
    );
  });

  it("says when there is no section, or no class", () => {
    expect(metaLine({ ...student, sectionName: null, rollNumber: null })).toBe(
      "Class 6, No section yet, GV-1728",
    );
    expect(metaLine({ ...student, className: null, sectionName: null, rollNumber: null })).toBe(
      "Not in a class, GV-1728",
    );
  });

  it("says a student has left, and when, without section or roll", () => {
    const left = { ...student, status: "inactive", enrollmentStatus: "withdrawn" };
    expect(metaLine({ ...left, leftOn: "2026-05-03" })).toBe("Class 6, Left 3 May 2026, GV-1728");
    expect(metaLine(left)).toBe("Class 6, Left, GV-1728");
    expect(metaLine({ ...left, enrollmentStatus: "graduated" })).toBe(
      "Class 6, Graduated, GV-1728",
    );
  });
});

describe("isGone", () => {
  it("goes by the student or by how the enrolment ended", () => {
    expect(isGone({ status: "active", enrollmentStatus: "studying" })).toBe(false);
    expect(isGone({ status: "active", enrollmentStatus: null })).toBe(false);
    expect(isGone({ status: "inactive", enrollmentStatus: null })).toBe(true);
    expect(isGone({ status: "active", enrollmentStatus: "graduated" })).toBe(true);
  });
});

describe("sheetParents", () => {
  const fromRow = { name: "Rakesh Mehta", relation: "father", phone: "9800000001" };
  const guardian = (id: string, over = {}) => ({
    id,
    firstName: id,
    lastName: null as string | null,
    relation: "uncle",
    phone: "9800000002",
    isPrimary: false,
    endedOn: null as string | null,
    ...over,
  });

  it("shows the row's parent until the list arrives", () => {
    expect(sheetParents(fromRow, undefined)).toEqual([
      { key: "row", name: "Rakesh Mehta", relation: "Father", phone: "9800000001", whatsapp: "9800000001" },
    ]);
    expect(sheetParents(null, undefined)).toEqual([]);
  });

  it("puts the primary parent first and stops at three", () => {
    const list = [guardian("a"), guardian("b"), guardian("c"), guardian("d", { isPrimary: true })];
    expect(sheetParents(fromRow, list).map((p) => p.key)).toEqual(["d", "a", "b"]);
  });

  it("WhatsApps a parent on their own WhatsApp number when one is kept (ADR-096)", () => {
    const [own] = sheetParents(null, [guardian("c", { whatsappPhone: "9123456780" })]);
    expect(own?.whatsapp).toBe("9123456780");
    const [same] = sheetParents(null, [guardian("d", { whatsappPhone: null })]);
    expect(same?.whatsapp).toBe(same?.phone);
  });

  it("leaves out a removed parent, and treats a blank phone as none", () => {
    const list = [guardian("a", { endedOn: "2026-04-01" }), guardian("b", { phone: " " })];
    expect(sheetParents(fromRow, list)).toEqual([
      { key: "b", name: "b", relation: "Uncle", phone: null, whatsapp: null },
    ]);
  });
});

describe("feeTile", () => {
  const months = [
    { label: "Oct", state: "paid" as const },
    { label: "Nov", state: "overdue" as const },
    { label: "Dec", state: "due" as const },
  ];

  it("gives the amount at once, and which months are late once fees load", () => {
    expect(feeTile({ amount: "3000.00" }, null)).toMatchObject({
      value: "₹3,000",
      label: "Fees due",
      tone: "critical",
      sub: null,
    });
    expect(feeTile({ amount: "3000.00" }, { hasPlan: true, months })).toMatchObject({
      tone: "critical",
      sub: "Nov overdue",
    });
  });

  it("is amber when the money is due but not late", () => {
    expect(feeTile({ amount: "500.00" }, { hasPlan: true, months: months.slice(2) })).toMatchObject(
      {
        tone: "caution",
        sub: "Due this month",
      },
    );
  });

  it("tells paid up apart from never billed", () => {
    expect(
      feeTile({ amount: "0.00" }, { hasPlan: true, months: months.slice(0, 1) }),
    ).toMatchObject({
      value: "Nothing due",
      sub: "1 of 1 months paid",
    });
    expect(feeTile({ amount: "0.00" }, { hasPlan: false, months: [] })).toMatchObject({
      value: "No fee plan",
      tone: "quiet",
    });
  });

  it("isn't drawn without permission", () => {
    expect(feeTile(null, null)).toBeNull();
  });
});

describe("attendanceTile", () => {
  const base = {
    percent: 94 as number | null,
    todayStatus: "present" as string | null,
    canRead: true,
    gone: false,
  };

  it("shows the percentage, with today under it", () => {
    expect(attendanceTile(base)).toMatchObject({
      value: "94%",
      sub: "Present today",
      subTone: "quiet",
    });
    const absent = attendanceTile({ ...base, todayStatus: "absent" });
    expect(absent).toMatchObject({ sub: "Absent today", subTone: "critical" });
    expect(tileLabel(absent!)).toBe("Attendance, 94%, Absent today");
    expect(attendanceTile({ ...base, todayStatus: null })).toMatchObject({
      sub: "Today not marked",
    });
  });

  it("keeps a real zero apart from nothing marked", () => {
    expect(attendanceTile({ ...base, percent: 0 })).toMatchObject({ value: "0%" });
    expect(attendanceTile({ ...base, percent: null, todayStatus: null })).toMatchObject({
      value: "Not marked yet",
      tone: "quiet",
      sub: null,
    });
  });

  it("isn't drawn without permission or after leaving", () => {
    expect(attendanceTile({ ...base, canRead: false })).toBeNull();
    expect(attendanceTile({ ...base, gone: true })).toBeNull();
  });
});

describe("sheetActions", () => {
  const can = {
    update: true,
    enrol: true,
    enrolUpdate: true,
    leave: true,
    collect: true,
    statement: true,
    idCard: true,
    portal: true,
  };
  const none = Object.fromEntries(Object.keys(can).map((key) => [key, false])) as typeof can;
  const studying = {
    gone: false,
    graduated: false,
    enrolled: true,
    hasSection: true,
    hasParent: true,
    owes: false,
    hasFeePlan: true as boolean | null,
    can,
  };

  it("offers every job for a student in class, leaving last", () => {
    expect(sheetActions(studying)).toEqual([
      "collect",
      "idCard",
      "edit",
      "photo",
      "roll",
      "move",
      "parent",
      "portal",
      "slip",
      "statement",
      "leaving",
    ]);
  });

  it("offers only what the viewer may do", () => {
    expect(sheetActions({ ...studying, can: none })).toEqual([]);
    expect(sheetActions({ ...studying, can: { ...none, collect: true } })).toEqual(["collect"]);
  });

  it("starts with a class for someone not enrolled", () => {
    expect(sheetActions({ ...studying, enrolled: false, hasSection: false })).toEqual([
      "enrol",
      "edit",
      "photo",
      "parent",
      "portal",
      "slip",
    ]);
  });

  it("doesn't repeat Add parent when the empty parent row has it", () => {
    expect(sheetActions({ ...studying, hasParent: false })).not.toContain("parent");
  });

  it("leaves fee jobs out until there is a fee plan", () => {
    const jobs = sheetActions({ ...studying, hasFeePlan: false });
    expect(jobs).not.toContain("collect");
    expect(jobs).not.toContain("statement");
  });

  it("keeps only the closing jobs once they've left", () => {
    const left = { ...studying, gone: true };
    expect(sheetActions(left)).toEqual(["rejoin", "edit", "statement"]);
    expect(sheetActions({ ...left, owes: true })[0]).toBe("collect");
    expect(sheetActions({ ...left, graduated: true })).not.toContain("rejoin");
  });
});

describe("mobileDigits", () => {
  it("finds the ten digits of an Indian mobile, however it was typed", () => {
    expect(mobileDigits("+91 98300-12345")).toBe("9830012345");
    expect(mobileDigits("09830012345")).toBe("9830012345");
    expect(mobileDigits("9130012345")).toBe("9130012345");
  });

  it("gives nothing for a landline, which has no WhatsApp", () => {
    expect(mobileDigits("033 2465 1234")).toBeNull();
  });
});

describe("sectionChoices", () => {
  const sections = [
    { id: "a", name: "A", classId: "six" },
    { id: "b", name: "B", classId: "six" },
    { id: "c", name: "A", classId: "seven" },
  ];

  it("lists one class's sections with how many students each holds", () => {
    expect(
      sectionChoices(
        sections,
        [
          { sectionId: "a", count: 21 },
          { sectionId: null, count: 2 },
        ],
        "six",
      ),
    ).toEqual([
      { id: "a", name: "A", detail: "21 students" },
      { id: "b", name: "B", detail: "No students yet" },
    ]);
  });

  it("never claims a section is empty before the counts arrive", () => {
    expect(sectionChoices(sections, undefined, "seven")).toEqual([
      { id: "c", name: "A", detail: null },
    ]);
  });
});
