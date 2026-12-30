import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  academicYears,
  classSubjectMappings,
  notificationEvents,
  sectionTeacherAssignments,
  sections,
  studentAssignments,
  studentEnrollments,
  studentPortalAccess,
  students,
  subjectTypes,
  subjects,
  user,
} from "@repo/db/schema";
import { academicService, organizationService, todayInIst } from "@repo/services";
import { and, eq } from "drizzle-orm";
import { appRouter } from "../router";
import { ensureStaffFor, findOrCreateAssignment, syncDefaultPermissions } from "./world";

/**
 * A small school of its own for the homework suites, new on every run, with
 * the people whose reach is easy to get wrong (ADR-129):
 *
 *   maths      teaches Maths in 6A and 6B
 *   physics    teaches Physics in 6A
 *   classT     class teacher of 6A, and teaches Maths in 7A
 *   classOnly  class teacher of 6B, teaches nothing
 *   principal  principal, and teaches Physics in 6B
 *   head       principal who teaches nothing
 *   admin      org admin
 *
 * Children: asha and ravi in 6A, mina in 6B, tuli in 7A, each with a family.
 */

export type Call = (path: string, input: unknown) => Promise<any>;

export function callerFor(userId: string): Call {
  const inner = (appRouter as unknown as { createCaller: (ctx: unknown) => Record<string, unknown> }).createCaller({
    db,
    session: { user: { id: userId } },
    req: { headers: {} },
    res: {},
  });
  return (path, input) => {
    const fn = path.split(".").reduce<any>((acc, key) => acc?.[key], inner);
    if (typeof fn !== "function") return Promise.reject(new Error(`no router path "${path}"`));
    return fn(input);
  };
}

export async function refusal(promise: Promise<unknown>): Promise<{ code: string; message: string }> {
  try {
    await promise;
  } catch (cause) {
    const e = cause as { code?: string; message?: string };
    return { code: e.code ?? "?", message: e.message ?? "" };
  }
  throw new Error("expected the call to be refused");
}

export const hoursAhead = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

const PEOPLE = ["maths", "physics", "classT", "classOnly", "principal", "head", "admin"] as const;
const KIDS = [
  ["asha", "6A"],
  ["ravi", "6A"],
  ["mina", "6B"],
  ["tuli", "7A"],
] as const;
type Person = (typeof PEOPLE)[number];
type Kid = (typeof KIDS)[number][0];

export async function buildHomeworkSchool(run: string) {
  const org = await organizationService.createOrganization({ name: run, legalName: `${run} Trust`, slug: run });
  await syncDefaultPermissions(org.id);
  const school = await organizationService.createSchool(org.id, { name: run, legalName: run, code: "HWS", board: "cbse", classTeachersEnabled: true } as Parameters<typeof organizationService.createSchool>[1]);
  const t = { organizationId: org.id, schoolId: school.id };
  const scope: DataScope = { ...t, classId: null, sectionId: null };

  const today = todayInIst();
  const start = `${Number(today.slice(0, 4)) - 1}-04-01`;
  const end = `${Number(today.slice(0, 4)) + 1}-03-31`;
  const [year] = await db
    .insert(academicYears)
    .values({ ...t, name: "Now", startDate: start, endDate: end, originalEndDate: end, status: "upcoming" })
    .returning();
  await academicService.setCurrentAcademicYear(scope, year!.id);

  const [type] = await db.insert(subjectTypes).values({ ...t, name: "Main" }).returning();
  const subjectRows = await db
    .insert(subjects)
    .values(["Maths", "Physics"].map((name) => ({ ...t, name })))
    .returning();
  const subject = {
    maths: subjectRows.find((s) => s.name === "Maths")!.id,
    physics: subjectRows.find((s) => s.name === "Physics")!.id,
  };

  const section = {} as Record<"6A" | "6B" | "7A", string>;
  const classOf = {} as Record<"6A" | "6B" | "7A", string>;
  for (const [order, names] of [[6, ["A", "B"]], [7, ["A"]]] as const) {
    const classId = (await academicService.createClass(scope, { name: `Class ${order}`, numericOrder: order })).id;
    for (const name of names) {
      await academicService.createSection(scope, { academicYearId: year!.id, classId, name });
      classOf[`${order}${name}` as "6A"] = classId;
    }
    for (const s of await db.select().from(sections).where(eq(sections.classId, classId))) {
      section[`${order}${s.name}` as "6A"] = s.id;
    }
    await db.insert(classSubjectMappings).values(
      Object.values(subject).map((subjectId) => ({ ...t, academicYearId: year!.id, classId, subjectId, subjectTypeId: type!.id })),
    );
  }

  const login = async (name: string) => {
    const [u] = await db
      .insert(user)
      .values({ id: `${name}-${run}`, name, email: `${name}-${run}@homework.test`.toLowerCase(), emailVerified: true, createdAt: new Date(), updatedAt: new Date() })
      .returning();
    return u!.id;
  };
  const people = {} as Record<Person, string>;
  for (const p of PEOPLE) people[p] = await login(p);

  const role = (who: Person, roleType: string, scopeType: string, scopeId: string) =>
    findOrCreateAssignment({ userId: people[who], organizationId: org.id, roleType, scopeType, scopeId } as Parameters<typeof findOrCreateAssignment>[0]);
  /** What assigning a teacher does: the fact, and the section-level grant (ADR-068). */
  const teaches = async (who: Person, at: "6A" | "6B" | "7A", subjectId: string | null) => {
    const kind = subjectId ? ("subject_teacher" as const) : ("class_teacher" as const);
    await db.insert(sectionTeacherAssignments).values({
      ...t,
      sectionId: section[at],
      academicYearId: year!.id,
      staffId: await ensureStaffFor(org.id, school.id, people[who]),
      role: kind,
      subjectId,
    });
    await role(who, kind, "section", section[at]);
  };
  await teaches("maths", "6A", subject.maths);
  await teaches("maths", "6B", subject.maths);
  await teaches("physics", "6A", subject.physics);
  await teaches("classT", "6A", null);
  await teaches("classT", "7A", subject.maths);
  await teaches("classOnly", "6B", null);
  await teaches("principal", "6B", subject.physics);
  await role("principal", "principal", "school", school.id);
  await role("head", "principal", "school", school.id);
  await role("admin", "org_admin", "org", org.id);

  const kid = {} as Record<Kid, string>;
  const enrollment = {} as Record<Kid, string>;
  const family = {} as Record<Kid, string>;
  let n = 0;
  /** A child already in the class, as if admitted before anything here happened. */
  const addKid = async (name: string, at: "6A" | "6B" | "7A") => {
    const [s] = await db
      .insert(students)
      .values({ ...t, admissionNumber: `${run}-${++n}`, firstName: name, lastName: "Das", dateOfBirth: "2014-01-01", gender: "other" as const })
      .returning();
    const [e] = await db
      .insert(studentEnrollments)
      .values({ ...t, studentId: s!.id, academicYearId: year!.id, classId: classOf[at], sectionId: section[at], rollNumber: String(n), enrollmentDate: start, enrollmentStatus: "studying" as const })
      .returning();
    const userId = await login(`family-${name}`);
    await db.insert(studentPortalAccess).values({ userId, studentId: s!.id, isActive: true });
    return { studentId: s!.id, enrollmentId: e!.id, userId };
  };
  for (const [name, at] of KIDS) {
    const k = await addKid(name, at);
    kid[name] = k.studentId;
    enrollment[name] = k.enrollmentId;
    family[name] = k.userId;
  }

  const at = { organizationId: org.id, schoolId: school.id };
  const callers = Object.fromEntries(PEOPLE.map((p) => [p, callerFor(people[p])])) as Record<Person, Call>;

  return {
    ...at,
    run,
    scope,
    yearId: year!.id,
    subject,
    section,
    classOf,
    people,
    kid,
    enrollment,
    family,
    addKid,
    as: callers,
    pair: (where: "6A" | "6B" | "7A", what: "maths" | "physics" = "maths") => ({
      sectionId: section[where],
      subjectId: subject[what],
    }),
    /** Gives (or drafts) a homework through the real router. */
    give: (who: Person, title: string, where: ("6A" | "6B" | "7A")[], extra: Record<string, unknown> = {}, what: "maths" | "physics" = "maths") =>
      callers[who]("homework.create", {
        organizationId: org.id,
        kind: "homework",
        subjectId: subject[what],
        sectionId: section[where[0]!],
        sectionIds: where.map((x) => section[x]),
        title,
        comesBack: "brought",
        gradingMode: "none",
        dueAt: hoursAhead(20),
        give: true,
        ...extra,
      }),
    /** One child's row on a homework. */
    row: async (homeworkId: string, who: Kid | { enrollmentId: string }) => {
      const id = typeof who === "string" ? enrollment[who] : who.enrollmentId;
      const [r] = await db
        .select()
        .from(studentAssignments)
        .where(and(eq(studentAssignments.assignmentId, homeworkId), eq(studentAssignments.studentEnrollmentId, id)));
      return r;
    },
    events: (kind: string, sourceId: string) =>
      db
        .select()
        .from(notificationEvents)
        .where(and(eq(notificationEvents.organizationId, org.id), eq(notificationEvents.kind, kind), eq(notificationEvents.sourceId, sourceId))),
  };
}

export type HomeworkSchool = Awaited<ReturnType<typeof buildHomeworkSchool>>;
