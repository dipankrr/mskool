"use client";

import { LockIcon, PrinterIcon, SearchIcon, UnlockIcon } from "lucide-react";
import Link from "@/components/link";
import { useParams, useSearchParams } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { WhatsAppButton, WhatsAppIcon, WhatsAppQueue, useParentContacts, useParentMessages } from "@/components/whatsapp";
import { LoadFailed, readFailed } from "@/components/load-failed";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { examsCopy as c } from "../copy";
import { useExam, useExamBase, useNames, useTerms, type ClassResult, type ResultStudent } from "../data";
import { ago, fullName, parseTarget, plain, rollCompare, type ResultTarget } from "../lib";
import { Card, Crumbs, DeskDialog, Empty, Field, NoAccess, Note, Seg, Skeleton, Stat, Tag, btn, inputClass, selectClass } from "../ui";

type Filter = "all" | "fail" | "missing" | "differ" | "held";
type Ask =
  | null
  | { kind: "publish" }
  | { kind: "confirmDefault"; message: string }
  | { kind: "reissue" }
  | { kind: "hold"; studentId: string }
  | { kind: "release"; studentId: string }
  | { kind: "adjust"; studentId: string }
  | { kind: "correct"; studentId: string }
  | { kind: "lock" }
  | { kind: "unlock" };

const GOOD = new Set(["promoted", "passed", "promoted_needs_support"]);
const notPassing = (s: ResultStudent) => !s.incomplete && (s.passed === false || (s.outcome !== null && !GOOD.has(s.outcome)));

/**
 * ONE CLASS'S RESULT — an exam's, a term's or the final, worked out live from
 * the marks. A spreadsheet of the class (rank, every subject, total, %,
 * grade, result and why), the figures above it, and a panel per student for
 * the remark, a hold, an adjustment or a correction. Publish freezes exactly
 * what is on screen; after that, any change shows as cards that differ, and
 * Re-issue sends them with a reason.
 */
export function ClassResultPage() {
  const { classId = "" } = useParams<{ classId: string }>();
  const params = useSearchParams();
  const target = parseTarget(params.get("r"));
  if (!target) return <Empty className="mt-6" title={c.results.noneOpen} action={<Link className={btn.sec} href="/results">{c.results.title}</Link>} />;
  return <ClassResult classId={classId} target={target} />;
}

function ClassResult({ classId, target }: { classId: string; target: ResultTarget }) {
  const { base, yearId, has, ready } = useExamBase();
  const names = useNames();
  const terms = useTerms();
  const exam = useExam(target.kind === "exam" ? target.examId : "");
  const academicYearId = target.kind === "exam" ? (exam.exam?.academicYearId ?? "") : yearId;
  const input = { ...base, academicYearId, classId, target };
  const query = trpc.exam.resultsV2.class.useQuery(input, { enabled: ready && Boolean(academicYearId && classId) && has("exam:read"), staleTime: 5_000 });
  const utils = trpc.useUtils();
  const publish = trpc.exam.resultsV2.publish.useMutation();
  const lock = trpc.exam.resultsV2.lock.useMutation();
  const unlock = trpc.exam.resultsV2.unlock.useMutation();

  const [section, setSection] = useState("all");
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [ask, setAsk] = useState<Ask>(null);
  const [reason, setReason] = useState("");

  const [queue, setQueue] = useState(false);

  const data = query.data ?? null;
  const subjects = data?.subjects ?? [];
  const subjectName = (id: string) => subjects.find((s) => s.subjectId === id)?.name ?? names.subjectName(id);
  const students = useMemo(() => data?.students ?? [], [data]);
  const sectionNames = useMemo(() => [...new Set(students.map((s) => s.sectionName).filter((x): x is string => Boolean(x)))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), [students]);
  const inSection = students.filter((s) => section === "all" || s.sectionName === section);
  const rankOf = (s: ResultStudent) => (section === "all" ? s.ranks.class : s.ranks.section);
  const needle = q.trim().toLowerCase();
  const listed = inSection
    .filter((s) => (filter === "fail" ? notPassing(s) : filter === "missing" ? s.incomplete : filter === "differ" ? s.cardDiffers : filter === "held" ? Boolean(s.heldReason) : true))
    .filter((s) => !needle || `${fullName(s)} ${s.rollNumber ?? ""} ${s.admissionNumber}`.toLowerCase().includes(needle))
    .sort((a, b) => (rankOf(a) ?? 9999) - (rankOf(b) ?? 9999) || rollCompare(a, b));
  const counts = {
    pass: inSection.filter((s) => !s.incomplete && !notPassing(s) && (s.passed !== null || s.outcome !== null)).length,
    comp: inSection.filter((s) => s.outcome === "compartment").length,
    fail: inSection.filter((s) => notPassing(s) && s.outcome !== "compartment").length,
    missing: inSection.filter((s) => s.incomplete).length,
    differ: inSection.filter((s) => s.cardDiffers).length,
    held: inSection.filter((s) => s.heldReason).length,
  };
  const pcts = inSection.map((s) => (s.percent != null ? Number(s.percent) : null)).filter((v): v is number => v !== null);
  const avg = pcts.length ? pcts.reduce((a, b) => a + b, 0) / pcts.length : null;
  const top = pcts.length ? Math.max(...pcts) : null;
  const published = data?.publication.published ?? false;
  /** Nothing feeds this result for anyone in the class, so there is nothing to publish. */
  const nothingIn = students.length > 0 && students.every((s) => s.subjects.length === 0);
  const differ = data?.publication.cardsDiffer ?? 0;
  const examStatus = target.kind === "exam" ? (exam.exam?.status ?? null) : null;
  const locked = examStatus === "locked";
  const canPublish = has("exam:publish") && (target.kind !== "exam" || examStatus === "under_verification" || examStatus === "published");

  const termName = target.kind === "term" ? (terms.rows.find((t) => t.id === target.termId)?.name ?? "") : "";
  const label = data?.result.label ?? (target.kind === "exam" ? (exam.exam?.name ?? "") : target.kind === "term" ? termName : c.results.final);
  const className = names.className(classId);

  const { m, school } = useParentMessages();
  const contacts = useParentContacts(academicYearId, useMemo(() => students.map((s) => s.studentId), [students]), published);
  /** Only a result families already have: a held card, a missing one or one that changed since is not theirs to read yet. */
  const sendable = (s: ResultStudent) => published && s.hasCard && !s.heldReason && !s.cardDiffers && !s.incomplete && (s.percent !== null || s.grade !== null);
  const resultText = (s: ResultStudent) =>
    m?.result({ parent: contacts.get(s.studentId)?.name, child: fullName(s), school, exam: label, total: s.total, fullMarks: s.fullMarks, percent: s.percent, grade: s.grade });

  const refresh = () => Promise.all([utils.exam.resultsV2.class.invalidate(), utils.exam.exam.list.invalidate(), utils.exam.exam.byId.invalidate()]);

  const doPublish = async (extra: { confirmDefault?: boolean; reason?: string }) => {
    if (!data) return;
    try {
      const out = await publish.mutateAsync({ ...input, digest: data.digest, ...extra });
      await refresh();
      setAsk(null);
      setReason("");
      toast.success(out.issued === 0 ? c.result.nothing : published ? c.result.reissued(out.issued) : c.result.published(out.issued));
    } catch (e) {
      const message = errorMessage(e);
      if (/uses the default/.test(message) && !extra.confirmDefault) {
        setAsk({ kind: "confirmDefault", message });
        return;
      }
      if (/changed after you opened|changed while publishing/.test(message)) {
        setAsk(null);
        toast.warning(c.result.stale, { duration: 8000 });
        await query.refetch();
        return;
      }
      toast.error(message, { duration: 10_000 });
    }
  };

  if (!has("exam:read")) return <NoAccess />;

  const crumbs = [{ label: c.result.crumbs, href: `/results${target.kind === "exam" ? `?r=exam:${target.examId}` : target.kind === "term" ? `?r=term:${target.termId}` : "?r=final"}` }, { label: `${className} · ${label}` }];

  const header = (
    <>
      <Crumbs items={crumbs} />
      <div className="mt-2 mb-4 flex flex-wrap items-end gap-4">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-3 font-heading text-[30px] leading-[1.1] font-semibold tracking-[-0.01em]">
            {className} · {label}
            {data ? (
              locked ? (
                <Tag tone="neu">{c.result.lockedState}</Tag>
              ) : published ? (
                differ > 0 ? (
                  <Tag tone="cau" dot>
                    {c.results.differ(differ)}
                  </Tag>
                ) : (
                  <Tag tone="pos" dot>
                    {c.result.publishedState(ago(data.publication.lastPublishedAt))}
                  </Tag>
                )
              ) : (
                <Tag tone="neu">{c.result.notPublished}</Tag>
              )
            ) : null}
          </h1>
          <p className="mt-1.5 text-[14px] text-muted-foreground">
            {[c.results.kinds[target.kind], data ? c.nStudents(students.length) : null, target.kind === "exam" && exam.exam ? <Link key="e" href={`/exams/${target.examId}`} className="hover:text-foreground hover:underline">{c.result.openExam}</Link> : null]
              .filter(Boolean)
              .map((x, i) => (
                <span key={i}>
                  {i > 0 ? " · " : ""}
                  {x}
                </span>
              ))}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {published && contacts.size > 0 ? (
            <button type="button" className={btn.sec} disabled={!listed.some((s) => sendable(s) && contacts.get(s.studentId)?.whatsapp)} onClick={() => setQueue(true)}>
              <WhatsAppIcon />
              {c.result.whatsapp}
            </button>
          ) : null}
          {published && has("report_card:read") ? (
            <Link href="/print/report-cards" className={btn.sec}>
              <PrinterIcon />
              {c.result.print}
            </Link>
          ) : null}
          {target.kind === "exam" && has("exam:publish") && examStatus === "published" && differ === 0 ? (
            <button type="button" className={btn.sec} onClick={() => setAsk({ kind: "lock" })}>
              <LockIcon />
              {c.result.lock}
            </button>
          ) : null}
          {locked && has("exam:publish") ? (
            <button type="button" className={btn.sec} onClick={() => setAsk({ kind: "unlock" })}>
              <UnlockIcon />
              {c.result.unlock}
            </button>
          ) : null}
          {data && canPublish && !locked ? (
            !published ? (
              <button type="button" className={btn.ink} disabled={counts.missing > 0 || students.length === 0 || nothingIn} title={counts.missing ? c.result.publishMissing(counts.missing) : undefined} onClick={() => setAsk({ kind: "publish" })}>
                {c.result.publish}
              </button>
            ) : differ > 0 ? (
              <button type="button" className={btn.ink} onClick={() => setAsk({ kind: "reissue" })}>
                {c.result.reissue(differ)}
              </button>
            ) : null
          ) : null}
        </div>
      </div>
    </>
  );

  if (query.isLoading || (target.kind === "exam" && exam.isLoading)) {
    return (
      <div className="pb-16">
        {header}
        <Skeleton className="mb-4 h-[90px] rounded-[14px]" />
        <Skeleton className="h-[420px] rounded-[14px]" />
      </div>
    );
  }
  if (query.isError) return <div className="pb-16">{header}<Empty title={errorMessage(query.error)} action={<button className={btn.sec} onClick={() => void query.refetch()}>{c.retry}</button>} /></div>;
  if (!data || students.length === 0) return <div className="pb-16">{header}<Empty title={c.result.emptyClass} /></div>;
  if (nothingIn && !published) return <div className="pb-16">{header}<Empty title={c.result.nothingInTitle} body={target.kind === "exam" ? c.result.nothingInExam : c.result.nothingIn} /></div>;

  const sheet = open ? students.find((s) => s.studentId === open) ?? null : null;
  const reasonWords = (s: ResultStudent, r: ResultStudent["reasons"][number]): string => {
    if (r.kind === "subjects") {
      const failedNames = s.failedSubjects.map((id) => {
        const sub = s.subjects.find((x) => x.subjectId === id);
        return `${subjectName(id)}${sub?.marks != null ? ` (${plain(sub.marks)}/${plain(sub.fullMarks)})` : ""}`;
      });
      return failedNames.length ? c.result.reasons.failed(c.join(failedNames)) : c.result.reasons.ruleNeeds(r.need, r.of);
    }
    if (r.kind === "must_pass") return c.result.reasons.mustPass(subjectName(r.subjectId));
    if (r.kind === "overall") return c.result.reasons.overall(plain(r.min));
    if (r.kind === "attendance") return c.result.reasons.attendance(plain(r.min), s.attendancePercent ? plain(s.attendancePercent) : null);
    return c.result.reasons.mustSource;
  };

  return (
    <div className="pb-16">
      {header}
      <div className="grid gap-3">
        {data.result.isDefault && target.kind !== "exam" && !data.result.confirmed ? (
          <Note
            tone="info"
            title={c.result.defaultTitle}
            action={
              has("exam:update") ? (
                <Link href="/exams/setup?tab=made" className={btn.secSm}>
                  {c.result.changeSetup}
                </Link>
              ) : null
            }
          >
            {c.result.defaultBody(target.kind)}
          </Note>
        ) : null}
        {published && differ > 0 ? (
          <Note tone="cau" title={c.result.differTitle(differ)}>
            {c.result.differBody}
          </Note>
        ) : null}

        <Card className="grid grid-cols-3 gap-6 px-6 py-5 md:grid-cols-6">
          <Stat value={counts.pass} label={c.result.figures.pass} tone="pos" />
          <Stat value={counts.comp} label={c.result.figures.comp} tone={counts.comp ? "plum" : undefined} />
          <Stat value={counts.fail} label={c.result.figures.fail} tone={counts.fail ? "cri" : undefined} />
          <Stat value={counts.missing} label={c.result.figures.missing} tone={counts.missing ? "cau" : undefined} />
          <Stat value={avg != null ? `${avg.toFixed(1)}%` : c.none} label={c.result.figures.avg} />
          <Stat value={top != null ? `${plain(top)}%` : c.none} label={c.result.figures.top} />
        </Card>

        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 px-[18px] pt-4 pb-3">
            {sectionNames.length > 1 ? (
              <Seg<string>
                label={c.result.sections}
                value={section}
                onChange={setSection}
                options={[{ value: "all", label: c.result.allSections }, ...sectionNames.map((n) => ({ value: n, label: n }))]}
              />
            ) : null}
            <Seg<Filter>
              label={c.result.filterLabel}
              value={filter}
              onChange={setFilter}
              options={[
                { value: "all", label: `${c.result.filters.all} ${inSection.length}` },
                { value: "fail", label: `${c.result.filters.fail} ${counts.fail + counts.comp}` },
                ...(counts.missing ? [{ value: "missing" as const, label: `${c.result.filters.missing} ${counts.missing}` }] : []),
                ...(counts.differ ? [{ value: "differ" as const, label: `${c.result.filters.differ} ${counts.differ}` }] : []),
                ...(counts.held ? [{ value: "held" as const, label: `${c.result.filters.held} ${counts.held}` }] : []),
              ]}
            />
            <div className="relative ml-auto">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-faint" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={c.result.search} className="h-8 w-[200px] rounded-lg border border-line-strong bg-card pr-2 pl-7 text-[13px] outline-none focus:border-primary" />
            </div>
          </div>
          <ResultTable data={data} rows={listed} rankOf={rankOf} sectionLabel={section === "all" ? c.result.rankClass : c.result.rankSection} showSection={section === "all" && sectionNames.length > 1} reasonWords={reasonWords} onOpen={setOpen} />
        </Card>
      </div>

      <Sheet open={Boolean(sheet)} onOpenChange={(v) => (!v ? setOpen(null) : undefined)}>
        <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 data-[side=right]:sm:max-w-[520px]">
          {sheet ? (
            <StudentPanel
              s={sheet}
              data={data}
              target={target}
              input={input}
              rank={rankOf(sheet)}
              of={inSection.length}
              reasons={sheet.reasons.map((r) => reasonWords(sheet, r))}
              published={published}
              locked={locked}
              onAct={(kind) => setAsk({ kind, studentId: sheet.studentId })}
              whatsapp={sendable(sheet) ? <WhatsAppButton look="labelled" digits={contacts.get(sheet.studentId)?.whatsapp} name={contacts.get(sheet.studentId)?.name} text={resultText(sheet)} /> : null}
            />
          ) : null}
        </SheetContent>
      </Sheet>

      <WhatsAppQueue
        open={queue}
        onOpenChange={setQueue}
        items={listed.filter(sendable).map((s) => ({
          key: s.studentId,
          student: fullName(s),
          parent: contacts.get(s.studentId)?.name ?? "",
          digits: contacts.get(s.studentId)?.whatsapp ?? null,
          text: resultText(s),
        }))}
      />

      {ask?.kind === "publish" ? (
        <DeskDialog title={c.result.publishTitle(label, className)} body={c.result.publishBody(students.length)} confirm={c.result.publish} pending={publish.isPending} onClose={() => setAsk(null)} onSubmit={() => void doPublish({})} />
      ) : null}
      {ask?.kind === "confirmDefault" ? (
        <DeskDialog title={c.result.confirmTitle} body={ask.message} confirm={c.result.confirmDo} pending={publish.isPending} onClose={() => setAsk(null)} onSubmit={() => void doPublish({ confirmDefault: true })}>
          <Link href="/exams/setup?tab=made" className={btn.link}>
            {c.result.changeSetup} →
          </Link>
        </DeskDialog>
      ) : null}
      {ask?.kind === "reissue" ? (
        <DeskDialog title={c.result.reissueTitle(differ)} body={c.result.reissueHint} confirm={c.result.reissue(differ)} pending={publish.isPending} disabled={reason.trim().length < 3} onClose={() => setAsk(null)} onSubmit={() => void doPublish({ reason: reason.trim() })}>
          <Field label={c.result.reissueWhy}>
            <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={c.result.reissuePh} autoFocus />
          </Field>
        </DeskDialog>
      ) : null}
      {ask?.kind === "lock" && target.kind === "exam" ? (
        <DeskDialog
          title={c.exam.lockTitle}
          body={c.exam.lockBody}
          confirm={c.result.lock}
          pending={lock.isPending}
          onClose={() => setAsk(null)}
          onSubmit={() =>
            void lock
              .mutateAsync({ ...base, id: target.examId })
              .then(async () => {
                await refresh();
                toast.success(c.exam.locked);
                setAsk(null);
              })
              .catch((e) => toast.error(errorMessage(e)))
          }
        />
      ) : null}
      {ask?.kind === "unlock" && target.kind === "exam" ? (
        <DeskDialog
          title={c.exam.unlockTitle}
          body={c.exam.unlockBody}
          confirm={c.result.unlock}
          pending={unlock.isPending}
          disabled={reason.trim().length < 3}
          onClose={() => setAsk(null)}
          onSubmit={() =>
            void unlock
              .mutateAsync({ ...base, id: target.examId, reason: reason.trim() })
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
      {ask && (ask.kind === "hold" || ask.kind === "release" || ask.kind === "adjust" || ask.kind === "correct") ? (
        <NoteDialogs ask={ask} data={data} input={input} target={target} subjectName={subjectName} onClose={() => setAsk(null)} onDone={async (msg) => { await refresh(); setAsk(null); toast.success(msg); }} />
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The class as a table
// ---------------------------------------------------------------------------

function ResultTable({
  data,
  rows,
  rankOf,
  sectionLabel,
  showSection,
  reasonWords,
  onOpen,
}: {
  data: ClassResult;
  rows: ResultStudent[];
  rankOf: (s: ResultStudent) => number | null;
  sectionLabel: string;
  showSection: boolean;
  reasonWords: (s: ResultStudent, r: ResultStudent["reasons"][number]) => string;
  onOpen: (id: string) => void;
}) {
  const subjects = data.subjects;
  const thc = "sticky top-0 z-[1] border-b bg-card px-2.5 py-2.5 text-left text-xs font-semibold whitespace-nowrap text-muted-foreground";
  return (
    <div className="max-h-[calc(100vh-260px)] overflow-auto border-t">
      <table className="w-full border-separate border-spacing-0 text-[13px]">
        <thead>
          <tr>
            <th className={cn(thc, "left-0 z-[2] w-12 pl-[18px]")} title={sectionLabel}>
              {c.result.cols.rank}
            </th>
            <th className={cn(thc, "left-12 z-[2] min-w-[200px]")}>{c.result.cols.student}</th>
            {subjects.map((sub) => (
              <th key={sub.subjectId} className={cn(thc, "min-w-[64px] text-right", sub.partOf && "font-medium text-faint")} title={sub.counts ? sub.name : `${sub.name} · ${c.result.notCounted}`}>
                <span className="inline-block max-w-[90px] truncate align-bottom">{sub.name}</span>
                {!sub.counts && !sub.partOf ? <span className="ml-0.5 text-faint">*</span> : null}
              </th>
            ))}
            <th className={cn(thc, "text-right")}>{c.result.cols.total}</th>
            <th className={cn(thc, "text-right")}>{c.result.cols.pct}</th>
            <th className={cn(thc, "text-center")}>{c.result.cols.grade}</th>
            <th className={cn(thc, "min-w-[200px] pr-[18px]")}>{c.result.cols.result}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => {
            const rk = rankOf(s);
            const first = s.reasons[0];
            const why = s.incomplete ? c.result.incomplete : first ? reasonWords(s, first) : null;
            return (
              <tr key={s.studentId} className="group cursor-pointer hover:bg-sunk/70" onClick={() => onOpen(s.studentId)}>
                <td className="sticky left-0 border-b bg-card py-2 pl-[18px] group-hover:bg-[#F7F8FA]">
                  <span className={cn("grid size-7 place-items-center rounded-full text-[12px] font-bold tabular-nums text-ink-2", rk !== null && rk <= 3 && "bg-[#FDF3DC] text-[#93630B]")}>{rk ?? "–"}</span>
                </td>
                <td className="sticky left-12 border-b bg-card px-2.5 py-2 group-hover:bg-[#F7F8FA]">
                  <div className="flex items-center gap-1.5">
                    <b className="max-w-[220px] truncate font-semibold group-hover:text-primary-strong">{fullName(s)}</b>
                    {s.cardDiffers ? <span className="size-1.5 rounded-full bg-caution" title={c.result.differs} /> : null}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {[showSection ? s.sectionName : null, s.rollNumber ? c.result.roll(s.rollNumber) : null, s.admissionNumber].filter(Boolean).join(" · ")}
                  </div>
                </td>
                {subjects.map((sub) => {
                  const m = s.subjects.find((x) => x.subjectId === sub.subjectId);
                  if (!m) return <td key={sub.subjectId} className="border-b px-2.5 py-2 text-right text-faint">–</td>;
                  const failed = m.passed === false;
                  return (
                    <td key={sub.subjectId} className={cn("border-b px-2.5 py-2 text-right tabular-nums", failed && "font-semibold text-danger", sub.partOf && "text-muted-foreground", m.incomplete && "bg-caution-tint/50")}>
                      {m.absent ? <span className="text-[11px] font-semibold text-danger">AB</span> : sub.marks === "grade" ? (m.grade ?? "–") : m.marks != null ? plain(m.marks) : "–"}
                      {Number(m.graceMarks) > 0 || Number(m.adjustmentMarks) !== 0 ? <sup className="ml-0.5 text-[9px] text-primary-strong">+</sup> : null}
                    </td>
                  );
                })}
                <td className="border-b px-2.5 py-2 text-right font-semibold tabular-nums">
                  {s.total != null ? plain(s.total) : "–"}
                  {s.fullMarks ? <span className="font-normal text-faint">/{plain(s.fullMarks)}</span> : null}
                </td>
                <td className="border-b px-2.5 py-2 text-right tabular-nums">{s.percent != null ? plain(Number(s.percent).toFixed(1)) : "–"}</td>
                <td className="border-b px-2.5 py-2 text-center font-semibold">{s.grade ?? "–"}</td>
                <td className="border-b px-2.5 py-2 pr-[18px]">
                  <div className="flex items-center gap-2">
                    <OutcomeTag s={s} />
                    {why ? <span className={cn("max-w-[260px] truncate text-xs", s.incomplete ? "text-caution" : "text-danger")} title={why}>{why}</span> : null}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function OutcomeTag({ s }: { s: ResultStudent }) {
  if (s.heldReason) return <Tag tone="neu">{c.result.withheld}</Tag>;
  if (s.incomplete) return <Tag tone="cau">{c.result.incomplete}</Tag>;
  if (s.outcome) {
    const tone = GOOD.has(s.outcome) ? (s.outcome === "promoted_needs_support" ? "cau" : "pos") : s.outcome === "compartment" || s.outcome === "re_exam" ? "info" : "cri";
    return <Tag tone={tone}>{c.result.outcome[s.outcome]}</Tag>;
  }
  if (s.passed === true) return <Tag tone="pos">{c.result.pass}</Tag>;
  if (s.passed === false) return <Tag tone="cri">{c.result.fail}</Tag>;
  return <span className="text-faint">{c.result.noPassFail}</span>;
}

// ---------------------------------------------------------------------------
// One student
// ---------------------------------------------------------------------------

type Input = { organizationId: string; schoolId: string; academicYearId: string; classId: string; target: ResultTarget };

function StudentPanel({
  s,
  data,
  target,
  input,
  rank,
  of,
  reasons,
  published,
  locked,
  onAct,
  whatsapp,
}: {
  s: ResultStudent;
  whatsapp: ReactNode;
  data: ClassResult;
  target: ResultTarget;
  input: Input;
  rank: number | null;
  of: number;
  reasons: string[];
  published: boolean;
  locked: boolean;
  onAct: (kind: "hold" | "release" | "adjust" | "correct") => void;
}) {
  const { has } = useExamBase();
  const utils = trpc.useUtils();
  const saveRemarks = trpc.exam.resultsV2.saveRemarks.useMutation();
  const [remark, setRemark] = useState(s.remark ?? "");
  const [editing, setEditing] = useState(false);
  const verdict = s.passed === null && s.outcome === null ? c.result.noRule : notPassing(s) ? c.result.noPass : c.result.passes;
  // A subject teacher enters marks but doesn't write the class teacher's remark.
  const canRemark = has("marks:create") && has("report_card:read") && !locked;

  const save = async () => {
    try {
      const out = await saveRemarks.mutateAsync({ ...input, sectionId: s.sectionId ?? undefined, remarks: [{ studentId: s.studentId, remark: remark.trim() || null }] });
      await utils.exam.resultsV2.class.invalidate();
      toast.success(out.cleared ? c.result.remarkCleared : c.result.remarkSaved);
      setEditing(false);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="flex min-h-full flex-col">
      <SheetHeader className="border-b px-6 pt-6 pb-4">
        <SheetTitle className="font-heading text-[22px] font-semibold">{fullName(s)}</SheetTitle>
        <SheetDescription>
          {[s.sectionName, s.rollNumber ? c.result.roll(s.rollNumber) : null, s.admissionNumber, rank ? c.result.panelRank(rank, of) : null].filter(Boolean).join(" · ")}
        </SheetDescription>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <OutcomeTag s={s} />
          <span className="text-[13.5px] font-semibold">{verdict}</span>
          {whatsapp}
          {s.percent != null ? <span className="ml-auto font-heading text-xl font-semibold tabular-nums">{plain(Number(s.percent).toFixed(1))}%</span> : null}
        </div>
        {reasons.length ? (
          <ul className="mt-2 grid gap-1 text-[13px] text-danger">
            {reasons.map((r) => (
              <li key={r}>• {r}</li>
            ))}
          </ul>
        ) : null}
        {s.heldReason ? <p className="mt-2 rounded-lg bg-neutral-tint px-3 py-2 text-[13px] text-neutral">{c.result.heldBy(s.heldReason)}</p> : null}
      </SheetHeader>

      <div className="flex-1 px-6 py-4">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th className="pb-2 text-left font-semibold">{c.result.subject}</th>
              <th className="pb-2 text-right font-semibold">{c.result.marks}</th>
              <th className="pb-2 text-right font-semibold">{c.result.cols.pct}</th>
              <th className="pb-2 text-center font-semibold">{c.result.cols.grade}</th>
            </tr>
          </thead>
          <tbody>
            {data.subjects.map((sub) => {
              const m = s.subjects.find((x) => x.subjectId === sub.subjectId);
              if (!m) return null;
              const notes = [
                Number(m.graceMarks) > 0 ? c.result.grace(plain(m.graceMarks)) : null,
                Number(m.adjustmentMarks) !== 0 ? c.result.adjusted(plain(m.adjustmentMarks)) : null,
                m.failedParts.length ? c.result.partFailed(m.failedParts.join(", ")) : null,
                !m.counts ? c.result.notCounted : null,
              ].filter(Boolean);
              return (
                <tr key={sub.subjectId} className="border-t">
                  <td className={cn("py-2 pr-2", sub.partOf && "pl-3 text-muted-foreground")}>
                    <div className="font-medium">{sub.name}</div>
                    {notes.length ? <div className="text-[11.5px] text-muted-foreground">{notes.join(" · ")}</div> : null}
                  </td>
                  <td className={cn("py-2 text-right tabular-nums", m.passed === false && "font-semibold text-danger")}>
                    {m.absent ? c.result.absentMark : sub.marks === "grade" ? c.none : m.marks != null ? `${plain(m.marks)}/${plain(m.fullMarks)}` : "–"}
                  </td>
                  <td className="py-2 text-right tabular-nums text-muted-foreground">{m.percent != null ? plain(Number(m.percent).toFixed(1)) : "–"}</td>
                  <td className="py-2 text-center font-semibold">{m.grade ?? "–"}</td>
                </tr>
              );
            })}
            <tr className="border-t-2">
              <td className="py-2 font-semibold">{c.result.cols.total}</td>
              <td className="py-2 text-right font-semibold tabular-nums">{s.total != null ? `${plain(s.total)}/${plain(s.fullMarks)}` : "–"}</td>
              <td className="py-2 text-right font-semibold tabular-nums">{s.percent != null ? plain(Number(s.percent).toFixed(1)) : "–"}</td>
              <td className="py-2 text-center font-semibold">{s.grade ?? "–"}</td>
            </tr>
          </tbody>
        </table>
        {s.attendancePercent ? (
          <p className="mt-3 text-[13px] text-muted-foreground">
            {c.result.attendance}: <b className="text-foreground">{plain(s.attendancePercent)}%</b>
          </p>
        ) : null}

        <div className="mt-5">
          <div className="mb-1.5 flex items-center gap-2">
            <span className="text-[13px] font-semibold">{c.result.remark}</span>
            {canRemark && !editing ? (
              <button type="button" className={cn(btn.link, "ml-auto text-[13px]")} onClick={() => setEditing(true)}>
                {s.remark ? c.edit : c.add}
              </button>
            ) : null}
          </div>
          {editing ? (
            <div className="grid gap-2">
              <textarea className={cn(inputClass, "h-24 py-2")} value={remark} onChange={(e) => setRemark(e.target.value.slice(0, 1000))} placeholder={c.result.remarkPh} autoFocus />
              <div className="flex justify-end gap-2">
                <button type="button" className={btn.ghostSm} onClick={() => { setRemark(s.remark ?? ""); setEditing(false); }}>
                  {c.cancel}
                </button>
                <button type="button" className={cn(btn.pri, "h-[30px] rounded-lg px-3 text-[12.5px]")} disabled={saveRemarks.isPending} onClick={() => void save()}>
                  {c.save}
                </button>
              </div>
            </div>
          ) : (
            <p className={cn("text-[13.5px]", !s.remark && "text-faint")}>{s.remark ?? c.result.noRemark}</p>
          )}
        </div>
      </div>

      {!locked ? (
        <div className="flex flex-wrap gap-2 border-t px-6 py-4">
          {has("report_card:publish") ? (
            s.heldReason ? (
              <button type="button" className={btn.secSm} onClick={() => onAct("release")}>
                {c.result.actions.release}
              </button>
            ) : (
              <button type="button" className={btn.secSm} onClick={() => onAct("hold")}>
                {c.result.actions.hold}
              </button>
            )
          ) : null}
          {has("marks:publish") ? (
            <button type="button" className={btn.secSm} onClick={() => onAct("adjust")}>
              {c.result.actions.adjust}
            </button>
          ) : null}
          {target.kind === "exam" && has("marks:publish") && published ? (
            <button type="button" className={btn.secSm} onClick={() => onAct("correct")}>
              {c.result.actions.correct}
            </button>
          ) : null}
          {target.kind === "exam" && !published ? (
            <Link href={`/exams/${target.examId}?tab=marks`} className={btn.secSm}>
              {c.result.openMarks}
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Hold, release, adjust, correct
// ---------------------------------------------------------------------------

const REVISION_TYPES = ["marks_correction", "re_evaluation", "data_entry_error", "other"] as const;

function NoteDialogs({
  ask,
  data,
  input,
  target,
  subjectName,
  onClose,
  onDone,
}: {
  ask: { kind: "hold" | "release" | "adjust" | "correct"; studentId: string };
  data: ClassResult;
  input: Input;
  target: ResultTarget;
  subjectName: (id: string) => string;
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
}) {
  const { base, has } = useExamBase();
  const s = data.students.find((x) => x.studentId === ask.studentId)!;
  const name = fullName(s);
  const hold = trpc.exam.resultsV2.hold.useMutation();
  const release = trpc.exam.resultsV2.release.useMutation();
  const adjust = trpc.exam.resultsV2.setAdjustment.useMutation();
  const correct = trpc.exam.resultsV2.correctMark.useMutation();
  const entries = trpc.exam.marks.studentEntries.useQuery(
    { ...base, id: target.kind === "exam" ? target.examId : "", studentId: s.studentId },
    { enabled: ask.kind === "correct" && target.kind === "exam" && has("marks:read") },
  );
  const counted = s.subjects.filter((x) => x.counts);
  const [why, setWhy] = useState("");
  const [subjectId, setSubjectId] = useState(counted[0]?.subjectId ?? "");
  const current = s.subjects.find((x) => x.subjectId === subjectId);
  const [marks, setMarks] = useState(current && Number(current.adjustmentMarks) !== 0 ? plain(current.adjustmentMarks) : "");
  const [entryId, setEntryId] = useState("");
  const [value, setValue] = useState("");
  const [flag, setFlag] = useState<"none" | "absent" | "medical">("none");
  const [type, setType] = useState<(typeof REVISION_TYPES)[number]>("marks_correction");
  const fail = (e: unknown) => toast.error(errorMessage(e), { duration: 10_000 });

  if (ask.kind === "hold") {
    return (
      <DeskDialog
        title={c.result.holdTitle(name)}
        body={c.result.holdBody}
        confirm={c.result.actions.hold}
        pending={hold.isPending}
        disabled={why.trim().length < 3}
        onClose={onClose}
        onSubmit={() => void hold.mutateAsync({ ...input, studentIds: [s.studentId], reason: why.trim() }).then(() => onDone(c.result.held)).catch(fail)}
      >
        <Field label={c.result.holdWhy}>
          <input className={inputClass} value={why} onChange={(e) => setWhy(e.target.value)} placeholder={c.result.holdPh} autoFocus />
        </Field>
      </DeskDialog>
    );
  }
  if (ask.kind === "release") {
    return (
      <DeskDialog
        title={c.result.releaseTitle(name)}
        body={c.result.releaseBody}
        confirm={c.result.actions.release}
        pending={release.isPending}
        onClose={onClose}
        onSubmit={() => void release.mutateAsync({ ...input, studentIds: [s.studentId] }).then(() => onDone(c.result.released)).catch(fail)}
      />
    );
  }
  if (ask.kind === "adjust") {
    const has0 = current && Number(current.adjustmentMarks) !== 0;
    return (
      <DeskDialog
        title={c.result.adjustTitle(name)}
        body={c.result.adjustBody}
        confirm={c.save}
        pending={adjust.isPending}
        disabled={why.trim().length < 3 || !subjectId || (marks.trim() !== "" && !/^-?\d{1,4}(\.\d{1,2})?$/.test(marks.trim()))}
        onClose={onClose}
        onSubmit={() =>
          void adjust
            .mutateAsync({ ...input, studentId: s.studentId, subjectId, marks: marks.trim() === "" ? null : marks.trim(), reason: why.trim() })
            .then((out) => onDone(out.active ? c.result.adjusted2 : c.result.adjustRemoved))
            .catch(fail)
        }
      >
        <Field label={c.result.adjustSubject}>
          <select
            className={cn(selectClass, "w-full")}
            value={subjectId}
            onChange={(e) => {
              setSubjectId(e.target.value);
              const sub = s.subjects.find((x) => x.subjectId === e.target.value);
              setMarks(sub && Number(sub.adjustmentMarks) !== 0 ? plain(sub.adjustmentMarks) : "");
            }}
          >
            {counted.map((x) => (
              <option key={x.subjectId} value={x.subjectId}>
                {subjectName(x.subjectId)} · {plain(x.marks)}/{plain(x.fullMarks)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={c.result.adjustMarks} hint={has0 ? c.result.adjustRemove : undefined}>
          <input className={cn(inputClass, "tabular-nums")} value={marks} onChange={(e) => setMarks(e.target.value.replace(/[^\d.-]/g, ""))} placeholder="5" inputMode="decimal" />
        </Field>
        <Field label={c.result.adjustWhy}>
          <input className={inputClass} value={why} onChange={(e) => setWhy(e.target.value)} placeholder={c.result.adjustPh} />
        </Field>
      </DeskDialog>
    );
  }
  // correct
  const list = (entries.data ?? []).filter((e) => e.resultStatus === "published");
  const entry = list.find((e) => e.id === entryId) ?? list[0] ?? null;
  const markOk = flag !== "none" || (value.trim() !== "" && Number(value) <= Number(entry?.maxMarks ?? 0) && /^\d{1,4}(\.\d{1,2})?$/.test(value.trim()));
  return (
    <DeskDialog
      wide
      title={c.result.correctTitle(name)}
      body={c.result.correctBody}
      confirm={c.save}
      pending={correct.isPending}
      disabled={!entry || why.trim().length < 3 || !markOk}
      onClose={onClose}
      onSubmit={() =>
        entry &&
        void correct
          .mutateAsync({
            ...base,
            componentResultId: entry.id,
            marks: flag === "none" && entry.gradeObtained == null ? value.trim() : null,
            grade: flag === "none" && entry.gradeObtained != null ? value.trim().toUpperCase() : null,
            isAbsent: flag !== "none",
            isMedical: flag === "medical",
            isExempted: false,
            exemptionType: null,
            reason: why.trim(),
            revisionType: type,
          })
          .then(() => onDone(c.result.corrected))
          .catch(fail)
      }
    >
      {entries.isLoading ? (
        <Skeleton className="h-24" />
      ) : readFailed(entries) ? (
        <LoadFailed of={[entries]} className="px-0" />
      ) : list.length === 0 ? (
        <p className="text-[13.5px] text-muted-foreground">{c.result.noPublishedMarks}</p>
      ) : (
        <>
          <Field label={c.result.correctPart}>
            <select className={cn(selectClass, "w-full")} value={entry?.id ?? ""} onChange={(e) => { setEntryId(e.target.value); setValue(""); }}>
              {list.map((e) => (
                <option key={e.id} value={e.id}>
                  {subjectName(e.subjectId)} · {e.component} · {e.isAbsent ? c.result.absentMark : (e.gradeObtained ?? `${plain(e.marksObtained)}/${plain(e.maxMarks)}`)}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-[1fr_auto] items-end gap-3">
            <Field label={c.result.correctMark} hint={entry ? c.result.correctPublished(entry.isAbsent ? c.result.absentMark : (entry.gradeObtained ?? `${plain(entry.marksObtained)}/${plain(entry.maxMarks)}`)) : undefined}>
              <input className={cn(inputClass, "tabular-nums")} value={value} disabled={flag !== "none"} onChange={(e) => setValue(e.target.value)} autoFocus />
            </Field>
            <Seg<"none" | "absent" | "medical">
              label={c.result.correctMark}
              value={flag}
              onChange={setFlag}
              options={[
                { value: "none", label: c.result.marks },
                { value: "absent", label: c.entry.absent },
                { value: "medical", label: c.entry.medical },
              ]}
            />
          </div>
          <Field label={c.result.correctWhy}>
            <select className={cn(selectClass, "w-full")} value={type} onChange={(e) => setType(e.target.value as (typeof REVISION_TYPES)[number])}>
              {REVISION_TYPES.map((t) => (
                <option key={t} value={t}>
                  {c.result.correctTypes[t]}
                </option>
              ))}
            </select>
          </Field>
          <Field label={c.result.correctNote}>
            <input className={inputClass} value={why} onChange={(e) => setWhy(e.target.value)} placeholder={c.result.correctPh} />
          </Field>
        </>
      )}
    </DeskDialog>
  );
}
