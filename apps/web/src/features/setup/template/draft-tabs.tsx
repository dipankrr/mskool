"use client";

import { GRADING_PRESETS, SUBJECT_KINDS, gradingPreset, type GradingPreset, type SubjectKind, type TemplateDraft } from "@repo/contracts/setup-template";
import { ChevronDownIcon, InfoIcon, PlusIcon, Trash2Icon } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { btn } from "@/features/fees/desk/ui";
import { cn } from "@/lib/utils";

import { Seg } from "../shared/ui";

import { templateCopy as t } from "./copy";
import {
  addGrade,
  addTerm,
  addType,
  gradeRange,
  removeGrade,
  removeTerm,
  removeType,
  renameType,
  setSubjectType,
  setTypeKind,
  termProblems,
  typeOfSubject,
  updateGrade,
  updateTerm,
  type Edit,
} from "./logic";

/**
 * The draft's tabs after the class grid: terms, grading and passing, subject
 * types. Everything on them can be changed before it's created. Where the
 * school already has its own, the tab says so instead of taking edits that
 * creating would ignore.
 */

const D = t.draft;
type Change = (draft: TemplateDraft) => void;

const inputCls =
  "h-8 rounded-lg bg-card px-2 text-[13px] font-medium text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25";
const cell = "border-b py-[7px] align-middle pr-2";
const head = "pb-1.5 pr-2 text-left text-xs font-semibold text-muted-foreground";
const addBtn =
  "mt-2.5 inline-flex items-center gap-1 rounded-[7px] px-2 py-1 text-[12.5px] font-semibold text-primary-strong hover:bg-primary-tint disabled:opacity-40 [&_svg]:size-[13px]";
const binBtn = cn(btn.iconSm, "text-muted-foreground hover:bg-danger-tint hover:text-danger");

function Box({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <div className="rounded-xl px-[18px] py-4 shadow-[inset_0_0_0_1px_var(--border)]">
      <h4 className="text-[13.5px] font-semibold">{title}</h4>
      {note ? <p className="mt-0.5 text-[12.5px] text-muted-foreground">{note}</p> : null}
      <div className="mt-3">{children}</div>
    </div>
  );
}

export function Info({ calm, children }: { calm?: boolean; children: ReactNode }) {
  return (
    <div className={cn("mt-3.5 flex gap-2.5 rounded-[11px] px-3.5 py-3 text-[13px]", calm ? "bg-sunk text-ink-2" : "bg-caution-tint text-[#7A2E0E]")}>
      <InfoIcon className={cn("mt-px size-[15px] shrink-0", calm ? "text-muted-foreground" : "text-caution")} aria-hidden />
      <span>{children}</span>
    </div>
  );
}

/** The school has its own already: say where to change it. */
function Have({ text, href, link }: { text: string; href: string; link: string }) {
  return (
    <Info calm>
      {text}{" "}
      <Link href={href} className={btn.link}>
        {link}
      </Link>
    </Info>
  );
}

// --------------------------------------------------------------------- terms

export function TermsTab({
  draft,
  have,
  termOneLater,
  termOneNever,
  onChange,
}: {
  draft: TemplateDraft;
  have: boolean;
  termOneLater: boolean;
  termOneNever: boolean;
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
              <th className={cn(head, "text-right")}>{D.weightage}</th>
              <th className="w-9" />
            </tr>
          </thead>
          <tbody>
            {draft.terms.map((term, i) => (
              <tr
                key={i}
                className="max-sm:grid max-sm:grid-cols-[1fr_1fr_auto] max-sm:gap-x-2 max-sm:border-b max-sm:py-2 max-sm:[&>td]:border-0 max-sm:[&>td]:py-1 max-sm:[&>td]:pr-0"
              >
                <td className={cell}>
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
                <td className={cn(cell, "text-right whitespace-nowrap max-sm:order-1")}>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={100}
                    aria-label={`${term.name} ${D.weightage}`}
                    value={term.weightage}
                    onChange={(e) => onChange(updateTerm(draft, i, { weightage: Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0))) }))}
                    className={cn(inputCls, "w-16 text-right tabular-nums")}
                  />
                  <span className="ml-1 text-muted-foreground">%</span>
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
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <button type="button" className={addBtn} disabled={draft.terms.length >= 6} onClick={() => onChange(addTerm(draft))}>
            <PlusIcon aria-hidden />
            {D.addTerm}
          </button>
          <p className="mt-2.5 text-[13px] text-muted-foreground">
            {D.finalResult}: {termOneNever ? D.termOneNever : draft.terms.map((term) => `${term.name} ${term.weightage}%`).join(" · ")}
          </p>
        </div>
        {problems.weightOff && !termOneNever ? <Info>{D.weightSum(problems.sum)}</Info> : null}
        {problems.badDates ? <Info>{D.badDates}</Info> : problems.overlap ? <Info>{D.overlap}</Info> : null}
        {termOneLater ? <Info calm>{D.termOneLater}</Info> : null}
      </Box>
    </div>
  );
}

// --------------------------------------------------------- grading and passing

const PRESETS = Object.keys(GRADING_PRESETS) as GradingPreset[];
const presetKey = (g: TemplateDraft["grading"]) => PRESETS.find((k) => JSON.stringify(gradingPreset(k)) === JSON.stringify(g));

export function GradingTab({ draft, haveScale, haveRule, onChange }: { draft: TemplateDraft; haveScale: boolean; haveRule: boolean; onChange: Change }) {
  const g = draft.grading;
  const C = D.gradeCols;
  const p = draft.passRule;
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

      <Box title={D.passing}>
        {haveRule ? (
          <Have text={D.haveRule} href="/exams/setup?tab=rules" link={D.openRules} />
        ) : (
          <div className="space-y-2.5 text-[13px]">
            {p.percent === null ? (
              <p>{D.passPapers}</p>
            ) : (
              <label className="flex items-center justify-between gap-3">
                {D.passMark}
                <span className="whitespace-nowrap">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={100}
                    value={p.percent}
                    onChange={(e) => onChange({ ...draft, passRule: { ...p, percent: Math.max(0, Math.min(100, Number(e.target.value) || 0)) } })}
                    className={cn(inputCls, "w-16 text-right tabular-nums")}
                  />
                  <span className="ml-1 text-muted-foreground">%</span>
                </span>
              </label>
            )}
            {p.grace ? <p className="text-ink-2">{D.grace(p.grace.perSubject, p.grace.total)}</p> : null}
            {p.minSubjects ? <p className="text-ink-2">{D.minSubjects(p.minSubjects)}</p> : null}
            {p.overallPercent !== null ? <p className="text-ink-2">{D.overall(p.overallPercent)}</p> : null}
            <p className="text-[12.5px] text-muted-foreground">{D.passNote}</p>
          </div>
        )}
      </Box>
    </div>
  );
}

// ------------------------------------------------------------- subject types

function Pick<T extends string>({ label, value, options, onChange, className }: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void; className?: string }) {
  return (
    <span className={cn("relative inline-flex", className)}>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className={cn(inputCls, "w-full appearance-none pr-7 hover:bg-sunk")}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
    </span>
  );
}

/** Keeps what's typed until it's left, so a half-typed name never clashes. */
function TypeName({ name, onRename }: { name: string; onRename: (name: string) => void }) {
  const [value, setValue] = useState(name);
  return (
    <input
      aria-label={D.types.rename(name)}
      value={value}
      maxLength={100}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => {
        setValue(value.trim() || name);
        onRename(value);
      }}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      className={cn(inputCls, "w-full min-w-28 font-semibold")}
    />
  );
}

export function TypesTab({ draft, onChange, run }: { draft: TemplateDraft; onChange: Change; run: (edit: Edit) => void }) {
  const T = D.types;
  const [adding, setAdding] = useState("");
  const add = () => {
    if (!adding.trim()) return;
    run(addType(draft, adding));
    setAdding("");
  };
  const typeOptions = draft.subjectTypes.map((x) => ({ value: x.name, label: x.name }));
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 pt-5 lg:grid-cols-2">
      <Box title={T.title} note={T.lead}>
        <table className="w-full border-collapse text-[13px]">
          <thead className="max-sm:hidden">
            <tr>
              <th className={head}>{T.name}</th>
              <th className={head}>{T.kind}</th>
              <th className="w-9" />
            </tr>
          </thead>
          <tbody>
            {draft.subjectTypes.map((x) => (
              <tr key={x.name} className="max-sm:grid max-sm:grid-cols-[1fr_auto] max-sm:border-b max-sm:py-1.5 max-sm:[&>td]:border-0 max-sm:[&>td]:py-1">
                <td className={cell}>
                  <TypeName name={x.name} onRename={(name) => run(renameType(draft, x.name, name))} />
                </td>
                <td className={cn(cell, "max-sm:order-2 max-sm:col-span-2")}>
                  <Pick<SubjectKind>
                    label={`${x.name}: ${T.kind}`}
                    value={x.kind}
                    onChange={(kind) => onChange(setTypeKind(draft, x.name, kind))}
                    options={SUBJECT_KINDS.map((k) => ({ value: k, label: T.kinds[k] }))}
                    className="w-full"
                  />
                </td>
                <td className="border-b text-right">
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
            ))}
          </tbody>
        </table>
        <div className="mt-3 flex gap-2">
          <input
            aria-label={T.addPlaceholder}
            placeholder={T.addPlaceholder}
            value={adding}
            maxLength={100}
            onChange={(e) => setAdding(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && add()}
            className={cn(inputCls, "min-w-0 flex-1")}
          />
          <button type="button" className={btn.secSm} disabled={!adding.trim()} onClick={add}>
            <PlusIcon aria-hidden />
            {T.add}
          </button>
        </div>
        <p className="mt-3 text-[12.5px] text-muted-foreground">{T.keep}</p>
      </Box>

      <Box title={T.subjects}>
        <ul className="-my-1.5 divide-y">
          {draft.subjects.map((s) => (
            <li key={s} className="flex items-center gap-3 py-1.5 text-[13px]">
              <span className="min-w-0 flex-1">
                <b className="block truncate font-semibold">{s}</b>
                <small className="text-xs text-muted-foreground">{T.inClasses(draft.classes.filter((c) => c.subjects.includes(s)).length)}</small>
              </span>
              <Pick label={T.typeFor(s)} value={typeOfSubject(draft, s)} options={typeOptions} onChange={(type) => onChange(setSubjectType(draft, s, type))} className="w-[46%]" />
            </li>
          ))}
        </ul>
      </Box>
    </div>
  );
}
