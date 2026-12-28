"use client";

import { ArrowRightIcon, PlusIcon, SettingsIcon } from "lucide-react";
import Link from "@/components/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";

import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { examsCopy as c } from "../copy";
import { useExamBase, useExamList, useNames, type ExamRow } from "../data";
import { ExamFormDialog } from "../exam-form";
import { dateRange, entryOpen, fmtDay, isoToday } from "../lib";
import { Card, CardHead, Empty, Meter, NoAccess, NoSession, PageHead, Seg, Skeleton, Stat, StatusPill, StepTrack, btn, td, th } from "../ui";

type Segment = "open" | "upcoming" | "done" | "all";
const ORDER: Record<string, number> = { marks_entry: 0, under_verification: 1, ongoing: 2, scheduled: 3, draft: 4, published: 5, locked: 6 };

function segmentOf(status: string): Exclude<Segment, "all"> {
  if (status === "draft" || status === "scheduled") return "upcoming";
  if (status === "published" || status === "locked") return "done";
  return "open";
}

/**
 * EXAMS — every exam of the session. What is running leads; a teacher's own
 * open papers come next; then the whole list behind Open / Upcoming /
 * Published. A school has about ten exams a year, so the list is never cut.
 */
export function ExamsPage() {
  const router = useRouter();
  const params = useSearchParams();
  const { has, session, ready, base } = useExamBase();
  const list = useExamList();
  const names = useNames();
  const [seg, setSeg] = useState<Segment | null>(null);
  const creating = params.get("create") === "1";
  const today = isoToday();
  const myPapers = trpc.home.myPapers.useQuery(
    { organizationId: base.organizationId, schoolId: base.schoolId ?? "", date: today },
    { enabled: ready && has("marks:create"), staleTime: 30_000 },
  );

  const rows = useMemo(
    () =>
      [...(list.data ?? [])].sort(
        (a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9) || (a.firstDate ?? "9").localeCompare(b.firstDate ?? "9") || a.name.localeCompare(b.name),
      ),
    [list.data],
  );
  const counts = {
    open: rows.filter((r) => segmentOf(r.status) === "open").length,
    upcoming: rows.filter((r) => segmentOf(r.status) === "upcoming").length,
    done: rows.filter((r) => segmentOf(r.status) === "done").length,
  };
  const segment: Segment = seg ?? (counts.open > 0 ? "open" : counts.upcoming > 0 ? "upcoming" : "all");
  const shown = segment === "all" ? rows : rows.filter((r) => segmentOf(r.status) === segment);
  // The running exam that started last: what the school is busy with now.
  const lead =
    rows
      .filter((r) => entryOpen(r.status) || r.status === "ongoing")
      .sort((a, b) => (b.firstDate ?? "").localeCompare(a.firstDate ?? ""))[0] ?? null;
  const nextUp = rows.filter((r) => r.status === "scheduled" && r.firstDate && r.firstDate.slice(0, 10) >= today).sort((a, b) => a.firstDate!.localeCompare(b.firstDate!))[0];
  const publishedClasses = rows.reduce((s, r) => s + r.publishedClasses, 0);
  const totalClasses = rows.reduce((s, r) => s + r.scheduledClasses, 0);
  const myOpen = (myPapers.data?.open ?? []).filter((p) => p.students > 0);

  const closeCreate = () => router.replace("/exams", { scroll: false });

  if (!has("exam:read")) return <NoAccess />;
  if (!session) return <NoSession />;

  return (
    <div className="pb-16">
      <PageHead
        title={c.list.title}
        sub={c.list.sub(session.name)}
        right={
          <>
            {has("exam:update") ? (
              <Link href="/exams/setup" className={btn.sec}>
                <SettingsIcon />
                {c.list.setup}
              </Link>
            ) : null}
            {has("exam:create") ? (
              <Link href="/exams?create=1" scroll={false} className={btn.pri}>
                <PlusIcon />
                {c.list.newExam}
              </Link>
            ) : null}
          </>
        }
      />

      {list.isLoading ? (
        <div className="grid gap-4">
          <Skeleton className="h-[96px] rounded-[14px]" />
          <Skeleton className="h-[320px] rounded-[14px]" />
        </div>
      ) : list.isError ? (
        <Empty title={c.loadFailed} action={<button className={btn.sec} onClick={() => void list.refetch()}>{c.retry}</button>} />
      ) : rows.length === 0 ? (
        <Empty
          title={c.list.emptyTitle}
          body={c.list.emptyBody}
          action={
            has("exam:create") ? (
              <Link href="/exams?create=1" scroll={false} className={btn.pri}>
                <PlusIcon />
                {c.list.newExam}
              </Link>
            ) : null
          }
        />
      ) : (
        <div className="grid gap-4">
          <Card className="grid grid-cols-2 gap-6 px-6 py-5 md:grid-cols-4">
            <Stat value={rows.length} label={c.list.figures.exams} />
            <Stat value={counts.open} label={c.list.figures.open} tone={counts.open ? "cau" : undefined} />
            <Stat value={`${publishedClasses}/${totalClasses}`} label={c.list.figures.published} tone="pos" />
            <Stat value={nextUp?.firstDate ? fmtDay(nextUp.firstDate) : c.none} label={c.list.figures.upcoming} sub={nextUp?.name} />
          </Card>

          {lead ? <LeadCard exam={lead} names={names} /> : null}

          {myOpen.length > 0 ? (
            <Card>
              <CardHead title={c.list.yourPapers} meta={c.list.yourPapersSub} />
              <div className="grid gap-2 p-4 sm:grid-cols-2 xl:grid-cols-3">
                {myOpen.map((p) => {
                  const done = p.entered >= p.students;
                  return (
                    <Link
                      key={`${p.scheduleId}:${p.sectionId}`}
                      href={`/exams/${p.examId}/marks/${p.scheduleId}?section=${p.sectionId}`}
                      className="group grid gap-2 rounded-[12px] border border-line-strong px-3.5 py-3 hover:border-primary hover:bg-primary-tint/30"
                    >
                      <div className="flex items-center gap-2">
                        <b className="truncate text-[13.5px] font-semibold">{p.examName}</b>
                        <span className={cn("ml-auto text-xs font-semibold", done ? "text-primary-strong" : "text-ink-2 group-hover:text-primary-strong")}>
                          {done ? c.list.allIn : p.entered > 0 ? c.list.continue : c.list.enter} →
                        </span>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {p.className}-{p.sectionName} · {p.subjectName} · {c.list.entered(p.entered, p.students)}
                      </div>
                      <Meter value={p.entered} of={p.students} tone={done ? "pos" : "cau"} />
                    </Link>
                  );
                })}
              </div>
            </Card>
          ) : null}

          <Card>
            <div className="flex flex-wrap items-center gap-3 px-[18px] pt-4 pb-3">
              <Seg<Segment>
                label={c.list.title}
                value={segment}
                onChange={setSeg}
                options={[
                  { value: "open", label: `${c.list.segs.open} ${counts.open || ""}`.trim() },
                  { value: "upcoming", label: `${c.list.segs.upcoming} ${counts.upcoming || ""}`.trim() },
                  { value: "done", label: `${c.list.segs.done} ${counts.done || ""}`.trim() },
                  { value: "all", label: c.list.segs.all },
                ]}
              />
            </div>
            {shown.length === 0 ? (
              <p className="px-[18px] pb-6 text-[13.5px] text-muted-foreground">{c.list.emptySeg}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[13.5px]">
                  <thead>
                    <tr>
                      <th className={cn(th, "pl-[18px]")}>{c.list.cols.exam}</th>
                      <th className={th}>{c.list.cols.dates}</th>
                      <th className={th}>{c.list.cols.classes}</th>
                      <th className={cn(th, "text-right")}>{c.list.cols.papers}</th>
                      <th className={th}>{c.list.cols.stage}</th>
                      <th className={th}>{c.list.cols.published}</th>
                      <th className={th} />
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((r) => (
                      <ExamTableRow key={r.id} exam={r} names={names} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {creating && has("exam:create") ? <ExamFormDialog onClose={closeCreate} /> : null}
    </div>
  );
}

function classLine(ids: readonly string[], names: ReturnType<typeof useNames>): string {
  const sorted = [...ids].sort(names.byClassOrder).map((id) => names.className(id).replace(/^Class\s+/i, ""));
  if (sorted.length === 0) return c.none;
  if (sorted.length <= 4) return sorted.join(", ");
  return `${sorted[0]} – ${sorted[sorted.length - 1]} (${sorted.length})`;
}

function ExamTableRow({ exam, names }: { exam: ExamRow; names: ReturnType<typeof useNames> }) {
  const router = useRouter();
  const href = `/exams/${exam.id}`;
  return (
    <tr className="group cursor-pointer hover:bg-sunk/60" onClick={() => router.push(href)}>
      <td className={cn(td, "pl-[18px]")}>
        <Link href={href} className="block font-semibold group-hover:text-primary-strong" onClick={(e) => e.stopPropagation()}>
          {exam.name}
        </Link>
        <span className="text-xs text-muted-foreground">
          {exam.termName}
          {exam.examType !== "regular" ? ` · ${c.kinds[exam.examType] ?? exam.examType}` : ""}
        </span>
      </td>
      <td className={cn(td, "text-ink-2")}>{dateRange(exam.firstDate, exam.lastDate) ?? <span className="text-faint">{c.list.noDates}</span>}</td>
      <td className={cn(td, "max-w-[220px] truncate text-ink-2")}>{classLine(exam.scheduledClassIds, names)}</td>
      <td className={cn(td, "text-right tabular-nums")}>{exam.paperCount || <span className="text-faint">0</span>}</td>
      <td className={td}>
        <div className="flex items-center gap-3">
          <StatusPill status={exam.status} className="min-w-[96px]" />
          <StepTrack status={exam.status} compact />
        </div>
      </td>
      <td className={cn(td, "tabular-nums")}>
        {exam.scheduledClasses > 0 && (exam.publishedClasses > 0 || exam.status === "under_verification") ? (
          <span className={cn(exam.publishedClasses === exam.scheduledClasses ? "font-semibold text-primary-strong" : "text-ink-2")}>
            {c.list.publishedOf(exam.publishedClasses, exam.scheduledClasses)}
          </span>
        ) : (
          <span className="text-faint">{c.none}</span>
        )}
      </td>
      <td className={cn(td, "w-10 pr-[18px] text-right")}>
        <ArrowRightIcon className="inline size-4 text-faint group-hover:text-foreground" />
      </td>
    </tr>
  );
}

/** The exam that is running now, with its stage and the way in. */
function LeadCard({ exam, names }: { exam: ExamRow; names: ReturnType<typeof useNames> }) {
  const tab = exam.status === "under_verification" ? "results" : exam.status === "ongoing" ? "papers" : "marks";
  return (
    <Card className="relative overflow-hidden px-6 py-5">
      <span className="absolute inset-y-0 left-0 w-1 bg-area-exams" aria-hidden />
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0">
          <div className="text-xs font-semibold tracking-wide text-area-exams uppercase">{c.list.running}</div>
          <h2 className="mt-1 font-heading text-[22px] leading-tight font-semibold">{exam.name}</h2>
          <p className="mt-1 text-[13.5px] text-muted-foreground">
            {[exam.termName, dateRange(exam.firstDate, exam.lastDate), classLine(exam.scheduledClassIds, names), c.nPapers(exam.paperCount)].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Link href={`/exams/${exam.id}?tab=${tab}`} className={btn.ink}>
            {exam.status === "under_verification" ? c.list.results : entryOpen(exam.status) ? c.list.enterMarks : c.list.openExam}
            <ArrowRightIcon />
          </Link>
        </div>
      </div>
      <div className="mt-5 max-w-[720px]">
        <StepTrack status={exam.status} />
      </div>
    </Card>
  );
}
