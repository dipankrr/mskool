"use client";

import { ArrowRightIcon, PrinterIcon } from "lucide-react";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { inLanes } from "@repo/contracts/in-lanes";

import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { examsCopy as c } from "../copy";
import { useExamBase, type ClassResult, type ExamDetail, type Names } from "../data";
import { ago, targetKey, type ResultTarget } from "../lib";
import { Card, DeskDialog, Meter, Note, Skeleton, Tag, btn, td, th } from "../ui";

export type ClassSummary = {
  students: number;
  pass: number;
  comp: number;
  fail: number;
  missing: number;
  avg: number | null;
  published: boolean;
  differ: number;
  lastPublishedAt: Date | string | null;
};

const GOOD = ["promoted", "passed", "promoted_needs_support"];

export function summarise(data: ClassResult): ClassSummary {
  const s = data.students;
  const notPassing = (x: ClassResult["students"][number]) => x.passed === false || (x.outcome !== null && !GOOD.includes(x.outcome));
  const pcts = s.map((x) => (x.percent != null ? Number(x.percent) : null)).filter((v): v is number => v !== null);
  return {
    students: s.length,
    pass: s.filter((x) => !x.incomplete && (x.passed === true || (x.outcome !== null && GOOD.includes(x.outcome)))).length,
    comp: s.filter((x) => x.outcome === "compartment").length,
    fail: s.filter((x) => !x.incomplete && notPassing(x) && x.outcome !== "compartment").length,
    missing: s.filter((x) => x.incomplete).length,
    avg: pcts.length ? pcts.reduce((a, b) => a + b, 0) / pcts.length : null,
    published: data.publication.published,
    differ: data.publication.cardsDiffer,
    lastPublishedAt: data.publication.lastPublishedAt,
  };
}

/** RESULTS on an exam's page: every class's result for this exam. */
export function ResultsTab({ exam, classIds, names, open, entry }: { exam: ExamDetail["exam"]; classIds: string[]; names: Names; open: boolean; entry: boolean }) {
  if (!open && !entry) return <Note tone="info">{c.results.onlyExam}</Note>;
  return (
    <div className="grid gap-4">
      {entry && !open ? (
        <Note tone="info" title={c.results.previewTitle}>
          {c.results.previewBody}
        </Note>
      ) : null}
      <ClassResultsTable target={{ kind: "exam", examId: exam.id }} academicYearId={exam.academicYearId} classIds={classIds} names={names} canPublish={open} />
    </div>
  );
}

/**
 * One row per class for one result (an exam, a term or the final), worked out
 * live: how many pass and fail, whether marks are missing, the average and
 * what families have. Classes ready to go can be published together; each row
 * opens the class's full result.
 */
export function ClassResultsTable({
  target,
  academicYearId,
  classIds,
  names,
  canPublish,
}: {
  target: ResultTarget;
  academicYearId: string;
  classIds: string[];
  names: Names;
  canPublish: boolean;
}) {
  const router = useRouter();
  const { base, has } = useExamBase();
  const utils = trpc.useUtils();
  const queries = trpc.useQueries((t) =>
    classIds.map((classId) => t.exam.resultsV2.class({ ...base, academicYearId, classId, target }, { enabled: Boolean(academicYearId), staleTime: 10_000 })),
  );
  const publish = trpc.exam.resultsV2.publish.useMutation();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  if (classIds.length === 0) return <Note tone="info">{c.results.noClasses}</Note>;

  const ready = classIds.filter((_, i) => {
    const d = queries[i]?.data;
    return d && !d.publication.published && d.students.length > 0 && d.students.every((s) => !s.incomplete) && (target.kind === "exam" || !d.result.isDefault || d.result.confirmed);
  });

  const publishReady = async () => {
    setBusy(true);
    const done: string[] = [];
    const failed: string[] = [];
    let cards = 0;
    await inLanes(ready, 3, async (classId) => {
      const d = queries[classIds.indexOf(classId)]?.data;
      if (!d) return;
      try {
        const out = await publish.mutateAsync({ ...base, academicYearId, classId, target, digest: d.digest });
        cards += out.issued;
        done.push(names.className(classId));
      } catch (e) {
        failed.push(`${names.className(classId)}: ${errorMessage(e)}`);
      }
    });
    await Promise.all([utils.exam.resultsV2.class.invalidate(), utils.exam.exam.list.invalidate(), utils.exam.exam.byId.invalidate()]);
    setBusy(false);
    setAsking(false);
    if (done.length) toast.success(c.results.publishedMany(c.join(done), cards));
    if (failed.length) toast.error(failed.join("\n"), { duration: 12_000 });
  };

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2 px-[18px] pt-4 pb-3">
        <h3 className="text-sm font-semibold">{c.nClasses(classIds.length)}</h3>
        <div className="ml-auto flex items-center gap-1.5">
          {has("report_card:read") ? (
            <Link href="/print/report-cards" className={btn.secSm}>
              <PrinterIcon />
              {c.result.print}
            </Link>
          ) : null}
          {canPublish && has("exam:publish") && ready.length > 0 ? (
            <button type="button" className={cn(btn.pri, "h-[30px] rounded-lg px-3 text-[12.5px]")} onClick={() => setAsking(true)}>
              {c.results.publishReady(ready.length)}
            </button>
          ) : null}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[13.5px]">
          <thead>
            <tr>
              <th className={cn(th, "pl-[18px]")}>{c.results.colClass}</th>
              <th className={cn(th, "text-right")}>{c.results.colStudents}</th>
              <th className={cn(th, "min-w-[200px]")}>{c.results.colPass}</th>
              <th className={cn(th, "text-right")}>{c.results.colFail}</th>
              <th className={cn(th, "text-right")}>{c.results.colAvg}</th>
              <th className={th}>{c.results.colState}</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody>
            {classIds.map((classId, i) => {
              const q = queries[i]!;
              const href = `/results/${classId}?r=${targetKey(target)}`;
              if (q.isLoading) {
                return (
                  <tr key={classId}>
                    <td className={cn(td, "pl-[18px] font-semibold")}>{names.className(classId)}</td>
                    <td className={td} colSpan={6}>
                      <Skeleton className="h-4 w-48" />
                    </td>
                  </tr>
                );
              }
              if (!q.data) {
                return (
                  <tr key={classId}>
                    <td className={cn(td, "pl-[18px] font-semibold")}>{names.className(classId)}</td>
                    <td className={cn(td, "text-danger")} colSpan={6}>
                      {q.error ? errorMessage(q.error) : c.results.failedRow}
                    </td>
                  </tr>
                );
              }
              const s = summarise(q.data);
              return (
                <tr key={classId} className="group cursor-pointer hover:bg-sunk/60" onClick={() => router.push(href)}>
                  <td className={cn(td, "pl-[18px]")}>
                    <Link href={href} className="font-semibold group-hover:text-primary-strong" onClick={(e) => e.stopPropagation()}>
                      {names.className(classId)}
                    </Link>
                  </td>
                  <td className={cn(td, "text-right tabular-nums")}>{s.students}</td>
                  <td className={td}>
                    <div className="flex items-center gap-2.5">
                      <span className="w-10 font-semibold tabular-nums text-primary-strong">{s.pass}</span>
                      <Meter value={s.pass} of={s.students} className="w-24" />
                      {s.missing > 0 ? <Tag tone="cau">{c.results.missing(s.missing)}</Tag> : null}
                      {s.comp > 0 ? <Tag tone="info">{c.results.comp(s.comp)}</Tag> : null}
                    </div>
                  </td>
                  <td className={cn(td, "text-right tabular-nums", s.fail > 0 && "font-semibold text-danger")}>{s.fail}</td>
                  <td className={cn(td, "text-right tabular-nums")}>{s.avg != null ? `${s.avg.toFixed(1)}%` : c.none}</td>
                  <td className={td}>
                    {s.published ? (
                      s.differ > 0 ? (
                        <Tag tone="cau" dot>
                          {c.results.differ(s.differ)}
                        </Tag>
                      ) : (
                        <Tag tone="pos" dot>
                          {c.results.published(ago(s.lastPublishedAt))}
                        </Tag>
                      )
                    ) : (
                      <Tag tone="neu">{c.results.notPublished}</Tag>
                    )}
                  </td>
                  <td className={cn(td, "w-10 pr-[18px] text-right")}>
                    <ArrowRightIcon className="inline size-4 text-faint group-hover:text-foreground" />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {asking ? (
        <DeskDialog
          title={c.results.publishManyTitle(ready.map((id) => names.className(id)))}
          body={c.results.publishManyBody}
          confirm={c.result.publish}
          pending={busy}
          onClose={() => setAsking(false)}
          onSubmit={() => void publishReady()}
        />
      ) : null}
    </Card>
  );
}
