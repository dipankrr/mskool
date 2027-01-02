"use client";

import { ArrowLeftIcon, CheckIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { toast } from "sonner";

import Link from "@/components/link";
import { Card, Skeleton, btn } from "@/features/fees/desk/ui";
import { currentSchoolRule } from "@/features/fees/desk/setup/use-setup";
import { useActiveContext } from "@/features/session/active-context";
import { hubCopy } from "@/features/settings/hub/copy";
import { FeePanelDialog, lateFeeText, useAttendancePolicy, useOpen, useSaved } from "@/features/settings/hub/sections";
import { ChoiceDialog, NumberDialog } from "@/features/settings/hub/ui";
import { errorMessage } from "@/lib/errors";
import { LOCALE_NAMES } from "@/lib/i18n";
import { trpc } from "@/lib/trpc/client";

import { setupCopy } from "../hub/copy";
import { useSetupStatus } from "../hub/use-setup-status";

import { checkCopy as t } from "./copy";

const r = hubCopy.rows;
const STEP = "golive.defaults";

/**
 * CHECK HOW THINGS WORK. The choices mskool made so the school didn't have to,
 * each said as what happens, read from the live settings. Changing one opens
 * the same editor Settings uses; "Looks right" settles the setup step.
 */
export function CheckPage() {
  const router = useRouter();
  const { scopeArgs, schoolId, has } = useActiveContext();
  const { data, allowed } = useSetupStatus();
  const utils = trpc.useUtils();
  const confirm = trpc.setup.skip.useMutation({
    onSuccess: () => {
      void utils.setup.status.invalidate();
      toast.success(t.saved);
      router.push("/setup");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (!allowed) return <p className="mt-10 text-sm text-muted-foreground">{setupCopy.noAccess}</p>;
  const checked = data?.steps.find((s) => s.key === STEP)?.state === "done";
  return (
    <div className="max-w-[760px] pb-12">
      <Link href="/setup" className={btn.ghostSm}>
        <ArrowLeftIcon aria-hidden />
        {t.back}
      </Link>
      <h1 className="mt-2 font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">{t.title}</h1>
      <p className="mt-1.5 mb-5 text-[14.5px] text-muted-foreground">{t.lede}</p>

      {schoolId ? (
        <div className="grid gap-5">
          <Attendance />
          <Fees />
          <Exams />
          <Messages />
        </div>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
        {checked ? (
          <span className="inline-flex items-center gap-2 text-[14px] font-medium text-primary-strong">
            <CheckIcon className="size-4" aria-hidden />
            {t.checked}
          </span>
        ) : has("school_settings:update") ? (
          <button type="button" className={btn.pri} disabled={confirm.isPending || !data} onClick={() => confirm.mutate({ ...scopeArgs(), step: STEP })}>
            <CheckIcon aria-hidden />
            {t.ok}
          </button>
        ) : null}
        <span className="text-[13px] text-muted-foreground">{t.okNote}</span>
      </div>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 text-[14px] font-semibold text-ink-2">{title}</h2>
      <Card className="overflow-hidden">{children}</Card>
    </section>
  );
}

/** What happens today, and the way to change it for whoever may. */
function Line({ text, onChange, asks }: { text: string; onChange?: () => void; asks?: string }) {
  return (
    <div className="flex min-h-[52px] items-center gap-4 border-t border-line px-[18px] py-2.5 first:border-t-0">
      <p className="min-w-0 flex-1 text-[14.5px]">{text}</p>
      {onChange ? (
        <button type="button" className={btn.secSm} onClick={onChange} aria-label={`${t.change}: ${asks ?? text}`}>
          {t.change}
        </button>
      ) : null}
    </div>
  );
}

type Read = { isPending: boolean; isSuccess: boolean };
/** Never a guessed value: a line shows only once its setting has been read. */
const Wait = ({ of }: { of: Read }) =>
  of.isSuccess ? null : of.isPending ? (
    <div className="border-t border-line px-[18px] py-4 first:border-t-0">
      <Skeleton className="h-5 w-2/3" />
    </div>
  ) : (
    <p className="border-t border-line px-[18px] py-3.5 text-[14px] text-caution first:border-t-0">{t.failed}</p>
  );

/** A yes-or-no setting, asked as a question. */
function YesNo({ title, on, yes, no, onPick, onClose }: { title: string; on: boolean; yes: string; no: string; onPick: (on: boolean) => Promise<unknown>; onClose: () => void }) {
  return (
    <ChoiceDialog
      title={title}
      choices={[
        { value: "yes", label: t.yes, sub: yes },
        { value: "no", label: t.no, sub: no },
      ]}
      current={on ? "yes" : "no"}
      onPick={(v) => onPick(v === "yes")}
      onClose={onClose}
    />
  );
}

function Attendance() {
  const { has } = useActiveContext();
  const { policy, cur, save, canWrite } = useAttendancePolicy();
  const d = useOpen();
  if (!has("attendance:read")) return null;
  const change = (node: () => ReactNode) => (canWrite ? () => d.show(node()) : undefined);
  return (
    <Group title={t.groups.attendance}>
      <Wait of={policy} />
      {policy.isSuccess ? (
        <>
          <Line
            text={t.mode[cur.markingMode]}
            asks={r.mode}
            onChange={change(() => (
              <ChoiceDialog
                title={r.mode}
                choices={[
                  { value: "daily" as const, label: r.modeDaily, sub: r.modeDailySub },
                  { value: "period_wise" as const, label: r.modePeriod, sub: r.modePeriodSub },
                ]}
                current={cur.markingMode}
                onPick={(v) => save({ markingMode: v })}
                onClose={d.close}
              />
            ))}
          />
          <Line
            text={t.late(cur.lateArrivalMinutes)}
            asks={r.lateAfter}
            onChange={change(() => (
              <NumberDialog
                title={r.lateAfter}
                value={cur.lateArrivalMinutes}
                min={0}
                max={120}
                step={5}
                quick={[5, 10, 15, 20, 30]}
                unit={hubCopy.minutesUnit}
                say={hubCopy.say.late}
                onSave={(n) => save({ lateArrivalMinutes: n })}
                onClose={d.close}
              />
            ))}
          />
          <Line
            text={cur.lateCountsAsPresent ? t.latePresent.on : t.latePresent.off}
            onChange={change(() => (
              <YesNo title={t.latePresentAsk} on={cur.lateCountsAsPresent} yes={t.latePresent.on} no={t.latePresent.off} onPick={(on) => save({ lateCountsAsPresent: on })} onClose={d.close} />
            ))}
          />
          <Line
            text={cur.familyRankingVisible ? t.rank.on : t.rank.off}
            onChange={change(() => (
              <YesNo title={t.rankAsk} on={cur.familyRankingVisible} yes={t.rankYes} no={t.rankNo} onPick={(on) => save({ familyRankingVisible: on })} onClose={d.close} />
            ))}
          />
        </>
      ) : null}
      {d.open}
    </Group>
  );
}

function Fees() {
  const { scopeArgs, schoolId, has } = useActiveContext();
  const { run } = useSaved();
  const utils = trpc.useUtils();
  const d = useOpen();
  const read = Boolean(schoolId) && has("fee_structure:read");
  const rules = trpc.fees.structure.listLateFeeRules.useQuery(scopeArgs(), { enabled: read });
  const mode = trpc.fees.settings.get.useQuery(scopeArgs(), { enabled: read });
  const setMode = trpc.fees.settings.setGenerationMode.useMutation();
  if (!read) return null;
  const canWrite = has("fee_structure:update");
  const rule = currentSchoolRule(rules.data);
  const now = mode.data?.mode;
  return (
    <Group title={t.groups.fees}>
      <Wait of={rules} />
      {rules.isSuccess ? (
        <Line text={rule ? t.lateFee(lateFeeText(rule)) : t.noLateFee} asks={r.lateFee} onChange={canWrite ? () => d.show(<FeePanelDialog panel="late" onClose={d.close} />) : undefined} />
      ) : null}
      <Wait of={mode} />
      {now ? (
        <Line
          text={now === "monthly_auto" ? t.bills.monthly_auto : t.bills.monthly_manual}
          asks={r.bills}
          onChange={
            canWrite
              ? () =>
                  d.show(
                    <ChoiceDialog
                      title={r.bills}
                      choices={[
                        { value: "monthly_auto" as const, label: r.billsAuto, sub: r.billsAutoSub },
                        { value: "monthly_manual" as const, label: r.billsManual, sub: r.billsManualSub },
                      ]}
                      current={now}
                      onPick={(v) => run(setMode.mutateAsync({ ...scopeArgs(), mode: v }), true).then(() => utils.fees.settings.get.invalidate())}
                      onClose={d.close}
                    />,
                  )
              : undefined
          }
        />
      ) : null}
      {d.open}
    </Group>
  );
}

function Exams() {
  const { scopeArgs, schoolId, has } = useActiveContext();
  const { run } = useSaved();
  const utils = trpc.useUtils();
  const d = useOpen();
  const read = Boolean(schoolId) && has("exam:read");
  const q = trpc.exam.defaults.get.useQuery(scopeArgs(), { enabled: read });
  const set = trpc.exam.defaults.setCheckMarks.useMutation();
  if (!read) return null;
  const on = q.data?.checkMarksDefault;
  return (
    <Group title={t.groups.exams}>
      <Wait of={q} />
      {on !== undefined ? (
        <Line
          text={on ? t.marks.on : t.marks.off}
          onChange={
            has("exam:create")
              ? () =>
                  d.show(
                    <YesNo
                      title={t.marksAsk}
                      on={on}
                      yes={t.marksYes}
                      no={t.marksNo}
                      onPick={(enabled) => run(set.mutateAsync({ ...scopeArgs(), enabled }), true).then(() => utils.exam.defaults.get.invalidate())}
                      onClose={d.close}
                    />,
                  )
              : undefined
          }
        />
      ) : null}
      {d.open}
    </Group>
  );
}

function Messages() {
  const { organizationId, schoolId, has } = useActiveContext();
  const { run } = useSaved();
  const utils = trpc.useUtils();
  const d = useOpen();
  const at = { organizationId, schoolId: schoolId ?? "" };
  const admin = has("school_settings:update");
  const read = Boolean(schoolId) && has("school_settings:read");
  const notices = trpc.notice.settings.useQuery(at, { enabled: read });
  const wa = trpc.parentMessage.get.useQuery(at, { enabled: Boolean(schoolId) && admin });
  const setApproval = trpc.notice.setApproval.useMutation();
  const setLanguage = trpc.parentMessage.setLanguage.useMutation();
  if (!read) return null;
  const on = notices.data?.approval;
  const language = wa.data?.language;
  return (
    <Group title={t.groups.messages}>
      <Wait of={notices} />
      {on !== undefined ? (
        <Line
          text={on ? t.notices.on : t.notices.off}
          onChange={
            admin
              ? () =>
                  d.show(
                    <YesNo
                      title={t.noticesAsk}
                      on={on}
                      yes={t.noticesYes}
                      no={t.noticesNo}
                      onPick={(next) => run(setApproval.mutateAsync({ ...at, on: next }), true).then(() => Promise.all([utils.notice.settings.invalidate(), utils.notice.options.invalidate()]))}
                      onClose={d.close}
                    />,
                  )
              : undefined
          }
        />
      ) : null}
      {admin ? <Wait of={wa} /> : null}
      {language ? (
        <Line
          text={t.language[language]}
          asks={t.languageAsk}
          onChange={() =>
            d.show(
              <ChoiceDialog
                title={t.languageAsk}
                choices={[
                  { value: "en" as const, label: LOCALE_NAMES.en },
                  { value: "bn" as const, label: LOCALE_NAMES.bn },
                ]}
                current={language}
                onPick={(v) => run(setLanguage.mutateAsync({ ...at, language: v }), true).then(() => utils.parentMessage.get.invalidate())}
                onClose={d.close}
              />,
            )
          }
        />
      ) : null}
      {d.open}
    </Group>
  );
}
