"use client";

import { branchTitle } from "@repo/contracts/branch-name";
import { isUnbilledQuestion } from "@repo/contracts/fee-questions";
import { intlLocale, monthStyle } from "@/lib/i18n";
import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { CalendarRangeIcon, PlusIcon } from "lucide-react";
import Link from "@/components/link";
import { LoadFailed, readFailed } from "@/components/load-failed";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/features/academics/desk/classes/dialogs";
import { Card, DeskDialog, Field, NoAccess, PageHead, RowMenu, Skeleton, Tag, btn, inputClass, td, th } from "@/features/academics/desk/ui";
import { rupees } from "@/features/fees/desk/format";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { settingsCopy } from "./copy";

const c = settingsCopy.sessions;
type Year = inferRouterOutputs<AppRouter>["academic"]["year"]["list"][number];
type Preview = inferRouterOutputs<AppRouter>["attendance"]["calendar"]["sessionPreview"];

const DATE = new Intl.DateTimeFormat(intlLocale, { day: "numeric", month: monthStyle, year: "numeric", timeZone: "UTC" });
const fmt = (iso: string) => DATE.format(new Date(`${iso}T00:00:00Z`));
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

type Dialog = { kind: "add" } | { kind: "edit"; year: Year } | { kind: "run"; year: Year } | { kind: "closeFees"; year: Year } | { kind: "reopen"; year: Year };

/**
 * SESSIONS — the branch's school years, newest first. The running one sits on
 * top with how far through the year it is; the table below has every session
 * with its state. A session whose fees are closing or closed says so in its
 * row, with the act that moves it on.
 */
export function SessionsPage() {
  const router = useRouter();
  const search = useSearchParams();
  const { organizationId, schoolId, schools, has, activeSession, selectSession } = useActiveContext();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const list = trpc.academic.year.list.useQuery({ organizationId, schoolId: schoolId ?? "" }, { enabled: Boolean(schoolId) && has("academic_year:read"), staleTime: 60_000 });

  useEffect(() => {
    if (search.get("create") && has("academic_year:create")) {
      setDialog({ kind: "add" });
      router.replace("/sessions");
    }
  }, [search, has, router]);

  const rows = useMemo(() => [...(list.data ?? [])].sort((a, b) => b.startDate.localeCompare(a.startDate)), [list.data]);
  if (!has("academic_year:read")) return <NoAccess />;

  const branch = branchTitle(schools, schoolId);
  const running = rows.find((r) => r.isCurrent) ?? null;
  const now = today();
  const canEdit = has("academic_year:update");

  const stateOf = (y: Year) => {
    if (y.status === "closing") return <Tag tone="cau">{c.closing}</Tag>;
    if (y.status === "closed") return <Tag tone="neu">{c.closed}</Tag>;
    if (y.isCurrent) return <Tag tone="pos" dot>{c.running}</Tag>;
    if (y.startDate > now) return <Tag tone="info">{c.upcoming}</Tag>;
    return <Tag tone="neu">{c.ended}</Tag>;
  };

  return (
    <div className="pb-16">
      <PageHead
        title={c.title}
        sub={c.sub(branch)}
        right={
          has("academic_year:create") ? (
            <button type="button" className={btn.pri} onClick={() => setDialog({ kind: "add" })}>
              <PlusIcon />
              {c.add}
            </button>
          ) : null
        }
      />

      {list.isLoading ? (
        <Skeleton className="mb-4 h-32 w-full rounded-[14px]" />
      ) : running ? (
        <RunningCard year={running} />
      ) : rows.length ? (
        <div className="mb-4 rounded-[14px] bg-caution-tint px-5 py-4 text-[#7A4A03]">
          <b className="block text-[14px] font-semibold">{c.noneRunning}</b>
          <span className="text-[13.5px]">{c.noneRunningBody}</span>
        </div>
      ) : null}

      <Card className="overflow-hidden">
        <table className="w-full border-separate border-spacing-0 text-[13.5px]">
          <thead>
            <tr>
              <th className={cn(th, "pl-[18px]")}>{c.cols.name}</th>
              <th className={th}>{c.cols.dates}</th>
              <th className={th}>{c.cols.length}</th>
              <th className={th}>{c.cols.status}</th>
              <th className={cn(th, "w-10")} />
            </tr>
          </thead>
          <tbody>
            {list.isLoading
              ? Array.from({ length: 3 }, (_, i) => (
                  <tr key={i}>
                    <td className={cn(td, "pl-[18px]")} colSpan={5}>
                      <Skeleton className="h-6 w-full" />
                    </td>
                  </tr>
                ))
              : rows.map((y) => (
                  <SessionRow
                    key={y.id}
                    year={y}
                    state={stateOf(y)}
                    viewing={activeSession?.id === y.id && !y.isCurrent}
                    menu={[
                      canEdit && y.status !== "closed" ? { label: c.edit, onClick: () => setDialog({ kind: "edit", year: y }) } : null,
                      canEdit && !y.isCurrent && y.status !== "closed" && y.status !== "closing" && y.endDate >= now ? { label: c.makeRunning, onClick: () => setDialog({ kind: "run", year: y }) } : null,
                      activeSession?.id !== y.id ? { label: c.view, onClick: () => selectSession(y.id) } : null,
                    ]}
                    fees={
                      y.status === "closing" ? (
                        <FeesLine
                          title={settingsCopy.sessions.fees.closingTitle}
                          body={settingsCopy.sessions.fees.closingBody}
                          action={has("fee_payment:approve") ? { label: settingsCopy.sessions.fees.close, onClick: () => setDialog({ kind: "closeFees", year: y }) } : null}
                        />
                      ) : y.status === "closed" ? (
                        <FeesLine
                          title={settingsCopy.sessions.fees.closedTitle}
                          body={settingsCopy.sessions.fees.closedBody}
                          action={has("org_settings:update") ? { label: settingsCopy.sessions.fees.reopen, onClick: () => setDialog({ kind: "reopen", year: y }) } : null}
                        />
                      ) : null
                    }
                  />
                ))}
          </tbody>
        </table>
        {readFailed(list) ? <LoadFailed of={[list]} /> : !list.isLoading && rows.length === 0 ? <p className="px-6 py-12 text-center text-muted-foreground">{c.empty}</p> : null}
      </Card>
      <p className="mt-3 text-[13px] text-muted-foreground">
        {c.termsHint}{" "}
        <Link href="/terms" className={btn.link}>
          {c.terms} →
        </Link>
      </p>

      {dialog?.kind === "add" ? <SessionDialog year={null} latest={rows[0] ?? null} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "edit" ? <SessionDialog year={dialog.year} latest={null} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "run" ? <RunDialog year={dialog.year} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "closeFees" ? <CloseFeesDialog year={dialog.year} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "reopen" ? <ReopenDialog year={dialog.year} onClose={() => setDialog(null)} /> : null}
    </div>
  );
}

function RunningCard({ year }: { year: Year }) {
  const now = today();
  const total = days(year.startDate, year.endDate) + 1;
  const done = Math.min(total, Math.max(0, days(year.startDate, now) + 1));
  const pct = Math.round((done / total) * 100);
  const before = now < year.startDate;
  return (
    <Card className="mb-4 px-6 py-5">
      <div className="flex flex-wrap items-end gap-4">
        <span className="grid size-11 place-items-center rounded-[12px] bg-primary-tint text-primary-strong">
          <CalendarRangeIcon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <span className="text-[12.5px] font-semibold text-primary-strong">{c.running}</span>
          <h2 className="font-heading text-[26px] leading-tight font-semibold">{year.name}</h2>
          <p className="text-[13.5px] text-muted-foreground">
            {fmt(year.startDate)} – {fmt(year.endDate)}
            {year.endDate !== year.originalEndDate ? ` · ${c.extended(fmt(year.originalEndDate))}` : ""}
          </p>
        </div>
        <div className="text-right text-[13px] text-muted-foreground">
          <b className="block font-heading text-[20px] font-semibold text-foreground">{before ? c.startsIn(days(now, year.startDate)) : c.dayOf(done, total)}</b>
          {before ? null : c.daysLeft(Math.max(0, total - done))}
        </div>
      </div>
      <div className="mt-4 h-2 overflow-hidden rounded-full bg-neutral-tint">
        <i className="block h-full rounded-full bg-primary" style={{ width: `${before ? 0 : pct}%` }} />
      </div>
    </Card>
  );
}

function SessionRow({
  year: y,
  state,
  viewing,
  menu,
  fees,
}: {
  year: Year;
  state: React.ReactNode;
  viewing: boolean;
  menu: Parameters<typeof RowMenu>[0]["items"];
  fees: React.ReactNode;
}) {
  const weeks = Math.round((days(y.startDate, y.endDate) + 1) / 7);
  return (
    <>
      <tr className="group hover:bg-sunk/70">
        <td className={cn(td, "pl-[18px]", fees && "border-b-0")}>
          <b className="font-semibold">{y.name}</b>
          {viewing ? <span className="ml-2 rounded-full bg-area-fees-tint px-2 text-xs leading-5 font-semibold text-area-fees">{c.viewing}</span> : null}
        </td>
        <td className={cn(td, "tabular-nums", fees && "border-b-0")}>
          {fmt(y.startDate)} – {fmt(y.endDate)}
        </td>
        <td className={cn(td, "text-muted-foreground", fees && "border-b-0")}>{c.weeks(weeks)}</td>
        <td className={cn(td, fees && "border-b-0")}>{state}</td>
        <td className={cn(td, "pr-3", fees && "border-b-0")}>
          <RowMenu className="opacity-0 group-hover:opacity-100 data-[popup-open]:opacity-100" items={menu} />
        </td>
      </tr>
      {fees ? (
        <tr>
          <td colSpan={5} className={cn(td, "pt-0 pl-[18px]")}>
            {fees}
          </td>
        </tr>
      ) : null}
    </>
  );
}

function FeesLine({ title, body, action }: { title: string; body: string; action: { label: string; onClick: () => void } | null }) {
  return (
    <div className="flex items-center gap-4 rounded-[10px] bg-sunk px-3.5 py-2.5 whitespace-normal">
      <span className="min-w-0 flex-1">
        <b className="block text-[13px] font-semibold">{title}</b>
        <span className="text-xs text-muted-foreground">{body}</span>
      </span>
      {action ? (
        <button type="button" className={btn.secSm} onClick={action.onClick}>
          {action.label}
        </button>
      ) : null}
    </div>
  );
}

/** "2026-27" → "2027-28"; the day after the last session ends for a year. */
function suggestNext(latest: Year | null) {
  if (!latest) {
    const y = Number(today().slice(0, 4));
    const start = Number(today().slice(5, 7)) >= 4 ? y : y - 1;
    return { name: `${start}-${String(start + 1).slice(2)}`, startDate: `${start}-04-01`, endDate: `${start + 1}-03-31` };
  }
  const next = new Date(Date.parse(`${latest.endDate}T00:00:00Z`) + 86_400_000);
  const startDate = next.toISOString().slice(0, 10);
  const end = new Date(Date.UTC(next.getUTCFullYear() + 1, next.getUTCMonth(), next.getUTCDate() - 1));
  const sy = next.getUTCFullYear();
  return { name: `${sy}-${String(sy + 1).slice(2)}`, startDate, endDate: end.toISOString().slice(0, 10) };
}

function SessionDialog({ year, latest, onClose }: { year: Year | null; latest: Year | null; onClose: () => void }) {
  const { organizationId, schoolId } = useActiveContext();
  const utils = trpc.useUtils();
  const create = trpc.academic.year.create.useMutation();
  const update = trpc.academic.year.update.useMutation();
  const init = year ?? suggestNext(latest);
  const [name, setName] = useState(init.name);
  const [start, setStart] = useState(init.startDate);
  const [end, setEnd] = useState(init.endDate);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);

  const nameError = name.trim().length < 4 ? c.form.nameShort : null;
  const endError = end < start ? c.form.endBeforeStart : null;

  const refresh = () => Promise.all([utils.academic.year.invalidate(), utils.me.invalidate()]);

  async function save(skipPreview = false) {
    setTried(true);
    if (nameError || endError || !schoolId) return;
    setBusy(true);
    try {
      const data = { name: name.trim(), startDate: start, endDate: end };
      if (year) {
        const moved = start !== year.startDate || end !== year.endDate;
        if (moved && !skipPreview) {
          try {
            const p = await utils.attendance.calendar.sessionPreview.fetch({ organizationId, schoolId: year.schoolId, academicYearId: year.id, startDate: start, endDate: end });
            if (p.hasCalendar && (p.added > 0 || p.removed > 0 || p.blocked.length > 0)) {
              setPreview(p);
              return;
            }
          } catch {
            // No preview (no permission): the server still refuses a bad move.
          }
        }
        await update.mutateAsync({ organizationId, schoolId: year.schoolId, id: year.id, data });
        toast.success(c.form.saved);
      } else {
        const made = await create.mutateAsync({ organizationId, schoolId, data });
        toast.success(c.form.added(made.name));
      }
      void refresh();
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (preview) {
    const p = settingsCopy.sessions.preview;
    const blocked = preview.blocked.length > 0;
    return (
      <DeskDialog title={p.title} confirm={p.confirm} pending={busy} disabled={blocked} onClose={() => setPreview(null)} onSubmit={() => void save(true)}>
        <ul className="grid gap-1.5 text-[13.5px]">
          {preview.added > 0 && preview.addedFrom && preview.addedTo ? <li>+ {p.added(preview.added, fmt(preview.addedFrom), fmt(preview.addedTo), preview.addedSchoolDays)}</li> : null}
          {preview.removed > 0 && preview.removedFrom && preview.removedTo ? <li>− {p.removed(preview.removed, fmt(preview.removedFrom), fmt(preview.removedTo), preview.removedSchoolDays)}</li> : null}
          <li className="text-muted-foreground">{p.total(preview.schoolDaysBefore, preview.schoolDaysAfter)}</li>
        </ul>
        {blocked ? <p className="rounded-[10px] bg-danger-tint px-3 py-2.5 text-[13px] text-danger">{p.blocked(preview.blocked.map((b) => fmt(b.date)).join(", "))}</p> : null}
      </DeskDialog>
    );
  }

  return (
    <DeskDialog
      title={year ? c.form.editTitle(year.name) : c.form.addTitle}
      body={year ? undefined : latest ? undefined : c.form.firstRuns}
      confirm={settingsCopy.save}
      pending={busy}
      onClose={onClose}
      onSubmit={() => void save()}
    >
      <Field label={c.form.name} hint={c.form.nameHint} error={tried ? nameError : null}>
        <input autoFocus className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={20} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={c.form.start}>
          <input type="date" className={inputClass} value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <Field label={c.form.end} error={endError}>
          <input type="date" className={inputClass} value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
        </Field>
      </div>
    </DeskDialog>
  );
}

function RunDialog({ year, onClose }: { year: Year; onClose: () => void }) {
  const { organizationId, selectSession } = useActiveContext();
  const utils = trpc.useUtils();
  const run = trpc.academic.year.setCurrent.useMutation();
  return (
    <ConfirmDialog
      title={c.runTitle(year.name)}
      body={c.runBody}
      confirm={c.runConfirm}
      onClose={onClose}
      onConfirm={async () => {
        await run.mutateAsync({ organizationId, schoolId: year.schoolId, id: year.id });
        // Drop a session picked earlier, so every page moves to the new running one.
        selectSession(null);
        await Promise.all([utils.academic.year.invalidate(), utils.me.invalidate()]);
        toast.success(c.runDone(year.name));
      }}
    />
  );
}

function CloseFeesDialog({ year, onClose }: { year: Year; onClose: () => void }) {
  const { organizationId } = useActiveContext();
  const utils = trpc.useUtils();
  const close = trpc.fees.session.close.useMutation();
  const f = settingsCopy.sessions.fees;
  // The server asking about fees that were never charged.
  const [ask, setAsk] = useState<string | null>(null);
  return (
    <DeskDialog
      title={f.closeTitle(year.name)}
      body={ask ?? f.closeBody}
      confirm={ask ? f.closeAnyway : f.close}
      danger
      pending={close.isPending}
      onClose={onClose}
      onSubmit={async () => {
        try {
          const out = await close.mutateAsync({
            organizationId,
            schoolId: year.schoolId,
            academicYearId: year.id,
            leaveUnbilled: ask ? true : undefined,
          });
          await Promise.all([utils.academic.year.invalidate(), utils.fees.invalidate()]);
          toast.success(f.closed(out.carriedCount, rupees(out.carriedAmount), out.skippedStudentIds.length));
          onClose();
        } catch (e) {
          if (e instanceof Error && isUnbilledQuestion(e.message)) setAsk(errorMessage(e));
          else toast.error(errorMessage(e));
        }
      }}
    />
  );
}

function ReopenDialog({ year, onClose }: { year: Year; onClose: () => void }) {
  const { organizationId } = useActiveContext();
  const utils = trpc.useUtils();
  const reopen = trpc.fees.session.reopen.useMutation();
  const [reason, setReason] = useState("");
  const f = settingsCopy.sessions.fees;
  return (
    <DeskDialog
      title={f.reopenTitle(year.name)}
      body={f.reopenBody}
      confirm={f.reopen}
      danger
      pending={reopen.isPending}
      disabled={reason.trim().length < 3}
      onClose={onClose}
      onSubmit={async () => {
        try {
          await reopen.mutateAsync({ organizationId, schoolId: year.schoolId, academicYearId: year.id, reason: reason.trim() });
          await Promise.all([utils.academic.year.invalidate(), utils.fees.invalidate()]);
          toast.success(f.reopened);
          onClose();
        } catch (e) {
          toast.error(errorMessage(e));
        }
      }}
    >
      <Field label={f.reason}>
        <input autoFocus className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={255} />
      </Field>
    </DeskDialog>
  );
}
