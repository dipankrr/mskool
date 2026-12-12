"use client";

import {
  BOARDS,
  CLASS_LADDER,
  DEFAULT_TEMPLATE_ANSWERS,
  EXAM_PATTERNS,
  THIRD_LANGUAGES,
  buildTemplateDraft,
  sectionNames,
  type Board,
  type TemplateAnswers,
  type TemplateDraft,
} from "@repo/contracts/setup-template";
import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { ArrowLeftIcon, ArrowRightIcon, ChevronDownIcon, MinusIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";

import { Card, Skeleton, btn } from "@/features/fees/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { SetupLayer, SetupLoadError, SetupNoSession, SetupSteps, Seg } from "../shared/ui";

import { templateCopy as t } from "./copy";
import { DraftStep } from "./draft-step";
import { MAX_SECTIONS, MIN_SECTIONS, counts, rangeEnds, thirdLanguageSubject } from "./logic";

/**
 * SCHOOL TEMPLATE steps of setup (ADR-087). Mockup:
 * docs/design/web/prototype/setup-v4.html, frames "school" and "draft".
 *
 * Step 2 asks what the school looks like; step 3 shows the draft those
 * answers make, to change and then create in one go. Everything stays in
 * memory until "Create all of it": leaving loses nothing that was saved.
 */
export function TemplatePage() {
  const { scopeArgs, has } = useActiveContext();
  const status = trpc.setup.status.useQuery(scopeArgs(), { enabled: has("academic_year:create"), staleTime: 60_000 });

  let body: ReactNode;
  if (status.isPending) body = <Loading />;
  else if (status.isError || !status.data) body = <SetupLoadError onRetry={() => void status.refetch()} message={status.error ? errorMessage(status.error) : null} />;
  else if (!status.data.session) body = <SetupNoSession />;
  else return <Flow key={status.data.session.id} status={status.data} session={status.data.session} />;

  return <SetupLayer width="max-w-[1240px]">{body}</SetupLayer>;
}

type Status = inferRouterOutputs<AppRouter>["setup"]["status"];
type Session = NonNullable<Status["session"]>;

function Flow({ status, session }: { status: Status; session: Session }) {
  const { schools, schoolId } = useActiveContext();
  // Answered here before, else the board on the school's own record.
  const stored = status.answers.template ?? (schools.find((s) => s.id === schoolId) as { board?: string } | undefined)?.board;
  const [answers, setAnswers] = useState<TemplateAnswers>(() => ({
    ...DEFAULT_TEMPLATE_ANSWERS,
    board: (BOARDS as readonly string[]).includes(stored ?? "") ? (stored as Board) : DEFAULT_TEMPLATE_ANSWERS.board,
  }));
  const [step, setStep] = useState<"school" | "draft">("school");
  // The draft keeps its edits while the answers it was made from stay the same.
  const [draft, setDraft] = useState<{ from: string; draft: TemplateDraft; third: string | null } | null>(null);

  const preview = useMemo(() => buildTemplateDraft(answers, session), [answers, session]);

  const toDraft = () => {
    const from = JSON.stringify(answers);
    if (draft?.from !== from) setDraft({ from, draft: preview, third: thirdLanguageSubject(answers, session) });
    setStep("draft");
    document.querySelector("[data-setup-layer]")?.scrollTo({ top: 0 });
  };

  if (step === "draft" && draft) {
    return (
      <SetupLayer width="max-w-[1320px]">
        <div className="grid w-full max-w-[1320px] grid-cols-[minmax(0,1fr)] items-start gap-5 lg:gap-7 xl:grid-cols-[240px_minmax(0,1fr)]">
          <SetupSteps current={3} after={t.draft.after} />
          <DraftStep
            draft={draft.draft}
            third={draft.third}
            sectionsPerClass={answers.sectionsPerClass}
            termOneLater={status.answers.examHeld === "yes" && status.answers.termOneMarks === "later"}
            termOneNever={status.answers.examHeld === "yes" && status.answers.termOneMarks === "never"}
            onChange={(next, third) => setDraft((d) => (d ? { ...d, draft: next, third: third === undefined ? d.third : third } : d))}
            onBack={() => setStep("school")}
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
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
          <SchoolCard answers={answers} onChange={setAnswers} onNext={toDraft} />
          <Makes draft={preview} />
        </div>
      </div>
    </SetupLayer>
  );
}

function SchoolCard({ answers: a, onChange, onNext }: { answers: TemplateAnswers; onChange: (a: TemplateAnswers) => void; onNext: () => void }) {
  const set = <K extends keyof TemplateAnswers>(key: K) => (value: TemplateAnswers[K]) => onChange({ ...a, [key]: value });
  const S = t.school;
  return (
    <Card className="px-5 py-6 sm:px-[30px] sm:py-7">
      <h1 className="mb-1.5 font-heading text-[28px] leading-[1.15] font-semibold tracking-[-.01em]">{S.title}</h1>
      <p className="mb-[22px] text-[14.5px] text-muted-foreground">{S.lead}</p>

      <Row label={S.board}>
        <Seg<Board> label={S.board} value={a.board} onChange={set("board")} options={BOARDS.map((b) => ({ value: b, label: t.boards[b] }))} />
      </Row>
      <Row label={S.classes} hint={S.classesHint}>
        <div className="flex items-center gap-2.5 text-muted-foreground">
          <ClassSelect
            label={S.classesFrom}
            value={a.from}
            onChange={(from) => onChange({ ...a, from, to: Math.max(from, a.to) })}
          />
          {S.to}
          <ClassSelect label={S.classesTo} value={a.to} onChange={(to) => onChange({ ...a, to, from: Math.min(a.from, to) })} />
        </div>
      </Row>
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
      {/* Only asked when Classes 6 to 8 are in the range: it goes only into those. */}
      {Math.min(a.from, a.to) <= 8 && Math.max(a.from, a.to) >= 6 ? (
        <Row label={S.thirdLanguage} hint={S.thirdLanguageHint}>
          <Seg
            label={S.thirdLanguage}
            value={a.thirdLanguage}
            onChange={set("thirdLanguage")}
            options={THIRD_LANGUAGES.map((l) => ({ value: l, label: t.thirdLanguages[l] }))}
          />
        </Row>
      ) : null}
      <Row label={S.exams}>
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

      <div className="mt-3 flex flex-wrap items-center gap-2.5 border-t pt-[18px]">
        <Link href="/setup/start" className={btn.ghost}>
          <ArrowLeftIcon aria-hidden />
          {S.back}
        </Link>
        <span className="flex-1" />
        <Link href="/setup" className={cn(btn.link, "mr-3 text-[13.5px]")}>
          {S.startEmpty}
        </Link>
        <button type="button" className={cn(btn.pri, "h-[42px] rounded-[11px] px-[18px] text-sm")} onClick={onNext}>
          {S.next}
          <ArrowRightIcon aria-hidden />
        </button>
      </div>
    </Card>
  );
}

function Row({ label, hint, last, children }: { label: string; hint?: string; last?: boolean; children: ReactNode }) {
  return (
    <div className={cn("grid items-center gap-x-4 gap-y-2 py-3.5 sm:grid-cols-[200px_minmax(0,1fr)]", !last && "border-b")}>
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

/** "We'll draft": live counts from the answers. */
function Makes({ draft }: { draft: TemplateDraft }) {
  const n = counts(draft);
  const ends = rangeEnds(draft);
  const M = t.makes;
  const rows: { n: number; label: string }[] = [
    { n: n.classes, label: M.classes(ends.from, ends.to) },
    { n: n.sections, label: M.sections(n.sections) },
    { n: n.subjects, label: M.subjects(n.subjects) },
    { n: n.terms, label: M.terms(n.terms, draft.terms.map((term) => term.weightage).join(" / ")) },
    { n: 1, label: M.grading },
  ];
  return (
    <Card className="sticky top-6 p-5">
      <h4 className="mb-1 text-[13px] font-semibold tracking-[.05em] text-muted-foreground uppercase">{M.heading}</h4>
      <ul className="mt-3 mb-3.5 flex flex-col gap-[9px]" aria-live="polite">
        {rows.map((r) => (
          <li key={r.label.split(",")[0]} className="flex items-baseline gap-2.5">
            <b className="min-w-[34px] text-right font-heading text-[20px] font-semibold">{r.n}</b>
            <span className="text-ink-2">{r.label}</span>
          </li>
        ))}
      </ul>
      <div className="border-t pt-3 text-[12.5px] text-muted-foreground">{M.note}</div>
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
