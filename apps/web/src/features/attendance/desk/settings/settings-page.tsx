"use client";

import { CalendarIcon, CheckIcon, ChevronRightIcon, MonitorIcon, PlusIcon, ShieldIcon, SmartphoneIcon } from "lucide-react";
import Link from "@/components/link";
import { LoadFailed, readFailed } from "@/components/load-failed";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Card, CardHead, Skeleton, Tag, btn, td, th } from "@/features/fees/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { attendanceCopy } from "../copy";
import { SectionPicker, useSectionOptions } from "../section-picker";
import { whoMarksCopy } from "../who-marks/copy";

const t = attendanceCopy.settings;

type Form = {
  markingMode: "daily" | "period_wise";
  dailyStatusRule: "homeroom_authoritative" | "threshold_percentage";
  thresholdPercentage: number;
  lateArrivalMinutes: number;
  lateCountsAsPresent: boolean;
  familyRankingVisible: boolean;
};
const DEFAULTS: Form = { markingMode: "daily", dailyStatusRule: "homeroom_authoritative", thresholdPercentage: 60, lateArrivalMinutes: 15, lateCountsAsPresent: true, familyRankingVisible: true };

function Option({ on, title, body, onClick, disabled }: { on: boolean; title: string; body: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex items-start gap-3 rounded-xl p-3.5 text-left shadow-[inset_0_0_0_1px_var(--line-strong)] hover:shadow-[inset_0_0_0_1px_rgb(16_24_40/0.28)] disabled:cursor-not-allowed",
        on && "bg-[#F6FBF8] shadow-[inset_0_0_0_1.5px_var(--primary)] hover:shadow-[inset_0_0_0_1.5px_var(--primary)]",
      )}
    >
      <span className={cn("mt-px size-[18px] shrink-0 rounded-full shadow-[inset_0_0_0_1.5px_#C3C9D3]", on && "shadow-[inset_0_0_0_5px_var(--primary)]")} />
      <span>
        <b className="block font-semibold">{title}</b>
        <span className="mt-0.5 block text-[12.5px] text-muted-foreground">{body}</span>
      </span>
    </button>
  );
}

function Switch({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cn("relative h-[18px] w-8 shrink-0 rounded-full bg-[#D0D5DD] transition-colors disabled:opacity-50", on && "bg-primary")}
    >
      <span className={cn("absolute top-0.5 left-0.5 size-3.5 rounded-full bg-white transition-[left]", on && "left-4")} />
    </button>
  );
}

/**
 * ATTENDANCE SETTINGS — the school's one marking policy (daily or every
 * period, how a day's mark is decided, late, family ranking) and each
 * section's periods. Mockup: attendance-desk.html#settings.
 */
export function SettingsPage() {
  const { scopeArgs, schoolId, has } = useActiveContext();
  const utils = trpc.useUtils();
  const canWrite = has("attendance:update");
  const policy = trpc.attendance.policy.get.useQuery({ ...scopeArgs(), schoolId: schoolId ?? "" }, { enabled: Boolean(schoolId) && has("attendance:read") });
  const [form, setForm] = useState<Form>(DEFAULTS);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (policy.data === undefined) return;
    const p = policy.data;
    setForm(
      p
        ? {
            markingMode: p.markingMode,
            dailyStatusRule: p.dailyStatusRule ?? "homeroom_authoritative",
            thresholdPercentage: p.thresholdPercentage ?? 60,
            lateArrivalMinutes: p.lateArrivalMinutes,
            lateCountsAsPresent: p.lateCountsAsPresent,
            familyRankingVisible: p.familyRankingVisible,
          }
        : DEFAULTS,
    );
    setDirty(false);
  }, [policy.data]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setDirty(true);
  };

  const save = trpc.attendance.policy.upsert.useMutation({
    onSuccess: async () => {
      toast.success(t.saved);
      setDirty(false);
      await Promise.all([utils.attendance.policy.get.invalidate(), utils.student.roster.invalidate()]);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const submit = () =>
    save.mutate({
      ...scopeArgs(),
      schoolId: schoolId ?? "",
      data: {
        markingMode: form.markingMode,
        dailyStatusRule: form.dailyStatusRule,
        thresholdPercentage: form.markingMode === "period_wise" && form.dailyStatusRule === "threshold_percentage" ? form.thresholdPercentage : null,
        lateArrivalMinutes: form.lateArrivalMinutes,
        lateCountsAsPresent: form.lateCountsAsPresent,
        familyRankingVisible: form.familyRankingVisible,
      },
    });

  if (!has("attendance:read")) return <p className="p-8 text-muted-foreground">{attendanceCopy.noAccess}</p>;
  const periodWise = form.markingMode === "period_wise";
  const who = policy.isSuccess ? (policy.data?.whoMarks ?? "section_teachers") : null;

  return (
    <div className="pb-16">
      <div className="mt-2.5 mb-[22px] flex items-end gap-4">
        <div>
          <h1 className="font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">{t.title}</h1>
          <p className="mt-1.5 text-[14.5px] text-muted-foreground">{t.subtitle}</p>
        </div>
        {canWrite ? (
          <button type="button" className={cn(btn.pri, "ml-auto")} disabled={!dirty || save.isPending} onClick={submit}><CheckIcon />{t.save}</button>
        ) : null}
      </div>
      {!canWrite ? <Card className="mb-4 px-5 py-3 text-[13px] text-muted-foreground">{t.readOnly}</Card> : null}

      <div className="grid grid-cols-[minmax(0,1fr)_340px] items-start gap-4">
        <Card>
          {policy.isLoading ? (
            <div className="p-5"><Skeleton className="h-60 w-full" /></div>
          ) : readFailed(policy) ? (
            // Saving writes the whole policy, so never from guessed values.
            <LoadFailed of={[policy]} />
          ) : (
            <>
              <section className="px-[18px] pt-3.5 pb-[18px]">
                <h4 className="mb-1 text-sm font-semibold">{t.howOften}</h4>
                <p className="mb-2.5 text-[13px] text-muted-foreground">{t.howOftenNote}</p>
                <div className="grid grid-cols-2 gap-2.5">
                  <Option on={!periodWise} title={t.daily} body={t.dailyBody} disabled={!canWrite} onClick={() => set("markingMode", "daily")} />
                  <Option on={periodWise} title={t.periodWise} body={t.periodWiseBody} disabled={!canWrite} onClick={() => set("markingMode", "period_wise")} />
                </div>
              </section>
              <section className={cn("border-t px-[18px] pt-3.5 pb-[18px]", !periodWise && "opacity-45")}>
                <h4 className="mb-1 text-sm font-semibold">{t.ruleTitle}</h4>
                <p className="mb-2.5 text-[13px] text-muted-foreground">{t.ruleNote}</p>
                <div className="grid grid-cols-2 gap-2.5">
                  <Option on={form.dailyStatusRule === "homeroom_authoritative"} title={t.homeroom} body={t.homeroomBody} disabled={!canWrite || !periodWise} onClick={() => set("dailyStatusRule", "homeroom_authoritative")} />
                  <Option on={form.dailyStatusRule === "threshold_percentage"} title={t.threshold} body={t.thresholdBody(form.thresholdPercentage)} disabled={!canWrite || !periodWise} onClick={() => set("dailyStatusRule", "threshold_percentage")} />
                </div>
                {periodWise && form.dailyStatusRule === "threshold_percentage" ? (
                  <label className="mt-3 flex items-center gap-2 text-[13px] font-semibold">
                    {t.thresholdLabel}
                    <input type="number" min={1} max={100} value={form.thresholdPercentage} disabled={!canWrite} onChange={(e) => set("thresholdPercentage", Math.max(1, Math.min(100, Number(e.target.value) || 1)))} className="h-8 w-20 rounded-lg border border-line-strong px-2 outline-none focus:border-primary" />%
                  </label>
                ) : null}
              </section>
              <Periods disabled={!canWrite} dim={!periodWise} />
              <section className="border-t px-[18px] pt-3.5 pb-[18px]">
                <h4 className="mb-2 text-sm font-semibold">{t.lateTitle}</h4>
                <div className="flex items-center gap-2.5 py-2 text-[13px] text-ink-2">
                  <Switch on={form.lateCountsAsPresent} onChange={(v) => set("lateCountsAsPresent", v)} disabled={!canWrite} label={t.lateCounts} />
                  <span><b className="font-semibold">{t.lateCounts}</b> <span className="text-muted-foreground">{t.lateCountsNote}</span></span>
                </div>
                <div className="flex items-center gap-2.5 py-2 text-[13px] text-ink-2">
                  {t.lateAfter}
                  <input type="number" min={0} max={240} value={form.lateArrivalMinutes} disabled={!canWrite} onChange={(e) => set("lateArrivalMinutes", Math.max(0, Math.min(240, Number(e.target.value) || 0)))} className="h-[30px] w-16 rounded-lg border border-line-strong px-2 font-semibold outline-none focus:border-primary" />
                  {t.minutes} <span className="text-muted-foreground">{t.lateAfterNote}</span>
                </div>
                <div className="py-2 text-[13px] text-muted-foreground">{t.halfDayNote}</div>
              </section>
              <section className="border-t px-[18px] pt-3.5 pb-[18px]">
                <h4 className="mb-2 text-sm font-semibold">{t.families}</h4>
                <div className="flex items-center gap-2.5 py-2 text-[13px] text-ink-2">
                  <Switch on={form.familyRankingVisible} onChange={(v) => set("familyRankingVisible", v)} disabled={!canWrite} label={t.ranking} />
                  <span><b className="font-semibold">{t.ranking}</b> <span className="text-muted-foreground">{t.rankingNote}</span></span>
                </div>
              </section>
            </>
          )}
        </Card>

        <div className="sticky top-[76px] grid gap-4">
          <Card>
            <CardHead title={t.whoMarks} />
            <div className="grid gap-2.5 px-[18px] pt-3.5 pb-4 text-[13px]">
              {who ? <div className="flex gap-2.5"><SmartphoneIcon className="mt-px size-4 shrink-0 text-primary-strong" /><span>{t.who1} <b className="font-semibold">{whoMarksCopy.rules[who].title}</b></span></div> : null}
              <div className="flex gap-2.5"><MonitorIcon className="mt-px size-4 shrink-0 text-primary-strong" />{t.who2}</div>
              <div className="flex gap-2.5"><ShieldIcon className="mt-px size-4 shrink-0 text-primary-strong" />{t.who3}</div>
            </div>
            {canWrite ? <div className="px-[18px] pb-4"><Link href="/attendance/who-marks" className={btn.secSm}>{t.whoChange}<ChevronRightIcon /></Link></div> : null}
          </Card>
          <Card>
            <CardHead title={t.schoolDays} />
            <div className="flex gap-2.5 px-[18px] pt-3.5 pb-4 text-[13px]">
              <CalendarIcon className="mt-px size-4 shrink-0 text-primary-strong" />
              <span>{t.schoolDaysBody} <Link className={btn.link} href="/attendance/calendar">{t.calendarLink}</Link>.</span>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

type Row = { id: string | null; name: string; sequenceNumber: number; startTime: string; endTime: string; isHomeroom: boolean };

function Periods({ disabled, dim }: { disabled: boolean; dim: boolean }) {
  const { scopeArgs, activeSession } = useActiveContext();
  const utils = trpc.useUtils();
  const { options } = useSectionOptions();
  const [sectionId, setSectionId] = useState("");
  const list = trpc.attendance.period.list.useQuery({ ...scopeArgs(), sectionId }, { enabled: Boolean(sectionId) });
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => {
    setRows(
      (list.data ?? [])
        .slice()
        .sort((a, b) => a.sequenceNumber - b.sequenceNumber)
        .map((p) => ({ id: p.id, name: p.name, sequenceNumber: p.sequenceNumber, startTime: p.startTime?.slice(0, 5) ?? "", endTime: p.endTime?.slice(0, 5) ?? "", isHomeroom: p.isHomeroom })),
    );
  }, [list.data]);
  const done = async () => {
    toast.success(t.periodSaved);
    await utils.attendance.period.list.invalidate();
  };
  const create = trpc.attendance.period.create.useMutation({ onSuccess: done, onError: (e) => toast.error(errorMessage(e)) });
  const update = trpc.attendance.period.update.useMutation({ onSuccess: done, onError: (e) => toast.error(errorMessage(e)) });
  const saveRow = (r: Row) => {
    const data = { name: r.name.trim() || `${t.periodName} ${r.sequenceNumber}`, sequenceNumber: r.sequenceNumber, startTime: r.startTime || null, endTime: r.endTime || null, isHomeroom: r.isHomeroom };
    if (r.id) update.mutate({ ...scopeArgs(), id: r.id, data });
    else create.mutate({ ...scopeArgs(), sectionId, data: { ...data, academicYearId: activeSession?.id ?? "" } });
  };
  const edit = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const field = "h-8 w-full rounded-lg border border-line-strong bg-card px-2 outline-none focus:border-primary focus:ring-[3px] focus:ring-primary/15 disabled:opacity-60";
  return (
    <section className={cn("border-t px-[18px] pt-3.5 pb-[18px]", dim && "opacity-60")}>
      <div className="mb-2.5 flex items-center gap-3">
        <div>
          <h4 className="text-sm font-semibold">{t.periodsTitle}</h4>
          <p className="text-[13px] text-muted-foreground">{t.periodsNote}</p>
        </div>
        <div className="ml-auto"><SectionPicker options={options} value={sectionId} onPick={setSectionId} placeholder={t.pickSection} align="end" /></div>
      </div>
      {sectionId ? (
        <table className="w-full border-separate border-spacing-0">
          <thead>
            <tr><th className={cn(th, "w-12")}>#</th><th className={th}>{t.periodName}</th><th className={cn(th, "w-[130px]")}>{t.starts}</th><th className={cn(th, "w-[130px]")}>{t.ends}</th><th className={cn(th, "w-[150px]")} /></tr>
          </thead>
          <tbody>
            {list.isLoading ? (
              <tr><td colSpan={5} className={td}><Skeleton className="h-6 w-full" /></td></tr>
            ) : readFailed(list) ? (
              <tr><td colSpan={5} className={td}><LoadFailed of={[list]} className="px-0 py-1" /></td></tr>
            ) : (
              rows.map((r, i) => (
                <tr key={r.id ?? `new-${i}`}>
                  <td className={cn(td, "text-muted-foreground")}>{r.sequenceNumber}</td>
                  <td className={td}><input className={field} value={r.name} disabled={disabled} onChange={(e) => edit(i, { name: e.target.value })} /></td>
                  <td className={td}><input type="time" className={field} value={r.startTime} disabled={disabled} onChange={(e) => edit(i, { startTime: e.target.value })} /></td>
                  <td className={td}><input type="time" className={field} value={r.endTime} disabled={disabled} onChange={(e) => edit(i, { endTime: e.target.value })} /></td>
                  <td className={cn(td, "text-right")}>
                    {r.isHomeroom ? <Tag tone="pos" className="mr-2">{t.homeroom.split(" ")[1]}</Tag> : null}
                    {!disabled ? <button type="button" className={btn.secSm} disabled={create.isPending || update.isPending} onClick={() => saveRow(r)}>{t.savePeriod}</button> : null}
                  </td>
                </tr>
              ))
            )}
            {!list.isLoading && !readFailed(list) && rows.length === 0 ? <tr><td colSpan={5} className={cn(td, "text-muted-foreground")}>{t.noPeriods}</td></tr> : null}
            {!disabled ? (
              <tr>
                <td colSpan={5} className="px-3.5 pt-2">
                  <button type="button" className={btn.ghostSm} onClick={() => setRows((rs) => [...rs, { id: null, name: "", sequenceNumber: (rs.at(-1)?.sequenceNumber ?? 0) + 1, startTime: "", endTime: "", isHomeroom: rs.length === 0 }])}>
                    <PlusIcon />{t.addPeriod}
                  </button>
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      ) : null}
    </section>
  );
}
