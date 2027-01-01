"use client";

import { GRADING_PRESETS, gradingPreset, passRuleName, type DraftSubjectType, type GradingPreset, type TemplateDraft } from "@repo/contracts/setup-template";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Switch } from "@/features/academics/desk/ui";
import { btn } from "@/features/fees/desk/ui";
import { setupCopy } from "@/features/exams/desk/setup/copy";
import { cn } from "@/lib/utils";

import { Seg } from "../shared/ui";

import { templateCopy as t } from "./copy";
import { Box, Have, Info, KeptName, NumberBox, Pick, addBtn, binBtn, cell, head, inputCls } from "./draft-bits";
import {
  addGrade,
  addTerm,
  addType,
  countTerm,
  countingSubjects,
  finishedTerms,
  freshTypeName,
  gradeRange,
  leaveOutTerm,
  removeGrade,
  removeTerm,
  removeType,
  renameType,
  setSubjectType,
  termProblems,
  toggleMustPass,
  typeOfSubject,
  updateGrade,
  updatePassRule,
  updateTerm,
  updateType,
  type Edit,
} from "./logic";

/**
 * The draft's smaller tabs: subject types, terms, and results (how much each
 * term counts, grades, passing). Everything on them can be changed before it's created. Where the
 * school already has its own, the tab says so instead of taking edits that
 * creating would ignore.
 */

const D = t.draft;
type Change = (draft: TemplateDraft) => void;

// --------------------------------------------------------------------- terms

export function TermsTab({
  draft,
  have,
  onChange,
}: {
  draft: TemplateDraft;
  have: boolean;
  onChange: Change;
}) {
  if (have) {
    return (
      <div className="pt-2">
        <Have text={D.haveTerms} href="/terms" link={D.openTerms} />
      </div>
    );
  }
  const problems = termProblems(draft);
  const one = draft.terms.length === 1;
  return (
    <div className="max-w-[760px] pt-5">
      <Box title={D.terms} note={D.termsNote}>
        <table className="w-full border-collapse text-[13px]">
          <thead className="max-sm:hidden">
            <tr>
              <th className={head}>{D.termName}</th>
              <th className={head}>{D.starts}</th>
              <th className={head}>{D.ends}</th>
              <th className="w-9" />
            </tr>
          </thead>
          <tbody>
            {draft.terms.map((term, i) => (
              <tr
                key={i}
                className="max-sm:grid max-sm:grid-cols-[1fr_1fr_auto] max-sm:gap-x-2 max-sm:border-b max-sm:py-2 max-sm:[&>td]:border-0 max-sm:[&>td]:py-1 max-sm:[&>td]:pr-0"
              >
                <td className={cn(cell, "max-sm:col-span-2")}>
                  <input
                    aria-label={D.termNameLabel(i)}
                    value={term.name}
                    maxLength={100}
                    onChange={(e) => onChange(updateTerm(draft, i, { name: e.target.value }))}
                    className={cn(inputCls, "w-full font-semibold")}
                  />
                </td>
                <td className={cn(cell, "max-sm:order-2")}>
                  <input
                    type="date"
                    aria-label={`${term.name} ${D.starts}`}
                    value={term.startDate}
                    onChange={(e) => onChange(updateTerm(draft, i, { startDate: e.target.value }))}
                    className={cn(inputCls, "w-full sm:w-[132px]")}
                  />
                </td>
                <td className={cn(cell, "max-sm:order-2")}>
                  <input
                    type="date"
                    aria-label={`${term.name} ${D.ends}`}
                    value={term.endDate}
                    onChange={(e) => onChange(updateTerm(draft, i, { endDate: e.target.value }))}
                    className={cn(inputCls, "w-full sm:w-[132px]")}
                  />
                </td>
                <td className="border-b text-right max-sm:order-1">
                  <button
                    type="button"
                    className={cn(binBtn, one && "invisible")}
                    title={D.removeTerm(term.name)}
                    aria-label={D.removeTerm(term.name)}
                    onClick={() => onChange(removeTerm(draft, i))}
                  >
                    <Trash2Icon aria-hidden />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button type="button" className={addBtn} disabled={draft.terms.length >= 6} onClick={() => onChange(addTerm(draft))}>
          <PlusIcon aria-hidden />
          {D.addTerm}
        </button>
        {problems.badDates ? <Info>{D.badDates}</Info> : problems.overlap ? <Info>{D.overlap}</Info> : null}
      </Box>
    </div>
  );
}

// ------------------------------------------------------- results and grading

/** How much each term counts in the final result. A result question, so it sits here and not with the terms' dates. */
function FinalResult({ draft, firstDay, onChange }: { draft: TemplateDraft; firstDay: string | null; onChange: Change }) {
  const problems = termProblems(draft);
  const one = draft.terms.length < 2;
  const over = finishedTerms(draft, firstDay);
  const counted = draft.terms.filter((term) => term.weightage > 0).length;
  const waiting = draft.terms.filter((term, i) => over[i] && term.weightage > 0).map((term) => term.name);
  return (
    <Box title={D.finalResult} note={one ? undefined : D.finalNote}>
      {one ? (
        <p className="text-[13px]">{D.oneTerm}</p>
      ) : (
        <ul className="space-y-1.5 text-[13px]">
          {draft.terms.map((term, i) => (
            <li key={i} className="flex items-center justify-between gap-3">
              <span className="min-w-0 flex-1">
                <span className={cn("block truncate", over[i] && term.weightage === 0 && "text-muted-foreground")}>{term.name}</span>
                {!over[i] ? null : term.weightage === 0 ? (
                  <span className="text-[12.5px] text-muted-foreground">
                    {D.leftOut} ·{" "}
                    <button type="button" className={btn.link} onClick={() => onChange(countTerm(draft, i))}>
                      {D.countIt}
                    </button>
                  </span>
                ) : counted > 1 ? (
                  <button type="button" className={cn(btn.link, "text-[12.5px]")} aria-label={D.leaveOutLabel(term.name)} onClick={() => onChange(leaveOutTerm(draft, i))}>
                    {D.leaveOut}
                  </button>
                ) : null}
              </span>
              <span className="whitespace-nowrap">
                <input
                  type="number"
                  inputMode="numeric"
                  aria-label={`${term.name} %`}
                  min={0}
                  max={100}
                  value={term.weightage}
                  onChange={(e) => onChange(updateTerm(draft, i, { weightage: Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0))) }))}
                  className={cn(inputCls, "w-16 text-right tabular-nums")}
                />
                <span className="ml-1 text-muted-foreground">%</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {problems.weightOff ? <Info>{D.weightSum(problems.sum)}</Info> : null}
      {!one && waiting.length > 0 ? <Info calm>{D.finishedTerms(waiting.join(", "))}</Info> : null}
    </Box>
  );
}


const PRESETS = Object.keys(GRADING_PRESETS) as GradingPreset[];
const presetKey = (g: TemplateDraft["grading"]) => PRESETS.find((k) => JSON.stringify(gradingPreset(k)) === JSON.stringify(g));

export function GradingTab({
  draft,
  haveTerms,
  haveScale,
  haveRule,
  firstDay,
  onChange,
}: {
  draft: TemplateDraft;
  haveTerms: boolean;
  haveScale: boolean;
  haveRule: boolean;
  /** The school's first day on mskool, when it joined partway. */
  firstDay: string | null;
  onChange: Change;
}) {
  const g = draft.grading;
  const C = D.gradeCols;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 pt-5 lg:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
      <Box title={D.grading} note={haveScale ? undefined : D.gradingNote}>
        {haveScale ? (
          <Have text={D.haveGrading} href="/exams/setup?tab=scales" link={D.openGrading} />
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2.5">
              <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
                {D.gradingName}
                <input
                  value={g.name}
                  maxLength={100}
                  onChange={(e) => onChange({ ...draft, grading: { ...g, name: e.target.value } })}
                  className={cn(inputCls, "w-48 font-semibold")}
                />
              </label>
              <span className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
                {D.gradingStart}
                <Seg<GradingPreset>
                  label={D.gradingStart}
                  value={presetKey(g)}
                  onChange={(k) => onChange({ ...draft, grading: gradingPreset(k) })}
                  options={PRESETS.map((k) => ({ value: k, label: GRADING_PRESETS[k].name }))}
                />
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] border-collapse text-[13px]">
                <thead>
                  <tr>
                    <th className={head}>{C.grade}</th>
                    <th className={head}>{C.from}</th>
                    <th className={head}>{C.range}</th>
                    <th className={head}>{C.point}</th>
                    <th className={head}>{C.words}</th>
                    <th className="w-9" />
                  </tr>
                </thead>
                <tbody>
                  {g.bands.map((b, i) => {
                    const lowest = i === g.bands.length - 1;
                    const name = b.gradeLabel || `${i + 1}`;
                    return (
                      <tr key={i}>
                        <td className={cell}>
                          <input
                            aria-label={`${C.grade} ${i + 1}`}
                            value={b.gradeLabel}
                            maxLength={10}
                            onChange={(e) => onChange(updateGrade(draft, i, { gradeLabel: e.target.value }))}
                            className={cn(inputCls, "w-16 font-semibold")}
                          />
                        </td>
                        <td className={cn(cell, "whitespace-nowrap")}>
                          <input
                            type="number"
                            inputMode="decimal"
                            min={0}
                            max={99}
                            disabled={lowest}
                            aria-label={`${name} ${C.from}`}
                            value={b.minMarks}
                            onChange={(e) => onChange(updateGrade(draft, i, { minMarks: Math.max(0, Math.min(99.99, Number(e.target.value) || 0)) }))}
                            className={cn(inputCls, "w-16 text-right tabular-nums disabled:bg-sunk disabled:text-muted-foreground")}
                          />
                          <span className="ml-1 text-muted-foreground">%</span>
                        </td>
                        <td className={cn(cell, "whitespace-nowrap text-muted-foreground tabular-nums")}>{gradeRange(draft, i)}</td>
                        <td className={cell}>
                          <input
                            type="number"
                            inputMode="decimal"
                            min={0}
                            max={100}
                            placeholder="–"
                            aria-label={`${name} ${C.point}`}
                            value={b.gradePoint ?? ""}
                            onChange={(e) =>
                              onChange(updateGrade(draft, i, { gradePoint: e.target.value === "" ? null : Math.max(0, Math.min(100, Number(e.target.value) || 0)) }))
                            }
                            className={cn(inputCls, "w-16 text-right tabular-nums")}
                          />
                        </td>
                        <td className={cell}>
                          <input
                            aria-label={`${name} ${C.words}`}
                            value={b.descriptor}
                            maxLength={100}
                            onChange={(e) => onChange(updateGrade(draft, i, { descriptor: e.target.value }))}
                            className={cn(inputCls, "w-full min-w-28")}
                          />
                        </td>
                        <td className="border-b text-right">
                          <button
                            type="button"
                            className={cn(binBtn, g.bands.length === 1 && "invisible")}
                            title={D.removeGrade(b.gradeLabel)}
                            aria-label={D.removeGrade(b.gradeLabel)}
                            onClick={() => onChange(removeGrade(draft, i))}
                          >
                            <Trash2Icon aria-hidden />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <button type="button" className={addBtn} disabled={g.bands.length >= 20} onClick={() => onChange(addGrade(draft))}>
              <PlusIcon aria-hidden />
              {D.addGrade}
            </button>
          </>
        )}
      </Box>

      <div className="space-y-4">
        {haveTerms ? (
          <Box title={D.finalResult}>
            <Have text={D.haveFinal} href="/exams/setup?tab=made" link={D.openFinal} />
          </Box>
        ) : (
          <FinalResult draft={draft} firstDay={firstDay} onChange={onChange} />
        )}
      </div>

      <div className="min-w-0 lg:col-span-2">
        <Box title={D.passing} note={haveRule ? undefined : D.passingNote}>
          {haveRule ? <Have text={D.haveRule} href="/exams/setup?tab=rules" link={D.openRules} /> : <Passing draft={draft} onChange={onChange} />}
        </Box>
      </div>
    </div>
  );
}

const R = setupCopy.rules;

/** The pass rule, with every field Exam setup has for one. */
function Passing({ draft, onChange }: { draft: TemplateDraft; onChange: Change }) {
  const p = draft.passRule;
  const set = (patch: Partial<TemplateDraft["passRule"]>) => onChange(updatePassRule(draft, patch));
  return (
    <div className="space-y-5 text-[13px]">
      <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
        <RuleField label={R.name}>
          <input
            aria-label={`${D.passing}: ${R.name}`}
            value={p.name}
            maxLength={100}
            placeholder={passRuleName(p)}
            onChange={(e) => set({ name: e.target.value })}
            className={cn(inputCls, "w-full placeholder:font-normal placeholder:text-faint")}
          />
        </RuleField>
        <RuleField label={R.subjectPass} hint={R.subjectPassHelp}>
          <NumberBox label={R.subjectPass} value={p.percent} max={100} onChange={(percent) => set({ percent })} className="w-24" />
        </RuleField>
        <RuleField label={R.minSubjects} hint={R.minSubjectsHelp}>
          <NumberBox label={R.minSubjects} whole value={p.minSubjects} max={30} onChange={(n) => set({ minSubjects: n || null })} className="w-24" />
        </RuleField>
        <RuleField label={R.overallMin} hint={D.blankNone}>
          <NumberBox label={R.overallMin} value={p.overallPercent} max={100} onChange={(overallPercent) => set({ overallPercent })} className="w-24" />
        </RuleField>
      </div>

      <RuleField label={R.mustPass} hint={D.mustPassHint}>
        <div className="flex flex-wrap gap-1.5">
          {countingSubjects(draft).map((s) => {
            const on = p.mustPass.includes(s);
            return (
              <button
                key={s}
                type="button"
                aria-pressed={on}
                onClick={() => onChange(toggleMustPass(draft, s))}
                className={cn(
                  "h-7 rounded-lg px-2.5 text-[12.5px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line-strong)] hover:bg-sunk",
                  on && "bg-primary-tint font-semibold text-primary-strong shadow-none hover:bg-primary-tint",
                )}
              >
                {s}
              </button>
            );
          })}
        </div>
      </RuleField>

      <div className="grid gap-x-10 gap-y-4 border-t pt-4 sm:grid-cols-2">
        <div className="space-y-3">
          <Toggle label={R.grace} on={p.grace !== null} onChange={(on) => set({ grace: on ? { perSubject: 5, total: 10 } : null })} />
          {p.grace ? (
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              <label className="flex items-center gap-2 text-muted-foreground">
                {R.gracePer}
                <NumberBox label={R.gracePer} value={p.grace.perSubject} max={999} onChange={(n) => set({ grace: { ...p.grace!, perSubject: n ?? 0 } })} className="w-16" />
              </label>
              <label className="flex items-center gap-2 text-muted-foreground">
                {R.graceTotal}
                <NumberBox label={R.graceTotal} value={p.grace.total} max={999} onChange={(n) => set({ grace: { ...p.grace!, total: n ?? 0 } })} className="w-16" />
              </label>
            </div>
          ) : null}
          <Toggle label={R.absentFails} on={p.absentFailsPaper} onChange={(absentFailsPaper) => set({ absentFailsPaper })} />
          <Toggle label={R.exemptLeaves} on={p.exemptLeavesFullMarks} onChange={(exemptLeavesFullMarks) => set({ exemptLeavesFullMarks })} />
        </div>
        <RuleField label={R.failingGrades} hint={R.failingGradesHelp}>
          <GradeList value={p.failingGrades} onChange={(failingGrades) => set({ failingGrades })} />
        </RuleField>
      </div>
    </div>
  );
}

function RuleField({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-[12.5px] font-semibold">{label}</p>
      {children}
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="font-medium">{label}</span>
      <Switch label={label} on={on} onChange={onChange} />
    </div>
  );
}

/** "D, E": what's typed stays as typed, so a comma can be. */
function GradeList({ value, onChange }: { value: string[]; onChange: (grades: string[]) => void }) {
  const [text, setText] = useState(value.join(", "));
  return (
    <input
      aria-label={R.failingGrades}
      placeholder="E"
      maxLength={120}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const grades = e.target.value.split(",").map((g) => g.trim().toUpperCase().slice(0, 10));
        onChange([...new Set(grades.filter(Boolean))].slice(0, 20));
      }}
      className={cn(inputCls, "w-full placeholder:font-normal placeholder:text-faint")}
    />
  );
}

// ------------------------------------------------------------- subject types

const E = setupCopy.types;

/** Subject types, asked the way Exam setup asks: how it's entered, number or grade, and whether it counts. */
export function TypesTab({ draft, onChange, run }: { draft: TemplateDraft; onChange: Change; run: (edit: Edit) => void }) {
  const T = D.types;
  const [fresh, setFresh] = useState<string | null>(null);
  const typeOptions = draft.subjectTypes.map((x) => ({ value: x.name, label: x.name }));
  const add = () => {
    const name = freshTypeName(draft);
    setFresh(name);
    run(addType(draft, name));
  };
  return (
    <div className="space-y-4 pt-5">
      <Box title={T.title} note={T.lead}>
        <table className="w-full border-collapse text-[13px]">
          <thead className="max-lg:hidden">
            <tr>
              <th className={head}>{E.name}</th>
              <th className={head}>{E.entered}</th>
              <th className={head}>{E.marks}</th>
              <th className={head}>{E.counts}</th>
              <th className="w-9" />
            </tr>
          </thead>
          <tbody>
            {draft.subjectTypes.map((x) => {
              const set = (patch: Partial<DraftSubjectType>) => onChange(updateType(draft, x.name, patch));
              return (
                <tr
                  key={x.name}
                  className="max-lg:grid max-lg:grid-cols-[1fr_auto] max-lg:items-center max-lg:gap-x-3 max-lg:border-b max-lg:py-2.5 max-lg:[&>td]:border-0 max-lg:[&>td]:py-1 max-lg:[&>td]:pr-0"
                >
                  <td className={cell}>
                    <KeptName name={x.name} label={T.rename(x.name)} autoFocus={x.name === fresh} onRename={(name) => run(renameType(draft, x.name, name))} />
                  </td>
                  <Answer label={E.entered}>
                    <Seg
                      label={`${x.name}: ${E.entered}`}
                      value={x.entered}
                      onChange={(entered) => set({ entered })}
                      options={(["exam", "term_grade"] as const).map((v) => ({ value: v, label: E.enteredOpts[v] }))}
                    />
                  </Answer>
                  <Answer label={E.marks}>
                    <Seg
                      label={`${x.name}: ${E.marks}`}
                      value={x.marks}
                      onChange={(marks) => set({ marks })}
                      options={(["number", "grade"] as const).map((v) => ({ value: v, label: E.marksOpts[v] }))}
                    />
                  </Answer>
                  <Answer label={E.counts}>
                    {x.marks === "grade" ? (
                      <span className="text-[12.5px] text-muted-foreground">{T.gradeNo}</span>
                    ) : (
                      <Seg
                        label={`${x.name}: ${E.counts}`}
                        value={x.counts ? "yes" : "no"}
                        onChange={(v) => set({ counts: v === "yes" })}
                        options={(["yes", "no"] as const).map((v) => ({ value: v, label: E.countsOpts[v] }))}
                      />
                    )}
                  </Answer>
                  <td className="border-b text-right max-lg:col-start-2 max-lg:row-start-1">
                    <button
                      type="button"
                      className={cn(binBtn, draft.subjectTypes.length === 1 && "invisible")}
                      title={T.remove(x.name)}
                      aria-label={T.remove(x.name)}
                      onClick={() => onChange(removeType(draft, x.name))}
                    >
                      <Trash2Icon aria-hidden />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <button type="button" className={addBtn} onClick={add}>
            <PlusIcon aria-hidden />
            {E.add}
          </button>
          <p className="mt-2.5 text-[12.5px] text-muted-foreground">{T.keep}</p>
        </div>
      </Box>

      <Box title={T.subjects}>
        <ul className="grid gap-x-8 sm:grid-cols-2 xl:grid-cols-3">
          {draft.subjects.map((s) => (
            <li key={s} className="flex items-center gap-3 border-b py-1.5 text-[13px]">
              <span className="min-w-0 flex-1">
                <b className="block truncate font-semibold">{s}</b>
                <small className="text-xs text-muted-foreground">{T.inClasses(draft.classes.filter((c) => c.subjects.includes(s)).length)}</small>
              </span>
              <Pick label={T.typeFor(s)} value={typeOfSubject(draft, s)} options={typeOptions} onChange={(type) => onChange(setSubjectType(draft, s, type))} className="w-[50%]" />
            </li>
          ))}
        </ul>
      </Box>
    </div>
  );
}

/** One of the three answers: a column on a wide screen, a labelled line on a narrow one. */
function Answer({ label, children }: { label: string; children: ReactNode }) {
  return (
    <td className={cn(cell, "max-lg:col-span-2 max-lg:flex max-lg:flex-wrap max-lg:items-center max-lg:justify-between max-lg:gap-x-3")}>
      <span className="text-[12.5px] text-muted-foreground lg:hidden">{label}</span>
      {children}
    </td>
  );
}
