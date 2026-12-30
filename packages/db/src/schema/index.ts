// The barrel drizzle-kit reads (see drizzle.config.ts `schema`) and the one
// client.ts passes to drizzle() for relational queries. A table missing from
// here is invisible to migrations — add every new domain file.

// better-auth's own tables. Text ids, not uuid (hard rule 10).
export * from "./auth";

// The tenant: organizations (the Trust) → schools (branches). ADR-001.
export * from "./organization";

// Authorization: the scope tree, per-org permissions, role assignments, audit.
export * from "./authz";

// People: staff, guardians, students, and the student portal access map.
export * from "./people";

// Academic structure: academic years → classes → sections. Phase 2.
export * from "./academic";

// Attendance: the calendar (marking gate), policy, periods — and in 0008 the
// record layer. Phase 3.
export * from "./attendance";

// Fees: heads → structures → lines, late-fee rules — and in 0011 the
// assignment/billing/collection/ledger layers. Phase 4.
export * from "./fees";

// Exams: subject types -> exams -> components; the marks pipeline; the
// computed chain; published cards. Phase 5 (ADR-032).
export * from "./exam";

// Results v2 (ADR-079): result setups, named pass rules, student subject
// exceptions and per-student notes on a result. Nothing computed is stored.
export * from "./results";

// Storage: metadata for files kept in S3-compatible buckets (ADR-063) and the
// student photo that points at one.
export * from "./storage";

// ID cards: per-school student ID card templates. Slice 2a.
export * from "./idcard";

// Public sites: the org's website at {slug}.mskool.in. ADR-041.
export * from "./publicsite";

// Homework: assignments → targets → student_assignments (with the check
// result) → one submission each; the question bank and one-attempt quizzes.
// ADR-039, rebuilt by ADR-064.
export * from "./homework";

// School setup (ADR-087): day-one answers and steps skipped on purpose.
export * from "./setup";

// Payroll (ADR-088): salaries, monthly slips, payments, advances and their
// own append-only ledger. Never touches the fee ledger.
export * from "./payroll";

// Staff attendance (ADR-089): marks, leave, the staff calendar and working weeks.
export * from "./staff-attendance";

// Notifications: the event queue, the inbox, phones and pushes.
export * from "./notification";

// Timetable (ADR-104): one draft and dated published versions per branch session.
export * from "./timetable";

// Notices (ADR-119): what the school writes to families and staff, and the replies.
export * from "./notice";
