/**
 * @repo/contracts — the shared vocabulary.
 *
 * Zod schemas derived from the Drizzle tables via drizzle-zod, so validation
 * and the database cannot drift: rename a column and this package stops
 * compiling, which is the point of the type chain (AGENTS.md).
 */

// Auth: registration and profile input shapes used by the web app's forms.
export * from "./contracts/auth.contract";

// The tenant: organizations (the Trust) and the schools beneath them.
export * from "./contracts/organization.contract";

// The signed-in caller: which orgs they hold a role in, and what they may see
// inside each. The client's first call after sign-in.
export * from "./contracts/me.contract";

// Academic structure: years, classes, sections.
export * from "./contracts/academic.contract";

// Subjects: the school's subject catalogue.
export * from "./contracts/subject.contract";

// The teaching-assignment layer: which subjects a class takes in a year, and
// who teaches what where — the fact checkSubjectAccess reads (ADR-012).
export * from "./contracts/assignment.contract";

// Homework/assignments: settings, rubrics, the assignment lifecycle,
// submissions, evaluations, comments, and the portal's family door. ADR-039.
export * from "./contracts/homework.contract";




// Terms: the subdivisions of an academic year the exam chain reads.
export * from "./contracts/term.contract";

// Enrollments: the year anchor — one row per student per academic year.
export * from "./contracts/enrollment.contract";

// Students: the identity registry — written once at admission, read through
// the year anchor everywhere else.
export * from "./contracts/student.contract";

// Guardians: parents' contact truth; family logins follow automatically.
export * from "./contracts/guardian.contract";

// Attendance: the calendar (marking gate), the school's marking policy, and
// the period structure. The record-layer schemas land with the marking flow.
export * from "./contracts/attendance.contract";
export * from "./contracts/attendance-markers.contract";

// Fees: the configuration vocabulary (heads, structures, lines, late-fee
// rules, subscriptions, concessions). The billing and collection schemas
// land with F4/F5. Phase 4.
export * from "./contracts/fees.contract";

// Exams: subject types, blueprint, the marks pipeline, the computed chain,
// publication + the versioned snapshot. Phase 5 (ADR-032).
export * from "./contracts/exam.contract";

// Admit cards: the Print screen's list read, the document and the shared page plan (ADR-077).
export * from "./contracts/admit_card.contract";

// Admission slips: one student's summary, the Print screen's list and the document (ADR-083).
export * from "./contracts/admission_slip.contract";
export * from "./contracts/family_code_print.contract";

// Report card designs (ADR-080): pages, free header/footer elements, growing body blocks.
export * from "./contracts/report_card_design.contract";


// Portal access: the family login's credential lifecycle (ADR-007).
export * from "./contracts/portal-access.contract";

// Staff: the employment register and its login provisioning (ADR-008, ADR-035).
export * from "./contracts/staff.contract";

// Roles: role assignments and the read-only permission matrix (ADR-005).
export * from "./contracts/role.contract";

// ID cards: the template document vocabulary (percent-geometry elements) and
// the card-data payload it binds into. Slice 2a.
export * from "./contracts/id_card.contract";

// Public sites: the org website's content vocabulary — sections, cards,
// theme. NOT drizzle-zod; org_public_sites stores this as jsonb (ADR-041).
export * from "./contracts/public_site.contract";

// Storage (ADR-063): purposes, upload links, and the image reference every
// read returns instead of a bare object id.
export * from "./contracts/storage.contract";

// Family reads (ADR-062): the narrow parent/student shapes for portalAttendance,
// portalFees and portalExam.schedule. Hand-written, never table-derived.
export * from "./contracts/portal.contract";

// Staff Home's own reads (ADR-072).
export * from "./contracts/home.contract";

// Results v2 setup (ADR-079): named pass rules, class defaults, result setups.
export * from "./contracts/results.contract";

// Add many students (ADR-084): the draft sheet per section. The cell rules are
// in "@repo/contracts/student-draft", shared with the phone.
export * from "./contracts/student_draft.contract";

// School setup (ADR-087): the setup hub read and its writes.
export * from "./contracts/setup.contract";

// Payroll: salaries, monthly slips, payments, advances and the payroll ledger (ADR-088).
export * from "./contracts/payroll.contract";

// Staff attendance, leave and the staff calendar (ADR-089).
export * from "./contracts/staff-attendance.contract";

// A school's own notification text, Bangla dates and on/off per kind (ADR-094).
export * from "./contracts/notification-text.contract";

// A branch's WhatsApp messages to parents and their language (ADR-102).
export * from "./contracts/parent-message.contract";

// Timetable (ADR-104). Its rules are in "@repo/contracts/timetable", shared with the web.
export * from "./contracts/timetable.contract";

// Fees already paid (ADR-113). Its rules are in "@repo/contracts/old-fees", shared with the web.
export * from "./contracts/old-fees.contract";

// Notices (ADR-119): written by the school, read and answered by families and staff.
export * from "./contracts/notice.contract";

// The platform owner's dashboard (ADR-135): every school, read-only.
export * from "./contracts/platform.contract";
