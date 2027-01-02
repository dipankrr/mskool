/**
 * @repo/services — business logic. Classes plus an exported singleton each.
 *
 * No HTTP awareness here: no request, no response, no tRPC types. Services
 * take a DataScope as a required argument and filter every query by it
 * (hard rule 1), which is what makes a missing tenancy filter a compile error.
 */

export * from "./organization.service";

// The signed-in caller's own access. Takes an already-loaded auth cache rather
// than a DataScope: here the scope is the answer, not an argument.
export * from "./identity.service";

// Academic years, classes, sections — the time and structure dimensions every
// later domain hangs off.
export * from "./academic.service";

// The school's subject catalogue. School-level like years and classes; the
// subject-authority check (checkSubjectAccess) arrives with marks, S3.
export * from "./subject.service";

// The teaching-assignment layer: which subjects a class takes in a year, and
// who teaches what where — the fact checkSubjectAccess reads (ADR-012).
export * from "./assignment.service";
export * from "./assignment-access.service";
export * from "./teaching-overview.service";



// Terms: the subdivisions of an academic year — the school-level time slices
// the exam chain and the term screens hang off.
export * from "./term.service";

// Students: the B6 adapter for the student's owning branch. The full
// staff/portal surface lands with the enrollment slice (S5).
export * from "./student.service";
// The admit flow's one save, and the admission-number sequence.
export * from "./admission-number";
export * from "./admission.service";
// Add many students (ADR-084): a draft sheet per section, saved through admit.
export * from "./student-draft.service";

// Enrollments: the year anchor — staff track by scope, portal track by owned
// studentId. Hard rule 6's interface half lives here.
export * from "./enrollment-status";
export * from "./enrollment.service";

// Attendance: calendar (the marking gate), marking policy, periods. The
// marking flow and the record layer append to this file in C5.
export * from "./attendance.service";
// Who may mark a section's attendance, someone else for a day, and requests (ADR-105).
export * from "./attendance-markers.service";
// How attendance is counted (ADR-061): the pure rules and the "so far" read.
export * from "./attendance-counting";
export * from "./attendance-to-date";

// Fees: the configuration layer — heads, structures, lines, late-fee rules,
// subscriptions, concessions. The billing engine (F4) and collection (F5)
// are their own files. Phase 4.
export * from "./fees.service";

// Fees: the billing engine — assignment resolution, the idempotent
// installment generator, concession re-apportionment, opening balances.
// The pure maths lives in fees-maths (no db imports, hermetically tested).
export * from "./fees-maths";
export * from "./fees-billing.service";

// Fees: collection and the ledger — recordPayment (row-locked, idempotent),
// the named status transitions, refunds, waivers, the gateway system path.
export * from "./fees-collection.service";
export * from "./fees-dashboard.service";
export * from "./fees-report.service";
export * from "./fees-check.service";
export * from "./fees-correction.service";
export * from "./fees-warning.service";
export * from "./fees-integrity.service";
export * from "./fees-alert.service";
export * from "./fees-second-look.service";
export { feesGuard } from "./fees-guard";
export * from "./fees-session.service";
export * from "./fees-old.service";

// Fees: printed documents. The API fills a template and returns HTML; the client
// turns it into a PDF. Templates live here so a layout fix needs no app release.
export * from "./fee-documents/amount-words";
export * from "./fee-documents.service";
export * from "./school-logo";
export * from "./exams-maths";

// Exams: config/blueprint/lifecycle, the marks pipeline, and the compute/
// publication engine. Phase 4 (B4).
export * from "./exam-config.service";
export * from "./exam-marks.service";
export * from "./portal-results.service";
// Results v2 (ADR-079): the pure engine, the loader and the class result read.
export * from "./results-v2.service";
export * from "./result-setup.service";
export * from "./class-subject-setup.service";
export * from "./marks-batch.service";
export * from "./results-publish.service";
export * from "./report-card-designs.service";
export * from "./result-notes.service";
export { checkTermEntriesForPublish, setCarriesTermGrades } from "./term-grade-entries";
export { computeResult, linesForChoice } from "./result-engine";
export type * from "./result-engine";
export { loadSubjectsTaken, subjectsTaken } from "./subject-lookup";
export type { ResultTarget } from "./result-loader";
export * from "./service-error";

// Portal access: the family login's credential lifecycle (ADR-007) —
// activation, password reset, and the phone change (audit + revocation).
export * from "./portal-access.service";

// Guardians: parents' contact truth; family logins follow automatically.
export * from "./guardian.service";

// Staff: the employment register and its login provisioning (ADR-035).
export * from "./staff.service";
export * from "./staff-photo.service";
export * from "./staff-login.service";

// Roles: granting, revoking, and reading role assignments (ADR-005, ADR-035).
export * from "./role.service";

// Storage (ADR-063): files in S3-compatible buckets — upload links, processing,
// attaching, read links — and the sweeper that deletes what nothing uses.
export * from "./storage.service";
export * from "./storage-worker.service";
export {
  MemoryObjectStore,
  StorageNotConfiguredError,
  getObjectStore,
  setObjectStoreForTests,
  type ObjectStore,
} from "./storage/object-store";

// ID cards: template CRUD, the starter-design adopt, and the card-data
// resolver the print page renders against. Slice 2a.
export * from "./idcard.service";
// Printing ID cards from the phone: the Students list in, finished HTML out.
export * from "./id-card-print.service";
// Admit cards for one exam, class and section, with the fee-dues choices (ADR-077).
export * from "./admit-card.service";
export * from "./admission-slip.service";
export * from "./family-code-print.service";

// Homework: give, check, the student side. ADR-039, rebuilt by ADR-064.
export * from "./homework-access";
export * from "./homework.service";
export * from "./homework-rules";

// Homework questions: the bank, the per-quiz snapshot, one attempt per child
// and the auto-marking engine.
export * from "./homework-questions.service";

// Homework sweeper (ADR-040): scheduled giving, quiz hand-in at close, missing
// work. Idempotent, Redis-leased.
export * from "./homework-worker.service";

// Public sites: the org website engine — draft/publish split, the anonymous
// published-snapshot read. ADR-041.
export * from "./public-site.service";

// Family reads (ADR-062): the child resolver every portal read starts from,
// the attendance ranking rules, and the family attendance reads.
export * from "./portal-child";
export * from "./attendance-ranking";
export * from "./portal-attendance.service";
export * from "./portal-fees.service";
export * from "./portal-timetable.service";
export * from "./portal-exam-schedule.service";

// Staff Home's own reads (ADR-072): sections' day, my papers, All branches.
export * from "./home.service";
export * from "./home-desk.service";

// School setup (ADR-087): setup checks read from real data.
export * from "./setup.service";
export * from "./setup-template.service";
export * from "./setup-copy.service";
export * from "./setup-fees.service";

// Payroll (ADR-088): salaries and the pay month, the money, and reading it back.
export * from "./payroll.service";
export * from "./payroll-money.service";
export * from "./payroll-run.service";
export * from "./payroll-books.service";
export type { PayActor } from "./payroll-store";

// Staff attendance (ADR-089): the day and the register, leave, the staff calendar.
export * from "./staff-attendance.service";
export * from "./staff-leave.service";
export * from "./staff-calendar.service";
export { staffCheckInService } from "./staff-check-in.service";

/** Rules copied from another branch (G12). */
export * from "./branch-settings-copy.service";

// Notifications: emit inside a save, the tick (fan-out, push, receipts,
// cleanup) and the family and staff inboxes.
export * from "./notify";
export { parentMessageService } from "./parent-message.service";

// The timetable (ADR-104): the draft, dated versions, and what runs today.
export { timetableService } from "./timetable.service";
// One-day cover for a teacher who is away (ADR-109).
export { clearCoverDays, timetableCoverService } from "./timetable-cover.service";
export { secondLook, type Disagreement } from "./result-second-look";

// Notices (ADR-119): written, approved, sent, answered.
export { noticeService } from "./notice.service";
export { rupees } from "./fee-documents/html";

// The platform owner's dashboard (ADR-135): above tenancy, owner only.
export { platformService } from "./platform.service";
