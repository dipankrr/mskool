"use client";

import { ArrowRightIcon, LockIcon, SettingsIcon, UnlockIcon } from "lucide-react";
import { useParams, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";

import { examsCopy as c } from "../copy";
import { classesOf, useExam, useExamBase, useExamList, useNames, useProgress } from "../data";
import { ExamFormDialog } from "../exam-form";
import { dateRange, entryOpen, isoToday, movesFrom, papersEditable, resultsOpen, stepOf, type ExamStatus } from "../lib";
import { Crumbs, DeskDialog, Empty, Field, LinkTabs, NoAccess, RowMenu, Skeleton, StatusPill, StepTrack, btn, inputClass, type MenuItem } from "../ui";
import { EligibilityTab } from "./eligibility-tab";
import { MarksTab } from "./marks-tab";
import { PapersTab } from "./papers-tab";
import { ResultsTab } from "./results-tab";

type Tab = "papers" | "marks" | "results" | "eligibility";
type Ask = null | { kind: "move"; target: ExamStatus; key: string } | { kind: "lock" } | { kind: "unlock" } | { kind: "settings" };

/**
 * ONE EXAM. The stage leads (five steps, the one next move as the main
 * button, the rest in ⋯), then four tabs: Papers (the date sheet and how each
 * paper is marked), Marks (every paper's progress), Results (each class's
 * result and publishing) and the attendance check. The tab opens where the
 * exam is: papers before exam days, marks during entry, results after.
 */
export function ExamPage() {
  const { examId = "" } = useParams<{ examId: string }>();
  const params = useSearchParams();
  const { has, base } = useExamBase();
  const detail = useExam(examId);
  const names = useNames();
  const exam = detail.exam;
  const status = exam?.status ?? "draft";
  const progress = useProgress(examId, Boolean(exam) && !papersEditable(status));
  const utils = trpc.useUtils();
  const transition = trpc.exam.exam.transition.useMutation();
  const lock = trpc.exam.resultsV2.lock.useMutation();
  const unlock = trpc.exam.resultsV2.unlock.useMutation();
  const [ask, setAsk] = useState<Ask>(null);
  const [reason, setReason] = useState("");
  const [papersDirty, setPapersDirty] = useState(false);

  const papers = detail.papers;
  const classIds = useMemo(() => classesOf(papers, names), [papers, names]);
  const today = isoToday();
  const written = papers.filter((p) => p.examDate.slice(0, 10) <= today).length;
  const rows = progress.data?.rows ?? [];
  const ready = rows.filter((r) => r.students > 0 && (exam?.checkMarks ? r.verified >= r.students : r.entered >= r.students)).length;
  const list = useExamList();
  const examRow = list.data?.find((e) => e.id === examId);
  const publishedClasses = examRow?.publishedClasses ?? 0;

  const defaultTab: Tab = papersEditable(status) || status === "ongoing" ? "papers" : status === "marks_entry" ? "marks" : "results";
  const asked = params.get("tab") as Tab | null;
  const tab: Tab = asked && ["papers", "marks", "results", "eligibility"].includes(asked) ? asked : defaultTab;

  if (!has("exam:read")) return <NoAccess />;
  if (detail.isLoading) {
    return (
      <div className="grid gap-4 pt-4">
        <Skeleton className="h-10 w-80" />
        <Skeleton className="h-[120px] rounded-[14px]" />
        <Skeleton className="h-[360px] rounded-[14px]" />
      </div>
    );
  }
  if (detail.isError) return <Empty className="mt-6" title={c.loadFailed} action={<button className={btn.sec} onClick={() => void detail.refetch()}>{c.retry}</button>} />;
  if (!exam) return <Empty className="mt-6" title={c.exam.notFound} />;

  const moves = movesFrom(status);
  const canMove = has("exam:update");
  const canPublish = has("exam:publish");
  // An empty draft has nothing to finish; Papers says what to do first.
  const forward = moves.forward && canMove && !(status === "draft" && papers.length === 0) ? moves.forward : null;
  const firstDate = papers.map((p) => p.examDate.slice(0, 10)).sort()[0] ?? null;
  const lastDate = papers.map((p) => p.examDate.slice(0, 10)).sort().at(-1) ?? null;

  const stageLine =
    status === "ongoing"
      ? c.exam.stage.ongoing(written, papers.length)
      : status === "marks_entry"
        ? c.exam.stage.marks_entry(ready, rows.filter((r) => r.students > 0).length)
        : status === "under_verification"
          ? c.exam.stage.under_verification(publishedClasses, classIds.length)
          : c.exam.stage[status as "draft" | "scheduled" | "published" | "locked"];

  const pct = {
    papers: status === "scheduled" ? 100 : papers.length > 0 ? 60 : 15,
    days: papers.length ? (written / papers.length) * 100 : 0,
    marks: rows.length ? (ready / rows.filter((r) => r.students > 0).length) * 100 : 0,
    results: classIds.length ? (publishedClasses / classIds.length) * 100 : 0,
  };

  const menu: (MenuItem | null)[] = [
    canMove ? { label: c.exam.settings, onClick: () => setAsk({ kind: "settings" }), icon: <SettingsIcon className="size-4" /> } : null,
    ...(canMove
      ? moves.back.map((m) => {
          const key = m.target === "draft" ? "backToDraft" : "backToMarks";
          return { label: c.exam.moves[key]!, onClick: () => setAsk({ kind: "move", target: m.target, key }) };
        })
      : []),
    canPublish && status === "published" ? { label: c.exam.moves.lock!, onClick: () => setAsk({ kind: "lock" }), icon: <LockIcon className="size-4" /> } : null,
    canPublish && status === "locked" ? { label: c.exam.moves.unlock!, onClick: () => setAsk({ kind: "unlock" }), icon: <UnlockIcon className="size-4" /> } : null,
  ];

  const refresh = () =>
    Promise.all([utils.exam.exam.byId.invalidate(), utils.exam.exam.list.invalidate(), utils.exam.exam.progress.invalidate(), utils.exam.resultsV2.class.invalidate()]);

  const doMove = async (target: ExamStatus, key: string) => {
    try {
      await transition.mutateAsync({ ...base, id: exam.id, target });
      await refresh();
      toast.success(key === "backToMarks" ? c.exam.moved.marks_entryBack : (c.exam.moved[target] ?? c.saved));
      setAsk(null);
    } catch (e) {
      toast.error(errorMessage(e), { duration: 10_000 });
    }
  };

  const tabs = [
    { value: "papers", label: c.exam.tabs.papers, href: `/exams/${exam.id}?tab=papers` },
    { value: "marks", label: c.exam.tabs.marks, href: `/exams/${exam.id}?tab=marks` },
    { value: "results", label: c.exam.tabs.results, href: `/exams/${exam.id}?tab=results` },
    ...(exam.examType !== "mock" ? [{ value: "eligibility", label: c.exam.tabs.eligibility, href: `/exams/${exam.id}?tab=eligibility` }] : []),
  ];

  return (
    <div className="pb-24">
      <Crumbs items={[{ label: c.exam.crumbs, href: "/exams" }, { label: exam.name }]} />
      <div className="mt-2 mb-4 flex flex-wrap items-end gap-4">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-3 font-heading text-[30px] leading-[1.1] font-semibold tracking-[-0.01em]">
            {exam.name}
            <StatusPill status={status} />
            {exam.examType !== "regular" ? <span className="rounded-md bg-neutral-tint px-2 text-xs leading-[22px] font-semibold text-neutral">{c.kinds[exam.examType]}</span> : null}
          </h1>
          <p className="mt-1.5 text-[14px] text-muted-foreground">
            {[c.exam.meta(detail.termName, classIds.length, papers.length), dateRange(firstDate, lastDate)].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <RowMenu items={menu} label={c.exam.more} className="size-9 border border-line-strong bg-card" />
          {forward ? (
            <button
              type="button"
              className={btn.ink}
              disabled={papersDirty}
              title={papersDirty ? c.exam.saveFirst : undefined}
              onClick={() => setAsk({ kind: "move", target: forward.target, key: forward.target })}
            >
              {c.exam.moves[forward.target]}
              <ArrowRightIcon />
            </button>
          ) : null}
        </div>
      </div>

      <section className="mb-5 rounded-[14px] bg-card px-5 py-4 shadow-card">
        <StepTrack status={status} pct={{ [stepOf(status)]: pct[stepOf(status) as keyof typeof pct] }} />
        <p className="mt-3 text-[13px] text-muted-foreground">{stageLine}</p>
      </section>

      <LinkTabs tabs={tabs} value={tab} className="mb-5" />

      {tab === "papers" ? <PapersTab detail={detail} names={names} onDirty={setPapersDirty} /> : null}
      {tab === "marks" ? <MarksTab detail={detail} names={names} progress={progress} /> : null}
      {tab === "results" ? <ResultsTab exam={exam} classIds={classIds} names={names} open={resultsOpen(status)} entry={entryOpen(status)} /> : null}
      {tab === "eligibility" ? <EligibilityTab examId={exam.id} classIds={classIds} names={names} status={status} /> : null}

      {ask?.kind === "settings" ? <ExamFormDialog exam={exam} onClose={() => setAsk(null)} /> : null}
      {ask?.kind === "move" ? (
        <DeskDialog
          title={c.exam.moveTitle[ask.key] ?? c.exam.moves[ask.key] ?? ""}
          body={c.exam.moveBody[ask.key]}
          confirm={c.exam.moves[ask.key] ?? c.done}
          pending={transition.isPending}
          onClose={() => setAsk(null)}
          onSubmit={() => void doMove(ask.target, ask.key)}
        />
      ) : null}
      {ask?.kind === "lock" ? (
        <DeskDialog
          title={c.exam.lockTitle}
          body={c.exam.lockBody}
          confirm={c.exam.moves.lock!}
          pending={lock.isPending}
          onClose={() => setAsk(null)}
          onSubmit={() =>
            void lock
              .mutateAsync({ ...base, id: exam.id })
              .then(async () => {
                await refresh();
                toast.success(c.exam.locked);
                setAsk(null);
              })
              .catch((e) => toast.error(errorMessage(e)))
          }
        />
      ) : null}
      {ask?.kind === "unlock" ? (
        <DeskDialog
          title={c.exam.unlockTitle}
          body={c.exam.unlockBody}
          confirm={c.exam.moves.unlock!}
          pending={unlock.isPending}
          disabled={reason.trim().length < 3}
          onClose={() => setAsk(null)}
          onSubmit={() =>
            void unlock
              .mutateAsync({ ...base, id: exam.id, reason: reason.trim() })
              .then(async () => {
                await refresh();
                toast.success(c.exam.unlocked);
                setReason("");
                setAsk(null);
              })
              .catch((e) => toast.error(errorMessage(e)))
          }
        >
          <Field label={c.exam.unlockReason}>
            <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={c.exam.unlockPh} autoFocus />
          </Field>
        </DeskDialog>
      ) : null}
    </div>
  );
}
