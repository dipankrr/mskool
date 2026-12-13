/**
 * Office roles and permissions in plain words, shared by the Staff and Roles
 * pages. The same wording as the phone app (apps/mobile/src/screens/staff/
 * role-logic.ts), so a role is called the same thing everywhere.
 *
 * Teacher is not a role here: it is the staff record's `teachesClasses` flag,
 * and teaching access comes from Teaching (ADR-068).
 */

export type OfficeRole = "org_admin" | "principal" | "vice_principal" | "accountant" | "librarian" | "staff_coordinator";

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
  { type: "principal", label: "Principal", short: "Runs the branch", title: "Principal", bg: "#E6EEFF", fg: "#2556D9" },
  { type: "vice_principal", label: "Vice principal", short: "Helps run it", title: "Vice Principal", bg: "#E6EEFF", fg: "#2556D9" },
  { type: "accountant", label: "Accountant", short: "Fees and receipts", title: "Accountant", bg: "#FFF1DE", fg: "#B54708" },
  { type: "librarian", label: "Librarian", short: "Library", title: "Librarian", bg: "#EFEAFE", fg: "#6440D8" },
  { type: "staff_coordinator", label: "Coordinator", short: "Staff records", title: "Coordinator", bg: "#E3F5F2", fg: "#0E8274" },
  { type: "org_admin", label: "Org admin", short: "Everything, every branch", title: "", bg: "#101828", fg: "#FFFFFF" },
];

const META = new Map(OFFICE_ROLES.map((r) => [r.type as string, r]));

export function roleMeta(type: string): RoleMeta | null {
  return META.get(type) ?? null;
}

export function roleLabel(type: string): string {
  if (type === "class_teacher") return "Class teacher";
  if (type === "subject_teacher") return "Subject teacher";
  return META.get(type)?.label ?? type.replace(/_/g, " ");
}

/** Org admin is always given for the whole organisation. */
export const isOrgOnly = (type: string) => type === "org_admin";

/** The office roles this person may give. */
export function givableRoles(opts: { canAssign: boolean; canAssignOrgWide: boolean }): RoleMeta[] {
  if (!opts.canAssign) return [];
  return OFFICE_ROLES.filter((r) => !isOrgOnly(r.type) || opts.canAssignOrgWide);
}

// ── Permissions in plain words ─────────────────────────────────────────────

export const GROUP_LABELS: Record<string, string> = {
  Finance: "Fees",
  Academic: "Students and teaching",
  Structure: "School setup",
  Staff: "Staff, leave and salaries",
  Communication: "Notices",
  Auth: "Access and logins",
  Configuration: "Settings",
  Website: "Website",
};

/** The order groups are listed in: the busiest first. */
export const GROUP_ORDER = ["Finance", "Academic", "Structure", "Staff", "Communication", "Auth", "Configuration", "Website"];

const RESOURCE_LABELS: Record<string, string> = {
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
};

const ACTION_LABELS: Record<string, string> = {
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
};

const ACTION_OVERRIDES: Record<string, string> = {
  "fee_payment:create": "Collect",
  "fee_waiver:create": "Give",
  "fee_refund:create": "Refund",
  "homework:create": "Give",
  "staff:delete": "Mark as left",
  "staff_attendance:mark": "Mark and record leave",
  "staff_attendance:manage": "Calendar and settings",
};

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
