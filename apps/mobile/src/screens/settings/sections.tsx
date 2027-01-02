import { useState, type ReactNode } from "react";
import { router, type Href } from "expo-router";

import { useActiveBranchName, useActiveContext } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { Alert } from "../../lib/alert";
import { copy } from "../../lib/copy";
import { errorMessage } from "../../lib/errors";
import { feesWarningCopy } from "../../lib/fees-warning-copy";
import { todayIso } from "../../lib/format";
import { parseMoney } from "../../lib/money";
import { noticesCopy } from "../../lib/notices-copy";
import { trpc } from "../../lib/trpc";
import { MonthsSheet, ReceiptsSheet } from "../fees/setup";
import { PrintingSheet } from "../fees/printing-sheet";
import { LogoSheet } from "./logo-sheet";
import { HUE, ordinal, type SectionId } from "./look";
import { NightSheet, nightLabel } from "./night-sheet";
import { Group, Row, useRun, useSay } from "./parts";
import { B, ChoiceSheet, DaySheet, Field, Opt, SaveButton, Say, Sheet, StepperSheet, sheetStyles } from "./sheets";
import { View } from "react-native";

const go = (href: string) => () => router.push(href as Href);

/** The one sheet a section has open. */
function useOpen() {
  const [open, setOpen] = useState<ReactNode>(null);
  return { open, show: (node: ReactNode) => setOpen(node), close: () => setOpen(null) };
}

function useScope() {
  const { organizationId, schoolId, academicYear, branches } = useActiveContext();
  const { has } = usePermissions();
  const branch = useActiveBranchName();
  const scope = { organizationId: organizationId ?? "", schoolId: schoolId ?? "" };
  return { scope, ready: Boolean(organizationId && schoolId), has, branch, academicYear, branches };
}

/* --------------------------------- school --------------------------------- */

function SchoolSection() {
  const say = useSay();
  const { scope, ready, has, branch, branches } = useScope();
  const d = useOpen();
  const school = branches.find((b) => b.id === scope.schoolId);
  return (
    <>
      <Group title="This school" branch={branch} foot="The logo shows in the app, and prints on receipts, report cards, admit cards, slips and ID cards.">
        {has("school:read") ? <Row id="details" kind="page" icon="school" label="School details" sub="Name, address, phone" value={branch} onPress={go("/branches")} /> : null}
        {school ? (
          <Row
            id="logo"
            kind="sheet"
            icon="camera"
            label="School logo"
            value={school.logo ? "Added" : "Not added"}
            warn={!school.logo}
            onPress={has("school:update") && ready ? () => d.show(<LogoSheet onClose={d.close} onSaved={() => { d.close(); say(branch ? `Saved for ${branch}` : "Saved"); }} />) : undefined}
          />
        ) : null}
      </Group>
      <Group title="Branches">
        <Row id="branches" kind="page" icon="branches" label="Branches" value={branches.length === 1 ? "1 branch" : `${branches.length} branches`} onPress={go("/branches")} />
        {has("academic_year:create") ? <Row id="setup" kind="web" icon="dashboard" label="Setup guide" value="School settings → Setup" /> : null}
      </Group>
      {d.open}
    </>
  );
}

/* -------------------------------- sessions -------------------------------- */

function SessionsSection() {
  const { has, academicYear } = useScope();
  return (
    <Group>
      <Row id="sessions" kind="page" icon="sessions" label="Sessions" value={academicYear?.name ?? null} onPress={go("/sessions")} />
      {has("academic_year:read") ? <Row id="terms" kind="area" icon="calendar" label="Terms" area="Academics" hue={HUE.students} onPress={go("/terms")} /> : null}
    </Group>
  );
}

/* -------------------------------- students -------------------------------- */

function StudentsSection() {
  const { scope, ready, has, branch } = useScope();
  const run = useRun();
  const utils = trpc.useUtils();
  const admin = has("school_settings:update");
  const adm = trpc.student.admissionNumberSettings.useQuery(scope, { enabled: ready && admin });
  const school = trpc.school.byId.useQuery({ organizationId: scope.organizationId, id: scope.schoolId }, { enabled: ready && has("school:read") });
  const setTeachers = trpc.assignment.setClassTeachers.useMutation();
  return (
    <>
      {admin ? (
        <Group title="Admission">
          <Row id="admno" kind="page" icon="edit" label="Admission numbers" value={adm.data ? (adm.data.settings.auto ? "Made for you" : "Typed in") : null} onPress={go("/students/admission-numbers")} />
        </Group>
      ) : null}
      <Group title="Classes" branch={branch}>
        {school.data ? (
          <Row
            id="classTeachers"
            kind="toggle"
            icon="person"
            label="Class teachers"
            sub="One teacher per section marks attendance"
            on={school.data.classTeachersEnabled}
            onToggle={
              admin
                ? (enabled) =>
                    run(setTeachers.mutateAsync({ ...scope, enabled }), branch).then(() =>
                      Promise.all([utils.school.byId.invalidate(), utils.assignment.overview.invalidate()]),
                    )
                : undefined
            }
          />
        ) : null}
        {has("class:read") ? <Row id="classes" kind="area" icon="stack" label="Classes and sections" area="Academics" hue={HUE.students} onPress={go("/class-section")} /> : null}
        {has("subject:read") ? <Row id="subjects" kind="area" icon="subject" label="Subjects" area="Academics" hue={HUE.students} onPress={go("/subject-mapping")} /> : null}
        {has("teacher_assignment:read") ? <Row id="teaching" kind="area" icon="teaching" label="Who teaches what" area="Teaching" hue={HUE.staff} onPress={go("/teaching")} /> : null}
      </Group>
      {has("student:read") ? (
        <Group title="Family app">
          <Row id="familyCodes" kind="area" icon="key" label="Family joining codes" value="Sent from a student's profile" area="Students" hue={HUE.students} onPress={go("/students")} />
        </Group>
      ) : null}
    </>
  );
}

/* ------------------------------- attendance ------------------------------- */

function AttendanceSection() {
  const { scope, ready, has, branch } = useScope();
  const run = useRun();
  const utils = trpc.useUtils();
  const d = useOpen();
  const policy = trpc.attendance.policy.get.useQuery(scope, { enabled: ready && has("attendance:read") });
  const upsert = trpc.attendance.policy.upsert.useMutation();
  if (!has("attendance:read")) return null;
  const p = policy.data;
  // A branch that never saved its rules has none yet and runs on the defaults below.
  const loaded = p !== undefined;
  const cur = {
    markingMode: p?.markingMode ?? "daily",
    dailyStatusRule: p?.dailyStatusRule ?? "homeroom_authoritative",
    thresholdPercentage: p?.thresholdPercentage ?? null,
    lateArrivalMinutes: p?.lateArrivalMinutes ?? 15,
    lateCountsAsPresent: p?.lateCountsAsPresent ?? true,
    familyRankingVisible: p?.familyRankingVisible ?? true,
  } as const;
  const canWrite = has("attendance:update") && loaded;
  const save = (patch: Partial<typeof cur>) =>
    run(upsert.mutateAsync({ ...scope, data: { ...cur, ...patch } }), branch).then(() => utils.attendance.policy.get.invalidate());
  const line = branch ? `Changes for ${branch} only.` : null;
  return (
    <>
      <Group title="Marking" branch={branch}>
        <Row
          id="mode"
          kind="sheet"
          icon="attendance"
          label="How it's marked"
          value={loaded ? (cur.markingMode === "daily" ? "Once a day" : "Every period") : null}
          onPress={
            canWrite
              ? () =>
                  d.show(
                    <ChoiceSheet
                      title="How it's marked"
                      line={line}
                      choices={[
                        { value: "daily", label: "Once a day", sub: "One mark each morning" },
                        { value: "period_wise", label: "Every period", sub: "Each teacher marks their period" },
                      ]}
                      current={cur.markingMode}
                      onPick={(v) => save({ markingMode: v })}
                      onClose={d.close}
                      testID="sheet-mode"
                    />,
                  )
              : undefined
          }
        />
        <Row
          id="late"
          kind="sheet"
          icon="clock"
          label="Late after"
          value={loaded ? (cur.lateArrivalMinutes ? `${cur.lateArrivalMinutes} min` : "Never late") : null}
          onPress={
            canWrite
              ? () =>
                  d.show(
                    <StepperSheet
                      title="Late after"
                      line={line}
                      value={cur.lateArrivalMinutes}
                      min={0}
                      max={120}
                      step={5}
                      quick={[5, 10, 15, 20, 30]}
                      unit="minutes"
                      say={(n) =>
                        n ? (
                          <>
                            {"A child who comes in "}
                            <B>{`after ${n} minutes`}</B>
                            {" is marked late."}
                          </>
                        ) : (
                          "Nobody is ever marked late."
                        )
                      }
                      onSave={(n) => save({ lateArrivalMinutes: n })}
                      onClose={d.close}
                      testID="sheet-late"
                    />,
                  )
              : undefined
          }
        />
        {loaded ? <Row id="latePresent" kind="toggle" icon="checkCircle" label="Late counts as present" on={cur.lateCountsAsPresent} onToggle={canWrite ? (v) => save({ lateCountsAsPresent: v }) : undefined} /> : null}
        <Row id="moreRules" kind="area" icon="manage" label="More attendance rules" value="Daily status, periods" area="Attendance" hue={HUE.attendance} onPress={go("/attendance/manage/policy")} />
      </Group>
      <Group title="Days">
        <Row id="calendar" kind="area" icon="calendar" label="Working days and holidays" value="School calendar" area="Attendance" hue={HUE.attendance} onPress={go("/attendance/manage/calendar")} />
      </Group>
      {loaded ? (
        <Group title="Families" branch={branch}>
          <Row
            id="familyRank"
            kind="toggle"
            icon="star"
            label="Families see class rank"
            sub="Shows a child's attendance rank in the family app"
            on={cur.familyRankingVisible}
            onToggle={canWrite ? (v) => save({ familyRankingVisible: v }) : undefined}
          />
        </Group>
      ) : null}
      {d.open}
    </>
  );
}

/* ---------------------------------- fees ---------------------------------- */

type LateRule = {
  id: string;
  isActive: boolean;
  feeStructureId: string | null;
  effectiveFrom: string | Date;
  effectiveTo: string | Date | null;
  calculationType: string;
  value: string;
  gracePeriodDays: number;
  maxLateFee: string | null;
  applyPer: string;
};

/** The school-wide late fee in force today (the web's `currentSchoolRule`). */
export function schoolRule(rules: readonly LateRule[] | undefined): LateRule | null {
  return liveRules(rules)[0] ?? null;
}

/** Every school-wide rule in force, newest first: an older one shows again if only the newest goes. */
function liveRules(rules: readonly LateRule[] | undefined): LateRule[] {
  const today = todayIso();
  const live = (rules ?? []).filter(
    (r) =>
      r.isActive &&
      !r.feeStructureId &&
      String(r.effectiveFrom).slice(0, 10) <= today &&
      (!r.effectiveTo || String(r.effectiveTo).slice(0, 10) >= today),
  );
  live.sort((a, b) => String(b.effectiveFrom).localeCompare(String(a.effectiveFrom)));
  return live;
}

export function lateValue(rule: LateRule | null): string {
  if (!rule) return "Not set";
  const n = Number(rule.value);
  if (rule.calculationType === "percentage") return `${n}% of due`;
  if (rule.calculationType === "per_day") return `₹${n} a day`;
  return `₹${n} flat`;
}

type LateMode = "none" | "flat" | "per_day" | "percentage";

const MONEY = /^\d{1,8}(\.\d{1,2})?$/;

function LateFeeSheet({ rules, dueDay, onClose }: { rules: LateRule[]; dueDay: number; onClose: () => void }) {
  const rule = rules[0] ?? null;
  const { scope, branch } = useScope();
  const run = useRun();
  const say = useSay();
  const utils = trpc.useUtils();
  const add = trpc.fees.structure.addLateFeeRule.useMutation();
  const remove = trpc.fees.structure.removeLateFeeRule.useMutation();
  const [mode, setMode] = useState<LateMode>(rule ? (rule.calculationType as LateMode) : "none");
  const [amt, setAmt] = useState(rule ? String(Number(rule.value)) : "50");
  const [grace, setGrace] = useState(String(rule?.gracePeriodDays ?? 5));
  const firstCap = rule?.maxLateFee ? String(Number(rule.maxLateFee)) : "";
  const [cap, setCap] = useState(firstCap);
  // Set on the web desk only; kept as it is here.
  const per = rule?.applyPer === "fee" ? "fee" : "month";
  const capped = mode !== "none" && (mode !== "flat" || firstCap !== "");
  const [busy, setBusy] = useState(false);
  const a = Number(amt) || 0;
  const g = Number(grace) || 0;
  const c = Number(cap) || 0;
  const valid =
    mode === "none" ||
    (MONEY.test(amt.trim()) && a > 0 && (mode !== "percentage" || a <= 100) && /^\d{1,3}$/.test(grace.trim()) && g <= 365 && (!cap.trim() || (MONEY.test(cap.trim()) && c > 0)));
  const changed =
    mode !== (rule?.calculationType ?? "none") ||
    (rule !== null && mode !== "none" && (a !== Number(rule.value) || g !== rule.gracePeriodDays || (capped ? cap.trim() : "") !== firstCap));
  const days = Math.max(0, 20 - dueDay - g);
  const example =
    mode === "none" ? (
      "Parents never pay extra for paying late."
    ) : mode === "flat" ? (
      <>
        {"Paying December fees on 20 Dec adds "}
        <B>{`₹${c ? Math.min(c, a) : a}`}</B>
        {"."}
      </>
    ) : mode === "per_day" ? (
      <>
        {"Paying December fees on 20 Dec adds "}
        <B>{`₹${c ? Math.min(c, a * days) : a * days}`}</B>
        {` (${days} days × ₹${a}${c ? `, up to ₹${c}` : ""}).`}
      </>
    ) : (
      <>
        {"Paying ₹2,700 late adds "}
        <B>{`₹${c ? Math.min(c, Math.round((2700 * a) / 100)) : Math.round((2700 * a) / 100)}`}</B>
        {"."}
      </>
    );
  const save = async () => {
    setBusy(true);
    try {
      await run(
        (async () => {
          const today = todayIso();
          // A rule started today is replaced; an older one stays for dues that fell due under it.
          // No late fee ends them all, or an older rule would take over again.
          const ending = mode === "none" ? rules : rules.filter((r) => String(r.effectiveFrom).slice(0, 10) === today);
          for (const r of ending) await remove.mutateAsync({ ...scope, id: r.id });
          if (mode !== "none") {
            await add.mutateAsync({
              ...scope,
              data: {
                feeStructureId: null,
                calculationType: mode,
                value: String(a),
                gracePeriodDays: g,
                maxLateFee: capped && cap.trim() ? String(c) : null,
                applyPer: per,
                effectiveFrom: today,
              },
            });
          }
        })(),
        branch,
      );
      onClose();
    } catch {
      // Said by useRun.
    } finally {
      // Also after a failure: the first half may have saved.
      void utils.fees.structure.listLateFeeRules.invalidate();
      setBusy(false);
    }
  };
  // Ending the late fee also forgives what is owed under it today.
  const askThenSave = async () => {
    if (mode !== "none" || rules.length === 0) return save();
    setBusy(true);
    try {
      const warning = await utils.fees.beforeEdit.fetch(
        { ...scope, edit: { kind: "late_fee_rule", ruleIds: rules.map((r) => r.id) } },
        { staleTime: 0 },
      );
      if (warning.students > 0) {
        setBusy(false);
        Alert.alert(feesWarningCopy.lateFeeTitle, feesWarningCopy.lateFee(warning), [
          { text: copy.common.cancel, style: "cancel" },
          {
            text: feesWarningCopy.lateFeeConfirm,
            style: "destructive",
            onPress: () => void save(),
          },
        ]);
        return;
      }
    } catch (cause) {
      setBusy(false);
      say(errorMessage(cause), true);
      return;
    }
    await save();
  };
  const modes: { value: LateMode; label: string; sub?: string }[] = [
    { value: "none", label: "No late fee" },
    { value: "flat", label: "Flat amount", sub: per === "fee" ? "Once for each late fee" : "Once per late month" },
    { value: "per_day", label: "Per day", sub: "Grows each day it's late" },
    { value: "percentage", label: "Percent of due", sub: "A share of what's owed" },
  ];
  return (
    <Sheet
      title="Late fee"
      line="Added when a month is paid after the due day and grace."
      onClose={onClose}
      testID="sheet-lateFee"
      footer={<SaveButton busy={busy} disabled={!valid || !changed} onPress={() => void askThenSave()} testID="sheet-lateFee-save" />}
    >
      {modes.map((m) => (
        <Opt key={m.value} on={m.value === mode} label={m.label} sub={m.sub} onPress={() => setMode(m.value)} testID={`sheet-lateFee-${m.value}`} />
      ))}
      {mode !== "none" ? (
        <>
          <View style={sheetStyles.two}>
            <Field label={mode === "percentage" ? "Percent" : "Amount (₹)"} value={amt} onChange={setAmt} testID="sheet-lateFee-amount" />
            <Field label="Grace days" value={grace} onChange={setGrace} testID="sheet-lateFee-grace" />
          </View>
          {capped ? <Field label="Never more than (₹)" value={cap} onChange={setCap} testID="sheet-lateFee-cap" /> : null}
        </>
      ) : null}
      <Say>{example}</Say>
    </Sheet>
  );
}

function FeesSection() {
  const say = useSay();
  const { scope, ready, has, branch, academicYear } = useScope();
  const run = useRun();
  const utils = trpc.useUtils();
  const d = useOpen();
  const read = ready && has("fee_structure:read");
  const yearId = academicYear?.id ?? "";
  const year = { ...scope, academicYearId: yearId };
  const session = trpc.fees.settings.getSession.useQuery(year, { enabled: read && Boolean(yearId) });
  const mode = trpc.fees.settings.get.useQuery(scope, { enabled: read });
  const rules = trpc.fees.structure.listLateFeeRules.useQuery(scope, { enabled: read });
  const setSession = trpc.fees.settings.setSession.useMutation();
  const setMode = trpc.fees.settings.setGenerationMode.useMutation();
  if (!has("fee_structure:read")) return null;
  const canWrite = has("fee_structure:update");
  const rule = schoolRule(rules.data as LateRule[] | undefined);
  const charged = session.data?.chargedMonths.length ?? 0;
  const s = session.data;
  return (
    <>
      <Group title="What's charged" foot="Fee amounts and who pays what stay in Fees.">
        <Row id="structures" kind="area" icon="fees" label="Fee heads and structures" area="Fees" hue={HUE.fees} onPress={go("/fees/setup/structures")} />
        <Row
          id="months"
          kind="sheet"
          icon="calendar"
          label="Months charged"
          value={s ? (charged === 0 || charged >= 12 ? "Every month" : `${charged} months`) : null}
          onPress={
            canWrite && s && academicYear
              ? () =>
                  d.show(
                    <MonthsSheet
                      {...scope}
                      academicYearId={academicYear.id}
                      startDate={academicYear.startDate}
                      endDate={academicYear.endDate}
                      initial={s}
                      onClose={d.close}
                      onDone={() => {
                        d.close();
                        say("Saved");
                        void utils.fees.settings.getSession.invalidate();
                      }}
                    />,
                  )
              : undefined
          }
        />
        <Row id="taken" kind="area" icon="history" label="Fees taken before mskool" area="Fees" hue={HUE.fees} onPress={go("/fees/setup/previous-dues")} />
      </Group>
      <Group title="Billing">
        <Row
          id="due"
          kind="sheet"
          icon="calendar"
          label="Due day"
          value={s ? (s.dueDay > 28 ? "Last day" : ordinal(s.dueDay)) : null}
          onPress={
            canWrite && s
              ? () =>
                  d.show(
                    <DaySheet
                      title="Due day"
                      line="For fees not billed yet. Bills already made keep their day."
                      value={s.dueDay}
                      say={(n) => (
                        <>
                          {"December fees are due on "}
                          <B>{`${ordinal(n)} December`}</B>
                          {". Parents get a reminder that morning."}
                        </>
                      )}
                      onSave={(n) => run(setSession.mutateAsync({ ...year, data: { dueDay: n, applyToFees: true } })).then(() => utils.fees.settings.getSession.invalidate())}
                      onClose={d.close}
                      testID="sheet-due"
                    />,
                  )
              : undefined
          }
        />
        <Row
          id="lateFee"
          kind="sheet"
          icon="warningCircle"
          label="Late fee"
          value={rules.data ? lateValue(rule) : null}
          warn={Boolean(rules.data && !rule)}
          onPress={canWrite && rules.data ? () => d.show(<LateFeeSheet rules={liveRules(rules.data as LateRule[])} dueDay={s?.dueDay ?? 10} onClose={d.close} />) : undefined}
        />
        <Row
          id="bills"
          kind="sheet"
          icon="document"
          label="Bills are made"
          value={mode.data ? (mode.data.mode === "monthly_auto" ? "By themselves" : "When the office asks") : null}
          onPress={
            canWrite && mode.data
              ? () =>
                  d.show(
                    <ChoiceSheet
                      title="Bills are made"
                      line={branch ? `Changes for ${branch} only.` : null}
                      choices={[
                        { value: "monthly_auto", label: "By themselves", sub: "Every month, on the 1st" },
                        { value: "monthly_manual", label: "When the office asks", sub: "Someone taps Make bills" },
                      ]}
                      current={mode.data!.mode}
                      onPick={(v) => run(setMode.mutateAsync({ ...scope, mode: v }), branch).then(() => utils.fees.settings.get.invalidate())}
                      onClose={d.close}
                      testID="sheet-bills"
                    />,
                  )
              : undefined
          }
        />
      </Group>
      <Group title="Receipts">
        <Row
          id="receipts"
          kind="sheet"
          icon="receipt"
          label="Receipts and printing"
          sub="Header, footer, signature, UPI QR"
          onPress={canWrite ? () => d.show(<PrintingSheet {...scope} onClose={d.close} onDone={() => { d.close(); say(branch ? `Saved for ${branch}` : "Saved"); }} />) : undefined}
        />
        <Row
          id="receiptNo"
          kind="sheet"
          icon="edit"
          label="Receipt numbers"
          value={s ? `${s.receiptPrefix}-${s.nextReceiptNumber}` : null}
          onPress={
            canWrite && s && academicYear
              ? () =>
                  d.show(
                    <ReceiptsSheet
                      {...scope}
                      academicYearId={academicYear.id}
                      initial={s}
                      onClose={d.close}
                      onDone={() => {
                        d.close();
                        say("Saved");
                        void utils.fees.settings.getSession.invalidate();
                      }}
                    />,
                  )
              : undefined
          }
        />
        <Row id="modes" kind="fixed" icon="wallet" label="Payment modes" value="Cash, UPI, cheque, bank, card" />
      </Group>
      {d.open}
    </>
  );
}

/* ---------------------------------- exams --------------------------------- */

function ExamsSection() {
  const { scope, ready, has, branch } = useScope();
  const run = useRun();
  const utils = trpc.useUtils();
  const defaults = trpc.exam.defaults.get.useQuery(scope, { enabled: ready && has("exam:read") });
  const setCheck = trpc.exam.defaults.setCheckMarks.useMutation();
  if (!has("exam:read")) return null;
  return (
    <Group foot="Exams themselves are made in Exams." branch={branch}>
      <Row id="grades" kind="area" icon="grade" label="Grades and pass rules" value="Scales, subject types, pass rules" area="Exams" hue={HUE.exams} onPress={go("/exams/setup")} />
      {defaults.data ? (
        <Row
          id="checkMarks"
          kind="toggle"
          icon="marks"
          label="Second person checks marks"
          sub="New exams start with this on"
          on={defaults.data.checkMarksDefault}
          onToggle={has("exam:create") ? (enabled) => run(setCheck.mutateAsync({ ...scope, enabled }), branch).then(() => utils.exam.defaults.get.invalidate()) : undefined}
        />
      ) : null}
    </Group>
  );
}

/* ---------------------------------- print --------------------------------- */

function PrintSection() {
  const { has } = useScope();
  if (!has("id_card:manage") && !has("report_card:read")) return null;
  return (
    <Group foot="Designs need a big screen, so they're made on the web.">
      <Row id="designs" kind="web" icon="reportCard" label="Report card and ID card designs" value="Print → Card designs" />
      <Row id="heads" kind="fixed" icon="admitCard" label="Admit cards and slips" value="Use school details" />
    </Group>
  );
}

/* ---------------------------------- staff --------------------------------- */

function StaffSection() {
  const { scope, ready, has, branch } = useScope();
  const run = useRun();
  const utils = trpc.useUtils();
  const canRead = has("staff_attendance:read");
  const page = trpc.staffAttendance.settings.page.useQuery(scope, { enabled: ready && canRead, retry: false });
  const update = trpc.staffAttendance.settings.update.useMutation();
  const manage = has("staff_attendance:manage");
  const s = page.data;
  const way = s?.checkIn.way;
  return (
    <>
      <Group title="People">
        {has("role_permission:read") || has("role_assignment:read") ? <Row id="roles" kind="area" icon="shield" label="Roles and access" area="Staff" hue={HUE.staff} onPress={go("/roles")} /> : null}
        {has("staff:read") ? <Row id="staffCodes" kind="area" icon="key" label="Staff joining codes" value="Sent from the staff list" area="Staff" hue={HUE.staff} onPress={go("/staff-list")} /> : null}
        {canRead ? <Row id="leaveTypes" kind="page" icon="leave" label="Leave types" value={s ? `${s.types.length} types` : null} onPress={go("/staff-days/settings")} /> : null}
      </Group>
      {canRead ? (
        <Group title="Staff days" branch={branch}>
          {s ? (
            <Row
              id="sandwich"
              kind="toggle"
              icon="calendarOff"
              label="Sandwich leave"
              sub="A holiday between two leave days counts as leave"
              on={s.countDaysOffInLeave}
              onToggle={
                manage
                  ? (v) =>
                      run(update.mutateAsync({ ...scope, startsOn: s.startsOn, countDaysOffInLeave: v, dayOffChoice: s.dayOffChoice }), branch).then(() =>
                        utils.staffAttendance.settings.page.invalidate(),
                      )
                  : undefined
              }
            />
          ) : null}
          <Row id="staffDays" kind="page" icon="manage" label="Staff days" sub="Start date, day off, working weeks" onPress={go("/staff-days/settings")} />
        </Group>
      ) : null}
      {s ? (
        <Group title="Phone check-in" branch={branch}>
          <Row id="checkIn" kind="page" icon="phone" label="Check-in from phone" value={way === "off" ? "Off" : way === "auto" ? "Counts at once" : "Office approves"} onPress={go("/staff-days/check-in")} />
          {way !== "off" ? (
            <Row
              id="place"
              kind="page"
              icon="place"
              label="School location"
              value={s.checkIn.place ? `Set · ${s.checkIn.radius} m` : "Not set"}
              warn={!s.checkIn.place}
              onPress={go("/staff-days/check-in")}
            />
          ) : null}
          <Row
            id="startTimes"
            kind="page"
            icon="clock"
            label="Start times"
            value={`${s.checkIn.teachersFromTimetable && s.hasTimetable ? "Timetable" : s.checkIn.startsAt.teaching} · ${s.checkIn.startsAt.office} · ${s.checkIn.spareMinutes} min grace`}
            onPress={go("/staff-days/check-in")}
          />
        </Group>
      ) : null}
    </>
  );
}

/* --------------------------------- payroll -------------------------------- */

function PayrollSection() {
  const { scope, ready, has, branch } = useScope();
  const run = useRun();
  const utils = trpc.useUtils();
  const d = useOpen();
  const info = trpc.payroll.info.useQuery(scope, { enabled: ready && has("payroll:read") });
  const save = trpc.payroll.updateSettings.useMutation();
  if (!has("payroll:read")) return null;
  const s = info.data?.settings;
  const manage = has("payroll:manage");
  if (info.data && !s) {
    return (
      <Group foot="Each person's salary and advances stay in Payroll.">
        <Row id="payDue" kind="page" icon="wallet" label="Start payroll" sub="Pick the month and the due day" value="Not started" onPress={go("/payroll/settings")} />
      </Group>
    );
  }
  const put = (data: Parameters<typeof save.mutateAsync>[0]) => run(save.mutateAsync(data), branch).then(() => utils.payroll.info.invalidate());
  const line = branch ? `Changes for ${branch} only.` : null;
  const bases = [
    { value: "month" as const, label: "Days in month", sub: "28 to 31, as the month has" },
    { value: "fixed_30" as const, label: "30 days", sub: "Every month" },
    { value: "fixed_26" as const, label: "26 days", sub: "Sundays left out" },
  ];
  const unpaid = [
    { value: "attendance" as const, label: "Staff attendance", sub: "Counted for you" },
    { value: "typed" as const, label: "Typed each month", sub: "The office types them" },
  ];
  return (
    <>
      <Group foot="Each person's salary and advances stay in Payroll." branch={branch}>
        <Row
          id="payDue"
          kind="sheet"
          icon="calendar"
          label="Salary due day"
          value={s ? ordinal(s.dueDay) : null}
          onPress={
            manage && s
              ? () =>
                  d.show(
                    <DaySheet
                      title="Salary due day"
                      line="Salary for a month is due on this day of the next month."
                      value={s.dueDay}
                      say={(n) => (
                        <>
                          {"November salary is due on "}
                          <B>{`${ordinal(n)} December`}</B>
                          {"."}
                        </>
                      )}
                      onSave={(n) => put({ ...scope, dueDay: n })}
                      onClose={d.close}
                      testID="sheet-payDue"
                    />,
                  )
              : undefined
          }
        />
        <Row
          id="basis"
          kind="sheet"
          icon="sessions"
          label="Count a month as"
          value={s ? (bases.find((b) => b.value === s.dayBasis)?.label ?? null) : null}
          onPress={manage && s ? () => d.show(<ChoiceSheet title="Count a month as" line={line} choices={bases} current={s.dayBasis} onPick={(v) => put({ ...scope, dayBasis: v })} onClose={d.close} testID="sheet-basis" />) : undefined}
        />
        <Row
          id="unpaid"
          kind="sheet"
          icon="absent"
          label="Unpaid days from"
          value={s ? (unpaid.find((u) => u.value === s.unpaidFrom)?.label ?? null) : null}
          onPress={manage && s ? () => d.show(<ChoiceSheet title="Unpaid days from" line={line} choices={unpaid} current={s.unpaidFrom} onPick={(v) => put({ ...scope, unpaidFrom: v })} onClose={d.close} testID="sheet-unpaid" />) : undefined}
        />
        <Row id="salaries" kind="area" icon="wallet" label="Salaries" area="Payroll" hue={HUE.payroll} onPress={go("/payroll/salaries")} />
      </Group>
      {d.open}
    </>
  );
}

/* ------------------------------ notifications ----------------------------- */

const PARENT_LANGUAGE_CHOICES = [
  { value: "en" as const, label: "English" },
  { value: "bn" as const, label: "বাংলা", sub: "Bangla" },
];

function NotifSection() {
  const { scope, ready, has, branch } = useScope();
  const d = useOpen();
  const run = useRun();
  const utils = trpc.useUtils();
  const admin = has("school_settings:update");
  const q = trpc.notificationText.get.useQuery(scope, { enabled: ready && admin });
  const setBangla = trpc.notificationText.setBanglaDates.useMutation();
  const setNight = trpc.notificationText.setNight.useMutation();
  const wa = trpc.parentMessage.get.useQuery(scope, { enabled: ready && admin });
  const setLanguage = trpc.parentMessage.setLanguage.useMutation();
  const notices = trpc.notice.settings.useQuery(scope, { enabled: ready && has("school_settings:read") });
  const setApproval = trpc.notice.setApproval.useMutation();
  return (
    <>
      {notices.data ? (
        <Group title="Notices" branch={branch}>
          <Row
            id="noticeApproval"
            kind="toggle"
            icon="notice"
            label={noticesCopy.setting.label}
            sub={noticesCopy.setting.sub}
            on={notices.data.approval}
            onToggle={admin ? (on) => run(setApproval.mutateAsync({ ...scope, on }), branch).then(() => utils.notice.invalidate()) : undefined}
          />
        </Group>
      ) : null}
      {admin ? (
        <Group title="Notifications" branch={branch}>
          <Row id="which" kind="page" icon="bell" label="What goes out" onPress={go("/settings/notifications")} value={q.data ? `${q.data.kinds.filter((k) => k.on).length} of ${q.data.kinds.length} on` : null} />
          {q.data ? (
            <Row
              id="bangla"
              kind="toggle"
              icon="globe"
              label="Bangla dates in messages"
              sub="১০ ডিসেম্বর, not 10 Dec"
              on={q.data.banglaDates}
              onToggle={(on) => run(setBangla.mutateAsync({ ...scope, on }), branch).then(() => utils.notificationText.get.invalidate())}
            />
          ) : null}
          <Row
            id="night"
            kind="sheet"
            icon="shiftEvening"
            label="Night hours"
            sub="Phones don't buzz then"
            value={q.data ? nightLabel(q.data.night) : null}
            onPress={
              q.data
                ? () =>
                    d.show(
                      <NightSheet
                        night={q.data.night}
                        line={branch ? `Only for ${branch}` : null}
                        onSave={(night) => run(setNight.mutateAsync({ ...scope, ...night }), branch).then(() => utils.notificationText.get.invalidate())}
                        onClose={d.close}
                      />,
                    )
                : undefined
            }
          />
          <Row id="wording" kind="web" icon="message" label="Message wording" value="School settings → Notifications" />
        </Group>
      ) : null}
      {admin ? (
        <Group title="WhatsApp to parents" branch={branch}>
          <Row
            id="waLanguage"
            kind="sheet"
            icon="whatsapp"
            label="Messages are in"
            value={wa.data ? (PARENT_LANGUAGE_CHOICES.find((x) => x.value === wa.data.language)?.label ?? null) : null}
            onPress={
              wa.data
                ? () =>
                    d.show(
                      <ChoiceSheet
                        title="Messages to parents are in"
                        line="Used by everyone at this branch, on the phone and the web."
                        choices={PARENT_LANGUAGE_CHOICES}
                        current={wa.data.language}
                        onPick={(language) => run(setLanguage.mutateAsync({ ...scope, language }), branch).then(() => utils.parentMessage.get.invalidate())}
                        onClose={d.close}
                        testID="sheet-wa-language"
                      />,
                    )
                : undefined
            }
          />
          <Row id="waWording" kind="web" icon="message" label="What each message says" value="School settings → WhatsApp messages" />
        </Group>
      ) : null}
      {d.open}
      {has("public_site:read") ? (
        <Group title="Website">
          <Row id="website" kind="web" icon="globe" label="School website" value="School settings → School website" />
        </Group>
      ) : null}
    </>
  );
}

/* -------------------------------- my account ------------------------------ */

function MeSection() {
  return (
    <>
      <Group title="You">
        <Row id="profile" kind="page" icon="profileCard" label="Profile" sub="Your name, roles and branches" onPress={go("/profile")} />
        <Row id="password" kind="page" icon="key" label="Password" value="Change" onPress={go("/profile")} />
      </Group>
      <Group title="This phone" foot="Only for you, on this phone.">
        <Row id="language" kind="fixed" icon="globe" label="Language" value="English" />
      </Group>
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
