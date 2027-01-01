import type { Resource } from "./permissions";
import { RESOURCE_ACTIONS } from "./permissions";

/**
 * Role types are FIXED in code, not rows in a table (ADR-011).
 *
 * Every school has the same role concepts — a principal is a principal. The
 * real variability is in which *permissions* each role holds, and that is
 * per-org data in org_role_permissions. Fully dynamic roles would buy cycle
 * detection and parent-chain walking to solve a problem no school actually
 * has.
 *
 * An org may not invent role types. It may: configure each role's permissions,
 * relabel a role in its own UI, and assign any role at any valid scope.
 *
 * To add a role type: add it here, add its defaults in defaultPermissions.ts,
 * and add the value to roleTypeEnum in @repo/db. Keep all three in step.
 */
export const ROLE_TYPES = [
  "org_admin",
  // Everything in one branch, nothing that reaches past it (ADR-136).
  "school_admin",
  "principal",
  "vice_principal",
  "class_teacher",
  "subject_teacher",
  "accountant",
  // Admissions and the counter (ADR-136).
  "front_desk",
  "librarian",
  "staff_coordinator",
] as const;

export type RoleType = (typeof ROLE_TYPES)[number];

export function isRoleType(value: string): value is RoleType {
  return (ROLE_TYPES as readonly string[]).includes(value);
}

/**
 * Roles only someone who manages roles for the whole organisation may give,
 * change or take away, and whose holders' sign-in only they may touch. Anyone
 * else with `role_assignment:assign` at a branch (a principal) could otherwise
 * make themselves one, or take over the login of someone who is (ADR-136).
 */
export const ADMIN_ROLES: readonly RoleType[] = ["org_admin", "school_admin"];

/** Roles that are always given at one branch, never for the organisation. */
export const BRANCH_ONLY_ROLES: readonly RoleType[] = ["school_admin"];

/** The four levels a role can be granted at. Broader first. */
export const SCOPE_TYPES = ["org", "school", "class", "section"] as const;
export type ScopeType = (typeof SCOPE_TYPES)[number];

export function isScopeType(value: string): value is ScopeType {
  return (SCOPE_TYPES as readonly string[]).includes(value);
}

/** Broader scope = lower number. org(0) > school(1) > class(2) > section(3). */
export function scopeDepth(type: ScopeType): number {
  return SCOPE_TYPES.indexOf(type);
}

export function isBroaderOrEqual(a: ScopeType, b: ScopeType): boolean {
  return scopeDepth(a) <= scopeDepth(b);
}

/**
 * Where the assignment UI pre-selects a role. Advisory only — NOT enforced by
 * can(). The assignment's actual scopeType is authoritative, so an org may
 * deliberately grant 'principal' at org level across all its branches.
 */
export const DEFAULT_SCOPE_LEVEL: Record<RoleType, ScopeType> = {
  org_admin: "org",
  school_admin: "school",
  principal: "school",
  vice_principal: "school",
  // ADR-068: a class teacher looks after one section, not the whole class.
  class_teacher: "section",
  subject_teacher: "section",
  accountant: "school",
  front_desk: "school",
  librarian: "school",
  staff_coordinator: "org",
};

export const ROLE_LABELS: Record<RoleType, string> = {
  org_admin: "Organisation Admin",
  school_admin: "School Admin",
  principal: "Principal",
  vice_principal: "Vice Principal",
  class_teacher: "Class Teacher",
  subject_teacher: "Subject Teacher",
  accountant: "Accountant",
  front_desk: "Front Desk",
  librarian: "Librarian",
  staff_coordinator: "Staff Coordinator",
};

/**
 * The narrowest scope at which a resource is meaningful. Used by the
 * permissions editor to hide irrelevant rows — org_settings on a
 * section-scoped role is noise. Advisory only, never enforced in can().
 */
export const RESOURCE_MIN_SCOPE: Record<Resource, ScopeType> = {
  org_settings: "org",
  role_permission: "org",
  role_assignment: "org",
  portal_access: "org",
  school: "org",
  staff: "school",
  leave: "school",
  staff_attendance: "school",
  payroll: "school",
  announcement: "school",
  class: "school",
  section: "school",
  subject: "school",
  // "school" is the EDITOR default, not a cap: sub-school grants of year
  // permissions are valid by design — the class-scoped teacher reads the year
  // list to switch context (ADR-028). See DEFAULT_ROLE_PERMISSIONS before
  // "fixing" this entry.
  academic_year: "school",
  school_settings: "school",
  fee_head: "school",
  fee_structure: "school",
  fee_payment: "school",
  student_fee_assignment: "school",
  fee_waiver: "school",
  fee_refund: "school",
  fee_report: "school",
  exam: "school",
  // "school" is the EDITOR default, not a cap: class- and section-scoped
  // teachers legitimately hold enrollment:read — a roster is read through the
  // year anchor, and their grants are narrower than a school. Same trap as
  // academic_year below; see DEFAULT_ROLE_PERMISSIONS before "fixing" this
  // entry.
  enrollment: "school",
  // Templates hang off a school (they are not scope nodes) and the print run
  // is a school act — the editor default, not a cap, like enrollment.
  id_card: "school",
  // The public website is the org's face (ADR-041): one site per org, so it
  // is meaningful only at org scope.
  public_site: "org",
  teacher_assignment: "section",
  timetable: "class",
  syllabus: "class",
  student: "section",
  attendance: "section",
  marks: "section",
  report_card: "section",
  homework: "section",
};

/** Resources grantable at `scopeType` or narrower. */
export function resourcesForScope(scopeType: ScopeType): Resource[] {
  const depth = scopeDepth(scopeType);
  return (Object.keys(RESOURCE_ACTIONS) as Resource[]).filter((resource) => {
    const min = RESOURCE_MIN_SCOPE[resource];
    return min ? scopeDepth(min) >= depth : true;
  });
}
