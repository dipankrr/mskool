import type { Permission } from "./permissions";
import { ALL_PERMISSIONS, ORG_ONLY_PERMISSIONS } from "./permissions";
import type { RoleType } from "./roles";

/**
 * The starting permission matrix copied into org_role_permissions when an
 * organization is provisioned.
 *
 * These are DEFAULTS, not policy (ADR-011). Once copied, the org owns its rows
 * and may edit them; changing this file never alters an existing org. Two
 * trusts running the same software can disagree about whether a class teacher
 * may edit marks, and both are right.
 *
 * The bias here is conservative: grant what the role obviously needs, and let
 * an admin widen it deliberately rather than discovering later that everyone
 * could approve refunds.
 */
export const DEFAULT_ROLE_PERMISSIONS: Record<RoleType, Permission[]> = {
  // Full control of the tenant. The only role that may edit the permission
  // matrix itself or create schools.
  org_admin: ALL_PERMISSIONS,

  // Org admin for one branch (ADR-136): everything there, money and salaries
  // included. Not what the branches share: the role matrix, the organisation's
  // settings, its branches and its one website.
  school_admin: ALL_PERMISSIONS.filter(
    (p) => !ORG_ONLY_PERMISSIONS.has(p) && !p.startsWith("public_site:"),
  ),

  // Runs one school end to end, but cannot reshape the org or rewrite the
  // permission matrix — that stays with the trust.
  principal: [
    "school:read",
    "school:update",
    "school_settings:read",
    "school_settings:update",
    "org_settings:read",
    "class:create",
    "class:read",
    "class:update",
    "class:delete",
    "section:create",
    "section:read",
    "section:update",
    "section:delete",
    "subject:create",
    "subject:read",
    "subject:update",
    "subject:delete",
    "academic_year:create",
    "academic_year:read",
    "academic_year:update",
    // Runs the school across sessions: compares this year to last, reopens a
    // closed year for a revised report card. Default only — an org may revoke
    // it (ADR-011, ADR-024).
    "academic_year:read_history",
    "enrollment:create",
    "enrollment:read",
    "enrollment:update",
    "enrollment:delete",
    "student:create",
    "student:read",
    "student:update",
    "student:delete",
    "student:export",
    "staff:create",
    "staff:read",
    "staff:update",
    "staff:delete",
    "staff:export",
    "staff_attendance:read",
    "staff_attendance:mark",
    "staff_attendance:manage",
    "leave:read",
    "leave:approve",
    "leave:update",
    // The office marks a section when its teacher can't (ADR-105).
    "attendance:create",
    "attendance:read",
    "attendance:update",
    "attendance:export",
    "marks:read",
    // ADR-029 amendment: the subject gate no longer freezes non-teaching
    // holders out, so the principal/VP defaults now include create — the
    // "teacher absent, principal enters marks" small-school case. Their
    // scope (school) is the bound; schools strip it per-org as always.
    "marks:create",
    "marks:update",
    "marks:verify",
    "marks:publish",
    "marks:export",
    "report_card:read",
    "report_card:publish",
    "report_card:export",
    // Student ID cards (slice 2a): the principal runs the school's printing —
    // designs AND the print run.
    "id_card:manage",
    "id_card:print",
    "exam:create",
    "exam:read",
    "exam:update",
    "exam:delete",
    "exam:publish",
    "timetable:create",
    "timetable:read",
    "timetable:update",
    "timetable:delete",
    "syllabus:create",
    "syllabus:read",
    "syllabus:update",
    "syllabus:delete",
    "homework:read",
    "homework:grade",
    "homework:comment",
    "announcement:create",
    "announcement:read",
    "announcement:update",
    "announcement:delete",
    "announcement:publish",
    "fee_head:read",
    "fee_structure:read",
    "fee_payment:read",
    "fee_payment:approve",
    "fee_waiver:approve",
    "fee_refund:create",
    "fee_refund:read",
    "fee_report:read",
    "fee_report:export",
    "student_fee_assignment:read",
    "role_assignment:read",
    "role_assignment:assign",
    "role_assignment:revoke",
    // The permission matrix is part of the role-management job: whoever may
    // grant and revoke roles must see what each role holds (read-only —
    // role_permission:update is deferred, ADR-035).
    "role_permission:read",
    "portal_access:read",
    "portal_access:grant",
    "portal_access:revoke",
    // The credential lifecycle (ADR-007): the principal owns the family
    // login's phone and password — activation, reset, and the phone change
    // (which is a credential change: audit + session revocation).
    "portal_access:activate",
    "portal_access:reset_password",
    "portal_access:change_phone",
    // Manages the teaching-assignment layer (Phase 2 S2): who teaches what
    // where. Which subjects each class takes is `subject:*` above (ADR-054).
    "teacher_assignment:create",
    "teacher_assignment:read",
    "teacher_assignment:update",
    // The org's public website (ADR-041): the principal owns the school's
    // face to the world — draft, publish, and the editor page.
    "public_site:read",
    "public_site:edit",
    "public_site:publish",
  ],

  // Deputises for the principal on academics. No financial approvals and no
  // ability to grant roles — those stay with the principal.
  vice_principal: [
    "school:read",
    "school_settings:read",
    "class:read",
    "class:update",
    "section:read",
    "section:update",
    "subject:read",
    "academic_year:read",
    // Deputises for the principal, including across sessions.
    "academic_year:read_history",
    "enrollment:read",
    "enrollment:update",
    "enrollment:delete",
    "student:create",
    "student:read",
    "student:update",
    "student:export",
    "staff:read",
    "staff_attendance:read",
    "staff_attendance:mark",
    "staff_attendance:manage",
    "leave:read",
    "leave:approve",
    // The office marks a section when its teacher can't (ADR-105).
    "attendance:create",
    "attendance:read",
    "attendance:update",
    "attendance:export",
    "marks:read",
    "marks:create",
    "marks:update",
    "marks:verify",
    "marks:publish",
    "marks:export",
    "report_card:read",
    "report_card:export",
    // Deputises on the ID-card pass: prints, and may adjust designs (the
    // principal's grant minus nothing — both, mirroring the marks pairing).
    "id_card:manage",
    "id_card:print",
    "exam:create",
    "exam:read",
    "exam:update",
    "timetable:create",
    "timetable:read",
    "timetable:update",
    "syllabus:read",
    "syllabus:update",
    "homework:read",
    "homework:grade",
    "homework:comment",
    "announcement:create",
    "announcement:read",
    "announcement:publish",
    "fee_report:read",
    "role_assignment:read",
    "role_permission:read",
    "portal_access:read",
    // ADR-068: who teaches what is the academic office's job.
    "teacher_assignment:create",
    "teacher_assignment:read",
    "teacher_assignment:update",
  ],

  // Owns a class: marks its attendance, enters its marks, sees its fee status
  // so they can chase defaulters. Cannot publish results — publication is a
  // school-level act (hard rule 8).
  class_teacher: [
    "student:read",
    "student:export",
    "enrollment:read",
    "attendance:create",
    "attendance:read",
    "attendance:update",
    "attendance:export",
    "marks:create",
    "marks:read",
    "marks:update",
    "marks:export",
    "report_card:read",
    "homework:create",
    "homework:read",
    "homework:grade",
    "homework:comment",
    "homework:update",
    "homework:delete",
    "timetable:read",
    "syllabus:read",
    "exam:read",
    "announcement:create",
    "announcement:read",
    "class:read",
    "section:read",
    // Sees which subjects their class takes too — populates the subject pickers.
    "subject:read",
    // Branch identity for the app's context (owner direction, 2026-10-18):
    // the mobile branch chip and the school-scoped attendance-policy read.
    // Scope-clipped like every read — she resolves exactly her own school.
    "school:read",
    // Sees the year list to switch context; without read_history the switcher
    // offers the current session only.
    "academic_year:read",
    "student_fee_assignment:read",
    "fee_payment:read",
    "leave:create",
    "leave:read",
    // ADR-068: sees who else teaches the section (the read-only grid).
    "teacher_assignment:read",
  ],

  // Teaches a subject to specific sections. Marks and homework for their own
  // sections only — the scope of the assignment, not this list, is what limits
  // them to those sections.
  subject_teacher: [
    "student:read",
    // Her roster. Marks entry reads the section's students through the year
    // anchor (enrollment.list, scoped to her section by the scope columns' NO
    // widening), and the subjectGate decides what she may WRITE — this grant
    // is the read half of the same job. Without it she could open a child's
    // profile yet not list the children she teaches. Owner decision
    // (2026-08-30); the fixture-only grants in the seed and integration world
    // predate it and are now redundant.
    "enrollment:read",
    "attendance:create",
    "attendance:read",
    "marks:create",
    "marks:read",
    "marks:update",
    "homework:create",
    "homework:read",
    "homework:grade",
    "homework:comment",
    "homework:update",
    "homework:delete",
    "timetable:read",
    "syllabus:read",
    "exam:read",
    // ADR-119: writes to the families of their own sections.
    "announcement:create",
    "announcement:read",
    "class:read",
    "section:read",
    // Sees which subjects their class teaches too.
    "subject:read",
    // Branch identity for the app's context (owner direction, 2026-10-18);
    // scope-clipped to her own school, same reasoning as class_teacher's.
    "school:read",
    "academic_year:read",
    // Sees their own assignments.
    "teacher_assignment:read",
    "leave:create",
    "leave:read",
  ],

  // Collects money and runs the fee ledger. Clearing cheques and forgiving dues
  // stay with the principal. Refunds go by this permission alone.
  accountant: [
    "fee_head:create",
    "fee_head:read",
    "fee_head:update",
    "fee_structure:create",
    "fee_structure:read",
    "fee_structure:update",
    "fee_payment:create",
    "fee_payment:read",
    "student_fee_assignment:create",
    "student_fee_assignment:read",
    "student_fee_assignment:update",
    "fee_waiver:create",
    "fee_refund:create",
    "fee_refund:read",
    "fee_report:read",
    "fee_report:export",
    "student:read",
    "enrollment:read",
    "class:read",
    "section:read",
    // Fees are year-scoped and arrears are chased across sessions, so the
    // accountant both switches years and opens past ones.
    "academic_year:read",
    "academic_year:read_history",
    "school:read",
    "announcement:read",
    "leave:create",
    "leave:read",
  ],

  // Admits students and answers the counter (ADR-136): adds and places them,
  // hands out the family's joining code, prints ID cards, and can say what is
  // owed. Taking money is off; an org admin may switch on fee_payment:create.
  front_desk: [
    "student:create",
    "student:read",
    "student:update",
    "enrollment:create",
    "enrollment:read",
    "enrollment:update",
    "portal_access:read",
    "portal_access:activate",
    "id_card:print",
    "attendance:read",
    "student_fee_assignment:read",
    "fee_payment:read",
    "fee_report:read",
    "school:read",
    "class:read",
    "section:read",
    "subject:read",
    "academic_year:read",
    "announcement:read",
    "leave:create",
    "leave:read",
  ],

  // Library is not built yet (see PRD non-goals). Seeded minimally so the role
  // exists for assignment without implying features that do not ship.
  librarian: [
    "student:read",
    "class:read",
    "section:read",
    // Branch identity (owner direction, 2026-10-18): every in-school role
    // reads its own school record; scope-clipped as ever.
    "school:read",
    "announcement:read",
    "leave:create",
    "leave:read",
  ],

  // HR-side administration across the org: staff records and leave, no
  // academic or financial reach.
  staff_coordinator: [
    "staff:create",
    "staff:read",
    "staff:update",
    "staff:export",
    "staff_attendance:read",
    "staff_attendance:mark",
    "staff_attendance:manage",
    "leave:create",
    "leave:read",
    "leave:update",
    "leave:approve",
    "school:read",
    "class:read",
    "section:read",
    "announcement:create",
    "announcement:read",
    "role_assignment:read",
  ],
};
