import type { Href } from "expo-router";

import type { AppIconName } from "../../components/app-icon";
import { copy } from "../../lib/copy";

/**
 * The sidebar's map: the web sidebar's three groups (Daily, Academics,
 * Administration) and its fold-open items, filled with the screens the phone
 * has. Every line is filtered by the caller's permission hints, item by item,
 * so a sub-line never rescues a parent the caller cannot open; the server
 * re-checks every screen anyway.
 *
 * A line is a place or an action. An action that needs something chosen first
 * (a section needs its class, a teacher needs a section) goes to the screen
 * where that choice is made, not to a dead end. Only what needs one particular
 * student, staff member or paper stays out: that is reached from the record.
 */

export type NavSub = {
  key: string;
  label: string;
  href: Href;
  /** Starts something (Admit a student) rather than opening a list. */
  action?: boolean;
  /** A bottom tab: switch to it instead of pushing a screen over the tabs. */
  tab?: boolean;
};

export type NavItem = {
  key: string;
  label: string;
  icon: AppIconName;
  /** Where the item itself goes when it has no sub-lines. */
  href?: Href;
  tab?: boolean;
  /** Not built yet: shown, tagged, not tappable. */
  soon?: boolean;
  subs: NavSub[];
};

export type NavGroup = { key: string; label: string | null; items: NavItem[] };

type Has = (permission: string) => boolean;

/** Lands on a list with its add sheet already open. */
const CREATE = { create: "1" } as const;

const printDoc = (doc: string): Href => ({ pathname: "/print", params: { doc } });

/** One section of Settings (ADR-098), listed beside the work it changes. */
const settings = (section: string): Href => `/settings/${section}` as Href;

type SubDraft = NavSub & { can: boolean };
type ItemDraft = Omit<NavItem, "subs"> & { can: boolean; subs?: SubDraft[] };

/** What this person has of their own, which no permission tells. */
type Mine = { attendance?: boolean; salary?: boolean };

export function buildNav(has: Has, mine: Mine = {}): NavGroup[] {
  const any = (...permissions: string[]) => permissions.some(has);
  const n = copy.shell.nav;
  const canPhotos = has("student:update") && has("student:read");
  const canExamSetup = has("exam:create") || has("exam:update");
  const canAttendanceSetup = has("attendance:update");
  const canFeeSetup = has("fee_structure:read");
  // The same permissions as Print's own "What to print" menu (doc-rows.ts).
  const canSlips = has("student:update");
  const canIdCards = has("id_card:print");
  const canReportCards = has("report_card:read");
  const canAdmitCards = has("exam:read");

  const groups: { key: string; label: string | null; items: ItemDraft[] }[] = [
    {
      key: "top",
      label: null,
      items: [
        { key: "home", label: n.home, icon: "home", href: "/home", tab: true, can: true },
        { key: "notifications", label: n.notifications, icon: "bell", href: "/notifications", can: true },
        { key: "my-attendance", label: n.myAttendance, icon: "attendance", href: "/my-attendance", can: Boolean(mine.attendance) },
        { key: "my-salary", label: n.mySalary, icon: "wallet", href: "/my-salary", can: Boolean(mine.salary) },
        { key: "profile", label: n.myProfile, icon: "person", href: "/profile", can: true },
      ],
    },
    {
      key: "daily",
      label: copy.shell.groups.daily,
      items: [
        {
          key: "students",
          label: n.students,
          icon: "students",
          can: has("student:read"),
          subs: [
            { key: "students-all", label: n.allStudents, href: "/(staff)/(tabs)/students", tab: true, can: true },
            { key: "students-admit", label: n.admit, href: "/admit-student", action: true, can: has("student:create") },
            { key: "students-add-many", label: n.addMany, href: "/students/add-many", action: true, can: has("student:create") },
            { key: "students-photos", label: n.bulkPhotos, href: "/students/photos", can: canPhotos },
            { key: "students-photo-day", label: n.photoDay, href: "/students/photo-day", can: canPhotos },
            { key: "students-admission-numbers", label: n.admissionNumbers, href: "/students/admission-numbers", can: has("school_settings:update") },
            { key: "students-settings", label: n.studentSettings, href: settings("students"), can: has("school_settings:update") && has("school:read") },
            { key: "students-slips", label: n.admissionSlips, href: printDoc("slip"), can: canSlips },
            { key: "students-id-cards", label: n.idCards, href: printDoc("id"), can: canIdCards },
            // Per student: the roster is where one is picked.
            { key: "students-edit", label: n.editStudent, href: "/(staff)/(tabs)/students", tab: true, action: true, can: has("student:update") },
            { key: "students-family", label: n.familyLogin, href: "/(staff)/(tabs)/students", tab: true, action: true, can: has("student:update") },
          ],
        },
        {
          key: "attendance",
          label: n.attendance,
          icon: "attendance",
          can: any("attendance:read", "attendance:create"),
          subs: [
            { key: "attendance-mark", label: n.markAttendance, href: "/attendance", tab: true, action: has("attendance:create"), can: true },
            { key: "attendance-who", label: n.whoMarks, href: "/attendance/manage/who-marks", can: canAttendanceSetup },
            { key: "attendance-calendar", label: n.attendanceCalendar, href: "/attendance/manage/calendar", can: canAttendanceSetup },
            { key: "attendance-holiday", label: n.markHoliday, href: "/attendance/manage/calendar", action: true, can: canAttendanceSetup },
            // Periods and policy are per section: the hub is where one is picked.
            { key: "attendance-periods", label: n.attendancePeriods, href: "/attendance/manage", can: canAttendanceSetup },
            { key: "attendance-policy", label: n.attendancePolicy, href: "/attendance/manage", can: canAttendanceSetup },
            { key: "attendance-calendar-setup", label: n.calendarSetup, href: "/attendance/manage/calendar-setup", action: true, can: canAttendanceSetup },
            { key: "attendance-settings", label: n.attendanceSettings, href: settings("attendance"), can: canAttendanceSetup && has("attendance:read") },
          ],
        },
        {
          key: "notices",
          label: n.notices,
          icon: "notice",
          can: has("announcement:read"),
          subs: [
            { key: "notices-all", label: n.allNotices, href: "/notices", can: true },
            { key: "notices-write", label: n.writeNotice, href: "/notices/write", action: true, can: has("announcement:create") },
          ],
        },
        {
          key: "timetable",
          label: n.timetable,
          icon: "clock",
          can: has("timetable:read"),
          subs: [
            { key: "timetable-open", label: n.timetableOpen, href: "/timetable", can: true },
            { key: "timetable-now", label: n.timetableNow, href: { pathname: "/timetable", params: { school: "1" } }, can: true },
            { key: "timetable-cover", label: n.timetableCover, href: "/timetable-cover", can: has("timetable:update") },
            { key: "timetable-review", label: n.timetableReview, href: { pathname: "/timetable", params: { review: "1" } }, can: has("timetable:update") },
          ],
        },
        {
          key: "homework",
          label: n.homework,
          icon: "homework",
          can: has("homework:read"),
          subs: [
            { key: "homework-tab", label: n.homeworkToday, href: "/homework", tab: true, can: true },
            { key: "homework-give", label: n.giveHomework, href: "/homework/give", action: true, can: has("homework:create") },
            { key: "homework-check", label: n.checkHomework, href: "/homework", tab: true, action: true, can: has("homework:grade") },
            { key: "homework-all", label: n.allHomework, href: "/homework/all", can: true },
            { key: "homework-bank", label: n.questionBank, href: "/homework/bank", can: true },
          ],
        },
        {
          key: "fees",
          label: n.fees,
          icon: "fees",
          can: any("fee_report:read", "student_fee_assignment:read"),
          subs: [
            { key: "fees-desk", label: n.feesOverview, href: "/fees", tab: true, can: true },
            { key: "fees-dues", label: n.whoOwes, href: { pathname: "/fees/collect", params: { mode: "browse" } }, can: has("fee_report:read") },
            { key: "fees-collect", label: n.collect, href: "/fees/collect", action: true, can: has("fee_payment:create") },
            { key: "fees-payments", label: n.payments, href: "/fees/payments", can: has("fee_payment:read") },
            { key: "fees-ledger", label: n.ledger, href: "/fees/ledger", can: has("fee_report:read") },
            { key: "fees-report", label: n.feeReport, href: "/fees/report", can: has("fee_report:read") },
            { key: "fees-check", label: n.feesCheck, href: "/fees/check", can: canFeeSetup },
            { key: "fees-receipt", label: n.printReceipt, href: "/fees/payments", action: true, can: has("fee_payment:read") },
            { key: "fees-setup", label: n.feeSetup, href: "/fees/setup", can: canFeeSetup },
            { key: "fees-heads", label: n.feeHeads, href: "/fees/setup/heads", can: has("fee_head:read") },
            { key: "fees-structures", label: n.feeStructures, href: "/fees/setup/structures", can: canFeeSetup },
            { key: "fees-services", label: n.feeServices, href: "/fees/setup/services", can: canFeeSetup },
            { key: "fees-previous-dues", label: n.previousDues, href: "/fees/setup/previous-dues", can: canFeeSetup },
            { key: "fees-settings", label: n.feeSettings, href: settings("fees"), can: canFeeSetup },
            {
              key: "fees-add-head",
              label: n.addFeeHead,
              href: { pathname: "/fees/setup/heads", params: CREATE },
              action: true,
              can: has("fee_head:read") && has("fee_head:create"),
            },
            {
              key: "fees-add-structure",
              label: n.addFeeStructure,
              href: { pathname: "/fees/setup/structures", params: CREATE },
              action: true,
              can: has("fee_structure:read") && has("fee_structure:create"),
            },
          ],
        },
      ],
    },
    {
      key: "academics",
      label: copy.shell.groups.academics,
      items: [
        {
          key: "classes",
          label: n.classes,
          icon: "stack",
          can: has("class:read"),
          subs: [
            { key: "classes-all", label: n.classSection, href: "/class-section", can: true },
            {
              key: "classes-create",
              label: n.createClass,
              href: { pathname: "/class-section", params: CREATE },
              action: true,
              can: has("class:create"),
            },
            // A section belongs to a class: the list is where its class is picked.
            { key: "classes-add-section", label: n.addSection, href: "/class-section", action: true, can: has("section:create") },
            { key: "classes-terms", label: n.terms, href: "/terms", can: has("academic_year:read") },
            {
              key: "classes-add-term",
              label: n.addTerm,
              href: "/term-form",
              action: true,
              can: has("academic_year:read") && has("academic_year:create"),
            },
            { key: "classes-setup", label: n.academicSetup, href: "/academic-setup", can: true },
          ],
        },
        {
          key: "subjects",
          label: n.subjects,
          icon: "subject",
          can: has("subject:read"),
          subs: [
            { key: "subjects-all", label: n.allSubjects, href: "/subject-mapping", can: true },
            {
              key: "subjects-add",
              label: n.addSubject,
              href: { pathname: "/subject-mapping", params: CREATE },
              action: true,
              can: has("subject:create"),
            },
            { key: "subjects-map", label: n.mapSubjects, href: "/subject-mapping", action: true, can: has("subject:update") },
          ],
        },
        {
          key: "exams",
          label: n.exams,
          icon: "exams",
          can: has("exam:read"),
          subs: [
            { key: "exams-all", label: n.allExams, href: "/exams", can: true },
            { key: "exams-create", label: n.createExam, href: "/exams/exam-form", action: true, can: has("exam:create") },
            // Marks belong to a paper: the exam list is where one is picked.
            { key: "exams-enter-marks", label: n.enterMarks, href: "/exams", action: true, can: has("marks:create") },
            // Eligibility belongs to an exam: the list is where one is picked.
            { key: "exams-eligibility", label: n.eligibility, href: "/exams", action: true, can: canExamSetup },
            { key: "exams-final", label: n.finalResults, href: "/exams/final", can: true },
            { key: "exams-admit-cards", label: n.admitCards, href: printDoc("admit"), can: true },
            { key: "exams-report-cards", label: n.reportCards, href: printDoc("report"), can: canReportCards },
            { key: "exams-student-subjects", label: "Student subjects", href: "/exams/setup/student-subjects", can: canExamSetup },
            { key: "exams-setup", label: n.examSetup, href: "/exams/setup", can: canExamSetup },
            { key: "exams-settings", label: n.examSettings, href: settings("exams"), can: canExamSetup },
            { key: "exams-scales", label: n.gradingScales, href: "/exams/setup/grading-scales", can: canExamSetup },
            { key: "exams-pass-criteria", label: n.passCriteria, href: "/exams/setup/pass-criteria", can: canExamSetup },
            { key: "exams-add-criteria", label: n.addPassCriteria, href: "/exams/setup/pass-criteria", action: true, can: has("exam:create") },
            { key: "exams-annual-rules", label: n.annualRules, href: "/exams/setup/annual-rules", can: canExamSetup },
            { key: "exams-add-rule", label: n.addAnnualRule, href: "/exams/setup/annual-rules", action: true, can: has("exam:create") },
            { key: "exams-subject-types", label: n.subjectTypes, href: "/exams/setup/subject-types", can: canExamSetup },
            {
              key: "exams-add-scale",
              label: n.addGradingScale,
              href: "/exams/setup/grading-scales/new",
              action: true,
              can: has("exam:create"),
            },
          ],
        },
        {
          key: "teaching",
          label: n.teaching,
          icon: "school",
          can: has("teacher_assignment:read"),
          subs: [
            { key: "teaching-overview", label: n.teachingOverview, href: "/teaching", can: true },
            // A teacher is given to a section: Teaching is where one is picked.
            { key: "teaching-assign", label: n.assignTeacher, href: "/teaching", action: true, can: has("teacher_assignment:create") },
            { key: "teaching-settings", label: n.teachingSettings, href: "/teaching-settings", can: has("school_settings:update") },
          ],
        },
      ],
    },
    {
      key: "administration",
      label: copy.shell.groups.administration,
      items: [
        {
          key: "print",
          label: n.print,
          icon: "print",
          can: canSlips || canIdCards || canReportCards || canAdmitCards,
          subs: [
            { key: "print-slips", label: n.admissionSlips, href: printDoc("slip"), can: canSlips },
            { key: "print-admit", label: n.admitCards, href: printDoc("admit"), can: canAdmitCards },
            { key: "print-id", label: n.idCards, href: printDoc("id"), can: canIdCards },
            { key: "print-report", label: n.reportCards, href: printDoc("report"), can: canReportCards },
            { key: "print-receipts", label: n.printReceipt, href: "/fees/payments", action: true, can: has("fee_payment:read") },
          ],
        },
        {
          key: "staff",
          label: n.staff,
          icon: "person",
          can: has("staff:read"),
          subs: [
            { key: "staff-all", label: n.allStaff, href: "/staff-list", can: true },
            { key: "staff-add", label: n.addStaff, href: "/staff-form", action: true, can: has("staff:create") },
            // Per person: the staff list is where one is picked.
            // With staff attendance, leave has dates and days left; without it, the staff record only says "on leave".
            { key: "staff-leave", label: n.staffLeave, href: has("staff_attendance:mark") ? "/staff-days/leave-form" : "/staff-list", action: true, can: has("staff_attendance:mark") || has("staff:update") },
            { key: "staff-invite", label: n.inviteStaff, href: "/staff-list", action: true, can: has("staff:update") },
          ],
        },
        {
          key: "staff-attendance",
          label: n.staffToday,
          icon: "attendance",
          can: has("staff_attendance:read"),
          subs: [
            { key: "staff-days", label: n.staffToday, href: "/staff-days", action: has("staff_attendance:mark"), can: true },
            { key: "staff-days-month", label: n.staffMonth, href: "/staff-days/month", can: true },
            { key: "staff-days-leave", label: n.staffLeaveList, href: "/staff-days/leave", can: true },
            { key: "staff-days-calendar", label: n.staffCalendar, href: "/staff-days/calendar", can: true },
            { key: "staff-days-settings", label: n.staffAttendanceSettings, href: "/staff-days/settings", can: has("staff_attendance:manage") },
            { key: "staff-days-check-in", label: n.staffCheckIn, href: "/staff-days/check-in", can: has("staff_attendance:manage") },
            { key: "staff-days-times", label: n.staffTimes, href: "/staff-days/times", can: true },
            { key: "staff-days-leave-type", label: n.addLeaveType, href: "/staff-days/leave-type", action: true, can: has("staff_attendance:manage") },
            { key: "staff-days-taken", label: n.leaveTaken, href: "/staff-days/taken", can: has("staff_attendance:manage") },
          ],
        },
        {
          key: "payroll",
          label: n.payroll,
          icon: "wallet",
          can: has("payroll:read"),
          subs: [
            { key: "payroll-month", label: n.payrollMonth, href: "/payroll", can: true },
            { key: "payroll-pay", label: n.payrollPay, href: "/payroll/pay", action: true, can: has("payroll:pay") },
            { key: "payroll-due", label: n.payrollDue, href: "/payroll/due", can: true },
            { key: "payroll-ledger", label: n.payrollLedger, href: "/payroll/ledger", can: true },
            { key: "payroll-year", label: n.payrollYear, href: "/payroll/year", can: true },
            { key: "payroll-salaries", label: n.payrollSalaries, href: "/payroll/salaries", can: true },
            { key: "payroll-advances", label: n.payrollAdvances, href: "/payroll/advances", can: true },
            { key: "payroll-give-advance", label: n.giveAdvance, href: "/payroll/advance-form", action: true, can: has("payroll:manage") },
            { key: "payroll-old-due", label: n.addOldDue, href: "/payroll/old-due", action: true, can: has("payroll:manage") },
            { key: "payroll-settings", label: n.payrollSettings, href: "/payroll/settings", can: has("payroll:manage") },
          ],
        },
        {
          key: "messages",
          label: n.messages,
          icon: "message",
          can: any("school_settings:update", "public_site:read"),
          subs: [
            { key: "messages-out", label: n.whatGoesOut, href: "/settings/notifications" as Href, can: has("school_settings:update") },
            { key: "messages-settings", label: n.messageSettings, href: settings("notif"), can: true },
          ],
        },
        {
          key: "roles",
          label: n.roles,
          icon: "shield",
          can: any("role_assignment:read", "role_permission:read"),
          subs: [
            { key: "roles-all", label: n.allRoles, href: "/roles", can: true },
            { key: "roles-give", label: n.giveRole, href: "/roles", action: true, can: has("role_assignment:assign") },
            { key: "roles-edit", label: n.editPermissions, href: "/roles", action: true, can: has("role_permission:update") },
          ],
        },
        {
          key: "branches",
          label: n.branches,
          icon: "branches",
          can: has("school:read") && any("school:create", "school:update", "school:delete"),
          subs: [
            { key: "branches-all", label: n.allBranches, href: "/branches", can: true },
            { key: "branches-add", label: n.addBranch, href: "/branch-form", action: true, can: has("school:create") },
            { key: "branches-settings", label: n.schoolSettings, href: settings("school"), can: true },
          ],
        },
        {
          key: "sessions",
          label: n.sessions,
          icon: "sessions",
          can: has("academic_year:read") && any("academic_year:create", "academic_year:update"),
          subs: [
            { key: "sessions-all", label: n.allSessions, href: "/sessions", can: true },
            { key: "sessions-create", label: n.createSession, href: "/session-form", action: true, can: has("academic_year:create") },
          ],
        },
      ],
    },
  ];

  return groups
    .map((group) => ({
      key: group.key,
      label: group.label,
      items: group.items
        .filter((item) => item.can)
        .map(({ can: _can, subs, ...item }) => ({
          ...item,
          subs: (subs ?? []).filter((sub) => sub.can).map(({ can: _subCan, ...sub }) => sub),
        }))
        // A line may lead nowhere only while it says "Soon".
        .filter((item) => item.soon || item.href !== undefined || item.subs.length > 0)
        .map(collapseSingle),
    }))
    // A group the caller holds nothing in is left out, heading and all. A
    // group holding only the "Soon" line would be a heading over nothing.
    .filter((group) => group.items.some((item) => !item.soon));
}

/** One sub-line is not worth a fold: the item opens it directly. */
function collapseSingle(item: NavItem): NavItem {
  if (item.subs.length !== 1) return item;
  const only = item.subs[0]!;
  return { ...item, href: only.href, tab: only.tab, subs: [] };
}

export type NavMatch = {
  key: string;
  label: string;
  /** The item a sub-line sits under; null for the item itself. */
  parent: string | null;
  icon: AppIconName;
  href: Href;
  tab?: boolean;
  action?: boolean;
};

/** Every line that opens something, matched on its own name or its item's. */
export function searchNav(groups: readonly NavGroup[], query: string): NavMatch[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const matches: NavMatch[] = [];
  for (const group of groups) {
    for (const item of group.items) {
      const itemHit = item.label.toLowerCase().includes(q);
      if (item.href && itemHit) {
        matches.push({ key: item.key, label: item.label, parent: null, icon: item.icon, href: item.href, tab: item.tab });
      }
      for (const sub of item.subs) {
        if (itemHit || sub.label.toLowerCase().includes(q)) {
          matches.push({
            key: sub.key,
            label: sub.label,
            parent: item.label,
            icon: item.icon,
            href: sub.href,
            tab: sub.tab,
            action: sub.action,
          });
        }
      }
    }
  }
  return matches;
}

/** The item whose own line or sub-line is the screen now showing. */
export function itemForPath(groups: readonly NavGroup[], pathname: string): string | null {
  const same = (href: Href) => typeof href === "string" && stripGroups(href) === pathname;
  for (const group of groups) {
    for (const item of group.items) {
      if ((item.href && same(item.href)) || item.subs.some((sub) => same(sub.href))) return item.key;
    }
  }
  return null;
}

/** "/(staff)/(tabs)/students" is "/students" once it is a pathname. */
function stripGroups(href: string): string {
  return href.replace(/\/\([^)]+\)/g, "") || "/";
}
