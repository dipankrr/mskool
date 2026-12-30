"use client";

import Link from "@/components/link";
import { useSearchParams } from "next/navigation";
import { useMemo } from "react";

import { cn } from "@/lib/utils";

import { examsCopy as c } from "../copy";
import { ClassResultsTable } from "../exam/results-tab";
import { useExamBase, useExamList, useNames, useTerms } from "../data";
import { parseTarget, resultsOpen, targetKey, type ResultTarget } from "../lib";
import { Card, Empty, NoAccess, NoSession, PageHead, Skeleton, StatusPill } from "../ui";

type Choice = { key: string; target: ResultTarget; label: string; meta: string | null; classIds: string[]; status?: string };

/**
 * RESULTS — every result of the session in one place: the final, each term,
 * and each exam that has reached results. Pick one on the left; its classes
 * show on the right with pass, fail and what families have, and each opens
 * the class's full result.
 */
export function ResultsPage() {
  const params = useSearchParams();
  const { has, session, yearId } = useExamBase();
  const list = useExamList();
  const terms = useTerms();
  const names = useNames();

  const choices = useMemo(() => {
    const exams = list.data ?? [];
    const union = (rows: typeof exams) => [...new Set(rows.flatMap((e) => e.scheduledClassIds))].sort(names.byClassOrder);
    const out: { group: string; items: Choice[] }[] = [];
    const counted = exams.filter((e) => e.examType !== "mock" && e.examType !== "test");
    out.push({ group: c.results.kinds.final, items: [{ key: "final", target: { kind: "final" }, label: c.results.final, meta: session?.name ?? null, classIds: union(counted) }] });
    out.push({
      group: c.results.kinds.term,
      items: terms.rows.map((t) => {
        const own = counted.filter((e) => e.termId === t.id);
        return { key: `term:${t.id}`, target: { kind: "term", termId: t.id }, label: t.name, meta: c.join(own.map((e) => e.name)) || null, classIds: union(own) };
      }),
    });
    out.push({
      group: c.results.examsHere,
      items: exams
        .filter((e) => resultsOpen(e.status) || e.status === "marks_entry")
        .map((e) => ({ key: `exam:${e.id}`, target: { kind: "exam", examId: e.id }, label: e.name, meta: e.termName, classIds: [...e.scheduledClassIds].sort(names.byClassOrder), status: e.status })),
    });
    return out;
  }, [list.data, terms.rows, names, session?.name]);

  if (!has("exam:read")) return <NoAccess />;
  if (!session) return <NoSession />;

  const all = choices.flatMap((g) => g.items);
  const asked = parseTarget(params.get("r"));
  const firstExam = choices[2]?.items.find((x) => x.status === "under_verification") ?? choices[2]?.items[0];
  const picked = (asked && all.find((x) => x.key === targetKey(asked))) ?? firstExam ?? all[0]!;
  const loading = list.isLoading || terms.isLoading || names.loading;

  return (
    <div className="pb-16">
      <PageHead title={c.results.title} sub={c.results.sub} />
      {loading ? (
        <Skeleton className="h-[420px] rounded-[14px]" />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
          <Card className="h-fit p-2">
            {choices.map((g) => (
              <div key={g.group} className="mb-1">
                <div className="px-2.5 pt-2 pb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{g.group}</div>
                {g.items.length === 0 ? (
                  <p className="px-2.5 pb-2 text-xs text-faint">{g.group === c.results.kinds.term ? c.results.noTerms : c.results.noneOpen}</p>
                ) : (
                  <ul className="grid grid-cols-[minmax(0,1fr)] gap-0.5">
                    {g.items.map((x) => (
                      <li key={x.key}>
                        <Link
                          href={`/results?r=${x.key}`}
                          scroll={false}
                          className={cn("block rounded-[9px] px-2.5 py-2 hover:bg-sunk", x.key === picked.key && "bg-[#ECEEF3] hover:bg-[#ECEEF3]")}
                        >
                          <div className={cn("flex items-center gap-2 text-[13.5px] font-medium", x.key === picked.key && "font-semibold text-foreground")}>
                            <span className="truncate">{x.label}</span>
                          </div>
                          {x.meta ? <div className="truncate text-xs text-muted-foreground">{x.meta}</div> : null}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </Card>
          <div className="grid min-w-0 content-start gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="font-heading text-[22px] font-semibold">{picked.label}</h2>
              {picked.status ? <StatusPill status={picked.status} /> : null}
              {picked.target.kind === "exam" ? (
                <Link href={`/exams/${picked.target.examId}`} className="ml-auto text-[13px] font-semibold text-primary-strong hover:underline">
                  {c.list.openExam} →
                </Link>
              ) : null}
            </div>
            {picked.classIds.length === 0 ? (
              <Empty title={c.results.noClasses} />
            ) : (
              <ClassResultsTable
                key={picked.key}
                target={picked.target}
                academicYearId={yearId}
                classIds={picked.classIds}
                names={names}
                canPublish={picked.target.kind !== "exam" || picked.status === "under_verification" || picked.status === "published"}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
