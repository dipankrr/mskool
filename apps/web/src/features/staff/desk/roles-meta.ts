/**
 * Office roles and permissions in plain words, shared by the Staff and Roles
 * pages. The same wording as the phone app (apps/mobile/src/screens/staff/
 * role-logic.ts), so a role is called the same thing everywhere.
 *
 * Teacher is not a role here: it is the staff record's `teachesClasses` flag,
 * and teaching access comes from Teaching (ADR-068).
 *
 * The words are in `roleWordsEn` below, Bangla in `roles-meta.bn.ts`.
 */
import { locale, pickCopy } from "@/lib/i18n";

import { roleWordsBn } from "./roles-meta.bn";

const roleWordsEn = {
  roles: {
    school_admin: { label: "School admin", short: "Everything in one branch" },
    principal: { label: "Principal", short: "Runs the branch" },
    vice_principal: { label: "Vice principal", short: "Helps run it" },
    accountant: { label: "Accountant", short: "Fees and receipts" },
    front_desk: { label: "Front desk", short: "Admissions and families" },
    librarian: { label: "Librarian", short: "Library" },
    staff_coordinator: { label: "Coordinator", short: "Staff records" },
    org_admin: { label: "Org admin", short: "Everything, every branch" },
  },
  classTeacher: "Class teacher",
  subjectTeacher: "Subject teacher",
  groups: {
    Finance: "Fees",
    Academic: "Students and teaching",
    Structure: "School setup",
    Staff: "Staff, leave and salaries",
    Communication: "Notices",
    Auth: "Access and logins",
    Configuration: "Settings",
    Website: "Website",
  } as Record<string, string>,
  resources: {
    student: "Students",
    attendance: "Attendance",
    marks: "Marks",
    report_card: "Report cards",
    homework: "Homework",
    timetable: "Timetable",
    syllabus: "Syllabus",
    enrollment: "Students' classes",
    id_card: "ID cards",
    fee_payment: "Collecting fees",
    fee_waiver: "Concessions",
    fee_refund: "Refunds",
    fee_report: "Fee reports",
    fee_head: "Fee heads",
    fee_structure: "Fee plans",
    student_fee_assignment: "Fees per student",
    staff: "Staff",
    staff_attendance: "Staff attendance and leave",
    leave: "Leave",
    payroll: "Salaries",
    announcement: "Notices",
    school: "Branches",
    class: "Classes",
    section: "Sections",
    subject: "Subjects",
    academic_year: "Sessions",
    exam: "Exams",
    teacher_assignment: "Teaching",
    school_settings: "Branch settings",
    org_settings: "Organisation settings",
    role_permission: "What roles can do",
    role_assignment: "Giving roles",
    portal_access: "Family logins",
    public_site: "Website",
  } as Record<string, string>,
  actions: {
    read: "See",
    create: "Add",
    update: "Change",
    delete: "Delete",
    export: "Export",
    verify: "Verify",
    publish: "Publish",
    grade: "Grade",
    comment: "Comment",
    approve: "Approve",
    manage: "Manage",
    print: "Print",
    pay: "Pay",
    edit: "Edit",
    read_history: "Past sessions",
    assign: "Give",
    revoke: "Take away",
    grant: "Grant",
    activate: "Activate",
    reset_password: "Reset password",
    change_phone: "Change phone",
  } as Record<string, string>,
  overrides: {
    "fee_payment:create": "Collect",
    "fee_waiver:create": "Give",
    "fee_refund:create": "Refund",
    "homework:create": "Give",
    "staff:delete": "Mark as left",
    "enrollment:delete": "Mark as left",
    "staff_attendance:mark": "Mark and record leave",
    "staff_attendance:manage": "Calendar and settings",
  } as Record<string, string>,
};
export type RoleWordsEn = typeof roleWordsEn;
const W = pickCopy(roleWordsEn, roleWordsBn);

export type OfficeRole = "org_admin" | "school_admin" | "principal" | "vice_principal" | "accountant" | "front_desk" | "librarian" | "staff_coordinator";

export type RoleMeta = {
  type: OfficeRole;
  label: string;
  /** One line under the name. */
  short: string;
  /** What the job title fills with when this is the first pick. */
  title: string;
  /** Tile colours: background, foreground. */
  bg: string;
  fg: string;
};

export const OFFICE_ROLES: readonly RoleMeta[] = [
  { type: "principal", label: W.roles.principal.label, short: W.roles.principal.short, title: "Principal", bg: "#E6EEFF", fg: "#2556D9" },
  { type: "vice_principal", label: W.roles.vice_principal.label, short: W.roles.vice_principal.short, title: "Vice Principal", bg: "#E6EEFF", fg: "#2556D9" },
  { type: "front_desk", label: W.roles.front_desk.label, short: W.roles.front_desk.short, title: "Front Desk", bg: "#E2F4FA", fg: "#0B7090" },
  { type: "accountant", label: W.roles.accountant.label, short: W.roles.accountant.short, title: "Accountant", bg: "#FFF1DE", fg: "#B54708" },
  { type: "librarian", label: W.roles.librarian.label, short: W.roles.librarian.short, title: "Librarian", bg: "#EFEAFE", fg: "#6440D8" },
  { type: "staff_coordinator", label: W.roles.staff_coordinator.label, short: W.roles.staff_coordinator.short, title: "Coordinator", bg: "#E3F5F2", fg: "#0E8274" },
  { type: "school_admin", label: W.roles.school_admin.label, short: W.roles.school_admin.short, title: "School Admin", bg: "#E4E7EC", fg: "#101828" },
  { type: "org_admin", label: W.roles.org_admin.label, short: W.roles.org_admin.short, title: "", bg: "#101828", fg: "#FFFFFF" },
];

const META = new Map(OFFICE_ROLES.map((r) => [r.type as string, r]));

export function roleMeta(type: string): RoleMeta | null {
  return META.get(type) ?? null;
}

export function roleLabel(type: string): string {
  if (type === "class_teacher") return W.classTeacher;
  if (type === "subject_teacher") return W.subjectTeacher;
  return META.get(type)?.label ?? type.replace(/_/g, " ");
}

/** Two letters for a role tile ("Pr"), or the first Bangla letter with its marks. */
export function roleInitials(type: string): string {
  const label = roleLabel(type);
  if (locale !== "bn") return label.slice(0, 2);
  const first = new Intl.Segmenter("bn").segment(label)[Symbol.iterator]().next().value;
  return first?.segment ?? label.slice(0, 1);
}

/** Org admin is always given for the whole organisation. */
export const isOrgOnly = (type: string) => type === "org_admin";

/** School admin is always given for one branch (ADR-136). */
export const isBranchOnly = (type: string) => type === "school_admin";

/** Roles only someone who gives roles for every branch may give, change or take away (ADR-136). */
export const isAdminRole = (type: string) => type === "org_admin" || type === "school_admin";

type HeldRole = { roleType: string; scopeType: string; scopeId: string };

/** Is this role already theirs here: at this branch, or for every branch? */
export const holdsHere = (held: readonly HeldRole[], type: string, branchId: string | null) =>
  held.some((r) => r.roleType === type && (r.scopeType === "org" || r.scopeId === branchId));

/** The office roles this person may give. */
export function givableRoles(opts: { canAssign: boolean; canAssignOrgWide: boolean }): RoleMeta[] {
  if (!opts.canAssign) return [];
  return OFFICE_ROLES.filter((r) => !isAdminRole(r.type) || opts.canAssignOrgWide);
}

// ── Permissions in plain words ─────────────────────────────────────────────

export const GROUP_LABELS: Record<string, string> = W.groups;

/** The order groups are listed in: the busiest first. */
export const GROUP_ORDER = ["Finance", "Academic", "Structure", "Staff", "Communication", "Auth", "Configuration", "Website"];

const RESOURCE_LABELS: Record<string, string> = W.resources;

const ACTION_LABELS: Record<string, string> = W.actions;

const ACTION_OVERRIDES: Record<string, string> = W.overrides;

export const resourceLabel = (resource: string) => RESOURCE_LABELS[resource] ?? resource.replace(/_/g, " ");

export function actionLabel(permission: string): string {
  const action = permission.split(":")[1] ?? permission;
  return ACTION_OVERRIDES[permission] ?? ACTION_LABELS[action] ?? action.replace(/_/g, " ");
}

/** "Collecting fees: Collect", for change and reset lists. */
export function permissionLabel(permission: string): string {
  const [resource = ""] = permission.split(":");
  return `${resourceLabel(resource)}: ${actionLabel(permission)}`;
}

/** Actions are listed see-first, then the rest in catalog order. */
export function orderedActions(resource: string, actions: readonly string[]): string[] {
  const read = actions.includes("read") ? ["read"] : [];
  return [...read, ...actions.filter((a) => a !== "read")].map((a) => `${resource}:${a}`);
}

/** What saving would add and remove, against what the role has now. */
export function diffPermissions(current: ReadonlySet<string>, draft: ReadonlySet<string>) {
  const add = [...draft].filter((p) => !current.has(p)).sort();
  const remove = [...current].filter((p) => !draft.has(p)).sort();
  return { add, remove, count: add.length + remove.length };
}

/** Why this person can't edit this role, or null when they can. */
export function editLock(roleType: string, myRoleTypes: readonly string[]): "org_admin" | "self" | null {
  if (roleType === "org_admin") return "org_admin";
  if (myRoleTypes.includes(roleType)) return "self";
  return null;
}
