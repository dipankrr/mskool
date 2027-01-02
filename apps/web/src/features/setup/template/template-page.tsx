"use client";

import { branchTitle } from "@repo/contracts/branch-name";
import {
  BOARDS,
  CLASS_LADDER,
  DEFAULT_TEMPLATE_ANSWERS,
  EXAM_PATTERNS,
  LANGUAGES,
  SECOND_LANGUAGE,
  STREAMS,
  bandOf,
  boardOfSchool,
  buildTemplateDraft,
  sectionNames,
  type Board,
  type CopySource,
  type TemplateAnswers,
  type TemplateDraft,
} from "@repo/contracts/setup-template";
import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, ChevronDownIcon, CopyIcon, FilePlus2Icon, LayoutTemplateIcon, MinusIcon, PlusIcon } from "lucide-react";
import Link from "@/components/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/features/academics/desk/classes/dialogs";
import { Card, Skeleton, btn } from "@/features/fees/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { SetupLayer, SetupLoadError, SetupNoSession, SetupSteps, Seg } from "../shared/ui";

import { templateCopy as t } from "./copy";
import { DraftStep, type Already } from "./draft-step";
import { MAX_SECTIONS, MIN_SECTIONS, counts, rangeEnds, thirdLanguageSubject, type DraftTab } from "./logic";
import { clearWork, loadWork, saveWork, type Work } from "./saved-draft";

/**
 * SCHOOL TEMPLATE steps of setup (ADR-087). Mockup:
 * docs/design/web/prototype/setup-v4.html, frames "school" and "draft".
 *
 * Step 2 asks where to start: another branch of the trust, a ready-made
 * school drawn from a few answers, or nothing. Step 3 shows the draft that
 * makes, to change and then create in one go. Nothing reaches the server until
 * "Create all of it"; the draft is kept in this browser, so leaving and coming
 * back (from the setup page, any time) picks it up again.
 */
export function TemplatePage() {
  const { scopeArgs, has } = useActiveContext();
  const status = trpc.setup.status.useQuery(scopeArgs(), { enabled: has("academic_year:create"), staleTime: 60_000 });
  const mayCopy = has("school_settings:update");
  const sources = trpc.setup.copySources.useQuery(scopeArgs(), { enabled: mayCopy, staleTime: 60_000 });

  let body: ReactNode;
  // The branches to copy from decide the first choice on the page, so wait for them too.
  if (status.isPending || (mayCopy && sources.isPending)) body = <Loading />;
  else if (status.isError || !status.data) body = <SetupLoadError onRetry={() => void status.refetch()} message={status.error ? errorMessage(status.error) : null} />;
  else if (mayCopy && sources.isLoadingError) body = <SetupLoadError onRetry={() => void sources.refetch()} message={errorMessage(sources.error)} />;
  else if (!status.data.session) body = <SetupNoSession />;
  else return <Flow key={status.data.session.id} status={status.data} session={status.data.session} branches={sources.data ?? []} />;

  return <SetupLayer width="max-w-[1240px]">{body}</SetupLayer>;
}

type Status = inferRouterOutputs<AppRouter>["setup"]["status"];
type Session = NonNullable<Status["session"]>;

type Source = Work["source"] | "empty";

const SCHOOL_URL = "/setup/template";
const DRAFT_URL = `${SCHOOL_URL}?step=draft`;

function Flow({ status, session, branches }: { status: Status; session: Session; branches: CopySource[] }) {
  const { schools, schoolId, scopeArgs } = useActiveContext();

  const [saved] = useState(() => loadWork(session.id));
  // Answered here before, else the board on the school's own record.
  const stored = status.answers.template ?? (schools.find((s) => s.id === schoolId) as { board?: string } | undefined)?.board;
  const [answers, setAnswers] = useState<TemplateAnswers>(() => {
    const board = boardOfSchool(stored);
    return saved?.answers ?? { ...DEFAULT_TEMPLATE_ANSWERS, board, secondLanguage: SECOND_LANGUAGE[board] };
  });
  // Nothing picked yet: a trust with another school to copy from most likely wants that.
  const [picked, setSource] = useState<Source | null>(saved?.source ?? null);
  const source: Source = picked === "copy" && branches.length === 0 ? "template" : (picked ?? (branches.length ? "copy" : "template"));
  const [pickedBranch, setBranch] = useState<string | null>(saved?.branchId ?? null);
  const branch = branches.find((b) => b.id === pickedBranch) ?? [...branches].sort((a, b) => b.classes - a.classes)[0] ?? null;

  // The step is in the address, so the browser's Back goes back one step.
  const router = useRouter();
  const params = useSearchParams();
  const [asking, setAsking] = useState(false);
  const [resume] = useState(saved?.draft && saved.step === "draft" && params.get("step") !== "draft");
  const resumed = useRef(false);
  useEffect(() => {
    if (!resume || resumed.current) return;
    resumed.current = true;
    router.replace(DRAFT_URL);
  }, [resume, router]);
  const [tab, setTab] = useState<DraftTab>("grid");
  // The draft keeps its edits while what it was made from stays the same.
  const [draft, setDraft] = useState<Work["draft"]>(saved?.draft ?? null);
  const step: Work["step"] = params.get("step") === "draft" && draft ? "draft" : "school";

  const copied = trpc.setup.copyDraft.useQuery(
    { ...scopeArgs(), fromSchoolId: branch?.id ?? "" },
    { enabled: source === "copy" && Boolean(branch), staleTime: 60_000 },
  );
  const made = useMemo(() => buildTemplateDraft(answers, session), [answers, session]);
  const preview: TemplateDraft | null = source === "template" ? made : source === "copy" ? (copied.data?.draft ?? null) : null;

  useEffect(() => {
    if (picked === null && !draft) return;
    saveWork(session.id, { source: source === "copy" ? "copy" : "template", answers, branchId: branch?.id ?? pickedBranch, step, draft });
  }, [session.id, picked, source, answers, branch?.id, pickedBranch, step, draft]);

  const isDone = (key: string) => status.steps.find((s) => s.key === key)?.state === "done";
  const already: Already = { terms: isDone("session.terms"), scale: isDone("exams.grading"), rule: isDone("exams.passRules"), calendar: isDone("session.calendar"), feeSettings: isDone("fees.settings") };

  const from = source === "copy" ? `copy:${branch?.id}` : JSON.stringify(answers);
  // Another answer makes another draft, so one changed by hand is never swapped out unasked.
  const replaces = Boolean(draft?.touched && draft.from !== from);
  const open = () => {
    setTab("grid");
    router.push(DRAFT_URL);
    document.querySelector("[data-setup-layer]")?.scrollTo({ top: 0 });
  };
  const toDraft = () => {
    if (!preview) return;
    setSource(source);
    if (draft?.from !== from) setDraft({ from, draft: preview, third: source === "copy" ? null : thirdLanguageSubject(answers, preview) });
    open();
  };

  if (step === "draft" && draft) {
    return (
      <SetupLayer width="max-w-[1320px]" fit>
        <div className="grid w-full max-w-[1320px] grid-cols-[minmax(0,1fr)] items-start gap-5 lg:min-h-[460px] lg:flex-1 lg:grid-cols-[210px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] xl:grid-cols-[240px_minmax(0,1fr)] xl:gap-7">
          <SetupSteps
            current={3}
            note={draft.from.startsWith("copy:") && branch ? t.draft.leadCopy(branchTitle(schools, branch.id) || branch.name) : t.draft.lead(draft.draft.board)}
            after={
              <>
                {t.draft.after[tab]}
                <span className="mt-2 block">{t.draft.merge}</span>
              </>
            }
          />
          <DraftStep
            draft={draft.draft}
            session={session}
            third={draft.third}
            branch={draft.from.startsWith("copy:") ? (branch?.name ?? null) : null}
            sectionsPerClass={answers.sectionsPerClass}
            already={already}
            firstDay={session.onMskoolFrom}
            onChange={(next, third) => setDraft((d) => (d ? { ...d, touched: true, draft: next, third: third === undefined ? d.third : third } : d))}
            tab={tab}
            onTab={setTab}
            onBack={() => router.push(SCHOOL_URL)}
            onCreated={() => clearWork(session.id)}
          />
        </div>
      </SetupLayer>
    );
  }

  return (
    <SetupLayer width="max-w-[1240px]">
      <div className="grid w-full max-w-[1240px] grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-7">
        <SetupSteps
          current={2}
          after={
            <>
              {t.school.after} <b className="font-semibold text-ink-2">{t.school.afterButton}</b> {t.school.afterEnd}
            </>
          }
        />
        <div className={cn("grid grid-cols-[minmax(0,1fr)] items-start gap-5", source !== "empty" && "xl:grid-cols-[minmax(0,1fr)_300px]")}>
          <Card className="px-5 py-6 sm:px-[30px] sm:py-7">
            <h1 className="mb-1.5 font-heading text-[28px] leading-[1.15] font-semibold tracking-[-.01em]">{S.title}</h1>
            <p className="mb-5 text-[14.5px] text-muted-foreground">{S.lead}</p>
            <Sources value={source} canCopy={branches.length > 0} onChange={setSource} />
            <div className="mt-2">
              {source === "copy" ? (
                <CopyQuestions
                  branches={branches}
                  branch={branch}
                  onBranch={setBranch}
                  left={copied.data?.left ?? []}
                />
              ) : source === "template" ? (
                <TemplateQuestions answers={answers} onChange={setAnswers} />
              ) : (
                <p className="py-5 text-[13.5px] text-ink-2">{S.emptyBody}</p>
              )}
            </div>
            {replaces ? (
              <p className="mt-3 text-[13px] text-ink-2">
                {S.editing}{" "}
                <button type="button" className={btn.link} onClick={open}>
                  {S.openDraft}
                </button>
              </p>
            ) : null}
            {asking ? (
              <ConfirmDialog
                title={S.replaceTitle}
                body={S.replaceBody}
                confirm={S.replaceDo}
                onClose={() => setAsking(false)}
                onConfirm={async () => toDraft()}
              />
            ) : null}
            <div className="mt-3 flex flex-wrap items-center gap-2.5 border-t pt-[18px]">
              <Link href="/setup/start" className={btn.ghost}>
                <ArrowLeftIcon aria-hidden />
                {S.back}
              </Link>
              <span className="flex-1" />
              {source === "empty" ? (
                <Link href="/setup" className={cn(btn.pri, "h-[42px] rounded-[11px] px-[18px] text-sm")}>
                  {S.emptyGo}
                  <ArrowRightIcon aria-hidden />
                </Link>
              ) : (
                <button
                  type="button"
                  className={cn(btn.pri, "h-[42px] rounded-[11px] px-[18px] text-sm")}
                  disabled={!preview}
                  onClick={() => (replaces ? setAsking(true) : toDraft())}
                >
                  {S.next}
                  <ArrowRightIcon aria-hidden />
                </button>
              )}
            </div>
          </Card>
          {source === "empty" ? null : copied.isError && source === "copy" ? (
            <Card className="p-5 text-[13.5px]">
              <p className="mb-3 text-muted-foreground">{errorMessage(copied.error)}</p>
              <button type="button" className={btn.secSm} onClick={() => void copied.refetch().then((r) => r.error && toast.error(errorMessage(r.error)))}>
                {t.retry}
              </button>
            </Card>
          ) : (
            <Makes draft={preview} copying={source === "copy"} />
          )}
        </div>
      </div>
    </SetupLayer>
  );
}

const S = t.school;
const ICONS = { copy: CopyIcon, template: LayoutTemplateIcon, empty: FilePlus2Icon };

/** Where the school starts from: three cards, one picked. */
function Sources({ value, canCopy, onChange }: { value: Source; canCopy: boolean; onChange: (s: Source) => void }) {
  const list: Source[] = canCopy ? ["copy", "template", "empty"] : ["template", "empty"];
  return (
    <div role="radiogroup" aria-label={S.startFrom} className={cn("grid gap-2.5", canCopy ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
      {list.map((key) => {
        const Icon = ICONS[key];
        const on = key === value;
        return (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(key)}
            className={cn(
              "flex items-start gap-3 rounded-xl p-3.5 text-left shadow-[inset_0_0_0_1px_var(--line-strong)] hover:bg-sunk sm:flex-col sm:gap-2.5",
              on && "bg-primary-tint shadow-[inset_0_0_0_2px_var(--primary)] hover:bg-primary-tint",
            )}
          >
            <span className={cn("grid size-8 shrink-0 place-items-center rounded-[9px] bg-neutral-tint text-ink-2", on && "bg-primary text-white")}>
              <Icon className="size-4" aria-hidden />
            </span>
            <span>
              <b className="block text-[14px] font-semibold">{S.sources[key].title}</b>
              <small className="mt-0.5 block text-[12.5px] leading-[1.4] text-muted-foreground">{S.sources[key].body}</small>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function CopyQuestions({
  branches,
  branch,
  onBranch,
  left,
}: {
  branches: CopySource[];
  branch: CopySource | null;
  onBranch: (id: string) => void;
  /** What this branch has that can't come across. */
  left: string[];
}) {
  const { schools } = useActiveContext();
  return (
    <>
      <Row label={S.branch} top>
        <div role="radiogroup" aria-label={S.branch} className="flex max-h-[280px] flex-col gap-1.5 overflow-y-auto p-px">
          {branches.map((b) => (
            <label
              key={b.id}
              className={cn(
                "flex cursor-pointer items-center gap-3 rounded-[10px] px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--line-strong)] hover:bg-sunk",
                b.id === branch?.id && "shadow-[inset_0_0_0_1.5px_var(--primary)]",
              )}
            >
              <input type="radio" name="copy-branch" checked={b.id === branch?.id} onChange={() => onBranch(b.id)} className="size-4 accent-[var(--primary)]" />
              <span className="min-w-0">
                <b className="block truncate text-[13.5px] font-semibold">{branchTitle(schools, b.id) || b.name}</b>
                <small className="text-[12.5px] text-muted-foreground">{S.branchHas(b.classes, b.subjects)}</small>
              </span>
            </label>
          ))}
        </div>
      </Row>
      {left.length ? (
        <div className="mt-3.5 rounded-[10px] bg-caution-tint px-3.5 py-3 text-[13px]">
          <b className="font-semibold">{S.alsoLeft}</b>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {left.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="pt-3.5 text-[13px] text-muted-foreground">{S.notCopied}</p>
    </>
  );
}

const textBox =
  "h-9 w-40 rounded-[10px] bg-card px-3 text-[13.5px] font-semibold text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] outline-none placeholder:font-normal placeholder:text-faint focus-visible:ring-[3px] focus-visible:ring-ring/25";

function TemplateQuestions({ answers: a, onChange }: { answers: TemplateAnswers; onChange: (a: TemplateAnswers) => void }) {
  const set = <K extends keyof TemplateAnswers>(key: K) => (value: TemplateAnswers[K]) => onChange({ ...a, [key]: value });
  const third = a.thirdLanguage;
  return (
    <>
      <datalist id="setup-languages">
        {LANGUAGES.map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
      <Row label={S.board}>
        <Seg<Board>
          label={S.board}
          value={a.board}
          // The usual second language follows the board until the school types its own.
          onChange={(board) => onChange({ ...a, board, secondLanguage: a.secondLanguage === SECOND_LANGUAGE[a.board] ? SECOND_LANGUAGE[board] : a.secondLanguage })}
          options={BOARDS.map((b) => ({ value: b, label: t.boards[b] }))}
        />
      </Row>
      <Row label={S.classes} hint={S.classesHint}>
        <div className="flex items-center gap-2.5 text-muted-foreground">
          <ClassSelect label={S.classesFrom} value={a.from} onChange={(from) => onChange({ ...a, from, to: Math.max(from, a.to) })} />
          {S.to}
          <ClassSelect label={S.classesTo} value={a.to} onChange={(to) => onChange({ ...a, to, from: Math.min(a.from, to) })} />
        </div>
      </Row>
      {bandOf(a.to) === "senior" ? (
        <Row label={S.streams} hint={S.streamsHint}>
          <div role="group" aria-label={S.streams} className="flex flex-wrap gap-2">
            {STREAMS.map((x) => {
              const on = a.streams.includes(x);
              return (
                <button
                  key={x}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set("streams")(STREAMS.filter((y) => (y === x ? !on : a.streams.includes(y))))}
                  className={cn(
                    "inline-flex h-9 items-center gap-1.5 rounded-[10px] px-3 text-[13.5px] font-semibold text-ink-2 shadow-[inset_0_0_0_1px_var(--line-strong)] hover:bg-sunk",
                    on && "bg-primary-tint text-primary-strong shadow-[inset_0_0_0_1.5px_var(--primary)] hover:bg-primary-tint",
                  )}
                >
                  {on ? <CheckIcon className="size-3.5" strokeWidth={2.4} aria-hidden /> : null}
                  {S.streamNames[x]}
                </button>
              );
            })}
          </div>
        </Row>
      ) : null}
      <Row label={S.sections} hint={S.sectionsHint}>
        <div className="flex items-center gap-2.5 text-muted-foreground">
          <span className="inline-flex h-9 items-center rounded-[10px] bg-card shadow-[inset_0_0_0_1px_var(--line-strong)]">
            <button
              type="button"
              aria-label={S.fewerSections}
              disabled={a.sectionsPerClass <= MIN_SECTIONS}
              onClick={() => set("sectionsPerClass")(a.sectionsPerClass - 1)}
              className="grid h-9 w-[34px] place-items-center rounded-l-[10px] text-ink-2 hover:bg-sunk disabled:opacity-40"
            >
              <MinusIcon className="size-[15px]" aria-hidden />
            </button>
            <b className="min-w-7 text-center font-semibold text-foreground" aria-live="polite">
              {a.sectionsPerClass}
            </b>
            <button
              type="button"
              aria-label={S.moreSections}
              disabled={a.sectionsPerClass >= MAX_SECTIONS}
              onClick={() => set("sectionsPerClass")(a.sectionsPerClass + 1)}
              className="grid h-9 w-[34px] place-items-center rounded-r-[10px] text-ink-2 hover:bg-sunk disabled:opacity-40"
            >
              <PlusIcon className="size-[15px]" aria-hidden />
            </button>
          </span>
          {sectionNames(a.sectionsPerClass).join(", ")}
        </div>
      </Row>
      <Row label={S.secondLanguage} hint={S.secondLanguageHint}>
        <input
          list="setup-languages"
          aria-label={S.secondLanguage}
          value={a.secondLanguage}
          maxLength={60}
          onChange={(e) => set("secondLanguage")(e.target.value)}
          className={textBox}
        />
      </Row>
      <Row label={S.thirdLanguage} hint={S.thirdLanguageHint}>
        <div className="flex flex-wrap items-center gap-2.5 text-muted-foreground">
          <Seg
            label={S.thirdLanguage}
            value={third ? "yes" : "no"}
            onChange={(v) => set("thirdLanguage")(v === "yes" ? (third ?? { name: "", from: 6, to: 8 }) : null)}
            options={[
              { value: "no", label: S.no },
              { value: "yes", label: S.yes },
            ]}
          />
          {third ? (
            <span className="flex flex-wrap items-center gap-2.5">
              <input
                list="setup-languages"
                autoFocus={!third.name}
                aria-label={S.whichLanguage}
                placeholder={S.whichLanguage}
                value={third.name}
                maxLength={60}
                onChange={(e) => set("thirdLanguage")({ ...third, name: e.target.value })}
                className={textBox}
              />
              {S.inClasses}
              <ClassSelect label={S.classesFrom} value={third.from} onChange={(from) => set("thirdLanguage")({ ...third, from, to: Math.max(from, third.to) })} />
              {S.to}
              <ClassSelect label={S.classesTo} value={third.to} onChange={(to) => set("thirdLanguage")({ ...third, to, from: Math.min(third.from, to) })} />
            </span>
          ) : null}
        </div>
      </Row>
      <Row label={S.exams} hint={S.examsHint}>
        <Seg label={S.exams} value={a.exams} onChange={set("exams")} options={EXAM_PATTERNS.map((e) => ({ value: e, label: t.exams[e] }))} />
      </Row>
      <Row label={S.classTeachers} hint={S.classTeachersHint} last>
        <Seg
          label={S.classTeachers}
          value={a.classTeachers ? "yes" : "no"}
          onChange={(v) => set("classTeachers")(v === "yes")}
          options={[
            { value: "yes", label: S.yes },
            { value: "no", label: S.no },
          ]}
        />
      </Row>
    </>
  );
}

function Row({ label, hint, last, top, children }: { label: string; hint?: string; last?: boolean; top?: boolean; children: ReactNode }) {
  return (
    <div className={cn("grid gap-x-4 gap-y-2 py-3.5 sm:grid-cols-[200px_minmax(0,1fr)]", top ? "items-start" : "items-center", !last && "border-b")}>
      <div className="text-[13.5px] font-semibold">
        {label}
        {hint ? <small className="mt-0.5 block text-xs font-medium text-muted-foreground">{hint}</small> : null}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** The mockup's `.sel`: a native select dressed as the outlined box with a chevron. */
function ClassSelect({ label, value, onChange }: { label: string; value: number; onChange: (order: number) => void }) {
  return (
    <span className="relative inline-flex">
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-9 appearance-none rounded-[10px] bg-card pr-9 pl-3 text-[13.5px] font-semibold text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] outline-none hover:bg-sunk focus-visible:ring-[3px] focus-visible:ring-ring/25"
      >
        {CLASS_LADDER.map((c) => (
          <option key={c.order} value={c.order}>
            {c.name}
          </option>
        ))}
      </select>
      <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-3 size-[15px] -translate-y-1/2 text-muted-foreground" aria-hidden />
    </span>
  );
}

/** "We'll draft", or "Comes across" for a copy: live counts. */
function Makes({ draft, copying }: { draft: TemplateDraft | null; copying: boolean }) {
  const M = t.makes;
  if (!draft) {
    return (
      <Card className="space-y-3 p-5" aria-label={S.loadingBranch}>
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-24 w-full" />
      </Card>
    );
  }
  const n = counts(draft);
  const ends = rangeEnds(draft);
  const rows: { n: number; label: string }[] = [
    { n: n.classes, label: M.classes(ends.from, ends.to) },
    { n: n.sections, label: M.sections(n.sections) },
    { n: n.subjects, label: M.subjects(n.subjects) },
    { n: n.terms, label: M.terms(n.terms) },
    ...(draft.calendar.days.length ? [{ n: draft.calendar.days.length, label: M.holidays(draft.calendar.days.length) }] : []),
    { n: 1, label: M.grading(draft.grading.name) },
    ...(draft.fees.plans.length ? [{ n: draft.fees.plans.length, label: M.feePlans(draft.fees.plans.length) }] : []),
  ];
  return (
    <Card className="sticky top-6 p-5">
      <h4 className="mb-1 text-[13px] font-semibold tracking-[.05em] text-muted-foreground uppercase">{copying ? M.copyHeading : M.heading}</h4>
      <ul className="mt-3 flex flex-col gap-[9px]" aria-live="polite">
        {rows.map((r, i) => (
          <li key={i} className="flex items-baseline gap-2.5">
            <b className="min-w-[34px] text-right font-heading text-[20px] font-semibold">{r.n}</b>
            <span className="text-ink-2">{r.label}</span>
          </li>
        ))}
      </ul>
      {copying ? null : <div className="mt-3.5 border-t pt-3 text-[12.5px] text-muted-foreground">{M.note}</div>}
    </Card>
  );
}

function Loading() {
  return (
    <div className="grid w-full max-w-[1240px] grid-cols-[minmax(0,1fr)] items-start gap-7 lg:grid-cols-[220px_minmax(0,1fr)]">
      <div className="space-y-3">
        <Skeleton className="h-6 w-44" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
      <Card className="space-y-4 px-[30px] py-7">
        <Skeleton className="h-8 w-80" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-64 w-full" />
      </Card>
      <Card className="space-y-3 p-5">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-24 w-full" />
      </Card>
    </div>
  );
}
