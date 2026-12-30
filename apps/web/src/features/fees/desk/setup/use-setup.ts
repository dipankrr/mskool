"use client";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { toast } from "sonner";

import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";

import { canBillIn } from "../corrections/logic";

type Outputs = inferRouterOutputs<AppRouter>;
export type SetupStatus = Outputs["fees"]["dashboard"]["setup"];
export type SetupDesk = Outputs["fees"]["dashboard"]["setupDesk"];
export type Head = Outputs["fees"]["head"]["list"][number];
export type Structure = Outputs["fees"]["structure"]["list"][number];
export type Line = Outputs["fees"]["structure"]["listLines"][number];
export type Period = Line["periods"][number];
export type LateRule = Outputs["fees"]["structure"]["listLateFeeRules"][number];
export type SessionSettings = Outputs["fees"]["settings"]["getSession"];
export type PrintSettings = Outputs["fees"]["printing"]["get"];

const MINUTE = 60 * 1000;

/** Every read the setup desk needs, for the active session. */
export function useSetup() {
  const { scopeArgs, activeSession, has } = useActiveContext();
  const yearId = activeSession?.id ?? "";
  const on = Boolean(yearId) && has("fee_structure:read");
  const year = { ...scopeArgs(), academicYearId: yearId };
  const opts = { enabled: on, staleTime: MINUTE };

  const status = trpc.fees.dashboard.setup.useQuery(year, opts);
  const desk = trpc.fees.dashboard.setupDesk.useQuery(year, opts);
  const heads = trpc.fees.head.list.useQuery(scopeArgs(), opts);
  const structures = trpc.fees.structure.list.useQuery({ ...year, includeHistory: false }, opts);
  const settings = trpc.fees.settings.getSession.useQuery(year, opts);
  const mode = trpc.fees.settings.get.useQuery(scopeArgs(), opts);
  const printing = trpc.fees.printing.get.useQuery(scopeArgs(), { ...opts, enabled: on && has("fee_payment:read") });
  const lateRules = trpc.fees.structure.listLateFeeRules.useQuery(scopeArgs(), opts);
  const lastRun = trpc.fees.duesRun.latest.useQuery(year, opts);
  // Always fresh: the sheet is filled on another page, and it decides where Start billing goes (ADR-113).
  const oldFees = trpc.oldFees.board.useQuery(year, { enabled: on && has("student_fee_assignment:create"), staleTime: 0 });

  return {
    yearId,
    session: activeSession,
    can: {
      structure: has("fee_structure:update") || has("fee_structure:create"),
      heads: has("fee_head:create") || has("fee_head:update"),
      bill: has("student_fee_assignment:create"),
      dues: has("student_fee_assignment:update"),
      correct: has("student_fee_assignment:update") && canBillIn(activeSession),
    },
    status: status.data,
    desk: desk.data,
    heads: heads.data,
    structures: structures.data,
    settings: settings.data,
    mode: mode.data?.mode,
    printing: printing.data,
    lateRules: lateRules.data,
    lastRun: lastRun.data,
    oldFees: oldFees.data,
    oldFeesLoading: oldFees.isLoading,
    loading: !status.data || !desk.data || !heads.data || !structures.data || !settings.data,
  };
}

export type SetupData = ReturnType<typeof useSetup>;

/** Every write the setup desk makes, with one refresh that covers them all. */
function usePlanWrites() {
  const { scopeArgs } = useActiveContext();
  const utils = trpc.useUtils();
  // Starts the reloads without waiting for them, so a dialog can close at once;
  // the screens update as the data lands.
  const refresh = async () => {
    void Promise.all([
      utils.fees.dashboard.setup.invalidate(),
      utils.fees.dashboard.setupDesk.invalidate(),
      utils.fees.dashboard.overview.invalidate(),
      utils.fees.dashboard.desk.invalidate(),
      utils.fees.dashboard.list.invalidate(),
      utils.fees.dashboard.student.invalidate(),
      utils.fees.head.list.invalidate(),
      utils.fees.structure.list.invalidate(),
      utils.fees.structure.listLines.invalidate(),
      utils.fees.structure.listSections.invalidate(),
      utils.fees.structure.listLateFeeRules.invalidate(),
      utils.fees.settings.getSession.invalidate(),
      utils.fees.settings.get.invalidate(),
      utils.fees.printing.get.invalidate(),
      utils.fees.subscription.list.invalidate(),
      utils.fees.ledger.listOpeningBalances.invalidate(),
      utils.fees.duesRun.latest.invalidate(),
      utils.oldFees.board.invalidate(),
      utils.fees.correct.oldPrices.invalidate(),
    ]);
  };
  const opts = { onError: (error: unknown) => toast.error(errorMessage(error)) };
  return {
    scope: scopeArgs,
    refresh,
    createHead: trpc.fees.head.create.useMutation(opts),
    updateHead: trpc.fees.head.update.useMutation(opts),
    retireHead: trpc.fees.head.deactivate.useMutation(opts),
    createPlan: trpc.fees.structure.create.useMutation(opts),
    updatePlan: trpc.fees.structure.update.useMutation(opts),
    removePlan: trpc.fees.structure.deactivate.useMutation(opts),
    addLine: trpc.fees.structure.addLine.useMutation(opts),
    updateLine: trpc.fees.structure.updateLine.useMutation(opts),
    updatePeriods: trpc.fees.structure.updatePeriods.useMutation(opts),
    copyPlan: trpc.fees.structure.copy.useMutation(opts),
    setSections: trpc.fees.structure.setSections.useMutation(opts),
    startBilling: trpc.fees.structure.startBilling.useMutation(opts),
  };
}

/** The rest of the setup writes; split so each hook's type stays small enough to name. */
function useOtherWrites() {
  const opts = { onError: (error: unknown) => toast.error(errorMessage(error)) };
  return {
    addLateRule: trpc.fees.structure.addLateFeeRule.useMutation(opts),
    removeLateRule: trpc.fees.structure.removeLateFeeRule.useMutation(opts),
    addService: trpc.fees.subscription.create.useMutation(opts),
    stopService: trpc.fees.subscription.cancel.useMutation(opts),
    addPrevious: trpc.fees.ledger.recordOpeningBalance.useMutation(opts),
    cancelPrevious: trpc.fees.ledger.cancelOpeningBalance.useMutation(opts),
    setSession: trpc.fees.settings.setSession.useMutation(opts),
    setMode: trpc.fees.settings.setGenerationMode.useMutation(opts),
    generateThrough: trpc.fees.assignment.generateThrough.useMutation(opts),
    startRun: trpc.fees.duesRun.start.useMutation(opts),
    updatePrinting: trpc.fees.printing.update.useMutation(opts),
    imageUpload: trpc.fees.printing.imageUpload.useMutation(opts),
  };
}

export type SetupWrites = ReturnType<typeof usePlanWrites> & ReturnType<typeof useOtherWrites>;

/** Every write the setup desk makes, with one refresh that covers them all. */
export function useSetupWrites(): SetupWrites {
  return { ...usePlanWrites(), ...useOtherWrites() };
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/** Every "YYYY-MM" from the session's first month to its last. */
export function sessionMonths(start: string | undefined, end: string | undefined): string[] {
  if (!start || !end) return [];
  const out: string[] = [];
  let [y, m] = start.slice(0, 7).split("-").map(Number) as [number, number];
  const last = end.slice(0, 7);
  for (let i = 0; i < 24; i += 1) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    out.push(key);
    if (key >= last) break;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/** The months the school charges. None saved means every month, as billing reads it. */
export function chargedMonthsOf(settings: Pick<SessionSettings, "chargedMonths"> | undefined, session: { startDate: string; endDate: string } | null | undefined): string[] {
  return settings?.chargedMonths.length ? settings.chargedMonths : sessionMonths(session?.startDate, session?.endDate);
}

/** The fee month a period bills for: the month it starts in. */
export function periodMonth(period: Pick<Period, "startDate">): string {
  return String(period.startDate).slice(0, 7);
}

/** The school-wide late fee rule in force today, if any. */
export function currentSchoolRule(rules: readonly LateRule[] | undefined): LateRule | null {
  return currentSchoolRules(rules)[0] ?? null;
}

/** Every school-wide rule in force, newest first: an older one shows again if only the newest goes. */
export function currentSchoolRules(rules: readonly LateRule[] | undefined): LateRule[] {
  const today = todayIso();
  const live = (rules ?? []).filter(
    (rule) =>
      rule.isActive &&
      !rule.feeStructureId &&
      String(rule.effectiveFrom).slice(0, 10) <= today &&
      (!rule.effectiveTo || String(rule.effectiveTo).slice(0, 10) >= today),
  );
  live.sort((a, b) => String(b.effectiveFrom).localeCompare(String(a.effectiveFrom)));
  return live;
}

/** The last day of a "YYYY-MM" month, as an ISO date. */
export function monthEnd(key: string): string {
  const [y, m] = key.split("-").map(Number) as [number, number];
  const day = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${key}-${String(day).padStart(2, "0")}`;
}

/** Class names lose a leading "Class " on the small coverage tiles. */
export function tileLabel(name: string): string {
  return name.replace(/^Class\s+/i, "");
}

/** One colour per plan on the coverage tiles, in order. */
export const PLAN_COLOURS = ["#3BA672", "#1D63C7", "#6941C6", "#C4520A", "#0E7490", "#B42318", "#475467", "#9E77ED", "#DC6803", "#2E90FA"];
