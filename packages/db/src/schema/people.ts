import { relations, sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { organizations, schools } from "./organization";

export const genderEnum = pgEnum("gender", ["male", "female", "other"]);

export const staffStatusEnum = pgEnum("staff_status", [
  "active",
  "on_leave",
  "suspended",
  "resigned",
  "retired",
  "terminated",
]);

/**
 * Employment identity for a staff member. Distinct from `user`, which is only
 * the login: a staff member exists as an employee record whether or not they
 * ever sign in, and keeping the two apart means an employment record survives
 * a login being disabled.
 *
 * What a staff member may DO lives in role_assignments, never here.
 */
export const staff = pgTable(
  "staff",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    // Primary posting. Staff shared across branches get additional
    // role_assignments rather than duplicate staff rows.
    schoolId: uuid()
      .notNull()
      .references(() => schools.id),

    // Nullable: a staff record can be created before an account is issued.
    userId: text().references(() => user.id),

    employeeCode: varchar({ length: 50 }).notNull(),

    firstName: varchar({ length: 100 }).notNull(),
    middleName: varchar({ length: 100 }),
    lastName: varchar({ length: 100 }).notNull(),

    gender: genderEnum(),
    dateOfBirth: date(),

    phone: varchar({ length: 20 }),
    email: varchar({ length: 255 }),
    addressLine1: varchar({ length: 255 }),
    addressLine2: varchar({ length: 255 }),
    city: varchar({ length: 100 }),
    state: varchar({ length: 100 }),
    pincode: varchar({ length: 10 }),

    designation: varchar({ length: 100 }),
    department: varchar({ length: 100 }),
    qualification: text(),

    dateOfJoining: date(),
    dateOfLeaving: date(),

    // Never hard-deleted (hard rule 2) — a resigned teacher still has to
    // resolve as the author of last year's attendance and marks.
    status: staffStatusEnum().notNull().default("active"),
    // On leave: the day they're due back (null = not known). Suspended: null.
    // Shown on the profile; nothing switches back automatically.
    statusUntil: date(),
    // Why they're on leave or suspended, written by the office. Cleared when
    // they're back at work.
    statusNote: text(),

    // Opt-in public profile (ADR-041 §3): when true, a WHITELISTED projection
    // of this row (name, designation, qualification, photo only) may feed
    // the org's public-site faculty section. Phone/email/address never do.
    isPublicProfile: boolean().notNull().default(false),

    // Shows up in the teacher picker when assigning teachers (ADR-068). It
    // grants nothing: access comes from teaching assignments and roles. The
    // photo lives in `staff_photos` (storage, ADR-063).
    teachesClasses: boolean().notNull().default(false),

    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex("staff_org_employee_code_uq").on(t.organizationId, t.employeeCode),
    // ADR-068: the phone is how a staff member signs in, so two current staff
    // in one organisation can never share it. People who have left free it.
    uniqueIndex("staff_org_phone_current_uq")
      .on(t.organizationId, t.phone)
      .where(sql`${t.phone} IS NOT NULL AND ${t.status} IN ('active', 'on_leave', 'suspended')`),
    // ADR-074: one login is one current staff record in an organisation, so
    // "my staff record" (photo, assignments) has exactly one answer. People
    // who have left keep their old record, which no longer counts.
    uniqueIndex("staff_org_user_current_uq")
      .on(t.organizationId, t.userId)
      .where(sql`${t.userId} IS NOT NULL AND ${t.status} IN ('active', 'on_leave', 'suspended')`),
    index("staff_phone_idx").on(t.phone),
    index("staff_school_idx").on(t.schoolId),
    index("staff_user_idx").on(t.userId),
  ],
);

export const staffBreakKindEnum = pgEnum("staff_break_kind", ["away", "suspended", "moved"]);

/**
 * WHERE SOMEONE'S TIME HERE WAS BROKEN (ADR-111). The staff row only says how
 * things are now; pay needs to know which days were what:
 *
 * - `away`: left and came back. Written when they come back, for the days between;
 * - `suspended`: from the first day of a suspension, open until it is lifted or they leave;
 * - `moved`: `school_id` is the branch they left, `from_date` the day they moved. It has no end.
 *
 * A break that ends before it begins has no days in it (suspended and let go the same day).
 */
export const staffBreaks = pgTable(
  "staff_breaks",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    schoolId: uuid()
      .notNull()
      .references(() => schools.id),
    staffId: uuid()
      .notNull()
      .references(() => staff.id),
    kind: staffBreakKindEnum().notNull(),
    fromDate: date().notNull(),
    /** The last day of it. Null while it goes on. */
    toDate: date(),
    createdBy: text().references(() => user.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("staff_breaks_staff_idx").on(t.staffId),
    index("staff_breaks_school_kind_idx").on(t.schoolId, t.kind),
    index("staff_breaks_org_idx").on(t.organizationId),
  ],
);

/**
 * A JOINING CODE (ADR-068): the office hands a staff member a 6-digit code
 * (WhatsApp, read out, printed); with it and their phone they set their own
 * password. Only the hash is stored. A code works once, lasts 7 days, dies
 * after 5 wrong tries, and issuing a new one revokes the old. The same code
 * is the forgot-password path: a staff member who has joined gets a new one
 * from the office.
 */
export const staffJoinCodes = pgTable(
  "staff_join_codes",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    staffId: uuid()
      .notNull()
      .references(() => staff.id),
    codeHash: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    failedAttempts: integer().notNull().default(0),
    usedAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
    createdBy: text().references(() => user.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("staff_join_codes_staff_idx").on(t.staffId),
    index("staff_join_codes_open_idx")
      .on(t.staffId)
      .where(sql`${t.usedAt} IS NULL AND ${t.revokedAt} IS NULL`),
  ],
);

/**
 * A parent or guardian. Contact record only — guardians have NO login
 * (ADR-006). The family reaches the system through the student account.
 */
export const guardians = pgTable(
  "guardians",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),

    firstName: varchar({ length: 100 }).notNull(),
    lastName: varchar({ length: 100 }),

    // The number fee reminders and result notifications go to, and the one a
    // parent uses to log in to the portal — as the student's account.
    phone: varchar({ length: 20 }).notNull(),
    alternatePhone: varchar({ length: 20 }),
    // The number staff message on WhatsApp, when it isn't `phone` (ADR-096).
    // Null means WhatsApp is on `phone`. Messages open the staff member's own
    // WhatsApp with the text filled in; nothing is sent by the server.
    whatsappPhone: varchar({ length: 20 }),
    email: varchar({ length: 255 }),

    occupation: varchar({ length: 100 }),
    annualIncome: varchar({ length: 50 }),
    qualification: varchar({ length: 100 }),

    addressLine1: varchar({ length: 255 }),
    addressLine2: varchar({ length: 255 }),
    city: varchar({ length: 100 }),
    state: varchar({ length: 100 }),
    pincode: varchar({ length: 10 }),

    // Government ID, used for scholarship and RTE paperwork.
    aadhaarNumber: varchar({ length: 12 }),

    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("guardians_org_idx").on(t.organizationId),
    index("guardians_phone_idx").on(t.phone),
  ],
);

/**
 * Is this child with the school (ADR-057)? Why they aren't lives on their latest
 * enrollment, so this holds only the answer.
 */
export const studentStatusEnum = pgEnum("student_status", ["active", "inactive"]);

export const bloodGroupEnum = pgEnum("blood_group", [
  "a_positive",
  "a_negative",
  "b_positive",
  "b_negative",
  "o_positive",
  "o_negative",
  "ab_positive",
  "ab_negative",
]);

/**
 * Admission identity — who this child is, permanently. Deliberately holds
 * nothing year-specific: class, section, and roll number live on
 * student_enrollments, one row per academic year (hard rule 6).
 *
 * No userId column (ADR-008). Portal access is many-to-many through
 * student_portal_access, so one parent login can cover several children.
 */
export const students = pgTable(
  "students",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    schoolId: uuid()
      .notNull()
      .references(() => schools.id),

    // Permanent, school-issued, never reused. Printed on every document.
    admissionNumber: varchar({ length: 50 }).notNull(),
    admissionDate: date(),

    firstName: varchar({ length: 100 }).notNull(),
    middleName: varchar({ length: 100 }),
    lastName: varchar({ length: 100 }).notNull(),

    dateOfBirth: date().notNull(),
    gender: genderEnum().notNull(),
    bloodGroup: bloodGroupEnum(),

    nationality: varchar({ length: 100 }),
    religion: varchar({ length: 100 }),
    // Reported in UDISE+ and used for RTE quota tracking.
    category: varchar({ length: 50 }),
    motherTongue: varchar({ length: 100 }),

    aadhaarNumber: varchar({ length: 12 }),

    phone: varchar({ length: 20 }),
    email: varchar({ length: 255 }),
    addressLine1: varchar({ length: 255 }),
    addressLine2: varchar({ length: 255 }),
    city: varchar({ length: 100 }),
    state: varchar({ length: 100 }),
    pincode: varchar({ length: 10 }),

    medicalConditions: text(),
    emergencyContactName: varchar({ length: 255 }),
    emergencyContactPhone: varchar({ length: 20 }),

    photoUrl: text(),

    // Hard rule 2: a student who leaves becomes 'transferred_out', never a
    // DELETE. Their fee history and results must stay reachable.
    status: studentStatusEnum().notNull().default("active"),

    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex("students_school_admission_number_uq").on(
      t.schoolId,
      t.admissionNumber,
    ),
    index("students_org_idx").on(t.organizationId),
    index("students_school_status_idx").on(t.schoolId, t.status),
  ],
);

export const guardianRelationEnum = pgEnum("guardian_relation", [
  "father",
  "mother",
  "grandfather",
  "grandmother",
  "uncle",
  "aunt",
  "brother",
  "sister",
  "legal_guardian",
  "other",
]);

/**
 * Student ↔ guardian, dated. A guardian may have several children here, and a
 * student several guardians.
 *
 * Dated rather than mutated: when custody changes, the old row is closed with
 * `endedOn` and a new one opened, so it stays possible to answer "who was the
 * emergency contact in March".
 */
export const studentGuardians = pgTable(
  "student_guardians",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),

    studentId: uuid()
      .notNull()
      .references(() => students.id),
    guardianId: uuid()
      .notNull()
      .references(() => guardians.id),

    relation: guardianRelationEnum().notNull(),

    // The guardian fee receipts are addressed to and notifications default to.
    isPrimary: boolean().notNull().default(false),
    // Distinct from isPrimary: the person who may collect the child from
    // school, which is not always the person who pays.
    isEmergencyContact: boolean().notNull().default(false),
    // Whether this guardian's phone can hold portal access for this student.
    canAccessPortal: boolean().notNull().default(true),

    startedOn: date(),
    endedOn: date(),

    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("student_guardians_student_idx").on(t.studentId),
    index("student_guardians_guardian_idx").on(t.guardianId),
  ],
);

export const studentRelationshipTypeEnum = pgEnum("student_relationship_type", [
  "sibling",
  "twin",
  "step_sibling",
]);

/**
 * Sibling links between students in the same org. Drives sibling fee
 * concessions, which are a common Indian school policy, and lets the office
 * see a whole family at once.
 */
export const studentRelationships = pgTable(
  "student_relationships",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),

    studentId: uuid()
      .notNull()
      .references(() => students.id),
    relatedStudentId: uuid()
      .notNull()
      .references(() => students.id),

    relationshipType: studentRelationshipTypeEnum().notNull().default("sibling"),

    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("student_relationships_uq").on(t.studentId, t.relatedStudentId),
    index("student_relationships_student_idx").on(t.studentId),
  ],
);

/**
 * Where a student came from — the transfer certificate they arrived with.
 * Kept for admission audits and board verification, which can happen years
 * later.
 */
export const previousSchoolRecords = pgTable(
  "previous_school_records",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),

    studentId: uuid()
      .notNull()
      .references(() => students.id),

    schoolName: varchar({ length: 255 }).notNull(),
    board: varchar({ length: 100 }),
    city: varchar({ length: 100 }),
    state: varchar({ length: 100 }),

    lastClassAttended: varchar({ length: 50 }),
    yearOfPassing: varchar({ length: 20 }),
    percentageOrGrade: varchar({ length: 20 }),

    tcNumber: varchar({ length: 100 }),
    tcDate: date(),
    tcDocumentUrl: text(),

    remarks: text(),

    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("previous_school_records_student_idx").on(t.studentId)],
);

/**
 * Which login may act as which student. The student track of the two
 * authorization mechanisms (ADR-005, ADR-008).
 *
 * Many-to-many on purpose: a parent with three children has ONE login that
 * reaches all three, and switches between them in the portal. There are no
 * role_assignments rows for these users, and can() is never called for them —
 * access is ownership, filtered by the studentIds listed here.
 */
export const studentPortalAccess = pgTable(
  "student_portal_access",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),

    userId: text()
      .notNull()
      .references(() => user.id),
    studentId: uuid()
      .notNull()
      .references(() => students.id),

    // Which guardian this login belongs to, when it is a parent's. Null when
    // the student holds the account themselves.
    guardianId: uuid().references(() => guardians.id),

    // Shown first after login. A convenience only — never a security boundary;
    // the authoritative check is that the requested studentId appears in this
    // table for this user.
    isDefault: boolean().notNull().default(false),

    // Revocation is a flag, not a delete (hard rule 2). Custody disputes need
    // a record that access existed and when it stopped.
    isActive: boolean().notNull().default(true),
    revokedAt: timestamp({ withTimezone: true }),

    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex("student_portal_access_uq").on(t.userId, t.studentId),
    index("student_portal_access_user_idx").on(t.userId),
    index("student_portal_access_student_idx").on(t.studentId),
  ],
);

/**
 * A family joining code (ADR-097): the office sends it, the parent enters it
 * with their phone to set (or re-set) the password and switch on their
 * children at this organisation. Only the hash is kept. 60 days, works once,
 * dead after 5 wrong tries; the next code for the same login here revokes it.
 */
export const familyJoinCodes = pgTable(
  "family_join_codes",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id),
    userId: text()
      .notNull()
      .references(() => user.id),
    codeHash: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    failedAttempts: integer().notNull().default(0),
    usedAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
    createdBy: text().references(() => user.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("family_join_codes_user_idx").on(t.userId),
    index("family_join_codes_open_idx")
      .on(t.userId, t.organizationId)
      .where(sql`${t.usedAt} IS NULL AND ${t.revokedAt} IS NULL`),
  ],
);

export const staffRelations = relations(staff, ({ one }) => ({
  organization: one(organizations, {
    fields: [staff.organizationId],
    references: [organizations.id],
  }),
  school: one(schools, {
    fields: [staff.schoolId],
    references: [schools.id],
  }),
  user: one(user, {
    fields: [staff.userId],
    references: [user.id],
  }),
}));

export const studentRelations = relations(students, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [students.organizationId],
    references: [organizations.id],
  }),
  school: one(schools, {
    fields: [students.schoolId],
    references: [schools.id],
  }),
  guardians: many(studentGuardians),
  portalAccess: many(studentPortalAccess),
  previousSchools: many(previousSchoolRecords),
}));

export const guardianRelations = relations(guardians, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [guardians.organizationId],
    references: [organizations.id],
  }),
  students: many(studentGuardians),
}));

export const studentGuardianRelations = relations(
  studentGuardians,
  ({ one }) => ({
    student: one(students, {
      fields: [studentGuardians.studentId],
      references: [students.id],
    }),
    guardian: one(guardians, {
      fields: [studentGuardians.guardianId],
      references: [guardians.id],
    }),
  }),
);

export const studentPortalAccessRelations = relations(
  studentPortalAccess,
  ({ one }) => ({
    user: one(user, {
      fields: [studentPortalAccess.userId],
      references: [user.id],
    }),
    student: one(students, {
      fields: [studentPortalAccess.studentId],
      references: [students.id],
    }),
  }),
);

export const previousSchoolRecordRelations = relations(
  previousSchoolRecords,
  ({ one }) => ({
    student: one(students, {
      fields: [previousSchoolRecords.studentId],
      references: [students.id],
    }),
  }),
);
