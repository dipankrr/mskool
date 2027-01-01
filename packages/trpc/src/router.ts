// The health check lives in trpc.ts beside the builders it needs — see the
// comment there for why no ungated builder is exported instead.
import { healthRouter, router } from "./trpc";
import { academicRouter } from "./routers/academic.router";
import { assignmentRouter } from "./routers/assignment.router";
import { timetableRouter } from "./routers/timetable.router";
import { attendanceRouter } from "./routers/attendance.router";
import { enrollmentRouter, portalRouter } from "./routers/enrollment.router";
import { examRouter, portalExamRouter } from "./routers/exam.router";
import { feesRouter } from "./routers/fees.router";
import { guardianRouter } from "./routers/guardian.router";
import { homeRouter } from "./routers/home.router";
import { homeworkRouter, portalHomeworkRouter } from "./routers/homework.router";
import { idCardRouter } from "./routers/id_card.router";
import { publicSiteRouter } from "./routers/public_site.router";
import { meRouter } from "./routers/me.router";
import { deskReminderRouter, notificationRouter, notificationTextRouter, portalNotificationRouter } from "./routers/notification.router";
import { parentMessageRouter } from "./routers/parent-message.router";
import { payrollRouter } from "./routers/payroll.router";
import { staffAttendanceRouter } from "./routers/staff-attendance.router";
import { platformRouter } from "./routers/platform.router";
import { portalAccessRouter } from "./routers/portal-access.router";
import { portalAttendanceRouter } from "./routers/portal-attendance.router";
import { portalFeesRouter } from "./routers/portal-fees.router";
import { portalTimetableRouter } from "./routers/portal-timetable.router";
import { roleRouter } from "./routers/role.router";
import { schoolRouter } from "./routers/school.router";
import { staffRouter } from "./routers/staff.router";
import { storageRouter } from "./routers/storage.router";
import { studentRouter } from "./routers/student.router";
import { oldFeesRouter } from "./routers/old-fees.router";
import { studentDraftRouter } from "./routers/student_draft.router";
import { setupRouter } from "./routers/setup.router";
import { noticeRouter, portalNoticeRouter } from "./routers/notice.router";
import { subjectRouter } from "./routers/subject.router";

// Domain routers land here as each phase ships — see docs/TASKS.md.
// Staff routers are namespaced <domain>.*; student portal routers portal.*.
export const appRouter = router({
  health: healthRouter,
  // Not namespaced by domain: `me` is about the caller, not a domain, and it is
  // the call that supplies the organizationId every other staff route requires.
  me: meRouter,
  // Staff Home's own reads (ADR-072): home.attendanceToday, home.myPapers, home.org.
  home: homeRouter,
  school: schoolRouter,
  // School setup hub (ADR-087): setup.status and its few writes.
  setup: setupRouter,
  // Academic structure: academic.year.*, academic.class.*, academic.section.*.
  academic: academicRouter,
  // The school's subject catalogue: subject.list, subject.byId, …
  subject: subjectRouter,
  // The identity registry: student.list/byId/create/update/deactivate. The
  // year anchor (rosters) lives on the enrollment router beside it.
  student: studentRouter,
  // Add many students (ADR-084): draft sheets per section, saved through admit.
  studentDraft: studentDraftRouter,
  oldFees: oldFeesRouter,
  // Parents' contact truth: guardian.list/add/update/detach. Family logins
  // follow the contact record, so these writes move credentials with them
  // (ADR-037's follow-up).
  guardian: guardianRouter,
  // The teaching-assignment layer: assignment.subjectMapping.* (which subjects
  // a class takes in a year) and assignment.teacherAssignment.* (who teaches
  // what where, append-on-change).
  assignment: assignmentRouter,
  // The timetable (ADR-104): the draft, publishing it, and what is running.
  timetable: timetableRouter,
  // The year anchor: enrollment.* on the staff track.
  enrollment: enrollmentRouter,
  // Attendance: attendance.calendar.* (the marking gate), attendance.policy.*,
  // attendance.period.* — marking/status/summary join in C6.
  attendance: attendanceRouter,
  // Fees: fee.head.*, fee.structure.* (lines + late-fee rules),
  // fee.subscription.*, fee.assignment.* (assign + generate + concessions),
  // fee.installment.* (dues + waive), fee.payment.* (record + transitions +
  // refunds), fee.ledger.* (the ledger + opening balances).
  fees: feesRouter,
  // Payroll (ADR-088): payroll.* and nothing of it in fees. Its own permissions.
  payroll: payrollRouter,

  // Staff attendance (ADR-089): days, leave and the staff calendar. Nothing of students'.
  staffAttendance: staffAttendanceRouter,
  // The student portal: portal.enrollment.* — ownership only, no can(). More
  // portal domains join this sub-router as they land.
  portal: portalRouter,
  // Exams: exam.subjectTypes.* / gradingScales.* / passCriteria.* / exam.* /
  // schedules.* / components.* / eligibility.* / marks.* (the autosave cell
  // is subject-gated, ADR-029) / results.* / publication.* / cards.* — and
  // the portal's ONLY exam door, portal.exam.results.*, reading published
  // snapshots exclusively (hard rule 8).
  exam: examRouter,
  portalExam: portalExamRouter,
  // Staff administration of the family login's credential (ADR-007): each
  // action is its own permission; audit rows + session revocation are the
  // service's business.
  portalAccess: portalAccessRouter,
  // Family reads (ADR-062), ownership only like every portal door: the
  // child's attendance month, overview and section ranking, all "so far".
  portalAttendance: portalAttendanceRouter,
  // The child's fees, read-only: summary, one payment, receipt, statement.
  portalFees: portalFeesRouter,
  portalTimetable: portalTimetableRouter,
  // The employment register and its login provisioning (ADR-008, ADR-035):
  // staff.list/byId/create/update/deactivate + the login acts.
  staff: staffRouter,
  // Role assignments: grant at the addressed scope, revoke with a reason,
  // and the read-only permission matrix (ADR-005, ADR-035).
  role: roleRouter,
  // ID cards (slice 2a): idCard.template.* (list/get/create/update/adopt/
  // setDefault, gated id_card:manage on writes / id_card:print on reads) and
  // idCard.cardData — the server-resolved payload the print page renders
  // against, gated id_card:print. Photos ride the student router.
  idCard: idCardRouter,
  // Homework/assignments (ADR-039): homework.settings/rubrics (school
  // configuration), homework.create/update/publish/cancel/close,
  // homework.students.* (the grading grid, evaluate/extend/excuse), and
  // homework.comments — plus the family door, portalHomework.* (ownership
  // only: list/get/submit/acknowledge/comments).
  homework: homeworkRouter,
  portalHomework: portalHomeworkRouter,
  // Public sites (ADR-041): publicSite.bySlug is the anonymous door
  // {slug}.mskool.in renders through (published snapshot only); the rest is
  // the staff editor track, gated public_site:read/edit/publish.
  publicSite: publicSiteRouter,
  // Storage (ADR-063): storage.complete, the step every direct upload shares.
  // Upload links come from each domain's own gated endpoint.
  storage: storageRouter,
  // Notifications: notifications.* is the caller's own staff inbox and phones;
  // portalNotifications.* the family inbox (ownership, "seen up to").
  notifications: notificationRouter,
  portalNotifications: portalNotificationRouter,
  notificationText: notificationTextRouter,
  parentMessage: parentMessageRouter,
  deskReminders: deskReminderRouter,
  // Notices (ADR-119): notice.* writes, approves and answers; portalNotice.* is
  // the family door (ownership only).
  notice: noticeRouter,
  portalNotice: portalNoticeRouter,
  // Every school on mskool, for its owner (ADR-135). platformProcedure only.
  platform: platformRouter,
});





export type AppRouter = typeof appRouter;
export { createContext } from "./context";
