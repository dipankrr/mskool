"use client";

import { branchTitle } from "@repo/contracts/branch-name";
import {
  AwardIcon,
  BanknoteIcon,
  BellIcon,
  BookOpenIcon,
  BuildingIcon,
  CalendarCheckIcon,
  CalendarDaysIcon,
  CalendarRangeIcon,
  ClipboardCheckIcon,
  ClockIcon,
  CoinsIcon,
  FileTextIcon,
  GlobeIcon,
  HashIcon,
  IdCardIcon,
  ImageIcon,
  KeyRoundIcon,
  LanguagesIcon,
  LayersIcon,
  ListChecksIcon,
  MapPinIcon,
  MegaphoneIcon,
  MessageSquareTextIcon,
  PaletteIcon,
  ReceiptIcon,
  RocketIcon,
  ShieldIcon,
  SlidersHorizontalIcon,
  SmartphoneIcon,
  TimerIcon,
  UserCheckIcon,
  UserIcon,
  UserRoundXIcon,
  UsersIcon,
  WalletIcon,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Skeleton } from "@/features/academics/desk/ui";
import { LatePanel, MonthsPanel, ReceiptsPanel } from "@/features/fees/desk/setup/other-panels";
import { chargedMonthsOf, currentSchoolRule, useSetup, useSetupWrites } from "@/features/fees/desk/setup/use-setup";
import { whoMarksCopy } from "@/features/attendance/desk/who-marks/copy";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { LOCALE_NAMES, locale, switchLocale, type Locale } from "@/lib/i18n";
import { trpc } from "@/lib/trpc/client";

import { hubCopy as t } from "./copy";
import { LogoDialog } from "./logo-dialog";
import { ChoiceDialog, DayDialog, Group, NumberDialog, PanelDialog, Row, type Hue } from "./ui";
import { LoadFailed, readFailed } from "@/components/load-failed";

export type SectionId = "school" | "sessions" | "students" | "attendance" | "fees" | "exams" | "print" | "staff" | "payroll" | "notif" | "me";

export const SECTIONS: readonly { id: SectionId; icon: LucideIcon; hue: Hue }[] = [
  { id: "school", icon: BuildingIcon, hue: "school" },
  { id: "sessions", icon: CalendarRangeIcon, hue: "sessions" },
  { id: "students", icon: UsersIcon, hue: "students" },
  { id: "attendance", icon: CalendarCheckIcon, hue: "attendance" },
  { id: "fees", icon: WalletIcon, hue: "fees" },
  { id: "exams", icon: ClipboardCheckIcon, hue: "exams" },
  { id: "print", icon: PaletteIcon, hue: "print" },
  { id: "staff", icon: ShieldIcon, hue: "staff" },
  { id: "payroll", icon: BanknoteIcon, hue: "payroll" },
  { id: "notif", icon: BellIcon, hue: "notif" },
];

/**
 * Every row, for search on the home: its name, the words people may type, and
 * where it lives. Values are not here; the section page reads them.
 */
const r = t.rows;
export const INDEX: readonly { id: string; section: SectionId; label: string; kw: string }[] = [
  { id: "details", section: "school", label: r.details, kw: "name address phone email principal udise affiliation" },
  { id: "logo", section: "school", label: r.logo, kw: "logo crest picture image receipt school report card id" },
  { id: "branches", section: "school", label: r.branches, kw: "campus branch" },
  { id: "setup", section: "school", label: r.setup, kw: "start onboarding guide" },
  { id: "sessions", section: "sessions", label: r.sessions, kw: "academic year session close" },
  { id: "terms", section: "sessions", label: r.terms, kw: "term half yearly quarterly" },
  { id: "admno", section: "students", label: r.admno, kw: "admission number format prefix" },
  { id: "classTeachers", section: "students", label: r.classTeachers, kw: "class teacher" },
  { id: "classes", section: "students", label: r.classes, kw: "class section" },
  { id: "subjects", section: "students", label: r.subjects, kw: "subject" },
  { id: "teaching", section: "students", label: r.teaching, kw: "teacher assignment" },
  { id: "familyCodes", section: "students", label: r.familyCodes, kw: "parent family join code" },
  { id: "mode", section: "attendance", label: r.mode, kw: "period daily marking" },
  { id: "late", section: "attendance", label: r.lateAfter, kw: "late minutes" },
  { id: "latePresent", section: "attendance", label: r.latePresent, kw: "late present" },
  { id: "familyRank", section: "attendance", label: r.familyRank, kw: "family parent rank ranking" },
  { id: "whoMarks", section: "attendance", label: whoMarksCopy.title, kw: "teacher mark access timetable substitute cover" },
  { id: "moreRules", section: "attendance", label: r.moreRules, kw: "rule threshold period" },
  { id: "calendar", section: "attendance", label: r.calendar, kw: "holiday vacation working days week saturday sunday calendar" },
  { id: "structures", section: "fees", label: r.structures, kw: "fee head structure amount tuition" },
  { id: "months", section: "fees", label: r.months, kw: "months charged skip" },
  { id: "taken", section: "fees", label: r.taken, kw: "previous before old" },
  { id: "due", section: "fees", label: r.dueDay, kw: "due date reminder" },
  { id: "lateFee", section: "fees", label: r.lateFee, kw: "late fine penalty grace" },
  { id: "bills", section: "fees", label: r.bills, kw: "generate bills monthly auto" },
  { id: "receipts", section: "fees", label: r.receipts, kw: "receipt print header footer signature upi qr words logo" },
  { id: "modes", section: "fees", label: r.modes, kw: "payment mode cash upi cheque" },
  { id: "grades", section: "exams", label: r.gradesAndRules, kw: "grade grading scale pass fail rule" },
  { id: "checkMarks", section: "exams", label: r.checkMarks, kw: "check verify marks" },
  { id: "designs", section: "print", label: r.reportDesigns, kw: "report card id card design template" },
  { id: "roles", section: "staff", label: r.roles, kw: "role permission access admin teacher accountant" },
  { id: "staffCodes", section: "staff", label: r.staffCodes, kw: "invite join code staff" },
  { id: "leaveTypes", section: "staff", label: r.leaveTypes, kw: "leave casual sick earned" },
  { id: "sandwich", section: "staff", label: r.sandwich, kw: "sandwich leave" },
  { id: "staffDays", section: "staff", label: r.staffDays, kw: "staff attendance start day off week group" },
  { id: "checkIn", section: "staff", label: r.checkIn, kw: "check in gps phone staff attendance" },
  { id: "place", section: "staff", label: r.place, kw: "gps location map radius" },
  { id: "startTimes", section: "staff", label: r.startTimes, kw: "start time grace late teaching office" },
  { id: "payDue", section: "payroll", label: r.payDue, kw: "salary pay day due" },
  { id: "basis", section: "payroll", label: r.basis, kw: "days 30 26 basis" },
  { id: "unpaid", section: "payroll", label: r.unpaid, kw: "unpaid absent deduction" },
  { id: "salaries", section: "payroll", label: r.salaries, kw: "salary amount" },
  { id: "which", section: "notif", label: r.which, kw: "notification push message turn off" },
  { id: "bangla", section: "notif", label: r.bangla, kw: "bangla bengali date" },
  { id: "wording", section: "notif", label: r.wording, kw: "template wording text message" },
  { id: "noticeApproval", section: "notif", label: r.noticeApproval, kw: "notice approve approval check teacher circular announcement" },
  { id: "whatsapp", section: "notif", label: r.whatsapp, kw: "whatsapp message parents language bangla template wording reminder" },
  { id: "website", section: "notif", label: r.website, kw: "website site public" },
  { id: "profile", section: "me", label: r.profile, kw: "profile role" },
  { id: "password", section: "me", label: r.password, kw: "password" },
  { id: "language", section: "me", label: r.language, kw: "language bangla bengali english" },
];

/* --------------------------------------------------------------------------- */

const Loading = () => <Skeleton className="h-[260px] w-full rounded-2xl" />;

/** Saves with the shared toast: "Saved", or "Saved for <branch>" for a branch's own setting. */
export function useSaved() {
  const { schools, schoolId } = useActiveContext();
  const branch = branchTitle(schools, schoolId);
  return {
    branch,
    run: async <T,>(p: Promise<T>, forBranch = false): Promise<T> => {
      try {
        const out = await p;
        toast.success(forBranch && branch ? t.savedFor(branch) : t.saved);
        return out;
      } catch (e) {
        toast.error(errorMessage(e));
        throw e;
      }
    },
  };
}

/** The one dialog a section has open, if any. */
export function useOpen() {
  const [open, setOpen] = useState<ReactNode>(null);
  return { open, show: (node: ReactNode) => setOpen(node), close: () => setOpen(null) };
}

/* ------------------------------------ School ------------------------------- */

function SchoolSection() {
  const { schools, has, schoolId } = useActiveContext();
  const { branch } = useSaved();
  const school = schools.find((s) => s.id === schoolId);
  const d = useOpen();
  return (
    <>
      <Group title={t.groups.thisSchool} branch={branch} foot={t.foot.logo}>
        {has("school:read") ? <Row id="details" kind="page" icon={BuildingIcon} label={r.details} sub={r.detailsSub} value={branch} href="/branches" /> : null}
        {school ? (
          <Row
            id="logo"
            kind="edit"
            icon={ImageIcon}
            label={r.logo}
            value={school.logo ? r.added : r.notAdded}
            warn={!school.logo}
            onOpen={has("school:update") ? () => d.show(<LogoDialog onClose={d.close} />) : undefined}
          />
        ) : null}
      </Group>
      <Group title={t.groups.branches}>
        <Row id="branches" kind="page" icon={BuildingIcon} label={r.branches} value={r.branchCount(schools.length)} href="/branches" />
        {has("academic_year:create") ? <Row id="setup" kind="page" icon={RocketIcon} label={r.setup} href="/setup" /> : null}
      </Group>
      {d.open}
    </>
  );
}

/* ----------------------------------- Sessions ------------------------------ */

function SessionsSection() {
  const { activeSession, has } = useActiveContext();
  return (
    <Group>
      <Row id="sessions" kind="page" icon={CalendarRangeIcon} label={r.sessions} value={activeSession?.name ?? null} href="/sessions" />
      {has("academic_year:read") ? <Row id="terms" kind="area" icon={CalendarDaysIcon} label={r.terms} href="/terms" area={t.areas.classes} hue="students" /> : null}
    </Group>
  );
}

/* ------------------------------ Students & classes ------------------------- */

function StudentsSection() {
  const { organizationId, schoolId, has } = useActiveContext();
  const { branch, run } = useSaved();
  const utils = trpc.useUtils();
  const admin = has("school_settings:update");
  const adm = trpc.student.admissionNumberSettings.useQuery({ organizationId, schoolId: schoolId ?? "" }, { enabled: Boolean(schoolId) && admin });
  const school = trpc.school.byId.useQuery({ organizationId, id: schoolId ?? "" }, { enabled: Boolean(schoolId) && has("school:read") });
  const setTeachers = trpc.assignment.setClassTeachers.useMutation();
  return (
    <>
      {admin ? (
        <Group title={t.groups.admission}>
          <Row id="admno" kind="page" icon={HashIcon} label={r.admno} value={adm.data ? (adm.data.settings.auto ? r.admnoAuto : r.admnoTyped) : null} href="/admission-numbers" />
        </Group>
      ) : null}
      <Group title={t.groups.classes} branch={branch}>
        {school.data ? (
          <Row
            id="classTeachers"
            kind="toggle"
            icon={UserCheckIcon}
            label={r.classTeachers}
            sub={r.classTeachersSub}
            on={school.data.classTeachersEnabled}
            onToggle={
              admin
                ? (enabled) =>
                    run(setTeachers.mutateAsync({ organizationId, schoolId: schoolId ?? "", enabled }), true).then(() =>
                      Promise.all([utils.school.byId.invalidate(), utils.assignment.overview.invalidate()]),
                    )
                : undefined
            }
          />
        ) : null}
        {has("class:read") ? <Row id="classes" kind="area" icon={LayersIcon} label={r.classes} href="/classes" area={t.areas.classes} hue="students" /> : null}
        {has("subject:read") ? <Row id="subjects" kind="area" icon={BookOpenIcon} label={r.subjects} href="/subjects" area={t.areas.classes} hue="students" /> : null}
        {has("teacher_assignment:read") ? <Row id="teaching" kind="area" icon={UserCheckIcon} label={r.teaching} href="/teaching" area={t.areas.classes} hue="students" /> : null}
      </Group>
      <Group title={t.groups.families}>
        <Row id="familyCodes" kind="area" icon={UsersIcon} label={r.familyCodes} sub={r.familyCodesSub} href="/students" area={t.areas.students} hue="students" />
      </Group>
    </>
  );
}

/* ---------------------------------- Attendance ----------------------------- */

/**
 * The branch's attendance rules, and a save that keeps the ones it doesn't
 * change. A branch that never saved any runs on these same defaults.
 */
export function useAttendancePolicy() {
  const { scopeArgs, schoolId, has } = useActiveContext();
  const { run } = useSaved();
  const utils = trpc.useUtils();
  const policy = trpc.attendance.policy.get.useQuery({ ...scopeArgs(), schoolId: schoolId ?? "" }, { enabled: Boolean(schoolId) && has("attendance:read") });
  const upsert = trpc.attendance.policy.upsert.useMutation();
  const p = policy.data;
  const cur = {
    markingMode: p?.markingMode ?? "daily",
    dailyStatusRule: p?.dailyStatusRule ?? "homeroom_authoritative",
    thresholdPercentage: p?.thresholdPercentage ?? null,
    lateArrivalMinutes: p?.lateArrivalMinutes ?? 15,
    lateCountsAsPresent: p?.lateCountsAsPresent ?? true,
    familyRankingVisible: p?.familyRankingVisible ?? true,
  } as const;
  const save = (patch: Partial<typeof cur>) =>
    run(upsert.mutateAsync({ ...scopeArgs(), schoolId: schoolId ?? "", data: { ...cur, ...patch } }), true).then(() => utils.attendance.policy.get.invalidate());
  // Every save sends the whole policy, so never before it has been read.
  return { policy, cur, save, canWrite: has("attendance:update") && policy.isSuccess };
}

function AttendanceSection() {
  const { has } = useActiveContext();
  const { branch } = useSaved();
  const d = useOpen();
  const { policy, cur, save, canWrite } = useAttendancePolicy();
  if (!has("attendance:read")) return null;
  if (policy.isPending) return <Loading />;
  if (!policy.isSuccess) return <LoadFailed of={[policy]} />;
  const p = policy.data;
  const modes = [
    { value: "daily" as const, label: r.modeDaily, sub: r.modeDailySub },
    { value: "period_wise" as const, label: r.modePeriod, sub: r.modePeriodSub },
  ];
  return (
    <>
      <Group title={t.groups.marking} branch={branch}>
        <Row
          id="mode"
          kind="edit"
          icon={ListChecksIcon}
          label={r.mode}
          value={cur.markingMode === "daily" ? r.modeDaily : r.modePeriod}
          onOpen={canWrite ? () => d.show(<ChoiceDialog title={r.mode} body={t.branchOnly(branch)} choices={modes} current={cur.markingMode} onPick={(v) => save({ markingMode: v })} onClose={d.close} />) : undefined}
        />
        <Row
          id="late"
          kind="edit"
          icon={TimerIcon}
          label={r.lateAfter}
          value={r.minutes(cur.lateArrivalMinutes)}
          onOpen={
            canWrite
              ? () =>
                  d.show(
                    <NumberDialog
                      title={r.lateAfter}
                      body={t.branchOnly(branch)}
                      value={cur.lateArrivalMinutes}
                      min={0}
                      max={120}
                      step={5}
                      quick={[5, 10, 15, 20, 30]}
                      unit={t.minutesUnit}
                      say={t.say.late}
                      onSave={(n) => save({ lateArrivalMinutes: n })}
                      onClose={d.close}
                    />,
                  )
              : undefined
          }
        />
        <Row id="latePresent" kind="toggle" icon={UserCheckIcon} label={r.latePresent} on={cur.lateCountsAsPresent} onToggle={canWrite ? (v) => save({ lateCountsAsPresent: v }) : undefined} />
        {canWrite ? <Row id="whoMarks" kind="page" icon={UsersIcon} label={whoMarksCopy.title} value={whoMarksCopy.rules[p?.whoMarks ?? "section_teachers"].title} href="/attendance/who-marks" /> : null}
        <Row id="moreRules" kind="page" icon={SlidersHorizontalIcon} label={r.moreRules} sub={r.moreRulesSub} href="/attendance/settings" />
      </Group>
      <Group title={t.groups.days}>
        <Row id="calendar" kind="area" icon={CalendarDaysIcon} label={r.calendar} sub={r.calendarSub} href="/attendance/calendar" area={t.areas.attendance} hue="attendance" />
      </Group>
      <Group title={t.groups.families} branch={branch}>
        <Row id="familyRank" kind="toggle" icon={AwardIcon} label={r.familyRank} sub={r.familyRankSub} on={cur.familyRankingVisible} onToggle={canWrite ? (v) => save({ familyRankingVisible: v }) : undefined} />
      </Group>
      {d.open}
    </>
  );
}

/* ------------------------------------- Fees -------------------------------- */

/** Fee setup's own editors, opened here as they are (ADR-098: one editor per setting). */
export function FeePanelDialog({ panel, onClose }: { panel: "months" | "late" | "receipts"; onClose: () => void }) {
  const data = useSetup();
  const writes = useSetupWrites();
  const title = t.feeDialog[panel];
  const ready = panel === "receipts" ? Boolean(data.printing && data.settings) : panel === "late" ? Boolean(data.lateRules && data.settings) : Boolean(data.settings);
  return (
    <PanelDialog title={title} onClose={onClose}>
      {!data.yearId ? (
        <p className="text-muted-foreground">{t.feeDialog.noSession}</p>
      ) : !ready ? (
        <Loading />
      ) : panel === "months" ? (
        <MonthsPanel data={data} writes={writes} />
      ) : panel === "late" ? (
        <LatePanel data={data} writes={writes} />
      ) : (
        <ReceiptsPanel data={data} writes={writes} />
      )}
    </PanelDialog>
  );
}

/** "₹50", "₹5 / day" or "2%". */
export const lateFeeText = (rule: { calculationType: string; value: string | number }) =>
  `${rule.calculationType === "percentage" ? `${Number(rule.value)}%` : `₹${Number(rule.value)}`}${rule.calculationType === "per_day" ? " / day" : ""}`;

function FeesSection() {
  const { scopeArgs, activeSession, has, schoolId } = useActiveContext();
  const { branch, run } = useSaved();
  const utils = trpc.useUtils();
  const d = useOpen();
  const read = Boolean(schoolId) && has("fee_structure:read");
  const yearId = activeSession?.id ?? "";
  const year = { ...scopeArgs(), academicYearId: yearId };
  const session = trpc.fees.settings.getSession.useQuery(year, { enabled: read && Boolean(yearId) });
  const mode = trpc.fees.settings.get.useQuery(scopeArgs(), { enabled: read });
  const rules = trpc.fees.structure.listLateFeeRules.useQuery(scopeArgs(), { enabled: read });
  const setSession = trpc.fees.settings.setSession.useMutation();
  const setMode = trpc.fees.settings.setGenerationMode.useMutation();
  if (!has("fee_structure:read")) return null;
  const canWrite = has("fee_structure:update");
  const rule = currentSchoolRule(rules.data);
  const charged = session.data ? chargedMonthsOf(session.data, activeSession) : [];
  const allMonths = session.data ? session.data.chargedMonths.length === 0 || charged.length >= 12 : false;
  const bills = [
    { value: "monthly_auto" as const, label: r.billsAuto, sub: r.billsAutoSub },
    { value: "monthly_manual" as const, label: r.billsManual, sub: r.billsManualSub },
  ];
  const lateValue = rule ? lateFeeText(rule) : t.notSet;
  return (
    <>
      <Group title={t.groups.charged} foot={t.foot.fees}>
        <Row id="structures" kind="area" icon={WalletIcon} label={r.structures} href="/fees/setup?step=plans" area={t.areas.fees} hue="fees" />
        <Row
          id="months"
          kind="edit"
          icon={CalendarRangeIcon}
          label={r.months}
          value={session.data ? (allMonths ? r.allMonths : r.monthCount(charged.length)) : null}
          onOpen={canWrite ? () => d.show(<FeePanelDialog panel="months" onClose={d.close} />) : undefined}
        />
        <Row id="taken" kind="area" icon={CoinsIcon} label={r.taken} href="/fees/setup?step=taken" area={t.areas.fees} hue="fees" />
      </Group>
      <Group title={t.groups.billing}>
        <Row
          id="due"
          kind="edit"
          icon={CalendarCheckIcon}
          label={r.dueDay}
          value={session.data ? r.dueOn(session.data.dueDay) : null}
          onOpen={
            canWrite && session.data
              ? () =>
                  d.show(
                    <DayDialog
                      title={r.dueDay}
                      body={t.say.appliesFrom}
                      value={session.data!.dueDay}
                      max={28}
                      say={t.say.due}
                      onSave={(n) => run(setSession.mutateAsync({ ...year, data: { dueDay: n, applyToFees: true } })).then(() => utils.fees.settings.getSession.invalidate())}
                      onClose={d.close}
                    />,
                  )
              : undefined
          }
        />
        <Row
          id="lateFee"
          kind="edit"
          icon={TimerIcon}
          label={r.lateFee}
          value={rules.data ? lateValue : null}
          warn={Boolean(rules.data && !rule)}
          onOpen={canWrite ? () => d.show(<FeePanelDialog panel="late" onClose={d.close} />) : undefined}
        />
        <Row
          id="bills"
          kind="edit"
          icon={FileTextIcon}
          label={r.bills}
          value={mode.data ? (mode.data.mode === "monthly_auto" ? r.billsAuto : r.billsManual) : null}
          onOpen={
            canWrite && mode.data
              ? () =>
                  d.show(
                    <ChoiceDialog
                      title={r.bills}
                      body={t.branchOnly(branch)}
                      choices={bills}
                      current={mode.data!.mode}
                      onPick={(v) => run(setMode.mutateAsync({ ...scopeArgs(), mode: v }), true).then(() => utils.fees.settings.get.invalidate())}
                      onClose={d.close}
                    />,
                  )
              : undefined
          }
        />
      </Group>
      <Group title={t.groups.receipts}>
        <Row id="receipts" kind="edit" icon={ReceiptIcon} label={r.receipts} sub={r.receiptsSub} onOpen={canWrite ? () => d.show(<FeePanelDialog panel="receipts" onClose={d.close} />) : undefined} />
        <Row id="modes" kind="fixed" icon={CoinsIcon} label={r.modes} value={r.modesValue} />
      </Group>
      {d.open}
    </>
  );
}

/* ------------------------------------ Exams -------------------------------- */

function ExamsSection() {
  const { scopeArgs, has, schoolId } = useActiveContext();
  const { branch, run } = useSaved();
  const utils = trpc.useUtils();
  const defaults = trpc.exam.defaults.get.useQuery(scopeArgs(), { enabled: Boolean(schoolId) && has("exam:read") });
  const setCheck = trpc.exam.defaults.setCheckMarks.useMutation();
  if (!has("exam:read")) return null;
  return (
    <Group foot={t.foot.exams} branch={branch}>
      <Row id="grades" kind="area" icon={AwardIcon} label={r.gradesAndRules} href="/exams/setup" area={t.areas.exams} hue="exams" />
      {defaults.data ? (
        <Row
          id="checkMarks"
          kind="toggle"
          icon={ListChecksIcon}
          label={r.checkMarks}
          sub={r.checkMarksSub}
          on={defaults.data.checkMarksDefault}
          onToggle={has("exam:create") ? (enabled) => run(setCheck.mutateAsync({ ...scopeArgs(), enabled }), true).then(() => utils.exam.defaults.get.invalidate()) : undefined}
        />
      ) : null}
    </Group>
  );
}

/* ------------------------------------ Print -------------------------------- */

function PrintSection() {
  const { has } = useActiveContext();
  if (!has("id_card:manage") && !has("report_card:read")) return null;
  return (
    <Group foot={t.foot.print}>
      <Row id="designs" kind="area" icon={IdCardIcon} label={r.reportDesigns} href="/print/designs" area={t.areas.print} hue="print" />
    </Group>
  );
}

/* ------------------------------------ Staff -------------------------------- */

function StaffSection() {
  const { scopeArgs, has, schoolId } = useActiveContext();
  const { branch, run } = useSaved();
  const utils = trpc.useUtils();
  const canRead = has("staff_attendance:read");
  const page = trpc.staffAttendance.settings.page.useQuery(scopeArgs(), { enabled: Boolean(schoolId) && canRead, retry: false });
  const update = trpc.staffAttendance.settings.update.useMutation();
  const manage = has("staff_attendance:manage");
  const s = page.data;
  const way = s?.checkIn.way;
  return (
    <>
      <Group title={t.groups.people}>
        {has("role_permission:read") ? <Row id="roles" kind="area" icon={ShieldIcon} label={r.roles} href="/roles" area={t.areas.staff} hue="staff" /> : null}
        {has("staff:read") ? <Row id="staffCodes" kind="area" icon={KeyRoundIcon} label={r.staffCodes} sub={r.staffCodesSub} href="/staff" area={t.areas.staff} hue="staff" /> : null}
        {canRead ? <Row id="leaveTypes" kind="page" icon={UserRoundXIcon} label={r.leaveTypes} value={s ? r.typeCount(s.types.length) : null} href="/staff/attendance/settings" /> : null}
      </Group>
      {canRead ? (
        <Group title={t.groups.staffDays} branch={branch}>
          {s ? (
            <Row
              id="sandwich"
              kind="toggle"
              icon={CalendarDaysIcon}
              label={r.sandwich}
              sub={r.sandwichSub}
              on={s.countDaysOffInLeave}
              onToggle={
                manage
                  ? (v) =>
                      run(update.mutateAsync({ ...scopeArgs(), startsOn: s.startsOn, countDaysOffInLeave: v, dayOffChoice: s.dayOffChoice }), true).then(() =>
                        utils.staffAttendance.settings.page.invalidate(),
                      )
                  : undefined
              }
            />
          ) : null}
          <Row id="staffDays" kind="page" icon={SlidersHorizontalIcon} label={r.staffDays} sub={r.staffDaysSub} href="/staff/attendance/settings" />
        </Group>
      ) : null}
      {s ? (
        <Group title={t.groups.checkIn} branch={branch}>
          <Row id="checkIn" kind="page" icon={SmartphoneIcon} label={r.checkIn} value={way === "off" ? r.checkInOff : way === "auto" ? r.checkInAuto : r.checkInOffice} href="/staff/attendance/settings" />
          {way !== "off" ? (
            <Row id="place" kind="page" icon={MapPinIcon} label={r.place} value={s.checkIn.place ? r.placeSet(s.checkIn.radius) : t.notSet} warn={!s.checkIn.place} href="/staff/attendance/settings" />
          ) : null}
          <Row id="startTimes" kind="page" icon={ClockIcon} label={r.startTimes} value={s.checkIn.teachersFromTimetable && s.hasTimetable ? r.timesTimetable(s.checkIn.startsAt.office, s.checkIn.spareMinutes) : r.times(s.checkIn.startsAt.teaching, s.checkIn.startsAt.office, s.checkIn.spareMinutes)} href="/staff/attendance/settings#start-times" />
        </Group>
      ) : null}
    </>
  );
}

/* ----------------------------------- Payroll ------------------------------- */

function PayrollSection() {
  const { scopeArgs, has, schoolId } = useActiveContext();
  const { branch, run } = useSaved();
  const utils = trpc.useUtils();
  const d = useOpen();
  const info = trpc.payroll.info.useQuery(scopeArgs(), { enabled: Boolean(schoolId) && has("payroll:read") });
  const save = trpc.payroll.updateSettings.useMutation();
  if (!has("payroll:read")) return null;
  if (info.isPending) return <Loading />;
  if (readFailed(info)) return <LoadFailed of={[info]} />;
  const s = info.data?.settings;
  const manage = has("payroll:manage");
  if (!s) {
    return (
      <Group foot={t.foot.payroll}>
        <Row id="payDue" kind="page" icon={BanknoteIcon} label={r.payrollStart} sub={r.payrollStartSub} value={t.notStarted} href="/payroll/settings" />
      </Group>
    );
  }
  const put = (data: Parameters<typeof save.mutateAsync>[0]) => run(save.mutateAsync(data), true).then(() => utils.payroll.info.invalidate());
  const bases = [
    { value: "month" as const, label: r.basisMonth, sub: r.basisMonthSub },
    { value: "fixed_30" as const, label: r.basis30, sub: r.basis30Sub },
    { value: "fixed_26" as const, label: r.basis26, sub: r.basis26Sub },
  ];
  const unpaid = [
    { value: "attendance" as const, label: r.unpaidAttendance, sub: r.unpaidAttendanceSub },
    { value: "typed" as const, label: r.unpaidTyped, sub: r.unpaidTypedSub },
  ];
  return (
    <>
      <Group foot={t.foot.payroll} branch={branch}>
        <Row
          id="payDue"
          kind="edit"
          icon={CalendarCheckIcon}
          label={r.payDue}
          value={r.payDueOn(s.dueDay)}
          onOpen={manage ? () => d.show(<DayDialog title={r.payDue} body={t.branchOnly(branch)} value={s.dueDay} max={28} say={t.say.payDue} onSave={(n) => put({ ...scopeArgs(), dueDay: n })} onClose={d.close} />) : undefined}
        />
        <Row
          id="basis"
          kind="edit"
          icon={CalendarRangeIcon}
          label={r.basis}
          value={bases.find((b) => b.value === s.dayBasis)?.label ?? null}
          onOpen={manage ? () => d.show(<ChoiceDialog title={r.basis} body={t.branchOnly(branch)} choices={bases} current={s.dayBasis} onPick={(v) => put({ ...scopeArgs(), dayBasis: v })} onClose={d.close} />) : undefined}
        />
        <Row
          id="unpaid"
          kind="edit"
          icon={UserRoundXIcon}
          label={r.unpaid}
          value={unpaid.find((u) => u.value === s.unpaidFrom)?.label ?? null}
          onOpen={manage ? () => d.show(<ChoiceDialog title={r.unpaid} body={t.branchOnly(branch)} choices={unpaid} current={s.unpaidFrom} onPick={(v) => put({ ...scopeArgs(), unpaidFrom: v })} onClose={d.close} />) : undefined}
        />
        <Row id="salaries" kind="area" icon={BanknoteIcon} label={r.salaries} href="/payroll/salaries" area={t.areas.payroll} hue="payroll" />
      </Group>
      {d.open}
    </>
  );
}

/* ------------------------------ Notifications ------------------------------ */

function NotifSection() {
  const { organizationId, scopeArgs, has, schoolId } = useActiveContext();
  const { branch, run } = useSaved();
  const utils = trpc.useUtils();
  const admin = has("school_settings:update");
  const q = trpc.notificationText.get.useQuery(scopeArgs(), { enabled: Boolean(schoolId) && admin });
  const wa = trpc.parentMessage.get.useQuery({ organizationId, schoolId: schoolId ?? "" }, { enabled: Boolean(schoolId) && admin });
  const setBangla = trpc.notificationText.setBanglaDates.useMutation();
  const notices = trpc.notice.settings.useQuery({ organizationId, schoolId: schoolId ?? "" }, { enabled: Boolean(schoolId) && has("school_settings:read") });
  const setApproval = trpc.notice.setApproval.useMutation();
  return (
    <>
      {admin ? (
        <Group title={t.groups.notifications} branch={branch}>
          <Row id="which" kind="page" icon={BellIcon} label={r.which} value={q.data ? r.whichValue(q.data.kinds.filter((k) => k.on).length, q.data.kinds.length) : null} href="/notification-settings" />
          {q.data ? (
            <Row
              id="bangla"
              kind="toggle"
              icon={LanguagesIcon}
              label={r.bangla}
              sub={r.banglaSub}
              on={q.data.banglaDates}
              onToggle={(on) => run(setBangla.mutateAsync({ ...scopeArgs(), on }), true).then(() => utils.notificationText.get.invalidate())}
            />
          ) : null}
          <Row id="wording" kind="page" icon={MessageSquareTextIcon} label={r.wording} href="/notification-settings" />
        </Group>
      ) : null}
      {notices.data ? (
        <Group title={t.groups.notices} branch={branch}>
          <Row
            id="noticeApproval"
            kind="toggle"
            icon={MegaphoneIcon}
            label={r.noticeApproval}
            sub={r.noticeApprovalSub}
            on={notices.data.approval}
            onToggle={
              admin
                ? (on) =>
                    run(setApproval.mutateAsync({ organizationId, schoolId: schoolId ?? "", on }), true).then(() =>
                      Promise.all([utils.notice.settings.invalidate(), utils.notice.options.invalidate()]),
                    )
                : undefined
            }
          />
        </Group>
      ) : null}
      {admin ? (
        <Group title={t.groups.whatsapp} branch={branch}>
          <Row id="whatsapp" kind="page" icon={MessageSquareTextIcon} label={r.whatsapp} value={wa.data ? r.whatsappValue[wa.data.language] : null} href="/whatsapp-messages" />
        </Group>
      ) : null}
      {has("public_site:read") ? (
        <Group title={t.groups.website}>
          <Row id="website" kind="page" icon={GlobeIcon} label={r.website} href="/site" />
        </Group>
      ) : null}
    </>
  );
}

/* ----------------------------------- My account ---------------------------- */

function MeSection() {
  const d = useOpen();
  const langs = (Object.keys(LOCALE_NAMES) as Locale[]).map((l) => ({ value: l, label: LOCALE_NAMES[l] }));
  return (
    <>
      <Group title={t.groups.you}>
        <Row id="profile" kind="page" icon={UserIcon} label={r.profile} sub={r.profileSub} href="/profile" />
        <Row id="password" kind="page" icon={KeyRoundIcon} label={r.password} value={r.change} href="/change-password" />
        <Row
          id="language"
          kind="edit"
          icon={LanguagesIcon}
          label={r.language}
          value={LOCALE_NAMES[locale]}
          onOpen={() =>
            d.show(
              <ChoiceDialog
                title={r.language}
                choices={langs}
                current={locale}
                onPick={async (l) => {
                  switchLocale(l);
                }}
                onClose={d.close}
              />,
            )
          }
        />
      </Group>
      {d.open}
    </>
  );
}

export const SECTION_BODY: Record<SectionId, () => ReactNode> = {
  school: () => <SchoolSection />,
  sessions: () => <SessionsSection />,
  students: () => <StudentsSection />,
  attendance: () => <AttendanceSection />,
  fees: () => <FeesSection />,
  exams: () => <ExamsSection />,
  print: () => <PrintSection />,
  staff: () => <StaffSection />,
  payroll: () => <PayrollSection />,
  notif: () => <NotifSection />,
  me: () => <MeSection />,
};

