"use client";

import { RefreshCwIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { examsCopy as c } from "../copy";
import { useExamBase, type Names } from "../data";
import { plain } from "../lib";
import { Card, CardHead, DeskDialog, Field, Skeleton, Tag, btn, inputClass, td, th } from "../ui";
import { LoadFailed, readFailed } from "@/components/load-failed";

type Pair = { student: { id: string; firstName: string; lastName: string; admissionNumber: string }; enrollment: { classId: string; sectionId: string | null; rollNumber: string | null } };

/**
 * ATTENDANCE CHECK — students below the attendance bar for this exam. It's
 * advisory (they still sit and get cards); a principal can allow one with a
 * reason, and a fresh check keeps that decision.
 */
export function EligibilityTab({ examId, classIds, names, status }: { examId: string; classIds: string[]; names: Names; status: string }) {
  const { base, yearId, has, ready } = useExamBase();
  const utils = trpc.useUtils();
  const list = trpc.exam.eligibility.list.useQuery({ ...base, examId }, { enabled: ready, staleTime: 15_000 });
  const roster = trpc.enrollment.list.useQuery({ ...base, academicYearId: yearId }, { enabled: ready && Boolean(yearId) && has("enrollment:read"), staleTime: 60_000 });
  const recompute = trpc.exam.eligibility.recompute.useMutation();
  const override = trpc.exam.eligibility.override.useMutation();
  const [ask, setAsk] = useState<{ studentId: string; allow: boolean } | null>(null);
  const [reason, setReason] = useState("");
  const canEdit = has("exam:update") && status !== "locked";

  const who = useMemo(() => new Map(((roster.data ?? []) as unknown as Pair[]).map((p) => [p.student.id, p])), [roster.data]);
  const rows = (list.data ?? [])
    .filter((r) => !r.isEligible || r.isOverridden)
    .map((r) => ({ ...r, p: who.get(r.studentId) }))
    .filter((r) => !r.p || classIds.includes(r.p.enrollment.classId))
    .sort((a, b) => names.byClassOrder(a.p?.enrollment.classId ?? "", b.p?.enrollment.classId ?? "") || Number(a.attendancePercentage) - Number(b.attendancePercentage));
  const nameOf = (id: string) => {
    const p = who.get(id);
    return p ? `${p.student.firstName} ${p.student.lastName}`.trim() : "";
  };

  const runCheck = async () => {
    try {
      await recompute.mutateAsync({ ...base, id: examId });
      await utils.exam.eligibility.list.invalidate();
      toast.success(c.elig.rechecked);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <Card>
      <CardHead
        title={c.elig.title}
        right={
          canEdit ? (
            <button type="button" className={btn.secSm} onClick={() => void runCheck()} disabled={recompute.isPending}>
              <RefreshCwIcon className={cn(recompute.isPending && "animate-spin")} />
              {c.elig.recompute}
            </button>
          ) : null
        }
      />
      <p className="px-[18px] pt-1 text-[13px] text-muted-foreground">{c.elig.sub}</p>
      {list.isLoading ? (
        <div className="p-[18px]">
          <Skeleton className="h-24" />
        </div>
      ) : readFailed(list) ? (
        <LoadFailed of={[list]} />
      ) : (list.data ?? []).length === 0 ? (
        <p className="px-[18px] py-8 text-[13.5px] text-muted-foreground">{c.elig.notRun}</p>
      ) : rows.length === 0 ? (
        <p className="px-[18px] py-8 text-[13.5px] font-medium text-primary-strong">{c.elig.none}</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-[13.5px]">
            <thead>
              <tr>
                <th className={cn(th, "pl-[18px]")}>{c.elig.cols.student}</th>
                <th className={th}>{c.results.colClass}</th>
                <th className={cn(th, "text-right")}>{c.elig.cols.pct}</th>
                <th className={cn(th, "text-right")}>{c.elig.cols.bar}</th>
                <th className={th}>{c.elig.cols.state}</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const allowed = r.isOverridden ? r.overrideEligible === true : r.isEligible;
                return (
                  <tr key={r.id}>
                    <td className={cn(td, "pl-[18px]")}>
                      <b className="font-semibold">{nameOf(r.studentId) || c.none}</b>
                      <span className="block text-xs text-muted-foreground">{r.p?.student.admissionNumber}</span>
                    </td>
                    <td className={cn(td, "text-ink-2")}>
                      {r.p ? `${names.className(r.p.enrollment.classId)}${r.p.enrollment.sectionId ? `-${names.sectionName(r.p.enrollment.sectionId)}` : ""}` : c.none}
                    </td>
                    <td className={cn(td, "text-right font-semibold tabular-nums text-danger")}>{plain(r.attendancePercentage)}%</td>
                    <td className={cn(td, "text-right tabular-nums text-muted-foreground")}>{plain(r.minRequiredPct)}%</td>
                    <td className={cn(td, "max-w-[280px]")}>
                      {allowed ? <Tag tone="pos">{c.elig.allowed}</Tag> : <Tag tone="cri">{c.elig.below}</Tag>}
                      {r.isOverridden && r.overrideReason ? <span className="mt-0.5 block truncate text-xs text-muted-foreground">{r.overrideReason}</span> : null}
                    </td>
                    <td className={cn(td, "pr-[18px] text-right")}>
                      {canEdit ? (
                        <button type="button" className={btn.secSm} onClick={() => setAsk({ studentId: r.studentId, allow: !allowed })}>
                          {allowed ? c.elig.undo : c.elig.allow}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {ask ? (
        <DeskDialog
          title={ask.allow ? c.elig.allowTitle(nameOf(ask.studentId)) : c.elig.undoTitle(nameOf(ask.studentId))}
          confirm={ask.allow ? c.elig.allow : c.elig.undo}
          pending={override.isPending}
          disabled={reason.trim().length < 3}
          onClose={() => setAsk(null)}
          onSubmit={() =>
            void override
              .mutateAsync({ ...base, examId, studentId: ask.studentId, overrideEligible: ask.allow, reason: reason.trim() })
              .then(async () => {
                await utils.exam.eligibility.list.invalidate();
                toast.success(c.elig.saved);
                setAsk(null);
                setReason("");
              })
              .catch((e) => toast.error(errorMessage(e)))
          }
        >
          <Field label={c.elig.reason}>
            <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={c.elig.reasonPh} autoFocus />
          </Field>
        </DeskDialog>
      ) : null}
    </Card>
  );
}
