import type { PortalChildDetails } from "@repo/contracts";
import { db } from "@repo/db";
import {
  academicYears,
  classes,
  schools,
  sections,
  sectionTeacherAssignments,
  staff,
  staffPhotos,
  studentEnrollments,
  studentPhotos,
  students,
} from "@repo/db/schema";
import { and, desc, eq, inArray } from "drizzle-orm";

import { assignmentIsCurrent } from "./assignment-access.service";
import { todayInIst } from "./enrollment-status";
import { schoolLogos } from "./school-logo";
import { refuse } from "./service-error";
import { storageService } from "./storage.service";

/**
 * The family-read entry point (ADR-062). Every `portal*` read for one child
 * starts here, and it answers two questions in one place:
 *
 * 1. **Is this child this login's?** The owned list comes from the session's
 *    portal-access rows (`ctx.studentIds`). A child outside it is refused
 *    NOT_FOUND, never FORBIDDEN, so a family cannot probe which ids exist.
 * 2. **Which school and year?** Always from the child's enrolment, never from
 *    the session: one login can cover children in different schools, even
 *    different organisations. No `academicYearId`: the current year's
 *    enrolment, else the latest one.
 */
export type PortalChild = {
  studentId: string;
  organizationId: string;
  schoolId: string;
  academicYearId: string;
  enrollmentId: string;
  enrollmentStatus: string;
  classId: string;
  className: string;
  sectionId: string | null;
  sectionName: string | null;
  rollNumber: string | null;
  firstName: string;
  middleName: string | null;
  lastName: string;
  year: { name: string; startDate: string; endDate: string; isCurrent: boolean };
};

const NOT_FOUND_MESSAGE = "Student not found.";

export function fullName(p: {
  firstName: string;
  middleName: string | null;
  lastName: string;
}): string {
  return [p.firstName, p.middleName, p.lastName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");
}

export async function resolvePortalChild(
  ownedStudentIds: readonly string[],
  studentId: string,
  academicYearId?: string,
): Promise<PortalChild> {
  if (!ownedStudentIds.includes(studentId)) {
    throw refuse("NOT_FOUND", NOT_FOUND_MESSAGE);
  }

  const rows = await db
    .select({
      enrollmentId: studentEnrollments.id,
      organizationId: studentEnrollments.organizationId,
      schoolId: studentEnrollments.schoolId,
      academicYearId: studentEnrollments.academicYearId,
      enrollmentStatus: studentEnrollments.enrollmentStatus,
      classId: studentEnrollments.classId,
      className: classes.name,
      sectionId: studentEnrollments.sectionId,
      sectionName: sections.name,
      rollNumber: studentEnrollments.rollNumber,
      firstName: students.firstName,
      middleName: students.middleName,
      lastName: students.lastName,
      yearName: academicYears.name,
      yearStart: academicYears.startDate,
      yearEnd: academicYears.endDate,
      isCurrent: academicYears.isCurrent,
    })
    .from(studentEnrollments)
    .innerJoin(students, eq(students.id, studentEnrollments.studentId))
    .innerJoin(academicYears, eq(academicYears.id, studentEnrollments.academicYearId))
    .innerJoin(classes, eq(classes.id, studentEnrollments.classId))
    .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
    .where(
      and(
        eq(studentEnrollments.studentId, studentId),
        academicYearId ? eq(studentEnrollments.academicYearId, academicYearId) : undefined,
      ),
    )
    .orderBy(
      desc(academicYears.isCurrent),
      desc(academicYears.startDate),
      desc(studentEnrollments.createdAt),
    )
    .limit(1);

  const row = rows[0];
  if (!row) throw refuse("NOT_FOUND", NOT_FOUND_MESSAGE);

  return {
    studentId,
    organizationId: row.organizationId,
    schoolId: row.schoolId,
    academicYearId: row.academicYearId,
    enrollmentId: row.enrollmentId,
    enrollmentStatus: row.enrollmentStatus,
    classId: row.classId,
    className: row.className,
    sectionId: row.sectionId,
    sectionName: row.sectionName,
    rollNumber: row.rollNumber,
    firstName: row.firstName,
    middleName: row.middleName,
    lastName: row.lastName,
    year: {
      name: row.yearName,
      startDate: row.yearStart,
      endDate: row.yearEnd,
      isCurrent: row.isCurrent,
    },
  };
}

/**
 * Every child this login owns, each with its current (else latest)
 * enrolment: the family app’s switcher. Children without any enrolment
 * are left out. Ordered by first name, so the list is stable.
 */
export async function listPortalChildren(ownedStudentIds: readonly string[]) {
  // Each query is a round trip to the database, and every family screen waits
  // for this list, so the children are read side by side.
  const photoLinks = ownedStudentIds.length
    ? db
        .select({ studentId: studentPhotos.studentId, objectId: studentPhotos.objectId })
        .from(studentPhotos)
        .where(inArray(studentPhotos.studentId, [...ownedStudentIds]))
        .then((rows) => new Map(rows.map((p) => [p.studentId, p.objectId])))
    : Promise.resolve(new Map<string, string>());
  const read = async (studentId: string) => {
    const [child, photoIds] = await Promise.all([
      resolvePortalChild(ownedStudentIds, studentId).catch(() => null),
      photoLinks,
    ]);
    if (!child) return [];
    const photoId = photoIds.get(studentId);
    const [[school], logos, photos] = await Promise.all([
      db.select({ name: schools.name }).from(schools).where(eq(schools.id, child.schoolId)),
      schoolLogos(child.organizationId, [child.schoolId]),
      // Children can be in different organisations, so links are made per child.
      storageService.imageRefs(child.organizationId, [photoId]),
    ]);
    return [
      {
        studentId,
        firstName: child.firstName,
        name: fullName(child),
        schoolName: school?.name ?? "",
        schoolLogo: logos.get(child.schoolId) ?? null,
        photo: photoId ? (photos.get(photoId) ?? null) : null,
        className: child.className,
        sectionName: child.sectionName,
        rollNumber: child.rollNumber,
        academicYear: {
          id: child.academicYearId,
          name: child.year.name,
          isCurrent: child.year.isCurrent,
        },
      },
    ];
  };
  const children = (await Promise.all(ownedStudentIds.map(read))).flat();
  return children.sort((a, b) => a.firstName.localeCompare(b.firstName));
}

const BLOOD_GROUP: Record<NonNullable<(typeof students.$inferSelect)["bloodGroup"]>, string> = {
  a_positive: "A+",
  a_negative: "A-",
  b_positive: "B+",
  b_negative: "B-",
  o_positive: "O+",
  o_negative: "O-",
  ab_positive: "AB+",
  ab_negative: "AB-",
};

/** What the family Profile adds to the child's summary (ADR-116). */
export async function portalChildDetails(
  ownedStudentIds: readonly string[],
  studentId: string,
): Promise<PortalChildDetails> {
  const child = await resolvePortalChild(ownedStudentIds, studentId);
  const S = sectionTeacherAssignments;
  const [[person], [school], [teacher]] = await Promise.all([
    db
      .select({
        admissionNumber: students.admissionNumber,
        dateOfBirth: students.dateOfBirth,
        bloodGroup: students.bloodGroup,
      })
      .from(students)
      .where(and(eq(students.id, studentId), eq(students.organizationId, child.organizationId))),
    db
      .select({
        phone: schools.phone,
        addressLine1: schools.addressLine1,
        addressLine2: schools.addressLine2,
        city: schools.city,
        pincode: schools.pincode,
        classTeachers: schools.classTeachersEnabled,
      })
      .from(schools)
      .where(eq(schools.id, child.schoolId)),
    child.sectionId
      ? db
          .select({ firstName: staff.firstName, lastName: staff.lastName, photoId: staffPhotos.objectId })
          .from(S)
          .innerJoin(staff, eq(staff.id, S.staffId))
          .leftJoin(staffPhotos, eq(staffPhotos.staffId, staff.id))
          .where(
            and(
              eq(S.organizationId, child.organizationId),
              eq(S.schoolId, child.schoolId),
              eq(S.sectionId, child.sectionId),
              eq(S.role, "class_teacher"),
              assignmentIsCurrent(todayInIst()),
            ),
          )
          .limit(1)
      : [],
  ]);
  if (!person || !school) throw refuse("NOT_FOUND", NOT_FOUND_MESSAGE);

  const shown = school.classTeachers ? teacher : undefined;
  const photos = await storageService.imageRefs(child.organizationId, [shown?.photoId]);
  const address = [school.addressLine1, school.addressLine2, [school.city, school.pincode].filter(Boolean).join(" ")]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(", ");
  return {
    admissionNumber: person.admissionNumber,
    dateOfBirth: person.dateOfBirth,
    bloodGroup: person.bloodGroup ? BLOOD_GROUP[person.bloodGroup] : null,
    classTeacher: shown
      ? {
          name: [shown.firstName, shown.lastName].filter(Boolean).join(" "),
          photo: shown.photoId ? (photos.get(shown.photoId) ?? null) : null,
        }
      : null,
    school: { phone: school.phone?.trim() || null, address: address || null },
  };
}
