"use client";

import { AlertTriangleIcon, CalendarRangeIcon, PencilIcon, PlusIcon } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { academicsCopy as c } from "../copy";
import { useAcademicsBase, useRefreshAcademics, useTerms, type TermRow } from "../data";
import { Card, DeskDialog, Field, NoAccess, NoSession, PageHead, Skeleton, Tag, btn, daysBetween, fmtDate, fmtDay, inputClass, td, th } from "../ui";

const t = c.terms;
const TINTS = ["bg-area-classes", "bg-area-fees", "bg-area-exams", "bg-area-students", "bg-primary"];
const SOFT = ["bg-area-classes-tint text-area-classes", "bg-area-fees-tint text-area-fees", "bg-area-exams-tint text-area-exams", "bg-area-students-tint text-area-students", "bg-primary-tint text-primary-strong"];

type Status = "done" | "running" | "upcoming";
const statusOf = (row: TermRow, today: string): Status => (row.endDate < today ? "done" : row.startDate > today ? "upcoming" : "running");

/**
 * TERMS — how the running session is split. The session drawn as a line
 * with its terms on it and today marked, then the terms as a table with what
 * is wrong about each (a gap, an overlap, outside the session) said in place.
 */
export function TermsPage() {
  const router = useRouter();
  const search = useSearchParams();
  const { has, session, yearId } = useAcademicsBase();
  const terms = useTerms();
  const [dialog, setDialog] = useState<{ row: TermRow | null } | null>(null);
  const today = todayIso();

  useEffect(() => {
    if (search.get("create") && has("academic_year:create")) {
      setDialog({ row: null });
      router.replace("/terms");
    }
  }, [search, has, router]);

  if (!has("academic_year:read")) return <NoAccess />;
  if (!yearId || !session) return (<div className="pb-16"><PageHead title={t.title} /><NoSession /></div>);

  const rows = terms.rows;
  const running = rows.find((r) => statusOf(r, today) === "running") ?? null;
  const shares = rows.map((r) => (r.weightage ? Number(r.weightage) : null));
  const shareSum = shares.reduce<number>((a, v) => a + (v ?? 0), 0);
  const anyShare = shares.some((v) => v !== null);

  return (
    <div className="pb-16">
      <PageHead
        title={t.title}
        sub={t.subtitle(session.name)}
        chip={running ? <Tag tone="pos" className="px-3 text-[13px] leading-7">{running.name} · {t.weekOf(Math.min(Math.floor(daysBetween(running.startDate, today) / 7) + 1, termWeeks(running)), termWeeks(running))}</Tag> : null}
        right={
          has("academic_year:create") ? (
            <button type="button" className={btn.pri} onClick={() => setDialog({ row: null })}>
              <PlusIcon />
              {t.add}
            </button>
          ) : null
        }
      />

      {terms.isLoading ? (
        <Card className="h-[320px] p-5"><Skeleton className="h-full w-full" /></Card>
      ) : rows.length === 0 ? (
        <Card className="px-8 py-14 text-center">
          <div className="mx-auto mb-4 grid size-12 place-items-center rounded-2xl bg-area-classes-tint text-area-classes"><CalendarRangeIcon className="size-6" /></div>
          <h2 className="font-heading text-xl font-semibold">{t.empty}</h2>
          <p className="mx-auto mt-1.5 max-w-md text-muted-foreground">{t.emptyBody}</p>
          <p className="mt-1 text-[13px] text-faint">{t.session(fmtDate(session.startDate), fmtDate(session.endDate))}</p>
          {has("academic_year:create") ? (
            <button type="button" className={cn(btn.pri, "mt-5")} onClick={() => setDialog({ row: null })}><PlusIcon />{t.add}</button>
          ) : null}
        </Card>
      ) : (
        <>
          <Timeline rows={rows} from={session.startDate} to={session.endDate} today={today} />
          <Card className="overflow-hidden">
            <table className="w-full border-separate border-spacing-0 text-[13.5px]">
              <thead>
                <tr>
                  <th className={cn(th, "w-12 pl-[18px]")}>#</th>
                  <th className={th}>{t.term}</th>
                  <th className={th}>{t.starts}</th>
                  <th className={th}>{t.ends}</th>
                  <th className={th}>{t.length}</th>
                  {anyShare ? <th className={th}>{t.weight}</th> : null}
                  <th className={th}>{t.status}</th>
                  <th className={cn(th, "w-[90px]")} />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const st = statusOf(r, today);
                  const prev = rows[i - 1];
                  const gap = prev ? daysBetween(prev.endDate, r.startDate) - 1 : 0;
                  const warn =
                    r.startDate < session.startDate || r.endDate > session.endDate
                      ? t.outside
                      : prev && r.startDate <= prev.endDate
                        ? t.overlap
                        : gap > 0
                          ? t.gap(gap)
                          : null;
                  return (
                    <tr
                      key={r.id}
                      className={cn("group hover:bg-sunk/60", st === "running" && "bg-[#F6FBF8]", has("academic_year:update") && "cursor-pointer")}
                      onClick={has("academic_year:update") ? () => setDialog({ row: r }) : undefined}
                    >
                      <td className={cn(td, "pl-[18px] text-faint tabular-nums")}>{r.sequenceNumber}</td>
                      <td className={td}>
                        <span className="flex items-center gap-2.5">
                          <i className={cn("block size-2.5 rounded-[3px]", TINTS[i % TINTS.length])} />
                          <b className="font-semibold">{r.name}</b>
                          {warn ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-caution">
                              <AlertTriangleIcon className="size-3" />
                              {warn}
                            </span>
                          ) : null}
                        </span>
                      </td>
                      <td className={cn(td, "tabular-nums")}>{fmtDate(r.startDate)}</td>
                      <td className={cn(td, "tabular-nums")}>{fmtDate(r.endDate)}</td>
                      <td className={cn(td, "text-ink-2")}>{t.weeks(termWeeks(r))}</td>
                      {anyShare ? <td className={cn(td, "tabular-nums")}>{r.weightage ? `${Number(r.weightage)}%` : <span className="text-faint">{c.none}</span>}</td> : null}
                      <td className={td}>
                        {st === "running" ? <Tag tone="pos" dot>{t.running}</Tag> : st === "done" ? <Tag tone="neu">{t.done}</Tag> : <Tag tone="info">{t.upcoming}</Tag>}
                      </td>
                      <td className={cn(td, "pr-3 text-right")}>
                        {has("academic_year:update") ? (
                          <button type="button" className={cn(btn.ghostSm, "opacity-0 group-hover:opacity-100 focus:opacity-100")} onClick={(e) => { e.stopPropagation(); setDialog({ row: r }); }}>
                            <PencilIcon />
                            {c.edit}
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t px-[18px] py-3 text-[12.5px] text-muted-foreground">
              <span>{t.session(fmtDate(session.startDate), fmtDate(session.endDate))}</span>
              {anyShare && Math.round(shareSum) !== 100 ? (
                <span className="flex items-center gap-1.5 font-medium text-caution"><AlertTriangleIcon className="size-3.5" />{t.weightSum(Math.round(shareSum * 100) / 100)}</span>
              ) : null}
            </div>
          </Card>
        </>
      )}

      {dialog ? <TermDialog row={dialog.row} rows={rows} onClose={() => setDialog(null)} /> : null}
    </div>
  );
}

/** The session as a line: months marked, each term a block, today a green rule. */
function Timeline({ rows, from, to, today }: { rows: readonly TermRow[]; from: string; to: string; today: string }) {
  const span = Math.max(1, daysBetween(from, to) + 1);
  const at = (iso: string) => Math.min(100, Math.max(0, (daysBetween(from, iso) / span) * 100));
  const months: { iso: string; label: string }[] = [];
  const d = new Date(`${from.slice(0, 7)}-01T00:00:00Z`);
  while (d.toISOString().slice(0, 10) <= to) {
    const iso = d.toISOString().slice(0, 10);
    months.push({ iso, label: d.toLocaleString("en-IN", { month: "short", timeZone: "UTC" }) });
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  const inSession = today >= from && today <= to;
  // Terms that overlap (they should not, but data can) go on their own lane instead of hiding each other.
  const lanes: string[] = [];
  const laneOf = new Map<string, number>();
  for (const r of [...rows].sort((a, b) => a.startDate.localeCompare(b.startDate))) {
    let lane = lanes.findIndex((end) => end < r.startDate);
    if (lane === -1) lane = lanes.length;
    lanes[lane] = r.endDate;
    laneOf.set(r.id, lane);
  }
  const LANE = 58;
  const GAP = 6;
  return (
    <Card className="mb-4 px-[22px] pt-5 pb-4">
      <div className="relative" style={{ height: lanes.length * LANE + (lanes.length - 1) * GAP }}>
        {rows.map((r, i) => {
          const left = at(r.startDate);
          const width = Math.max(1.5, at(r.endDate) - left + 100 / span);
          return (
            <div
              key={r.id}
              title={`${r.name}: ${fmtDay(r.startDate)} – ${fmtDay(r.endDate)}`}
              className={cn("absolute flex flex-col justify-center overflow-hidden rounded-[10px] px-3", SOFT[i % SOFT.length])}
              style={{ left: `${left}%`, width: `calc(${width}% - 3px)`, top: (laneOf.get(r.id) ?? 0) * (LANE + GAP), height: LANE }}
            >
              <b className="truncate text-[13px] font-semibold">{r.name}</b>
              <span className="truncate text-[11.5px] opacity-80">{fmtDay(r.startDate)} – {fmtDay(r.endDate)}</span>
            </div>
          );
        })}
        {inSession ? (
          <div className="pointer-events-none absolute -top-2 -bottom-2 w-0.5 rounded-full bg-foreground" style={{ left: `${at(today)}%` }}>
            <span className="absolute -top-4 left-1/2 -translate-x-1/2 rounded-full bg-foreground px-1.5 text-[10.5px] leading-4 font-semibold whitespace-nowrap text-white">{t.today}</span>
          </div>
        ) : null}
      </div>
      <div className="relative mt-3 h-4 border-t border-line-strong">
        {months.map((m) => (
          <span key={m.iso} className="absolute top-0 h-1.5 border-l border-line-strong" style={{ left: `${at(m.iso < from ? from : m.iso)}%` }}>
            <span className="absolute top-1.5 left-1 text-[11px] text-faint">{m.label}</span>
          </span>
        ))}
      </div>
    </Card>
  );
}

/** A term's length in whole weeks; the header's "Week n of N" and the table agree on it. */
function termWeeks(r: { startDate: string; endDate: string }): number {
  return Math.max(1, Math.round((daysBetween(r.startDate, r.endDate) + 1) / 7));
}

function TermDialog({ row, rows, onClose }: { row: TermRow | null; rows: readonly TermRow[]; onClose: () => void }) {
  const { scopeArgs, writeScopeArgs, activeSession } = useActiveContext();
  const refresh = useRefreshAcademics();
  const create = trpc.academic.term.create.useMutation();
  const update = trpc.academic.term.update.useMutation();
  // A new term starts the day after the latest one ends. When the terms already
  // reach the session's end there is no free stretch, so the dates are left to pick.
  const nextStart = (() => {
    if (!rows.length) return activeSession?.startDate ?? "";
    const latest = rows.reduce((a, r) => (r.endDate > a ? r.endDate : a), rows[0]!.endDate);
    const d = new Date(`${latest}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    const day = d.toISOString().slice(0, 10);
    return activeSession?.endDate && day > activeSession.endDate ? "" : day;
  })();
  // The lowest number not yet taken, so odd numbering never suggests one past the limit.
  const nextSeq = (() => {
    const taken = new Set(rows.map((r) => r.sequenceNumber));
    let n = 1;
    while (taken.has(n)) n += 1;
    return n;
  })();
  const [name, setName] = useState(row?.name ?? `Term ${nextSeq}`);
  const [seq, setSeq] = useState(String(row?.sequenceNumber ?? nextSeq));
  const [start, setStart] = useState(row?.startDate ?? nextStart);
  const [end, setEnd] = useState(row?.endDate ?? activeSession?.endDate ?? "");
  const [share, setShare] = useState(row?.weightage ? String(Number(row.weightage)) : "");
  const seqN = Number(seq);
  const seqTaken = rows.some((r) => r.id !== row?.id && r.sequenceNumber === seqN);
  const shareN = share.trim() ? Number(share) : null;
  const shareOk = shareN === null || (shareN > 0 && shareN <= 100);
  // The server refuses terms that share days; say which one before saving.
  const clash = start && end && end >= start ? rows.find((r) => r.id !== row?.id && start <= r.endDate && end >= r.startDate) : undefined;
  const datesOk = Boolean(start && end) && end >= start && !clash;

  const submit = async () => {
    const data = {
      name: name.trim(),
      sequenceNumber: seqN,
      startDate: start,
      endDate: end,
      ...(shareN !== null ? { weightage: String(shareN) } : {}),
    };
    try {
      if (row) {
        await update.mutateAsync({ ...scopeArgs(), id: row.id, data });
        toast.success(t.saved);
      } else {
        const scope = writeScopeArgs();
        if (!scope || !activeSession) return;
        const made = await create.mutateAsync({ ...scope, data: { ...data, academicYearId: activeSession.id } });
        toast.success(t.created(made.name));
      }
      await refresh();
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <DeskDialog
      title={row ? c.termForm.editTitle(row.name) : c.termForm.addTitle}
      body={activeSession ? t.session(fmtDate(activeSession.startDate), fmtDate(activeSession.endDate)) : undefined}
      confirm={row ? c.save : c.termForm.add}
      pending={create.isPending || update.isPending}
      disabled={!name.trim() || !Number.isInteger(seqN) || seqN < 1 || seqTaken || !datesOk || !shareOk}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_100px] gap-3">
        <Field label={c.termForm.name}>
          <input autoFocus className={inputClass} value={name} maxLength={100} placeholder={c.termForm.namePlaceholder} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={c.termForm.sequence} error={seqTaken ? c.sectionForm.taken(seq) : null}>
          <input className={inputClass} type="number" min={1} max={50} value={seq} onChange={(e) => setSeq(e.target.value)} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={c.termForm.starts}>
          <input className={inputClass} type="date" value={start} min={activeSession?.startDate} max={activeSession?.endDate} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <Field label={c.termForm.ends} error={start && end && end < start ? c.termForm.endBeforeStart : clash ? c.termForm.overlaps(clash.name, fmtDate(clash.startDate), fmtDate(clash.endDate)) : null}>
          <input className={inputClass} type="date" value={end} min={start || activeSession?.startDate} max={activeSession?.endDate} onChange={(e) => setEnd(e.target.value)} />
        </Field>
      </div>
      <Field label={c.termForm.weight} hint={c.termForm.weightHint} error={shareOk ? null : c.termForm.weightRange}>
        <input className={cn(inputClass, "w-28")} type="number" min={1} max={100} step="0.01" placeholder={c.optional} value={share} onChange={(e) => setShare(e.target.value)} />
      </Field>
    </DeskDialog>
  );
}
