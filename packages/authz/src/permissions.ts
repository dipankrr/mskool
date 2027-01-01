/**
 * RESOURCE_ACTIONS — the single source of truth for valid `resource:action`
 * pairs.
 *
 * Not every action is valid on every resource. `attendance:publish` is
 * meaningless, so it is not listed, and writing it is a compile error rather
 * than a permission that silently never matches. The Permission type is
 * derived from this map, which makes typos impossible at the call site.
 */
export const RESOURCE_ACTIONS = {
  // ── Academic ──────────────────────────────────────────────────────────────
  student: ["create", "read", "update", "delete", "export"],
  attendance: ["create", "read", "update", "delete", "export"],
  marks: ["create", "read", "update", "delete", "verify", "publish", "export"],
  report_card: ["read", "publish", "export"],
  // Homework/assignments (ADR-039). `grade` is its own action — evaluating a
  // student's homework is a distinct act from authoring one — and `comment`
  // covers the class Q&A / private threads (NOT subject-gated: conversation,
  // not subject content). Settings and rubrics are school configuration and
  // ride school_settings:*.
  homework: ["create", "read", "update", "delete", "grade", "comment"],
  timetable: ["create", "read", "update", "delete"],
  syllabus: ["create", "read", "update", "delete"],

  // ── Finance ───────────────────────────────────────────────────────────────
  // Split into sub-resources so grants can be fine-grained: "the accountant
  // may see fee heads but not create them" is fee_head:read without
  // fee_head:create.
  fee_head: ["create", "read", "update", "delete"],
  fee_structure: ["create", "read", "update", "delete"],
  fee_payment: ["create", "read", "approve"],
  student_fee_assignment: ["create", "read", "update", "delete"],
  fee_waiver: ["create", "update", "delete", "approve"],
  fee_refund: ["create", "read"],
  fee_report: ["read", "export"],

  // ── Staff ─────────────────────────────────────────────────────────────────
  staff: ["create", "read", "update", "delete", "export"],
  leave: ["create", "read", "update", "delete", "approve"],
  // Who came to work, staff leave and the staff calendar (ADR-089). For the
  // office: `leave:*` above is held by teachers for their own requests, so it
  // must not open everyone's. `mark` saves days and records leave; `manage`
  // changes the calendar, the working week and leave types.
  staff_attendance: ["read", "mark", "manage"],
  // Salaries (ADR-088). Seeing them is its own permission, apart from `staff:*`:
  // only the org admin starts with it. `manage` types salaries, advances and a
  // month's amount; `pay` records and cancels payments, so one person can
  // prepare and another can pay.
  payroll: ["read", "manage", "pay"],

  // ── Communication ─────────────────────────────────────────────────────────
  announcement: ["create", "read", "update", "delete", "publish"],

  // ── Structure (the school skeleton — rarely changed) ──────────────────────
  school: ["create", "read", "update", "delete"],
  class: ["create", "read", "update", "delete"],
  section: ["create", "read", "update", "delete"],
  // Covers the school's subjects and which classes take them (ADR-054). On a
  // mapping, `delete` ENDS it (ADR-033), guarded: a mapping with term-grade
  // entries refuses.
  subject: ["create", "read", "update", "delete"],
  // `read_history` is a distinct action, not a scope inference (ADR-024): it
  // decides whether the caller may address a NON-current year at all. The year
  // picker offers past sessions only to a holder; every year-scoped read of a
  // past year is gated on it. Editable per org like any other permission
  // (ADR-011) — a school may hand it to whichever roles it trusts with history.
  academic_year: ["create", "read", "update", "delete", "read_history"],
  // Who teaches what where (Phase 2 S2). Which subjects a class takes in a year
  // is `subject:*` (ADR-054). Assignments are never deleted — they are ended
  // via endAssignment (append-on-change).
  teacher_assignment: ["create", "read", "update"],
  exam: ["create", "read", "update", "delete", "publish"],
  // `delete` records a student leaving (ADR-057, ADR-136): its own action so
  // the front desk can place students without being able to strike them off.
  enrollment: ["create", "read", "update", "delete"],
  // Student ID cards (slice 2a): `manage` owns the template CRUD + adopting
  // starter designs; `print` is the broader read-and-render act — resolving
  // card data and printing. The print page reads templates under `print`,
  // writes stay under `manage`.
  id_card: ["manage", "print"],

  // The org's public website (ADR-041): `edit` owns draft content, `publish`
  // moves draft → the snapshot `{slug}.mskool.in` serves, `read` is the
  // editor-page entry (the public site itself is anonymous, never gated).
  public_site: ["read", "edit", "publish"],

  // ── Config ────────────────────────────────────────────────────────────────
  school_settings: ["read", "update"],
  org_settings: ["read", "update"],

  // ── Auth management ───────────────────────────────────────────────────────
  role_permission: ["read", "update"], // editing what a role may do
  role_assignment: ["read", "assign", "revoke"], // granting roles to staff
  portal_access: [
    "read",
    "grant",
    "revoke",
    // The credential lifecycle (ADR-007): activation sets the phone +
    // initial password (must_change_password), reset_password re-issues a
    // forgotten one, and change_phone changes the LOGIN CREDENTIAL itself —
    // own permission because a silent phone change is a quiet
    // account-takeover path (audit row + session revocation mandatory).
    "activate",
    "reset_password",
    "change_phone",
  ], // student/parent portal logins
} as const satisfies Record<string, readonly string[]>;

export type Resource = keyof typeof RESOURCE_ACTIONS;

/** ValidPermissionsFor<'fee_head'> = 'fee_head:create' | 'fee_head:read' | … */
export type ValidPermissionsFor<R extends Resource> =
  `${R}:${(typeof RESOURCE_ACTIONS)[R][number]}`;

/**
 * The union of every valid `resource:action` string. `attendance:publish` is
 * not in it, so passing that to can() will not compile.
 */
export type Permission = {
  [R in Resource]: ValidPermissionsFor<R>;
}[Resource];

/**
 * Runtime guard for permission strings arriving from outside the type system —
 * the permissions editor, a seed file, a database row.
 */
export function isPermission(value: string): value is Permission {
  const [resource, action] = value.split(":") as [string, string];
  const validActions = RESOURCE_ACTIONS[resource as Resource] as
    | readonly string[]
    | undefined;
  return !!validActions?.includes(action);
}

export const ALL_PERMISSIONS: Permission[] = Object.entries(
  RESOURCE_ACTIONS,
).flatMap(([resource, actions]) =>
  (actions as readonly string[]).map((a) => `${resource}:${a}` as Permission),
);

/**
 * Permissions that act on the whole organisation. A branch-only role can never
 * hold them (ADR-136): what roles may do and the branches themselves are
 * shared, so a switch flipped at one branch would change every other.
 */
export const ORG_ONLY_PERMISSIONS: ReadonlySet<Permission> = new Set<Permission>([
  "role_permission:update",
  "org_settings:update",
  "school:create",
  "school:delete",
]);

/** Grouping for the permissions editor UI. Display only. */
export const RESOURCE_CATEGORIES: Record<string, Resource[]> = {
  Academic: [
    "student",
    "attendance",
    "marks",
    "report_card",
    "homework",
    "timetable",
    "syllabus",
    "enrollment",
    "id_card",
  ],
  Finance: [
    "fee_head",
    "fee_structure",
    "fee_payment",
    "student_fee_assignment",
    "fee_waiver",
    "fee_refund",
    "fee_report",
  ],
  Staff: ["staff", "staff_attendance", "leave", "payroll"],
  Communication: ["announcement"],
  Structure: [
    "school", "class", "section", "subject", "academic_year", "exam",
    "teacher_assignment",
  ],
  Configuration: ["school_settings", "org_settings"],
  Auth: ["role_permission", "role_assignment", "portal_access"],
  Website: ["public_site"],
};

/**
 * Permissions where a stale cache is unacceptable. For these, the caller
 * re-reads assignments from the database instead of trusting the Redis
 * snapshot — the cost of one extra query is nothing next to letting someone
 * approve a payment with access that was revoked a minute ago.
 *
 * Everything here is either financial, irreversible, or grants access.
 */
export const SENSITIVE_PERMISSIONS = new Set<Permission>([
  "fee_payment:approve",
  "fee_waiver:approve",
  "fee_waiver:create",
  "fee_refund:create",
  "marks:publish",
  "marks:delete",
  "report_card:publish",
  // Publishing an exam freezes cards — irreversible like the publishes above.
  "exam:publish",
  "student:delete",
  "role_permission:update",
  "role_assignment:assign",
  "role_assignment:revoke",
  "portal_access:grant",
  "portal_access:revoke",
  // The takeover-shaped acts: activation mints the credential, a reset kills
  // every session, and the phone change moves the login itself. The listed
  // grant/revoke pair has no router consumers — THESE are the live ones.
  "portal_access:activate",
  "portal_access:reset_password",
  "portal_access:change_phone",
  // Staff logins ride on staff:update (ADR-035): provisioning and resets mint
  // and re-issue credentials, so a revoked grant must bite immediately here.
  "staff:update",
  // Who may change what a person is paid, and record money leaving the school.
  "payroll:manage",
  "payroll:pay",
]);

/**
 * SUBJECT_GATED_WRITES (ADR-029) — the write permissions that authorize by TWO
 * facts: the role grant (the builders' permission gate) AND an open
 * `subject_teacher` assignment (`assignmentService.hasSubjectAssignment`).
 * The scope tree has no subject axis, so `can()` alone would hand every
 * subject-content write in a section to every teacher in it — the Physics
 * teacher entering Chemistry marks.
 *
 * Lives HERE, beside the permission vocabulary it is written in, rather than
 * in the trpc builders: check:builders must import it WITHOUT executing any
 * runtime graph (env validation, Redis client), and this module is pure.
 * The builder's `subjectGate` option and this list are the two halves of the
 * same decision; the static guard fails a router that names one of these
 * permissions without the option.
 *
 * A READ of the same content is not gated — the fact decides who may WRITE,
 * not who may look. `homework:*` joins when its slice lands.
 */
export const SUBJECT_GATED_WRITES: ReadonlySet<Permission> = new Set([
  "marks:create",
  "marks:update",
  "marks:delete",
  "homework:create",
  "homework:update",
  "homework:delete",
  // Grading answers a section+subject fact exactly like entering marks does.
  "homework:grade",
] satisfies Permission[]);
