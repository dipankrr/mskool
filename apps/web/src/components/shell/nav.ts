import {
  ArrowLeftRightIcon,
  AwardIcon,
  BanknoteIcon,
  BellIcon,
  BookOpenIcon,
  BuildingIcon,
  CalendarDaysIcon,
  CalendarRangeIcon,
  CameraIcon,
  ChartColumnIcon,
  ClockIcon,
  CoinsIcon,
  FileChartColumnIcon,
  FileTextIcon,
  GlobeIcon,
  HandCoinsIcon,
  HistoryIcon,
  HashIcon,
  IdCardIcon,
  InboxIcon,
  LayoutGridIcon,
  ListIcon,
  ListChecksIcon,
  NotebookTabsIcon,
  PaletteIcon,
  PieChartIcon,
  ReceiptIcon,
  MegaphoneIcon,
  MessageSquareTextIcon,
  RocketIcon,
  ShieldIcon,
  SlidersHorizontalIcon,
  TicketIcon,
  UserCheckIcon,
  UserRoundXIcon,
  CalendarClockIcon,
  BriefcaseIcon,
  CalendarCheckIcon,
  ClipboardCheckIcon,
  HomeIcon,
  LayersIcon,
  PrinterIcon,
  SettingsIcon,
  UsersIcon,
  WalletIcon,
  type LucideIcon,
  KeyRoundIcon,
} from "lucide-react";

// Type-only, per the CONVENTIONS.md sanction — nothing reaches the bundle.
import type { Permission } from "@repo/authz";

import { shellCopy as t } from "./copy";

/**
 * THE MAP OF THE DESK. One list drives the sidebar, the Ctrl K palette and the
 * green "+ action" rows, so the three can never disagree about what exists.
 *
 * Shape (owner-approved mockup, docs/design/web/prototype/web-desk.html):
 * Today on its own, then three groups — Daily, Academics, Office. An area opens
 * to show its pages (sidebar v2, owner 2026-12-20, mockup sidebar-d1-polished.html):
 * daily pages, then the area's "+ actions", then its setup pages, quieter and
 * with no label. Pages not built on the web yet are not listed at all.
 *
 * Permissions: a page or action shows when the caller holds ANY of its
 * permissions (an array is any-of). An area shows when it has at least one
 * visible page or action.
 * Each permission mirrors the gate the page itself uses.
 */

export type NavPermission = Permission | readonly Permission[];

export type NavPage = {
  label: string;
  href?: string;
  /** The small icon beside the page in the sidebar, pins and Ctrl K. */
  icon?: LucideIcon;
  permission?: NavPermission;
  /** A page used a few times a year: listed last in its area, quieter. */
  setup?: boolean;
  /** A small amber count beside the page when something there needs doing. */
  badge?: NavBadgeKey;
  /**
   * Extra paths that should light this page up (detail pages under it).
   * The page's own href always matches itself and anything below it.
   */
  match?: readonly string[];
};

export type NavBadgeKey = "classSetup" | "teachingGaps" | "payWaiting" | "salaryDue" | "staffUnmarked" | "noticesWaiting";

export type NavAction = { label: string; href: string; permission?: NavPermission };

export type NavArea = {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Tint for the area's icon where one is shown in colour (palette, crumbs). */
  hue: "students" | "attendance" | "fees" | "notices" | "exams" | "classes" | "print" | "staff" | "settings";
  pages: readonly NavPage[];
  /** The "+ rows" under the pages, in order. */
  actions?: readonly NavAction[];
  /**
   * Shown as one row at the foot of the sidebar (and the rail), opening its
   * first page, instead of an area in the list. Its pages still pin and
   * still show in Ctrl K (ADR-098).
   */
  foot?: boolean;
};

export type NavGroup = { label: string; areas: readonly NavArea[] };

export const HOME: NavPage & { icon: LucideIcon } = {
  label: t.today,
  href: "/",
  icon: HomeIcon,
};

const FEE_READS = [
  "fee_structure:read",
  "student_fee_assignment:read",
  "fee_payment:create",
  "fee_payment:read",
  "fee_report:read",
] as const satisfies readonly Permission[];

export const NAV: readonly NavGroup[] = [
  {
    label: t.groups.daily,
    areas: [
      {
        id: "students",
        label: t.areas.students,
        icon: UsersIcon,
        hue: "students",
        pages: [
          { label: t.pages.allStudents, icon: ListIcon, href: "/students", permission: "student:read", match: ["/students/"] },
          { label: t.pages.photos, icon: CameraIcon, href: "/students/photos", permission: "student:update" },
          { label: t.pages.enquiries, icon: InboxIcon, href: "/site/enquiries", permission: "public_site:read" },
        ],
        actions: [
          { label: t.actions.addStudent, href: "/students/new", permission: "student:create" },
          { label: t.pages.addMany, href: "/students/add-many", permission: "student:create" },
        ],
      },
      {
        id: "attendance",
        label: t.areas.attendance,
        icon: CalendarCheckIcon,
        hue: "attendance",
        pages: [
          { label: t.pages.attendanceToday, icon: ClockIcon, href: "/attendance", permission: "attendance:read" },
          { label: t.pages.register, icon: LayoutGridIcon, href: "/attendance/register", permission: "attendance:read", match: ["/attendance/register/"] },
          { label: t.pages.reports, icon: ChartColumnIcon, href: "/attendance/reports", permission: "attendance:read" },
          { label: t.pages.calendar, icon: CalendarDaysIcon, setup: true, href: "/attendance/calendar", permission: "attendance:read" },
          { label: t.pages.whoMarks, icon: UserCheckIcon, setup: true, href: "/attendance/who-marks", permission: "attendance:update" },
          { label: t.pages.attendanceSettings, icon: SlidersHorizontalIcon, setup: true, href: "/attendance/settings", permission: "attendance:read" },
        ],
        actions: [{ label: t.actions.markAttendance, href: "/attendance/mark", permission: "attendance:create" }],
      },
      {
        id: "fees",
        label: t.areas.fees,
        icon: WalletIcon,
        hue: "fees",
        pages: [
          { label: t.pages.feesOverview, icon: PieChartIcon, href: "/fees", permission: FEE_READS },
          { label: t.pages.dues, icon: CoinsIcon, href: "/fees/dues", permission: "fee_report:read", match: ["/fees/students/"] },
          { label: t.pages.receipts, icon: ReceiptIcon, href: "/fees/receipts", permission: "fee_payment:read" },
          { label: t.pages.ledger, icon: NotebookTabsIcon, href: "/fees/ledger", permission: "fee_report:read" },
          { label: t.pages.feeReport, icon: FileChartColumnIcon, href: "/fees/report", permission: "fee_report:read" },
          { label: t.pages.feesCheck, icon: ListChecksIcon, href: "/fees/check", permission: "fee_structure:read" },
          { label: t.pages.oldFees, icon: HistoryIcon, setup: true, href: "/fees/old", permission: "student_fee_assignment:create", match: ["/fees/old/"] },
          { label: t.pages.feeSetup, icon: SlidersHorizontalIcon, setup: true, href: "/fees/setup", permission: "fee_structure:read" },
        ],
        actions: [{ label: t.actions.collectFee, href: "/fees/collect", permission: "fee_payment:create" }],
      },
      {
        id: "notices",
        label: t.areas.notices,
        icon: MegaphoneIcon,
        hue: "notices",
        pages: [{ label: t.pages.allNotices, icon: ListIcon, href: "/notices", permission: "announcement:read", match: ["/notices/"], badge: "noticesWaiting" }],
        actions: [{ label: t.actions.writeNotice, href: "/notices/new", permission: "announcement:create" }],
      },
    ],
  },
  {
    label: t.groups.academics,
    areas: [
      {
        id: "exams",
        label: t.areas.exams,
        icon: ClipboardCheckIcon,
        hue: "exams",
        pages: [
          { label: t.pages.exams, icon: FileTextIcon, href: "/exams", permission: "exam:read", match: ["/exams/"] },
          { label: t.pages.results, icon: AwardIcon, href: "/results", permission: "exam:read", match: ["/results/"] },
          {
            label: t.pages.examSetup,
            icon: SlidersHorizontalIcon,
            setup: true,
            href: "/exams/setup",
            permission: ["exam:create", "exam:update"] as const satisfies readonly Permission[],
          },
        ],
        actions: [{ label: t.actions.newExam, href: "/exams?create=1", permission: "exam:create" }],
      },
      {
        id: "classes",
        label: t.areas.classes,
        icon: LayersIcon,
        hue: "classes",
        pages: [
          { label: t.pages.classes, icon: LayoutGridIcon, href: "/classes", permission: "class:read", match: ["/classes/"], badge: "classSetup" },
          { label: t.pages.subjects, icon: BookOpenIcon, href: "/subjects", permission: "subject:read" },
          { label: t.pages.teaching, icon: UserCheckIcon, href: "/teaching", permission: "teacher_assignment:read", badge: "teachingGaps" },
          { label: t.pages.timetable, icon: ClockIcon, href: "/timetable", permission: "timetable:read" },
          { label: t.pages.cover, icon: ArrowLeftRightIcon, href: "/timetable/cover", permission: "timetable:update" },
          { label: t.pages.terms, icon: CalendarRangeIcon, href: "/terms", permission: "academic_year:read" },
        ],
        actions: [{ label: t.actions.addClass, href: "/classes?create=1", permission: "class:create" }],
      },
    ],
  },
  {
    label: t.groups.office,
    areas: [
      {
        id: "print",
        label: t.areas.print,
        icon: PrinterIcon,
        hue: "print",
        pages: [
          { label: t.pages.admitCards, icon: TicketIcon, href: "/print/admit-cards", permission: "exam:read" },
          { label: t.pages.idCards, icon: IdCardIcon, href: "/print/id-cards", permission: "id_card:print" },
          { label: t.pages.reportCards, icon: FileTextIcon, href: "/print/report-cards", permission: "report_card:read" },
          { label: t.pages.admissionSlips, icon: ReceiptIcon, href: "/print/admission-slips", permission: "student:read" },
          { label: t.pages.familyCodes, icon: KeyRoundIcon, href: "/print/family-codes", permission: "portal_access:activate" },
          {
            label: t.pages.cardDesigns,
            icon: PaletteIcon,
            href: "/print/designs",
            permission: ["id_card:manage", "report_card:read"] as const satisfies readonly Permission[],
            match: ["/students/id-cards/", "/exams/report-cards/"],
          },
        ],
      },
      {
        id: "staff",
        label: t.areas.staff,
        icon: BriefcaseIcon,
        hue: "staff",
        pages: [
          {
            label: t.pages.allStaff,
            icon: UsersIcon,
            href: "/staff",
            permission: ["staff:read", "role_assignment:read"] as const satisfies readonly Permission[],
            match: ["/staff/"],
          },
          { label: t.pages.staffAttendance, icon: CalendarCheckIcon, href: "/staff/attendance", permission: "staff_attendance:read", match: ["/staff/attendance/"], badge: "staffUnmarked" },
          { label: t.pages.staffLeave, icon: UserRoundXIcon, href: "/staff/leave", permission: "staff_attendance:read", match: ["/staff/leave/"] },
          { label: t.pages.staffCalendar, icon: CalendarDaysIcon, href: "/staff/calendar", permission: "staff_attendance:read" },
          { label: t.pages.staffTimes, icon: ClockIcon, setup: true, href: "/staff/attendance/times", permission: "staff_attendance:read" },
          { label: t.pages.roles, icon: ShieldIcon, setup: true, href: "/roles", permission: "role_permission:read", match: ["/roles/"] },
        ],
        actions: [{ label: t.actions.addStaff, href: "/staff?create=1", permission: "staff:create" }],
      },
      {
        // Without `payroll:read` the whole area is missing, not greyed out (rule W2).
        id: "payroll",
        label: t.areas.payroll,
        icon: BanknoteIcon,
        hue: "staff",
        pages: [
          { label: t.pages.payOverview, icon: PieChartIcon, href: "/payroll", permission: "payroll:read" },
          { label: t.pages.payMonth, icon: CalendarClockIcon, href: "/payroll/month", permission: "payroll:read", badge: "payWaiting" },
          { label: t.pages.salaryDue, icon: CoinsIcon, href: "/payroll/due", permission: "payroll:read", badge: "salaryDue" },
          { label: t.pages.payLedger, icon: NotebookTabsIcon, href: "/payroll/ledger", permission: "payroll:read", match: ["/payroll/ledger/"] },
          { label: t.pages.salaries, icon: BanknoteIcon, setup: true, href: "/payroll/salaries", permission: "payroll:read", match: ["/payroll/salaries/"] },
          { label: t.pages.advances, icon: HandCoinsIcon, href: "/payroll/advances", permission: "payroll:read" },
          { label: t.pages.paySettings, icon: SlidersHorizontalIcon, setup: true, href: "/payroll/settings", permission: "payroll:read" },
        ],
      },
      {
        id: "settings",
        label: t.areas.settings,
        icon: SettingsIcon,
        hue: "settings",
        foot: true,
        pages: [
          { label: t.pages.settingsHub, icon: SettingsIcon, href: "/settings", match: ["/settings/"] },
          { label: t.pages.setup, icon: RocketIcon, href: "/setup", permission: "academic_year:create" },
          { label: t.pages.branches, icon: BuildingIcon, href: "/branches", permission: "school:read" },
          { label: t.pages.sessions, icon: CalendarRangeIcon, href: "/sessions", permission: "academic_year:read" },
          { label: t.pages.admissionNumbers, icon: HashIcon, href: "/admission-numbers", permission: "school_settings:update" },
          { label: t.pages.notifications, icon: BellIcon, href: "/notification-settings", permission: "school_settings:update" },
          { label: t.pages.whatsappMessages, icon: MessageSquareTextIcon, href: "/whatsapp-messages", permission: "school_settings:update" },
          { label: t.pages.website, icon: GlobeIcon, href: "/site", permission: "public_site:read" },
        ],
      },
    ],
  },
];

/** A page lights up for its own path, anything below it, and its `match` prefixes. */
export function pageMatches(page: NavPage, pathname: string): boolean {
  if (!page.href) return false;
  const path = page.href.split("?")[0]!;
  if (path === "/") return pathname === "/";
  if (pathname === path) return true;
  return (page.match ?? []).some((prefix) => pathname.startsWith(prefix));
}

/**
 * The page the pathname belongs to. Longest match wins, so /exams/report-cards
 * lights Report cards (Print & documents), not Exams.
 */
export function findCurrent(
  groups: readonly NavGroup[],
  pathname: string,
): { area: NavArea; page: NavPage | null } | null {
  let best: { area: NavArea; page: NavPage | null; score: number } | null = null;
  for (const group of groups) {
    for (const area of group.areas) {
      for (const page of area.pages) {
        if (!page.href || !pageMatches(page, pathname)) continue;
        const path = page.href.split("?")[0]!;
        const score = pathname === path ? 10_000 : longestPrefix(page, pathname);
        if (!best || score > best.score) best = { area, page, score };
      }
      for (const action of area.actions ?? []) {
        const actionPath = action.href.split("?")[0]!;
        const actionIsPage = area.pages.some((page) => page.href?.split("?")[0] === actionPath);
        // An action route that is its own page (Collect fee, Mark attendance, Add many),
        // or one step inside it (a class's Add many sheet). A page's own path still wins.
        const score = actionIsPage ? 0 : pathname === actionPath ? 10_001 : pathname.startsWith(actionPath + "/") ? 5_000 : 0;
        if (score > 0 && (!best || best.score < score)) best = { area, page: null, score };
      }
    }
  }
  return best ? { area: best.area, page: best.page } : null;
}

function longestPrefix(page: NavPage, pathname: string): number {
  return Math.max(0, ...(page.match ?? []).filter((p) => pathname.startsWith(p)).map((p) => p.length));
}
