import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * THE WEB DESK'S HOME (ADR-106), against real Postgres and through the router:
 *
 *   - timetable: the running version, never the draft; lessons by the clock;
 *     who is away, and only for people who may see staff attendance;
 *   - school: boys and girls, each month's end, sections, staff only with
 *     `staff:read`;
 *   - another school's caller is refused.
 *
 * Nothing is deleted. One branch per run.
 */
vi.setConfig({ testTimeout: 60_000 });

import type { DataScope } from "@repo/authz";
import { invalidateUserAuthCache } from "@repo/authz";
import { addDays, weekdayOf, type TimetableSetup } from "@repo/contracts/timetable";
import { db } from "@repo/db";
import { academicYears, classSubjectMappings, staff, staffAttendanceMarks, staffLeaves, staffLeaveTypes, studentEnrollments, students, subjects } from "@repo/db/schema";
import { academicService, todayInIst } from "@repo/services";
import { eq } from "drizzle-orm";
import { appRouter } from "../router";
import { findOrCreateAssignment, findOrCreateOrganization, findOrCreateSchool, findOrCreateUser, syncDefaultPermissions } from "./world";

const RUN = randomUUID().slice(0, 8);
const TODAY = todayInIst();
const callerOf = (userId: string) => appRouter.createCaller({ session: { user: { id: userId } } } as never);
type Caller = ReturnType<typeof callerOf>;

let admin: Caller;
let teacher: Caller;
let accountant: Caller;
let stranger: Caller;
let args: { organizationId: string; schoolId: string; academicYearId: string };
let own: { organizationId: string; schoolId: string };
let a: string;
let b: string;
let sixId: string;
let sevenId: string;
let maths: string;
const person = {} as Record<"Rita" | "Sen" | "Tara", string>;
let leaveTypeId: string;

const P = (min: number) => ({ k: "P" as const, min });
const DAY = { start: 480, rows: [P(40), P(40), { k: "B" as const, name: "Tiffin", min: 20 }, P(40), P(40)] };

beforeAll(async () => {
  const org = await findOrCreateOrganization(`hd-${RUN}`, `Home desk ${RUN}`);
  await syncDefaultPermissions(org.id);
  const school = await findOrCreateSchool(org.id, `HD${RUN}`.slice(0, 20), `Home desk ${RUN}`);
  const other = await findOrCreateSchool(org.id, `HE${RUN}`.slice(0, 20), `Home other ${RUN}`);
  const user = async (name: string, roleType: string, scopeId: string, scopeType = "school") => {
    const u = await findOrCreateUser(`hd-${name}-${RUN}`);
    await findOrCreateAssignment({ userId: u.id, organizationId: org.id, roleType, scopeType, scopeId } as never);
    await invalidateUserAuthCache(u.id);
    return u.id;
  };
  admin = callerOf(await user("admin", "org_admin", org.id, "org"));
  accountant = callerOf(await user("acct", "accountant", school.id));
  stranger = callerOf(await user("other", "principal", other.id));

  const scope = { organizationId: org.id, schoolId: school.id, classId: null, sectionId: null } as DataScope;
  own = { organizationId: org.id, schoolId: school.id };
  const year = await academicService.createAcademicYear(scope as never, { name: `HD ${RUN}`, startDate: addDays(TODAY, -100), endDate: addDays(TODAY, 200) });
  await db.update(academicYears).set({ isCurrent: true }).where(eq(academicYears.id, year.id));
  args = { ...own, academicYearId: year.id };
  sixId = (await academicService.createClass(scope as never, { name: "Class 6", numericOrder: 6 })).id;
  sevenId = (await academicService.createClass(scope as never, { name: "Class 7", numericOrder: 7 })).id;
  a = (await academicService.createSection(scope as never, { name: "A", classId: sixId, academicYearId: year.id })).id;
  b = (await academicService.createSection(scope as never, { name: "A", classId: sevenId, academicYearId: year.id })).id;

  const [m] = await db.insert(subjects).values({ ...own, name: "Maths" }).returning();
  maths = m!.id;
  await db.insert(classSubjectMappings).values([sixId, sevenId].map((classId, i) => ({ ...own, classId, academicYearId: year.id, subjectId: maths, sequenceNumber: i })));
  for (const name of ["Rita", "Sen", "Tara"] as const) {
    const userId = name === "Rita" ? await user("rita", "subject_teacher", a, "section") : null;
    if (userId) teacher = callerOf(userId);
    const [row] = await db.insert(staff).values({ ...own, employeeCode: `HD-${RUN}-${name}`, firstName: name, lastName: "Roy", teachesClasses: name !== "Tara", userId }).returning();
    person[name] = row!.id;
  }
  const [type] = await db.insert(staffLeaveTypes).values({ ...own, name: "Casual", daysPerYear: "12" } as never).returning();
  leaveTypeId = type!.id;
});

describe("home.timetable", () => {
  const read = (who: Caller, date = TODAY) => who.home.timetable({ ...args, date });
  const cell = (sectionId: string, period: number, staffId: string | null, staff2Id: string | null = null) => ({
    ownerId: sectionId,
    weekday: weekdayOf(TODAY),
    period,
    lesson: { subjectId: maths, label: null, staffId, staff2Id, jointId: null },
  });
  const cellsOf = (out: Awaited<ReturnType<typeof read>>, sectionId: string) =>
    out.sections.find((s) => s.sectionId === sectionId)!.lessons.map((l) => `${l.a} ${l.what ?? "-"} ${l.teachers.map((t) => t.name.split(" ")[0] + (t.away ? "!" : "")).join("+")}`.trim());

  it("a draft is not shown; the published version is, by the clock", async () => {
    const setup: TimetableSetup = {
      timings: [{ id: randomUUID(), name: "Day", days: Array.from({ length: 7 }, () => DAY) }],
      sectionTimings: {},
      exceptions: [],
      groups: [],
    };
    setup.sectionTimings = { [a]: setup.timings[0]!.id, [b]: setup.timings[0]!.id };
    const saved = await admin.timetable.save({
      ...args, saveId: randomUUID(), baseRevision: 0, setup,
      cells: [cell(a, 0, person.Rita), cell(a, 3, person.Rita, person.Sen), cell(b, 1, person.Rita), cell(b, 2, null), cell(b, 3, person.Tara)],
    });
    expect(await read(admin)).toEqual({ date: TODAY, published: false, sections: [] });

    await admin.timetable.publish({ ...args, revision: saved.revision, effectiveFrom: TODAY, endAssignmentIds: [] });
    // A later draft edit stays out of sight until it is published.
    await admin.timetable.save({ ...args, saveId: randomUUID(), baseRevision: saved.revision, cells: [cell(a, 0, person.Tara)] });

    const out = await read(admin);
    expect(out.published).toBe(true);
    expect(out.sections.map((s) => s.className)).toEqual(["Class 6", "Class 7"]);
    expect(cellsOf(out, a)).toEqual(["480 Maths Rita", "520 -", "580 -", "620 Maths Rita+Sen"]);
    expect(cellsOf(out, b)).toEqual(["480 -", "520 Maths Rita", "580 Maths", "620 Maths Tara"]);
    expect(out.sections[0]!.breaks).toEqual([{ name: "Tiffin", a: 560, b: 580 }]);
    expect((await read(admin, addDays(TODAY, -1))).published).toBe(false);
  });

  it("a half-day leave covers its half, a mark for the day wins over a leave", async () => {
    const leave = { ...own, staffId: person.Rita, typeId: leaveTypeId, fromDate: TODAY, toDate: TODAY };
    const [half] = await db.insert(staffLeaves).values({ ...leave, half: "first" }).returning();
    expect(cellsOf(await read(admin), a)).toEqual(["480 Maths Rita!", "520 -", "580 -", "620 Maths Rita+Sen"]);
    expect(cellsOf(await read(admin), b)[1]).toBe("520 Maths Rita!");

    await db.update(staffLeaves).set({ cancelledAt: new Date() }).where(eq(staffLeaves.id, half!.id));
    expect(cellsOf(await read(admin), a)[0]).toBe("480 Maths Rita");

    await db.insert(staffLeaves).values(leave);
    expect(cellsOf(await read(admin), a)[3]).toBe("620 Maths Rita!+Sen");
    const mark = { ...own, staffId: person.Rita, date: TODAY };
    await db.insert(staffAttendanceMarks).values({ ...mark, status: "present" } as never);
    expect(cellsOf(await read(admin), a)[0]).toBe("480 Maths Rita");
    await db.update(staffAttendanceMarks).set({ status: "absent" }).where(eq(staffAttendanceMarks.staffId, person.Rita));
    expect(cellsOf(await read(admin), a)[0]).toBe("480 Maths Rita!");
  });

  it("a teacher sees her own periods and never who is away; another school is refused", async () => {
    const out = await read(teacher);
    const mine = out.sections.flatMap((s) => s.lessons.filter((l) => l.teachers.some((t) => t.isMe)).map((l) => `${s.className} ${l.a}`));
    expect(mine).toEqual(["Class 6 480", "Class 6 620", "Class 7 520"]);
    expect(out.sections.flatMap((s) => s.lessons).flatMap((l) => l.teachers).some((t) => t.away)).toBe(false);
    await expect(read(stranger)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("home.school", () => {
  it("counts who is on the roll now and at each month's end", async () => {
    const monthOf = (iso: string) => iso.slice(0, 7);
    const early = addDays(TODAY, -95);
    const add = async (n: number, gender: "male" | "female", classId: string, sectionId: string | null, enrollmentDate: string, left?: string) => {
      const [s] = await db.insert(students).values({ ...own, admissionNumber: `HD-${RUN}-${n}`, firstName: `Kid${n}`, lastName: "Das", gender, dateOfBirth: "2014-01-01" } as never).returning();
      await db.insert(studentEnrollments).values({
        ...args, studentId: s!.id, classId, sectionId, enrollmentDate, enrollmentStatus: left ? "withdrawn" : "studying", ...(left ? { leftOn: left } : {}),
      } as never);
      return s!.id;
    };
    await add(1, "male", sixId, a, early);
    await add(2, "female", sixId, a, early);
    await add(3, "female", sevenId, b, TODAY);
    await add(4, "male", sevenId, null, early);
    await add(5, "male", sixId, a, early, TODAY);

    const out = await admin.home.school(args);
    expect(out.students).toEqual({ total: 4, boys: 2, girls: 2, other: 0 });
    expect(out.left).toBe(1);
    expect(out.sections.map((s) => [s.className, s.students])).toEqual([["Class 6", 2], ["Class 7", 1]]);
    expect(out.byMonth.at(-1)).toEqual({ month: monthOf(TODAY), students: 4 });
    // Before this month: the three who came early and the one who had not left yet.
    expect(out.byMonth.at(-2)).toEqual({ month: monthOf(addDays(`${monthOf(TODAY)}-01`, -1)), students: 4 });
    expect(out.byMonth[0]!.month).toBe(monthOf(addDays(TODAY, -100)));
    expect(out.admitted).toHaveLength(4);
    expect(out.admitted.map((x) => x.name)).not.toContain("Kid5 Das");
    expect(out.staff).toEqual({ teaching: 2, office: 1, notJoined: 2 });
  });

  it("an accountant gets no staff figures without the permission, and strangers get nothing", async () => {
    const out = await accountant.home.school(args);
    expect(out.students.total).toBe(4);
    expect(out.staff).toBeNull();
    await expect(stranger.home.school(args)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(stranger.home.fees(args)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await accountant.home.fees(args))?.month).toBe(TODAY.slice(0, 7));
  });
});
