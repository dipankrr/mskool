"use client";

import { STARTER_GRADING, templateDraftSchema, type TemplateDraft } from "@repo/contracts/setup-template";
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, InfoIcon, MinusIcon, PencilIcon, PlusIcon, Trash2Icon, XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { Fragment, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Card, btn } from "@/features/fees/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { templateCopy as t } from "./copy";
import {
  MAX_SECTIONS,
  MIN_SECTIONS,
  addClass,
  addSubject,
  bands,
  createdMessage,
  removeClass,
  removeSubject,
  renameClass,
  renameSection,
  renameSubject,
  setSections,
  summaryParts,
  termProblems,
  toggleSubject,
  updateTerm,
  type Edit,
} from "./logic";

const D = t.draft;

/**
 * "Check the draft" (mockup frame "draft"): the classes × subjects grid, the
 * terms and grading, and one Create. Creating merges: what the school already
 * has is kept as it is.
 */
export function DraftStep({
  draft,
  third,
  sectionsPerClass,
  termOneLater,
  termOneNever,
  onChange,
  onBack,
}: {
  draft: TemplateDraft;
  /** The third-language subject's name, labelled "3rd lang." in its column. */
  third: string | null;
  sectionsPerClass: number;
  termOneLater: boolean;
  termOneNever: boolean;
  onChange: (draft: TemplateDraft, third?: string | null) => void;
  onBack: () => void;
}) {
  const router = useRouter();
  const utils = trpc.useUtils();
  const { scopeArgs, has } = useActiveContext();
  const canWrite = has("school_settings:update");
  const [tab, setTab] = useState<"grid" | "terms">("grid");

  const apply = trpc.setup.applyTemplate.useMutation({
    onSuccess: async (out) => {
      toast.success(createdMessage(out));
      await utils.invalidate();
      router.push("/setup");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const problems = termProblems(draft);
  const blocker =
    draft.classes.length === 0
      ? D.noClasses
      : problems.emptyName
        ? D.emptyTermName
        : problems.badDates
          ? D.badDates
          : problems.weightOff && !termOneNever
            ? D.weightSum(problems.sum)
          : !templateDraftSchema.safeParse(draft).success
            ? D.invalid
            : null;

  const onCreate = () => {
    const parsed = templateDraftSchema.safeParse(draft);
    if (!parsed.success) return;
    apply.mutate({ ...scopeArgs(), draft: parsed.data });
  };

  const run = (edit: Edit, third?: string | null) => {
    if ("error" in edit) toast.error(edit.error);
    else onChange(edit.draft, third);
  };

  return (
    <Card className="px-5 pt-6 pb-7 sm:px-[30px] sm:pt-7">
      <h1 className="mb-1.5 font-heading text-[28px] leading-[1.15] font-semibold tracking-[-.01em]">{D.title}</h1>
      <p className="mb-3.5 text-[14.5px] text-muted-foreground">
        {D.lead(draft.board)} {D.merge}
      </p>

      <div role="tablist" className="-mx-5 flex gap-1 border-b px-5 sm:-mx-[30px] sm:px-[30px]">
        {(["grid", "terms"] as const).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cn(
              "-mb-px mr-[18px] h-[42px] shrink-0 border-b-2 whitespace-nowrap border-transparent px-1 font-semibold text-muted-foreground",
              tab === key && "border-primary text-foreground",
            )}
          >
            {D.tabs[key]}
          </button>
        ))}
      </div>

      <fieldset disabled={apply.isPending} className="contents">
        {tab === "grid" ? (
          <Grid draft={draft} third={third} sectionsPerClass={sectionsPerClass} onChange={onChange} run={run} />
        ) : (
          <Terms draft={draft} termOneLater={termOneLater} termOneNever={termOneNever} onChange={onChange} />
        )}
      </fieldset>

      <div className="sticky bottom-0 z-[6] -mx-5 mt-5 -mb-7 flex flex-wrap items-center justify-end gap-3 rounded-b-[14px] border-t bg-white/95 px-5 py-4 sm:-mx-[30px] sm:px-[30px] backdrop-blur-[8px]">
        <span className="min-w-0 flex-1 basis-64 text-ink-2" aria-live="polite">
          {!canWrite ? (
            D.readOnly
          ) : blocker ? (
            <span className="text-caution">{blocker}</span>
          ) : (
            <Summary draft={draft} />
          )}
        </span>
        <button type="button" className={btn.ghost} onClick={onBack} disabled={apply.isPending}>
          <ArrowLeftIcon aria-hidden />
          {D.back}
        </button>
        {canWrite ? (
          <button
            type="button"
            className={cn(btn.pri, "h-[42px] rounded-[11px] px-[18px] text-sm")}
            disabled={Boolean(blocker) || apply.isPending}
            onClick={onCreate}
          >
            {apply.isPending ? D.creating : D.create}
            <ArrowRightIcon aria-hidden />
          </button>
        ) : null}
      </div>
    </Card>
  );
}

function Summary({ draft }: { draft: TemplateDraft }) {
  const parts = summaryParts(draft);
  return (
    <>
      {D.creates}{" "}
      {parts.map((p, i) => (
        <Fragment key={p}>
          <b className="font-semibold text-foreground">{p}</b>
          {i < parts.length - 1 ? ", " : " and "}
        </Fragment>
      ))}
      <b className="font-semibold text-foreground">{D.oneGradingScale}</b>.
    </>
  );
}

// ------------------------------------------------------------------ the grid

type Editing =
  | { kind: "subject"; name: string }
  | { kind: "class"; name: string }
  | { kind: "section"; cls: string; name: string }
  | { kind: "newSubject" }
  | { kind: "newClass" }
  | null;

/** A name you can click to rename: a pencil shows on hover so it reads as editable. */
function NameButton({ children, title, onClick, className }: { children: string; title: string; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={cn("group/name inline-flex cursor-text items-center gap-1 rounded-md px-1.5 py-[3px] hover:bg-sunk", className)}
    >
      {children}
      <PencilIcon className="size-3 shrink-0 text-faint opacity-0 transition-opacity group-hover/name:opacity-100 group-focus-visible/name:opacity-100" aria-hidden />
    </button>
  );
}

const thBase = "sticky top-0 z-[2] h-[54px] border-b bg-card px-0 pb-2 align-bottom text-[12.5px] font-semibold text-ink-2";
const tdBase = "h-11 border-b p-0 text-center";
// The shadow paints over the grid's left padding, so columns scrolled under the frozen class column don't peek out beside it.
const clsCell = "sticky left-0 z-[1] min-w-[84px] bg-card pl-1 text-left font-semibold shadow-[-20px_0_0_0_var(--color-card)] sm:min-w-[110px] sm:shadow-[-30px_0_0_0_var(--color-card)]";
const addBtn =
  "inline-flex items-center gap-1 rounded-[7px] px-2 py-1 text-[12.5px] font-semibold text-primary-strong hover:bg-primary-tint [&_svg]:size-[13px]";
const chipBtn =
  "grid size-[26px] place-items-center rounded-[7px] text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] hover:bg-sunk hover:text-foreground [&_svg]:size-[13px]";

function Grid({
  draft,
  third,
  sectionsPerClass,
  onChange,
  run,
}: {
  draft: TemplateDraft;
  third: string | null;
  sectionsPerClass: number;
  onChange: (draft: TemplateDraft, third?: string | null) => void;
  run: (edit: Edit, third?: string | null) => void;
}) {
  const [editing, setEditing] = useState<Editing>(null);
  const cols = draft.subjects.length + 3;
  const groups = bands(draft);

  return (
    <div className="-mx-5 overflow-auto px-5 pb-1 sm:-mx-[30px] sm:px-[30px]">
      <table className="w-full border-separate border-spacing-0 text-[13px]">
        <thead>
          <tr>
            <th className={cn(thBase, clsCell, "z-[3]")}>{D.class}</th>
            <th className={cn(thBase, "pl-2 text-left")}>{D.sections}</th>
            {draft.subjects.map((s) => (
              <th key={s} className={cn(thBase, "min-w-16 text-center")}>
                {editing?.kind === "subject" && editing.name === s ? (
                  <InlineName
                    initial={s}
                    label={D.rename(s)}
                    onDone={(name) => {
                      setEditing(null);
                      if (name) run(renameSubject(draft, s, name), third === s ? name.trim() : undefined);
                    }}
                    onRemove={() => {
                      setEditing(null);
                      onChange(removeSubject(draft, s), third === s ? null : undefined);
                    }}
                    removeLabel={D.removeSubject(s)}
                  />
                ) : (
                  <NameButton title={D.rename(s)} onClick={() => setEditing({ kind: "subject", name: s })}>
                    {s}
                  </NameButton>
                )}
                <small className="block text-[11px] font-medium text-faint">{s === third ? D.thirdLang : " "}</small>
              </th>
            ))}
            <th className={cn(thBase, "min-w-16 text-center")}>
              {editing?.kind === "newSubject" ? (
                <InlineName
                  initial=""
                  placeholder={D.addSubjectPlaceholder}
                  label={D.addSubjectPlaceholder}
                  onDone={(name) => {
                    setEditing(null);
                    if (name) run(addSubject(draft, name));
                  }}
                />
              ) : (
                <button type="button" className={addBtn} onClick={() => setEditing({ kind: "newSubject" })}>
                  <PlusIcon aria-hidden />
                  {D.addSubject}
                </button>
              )}
            </th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <Fragment key={g.band}>
              <tr>
                <td
                  colSpan={cols}
                  className="h-[30px] border-b bg-sunk pl-1.5 text-left text-[11.5px] font-semibold tracking-[.05em] text-muted-foreground uppercase"
                >
                  <span className="sticky left-1.5">{g.name}</span>
                </td>
              </tr>
              {g.classes.map((c) => (
                <tr key={c.name} className="group [&>td]:transition-colors hover:[&>td]:bg-[#FAFBFC]">
                  <td className={cn(tdBase, clsCell)}>
                    {editing?.kind === "class" && editing.name === c.name ? (
                      <InlineName
                        initial={c.name}
                        label={D.renameClass(c.name)}
                        onDone={(name) => {
                          setEditing(null);
                          if (name) run(renameClass(draft, c.name, name));
                        }}
                      />
                    ) : (
                      <NameButton title={D.renameClass(c.name)} onClick={() => setEditing({ kind: "class", name: c.name })} className="-ml-1.5">
                        {c.name}
                      </NameButton>
                    )}
                  </td>
                  <td className={cn(tdBase, "min-w-[190px] pl-2 text-left")}>
                    <div className="flex items-center gap-1">
                      {c.sections.map((x) =>
                        editing?.kind === "section" && editing.cls === c.name && editing.name === x ? (
                          <InlineName
                            key={x}
                            initial={x}
                            narrow
                            maxLength={50}
                            label={D.renameSection(x, c.name)}
                            onDone={(name) => {
                              setEditing(null);
                              if (name) run(renameSection(draft, c.name, x, name));
                            }}
                          />
                        ) : (
                          <button
                            key={x}
                            type="button"
                            title={D.renameSection(x, c.name)}
                            aria-label={D.renameSection(x, c.name)}
                            onClick={() => setEditing({ kind: "section", cls: c.name, name: x })}
                            className="grid h-[26px] min-w-[26px] cursor-text place-items-center rounded-[7px] bg-neutral-tint px-[7px] text-xs font-semibold text-ink-2 hover:bg-[#E3E6EC] hover:shadow-[inset_0_0_0_1px_var(--line-strong)]"
                          >
                            {x}
                          </button>
                        ),
                      )}
                      {c.sections.length < MAX_SECTIONS ? (
                        <button
                          type="button"
                          className={chipBtn}
                          title={D.addSection(c.name)}
                          aria-label={D.addSection(c.name)}
                          onClick={() => onChange(setSections(draft, c.name, c.sections.length + 1))}
                        >
                          <PlusIcon aria-hidden />
                        </button>
                      ) : null}
                      {c.sections.length > MIN_SECTIONS ? (
                        <button
                          type="button"
                          className={chipBtn}
                          title={D.removeSection(c.name)}
                          aria-label={D.removeSection(c.name)}
                          onClick={() => onChange(setSections(draft, c.name, c.sections.length - 1))}
                        >
                          <MinusIcon aria-hidden />
                        </button>
                      ) : null}
                    </div>
                  </td>
                  {draft.subjects.map((s) => {
                    const on = c.subjects.includes(s);
                    return (
                      <td key={s} className={tdBase}>
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={on}
                          aria-label={D.toggle(s, c.name)}
                          onClick={() => onChange(toggleSubject(draft, c.name, s))}
                          className={cn(
                            "inline-grid size-7 place-items-center rounded-lg text-white shadow-[inset_0_0_0_1.5px_var(--line-strong)] transition-[background-color,box-shadow] duration-100 hover:shadow-[inset_0_0_0_1.5px_rgb(16_24_40/0.3)]",
                            on && "bg-primary shadow-none hover:bg-primary-strong hover:shadow-none",
                          )}
                        >
                          <CheckIcon className={cn("size-[13px]", !on && "opacity-0")} strokeWidth={2.4} aria-hidden />
                        </button>
                      </td>
                    );
                  })}
                  <td className={tdBase}>
                    <button
                      type="button"
                      className={cn(btn.iconSm, "text-faint opacity-0 group-hover:opacity-100 focus-visible:opacity-100")}
                      title={D.removeClass(c.name)}
                      aria-label={D.removeClass(c.name)}
                      onClick={() => onChange(removeClass(draft, c.name))}
                    >
                      <Trash2Icon aria-hidden />
                    </button>
                  </td>
                </tr>
              ))}
            </Fragment>
          ))}
          <tr>
            <td className={cn(tdBase, clsCell)} colSpan={2}>
              {editing?.kind === "newClass" ? (
                <InlineName
                  initial=""
                  placeholder={D.addClassPlaceholder}
                  label={D.addClassPlaceholder}
                  onDone={(name) => {
                    setEditing(null);
                    if (name) run(addClass(draft, name, sectionsPerClass));
                  }}
                />
              ) : (
                <button type="button" className={addBtn} onClick={() => setEditing({ kind: "newClass" })}>
                  <PlusIcon aria-hidden />
                  {D.addClass}
                </button>
              )}
            </td>
            <td className={tdBase} colSpan={cols - 2} />
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/** A small name box: Enter or leaving it keeps the name, Escape drops it. */
function InlineName({
  initial,
  label,
  placeholder,
  onDone,
  onRemove,
  removeLabel,
  narrow,
  maxLength = 100,
}: {
  initial: string;
  label: string;
  placeholder?: string;
  narrow?: boolean;
  maxLength?: number;
  onDone: (name: string | null) => void;
  onRemove?: () => void;
  removeLabel?: string;
}) {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  const finish = (name: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(name && name.trim() ? name.trim() : null);
  };
  return (
    <span className="inline-flex items-center gap-1">
      <input
        autoFocus
        aria-label={label}
        placeholder={placeholder}
        value={value}
        maxLength={maxLength}
        onChange={(e) => setValue(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => finish(value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") finish(value);
          if (e.key === "Escape") finish(null);
        }}
        className={cn(narrow ? "w-16" : "w-28", "h-7 rounded-md bg-card px-2 text-[12.5px] font-semibold text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25")}
      />
      {onRemove ? (
        <button
          type="button"
          title={removeLabel}
          aria-label={removeLabel}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            done.current = true;
            onRemove();
          }}
          className="grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-danger-tint hover:text-danger"
        >
          <XIcon className="size-3.5" aria-hidden />
        </button>
      ) : null}
    </span>
  );
}

// ------------------------------------------------------------ terms & grading

const inputCls =
  "h-8 rounded-lg bg-card px-2 text-[13px] font-medium text-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25";
const miniTd = "border-b py-[7px] align-middle";

function Terms({ draft, termOneLater, termOneNever, onChange }: { draft: TemplateDraft; termOneLater: boolean; termOneNever: boolean; onChange: (draft: TemplateDraft) => void }) {
  const problems = termProblems(draft);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 pt-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <Mini title={D.terms}>
        <table className="w-full border-collapse text-[13px]">
          <thead className="max-sm:hidden">
            <tr className="text-left text-xs font-semibold text-muted-foreground">
              <th className="pb-1.5 font-semibold">{D.termName}</th>
              <th className="pb-1.5 font-semibold">{D.starts}</th>
              <th className="pb-1.5 font-semibold">{D.ends}</th>
              <th className="pb-1.5 text-right font-semibold">{D.weightage}</th>
            </tr>
          </thead>
          <tbody>
            {draft.terms.map((term, i) => (
              <tr key={i} className="max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-2 max-sm:border-b max-sm:py-2 max-sm:[&>td]:border-0 max-sm:[&>td]:py-1 max-sm:[&>td]:pr-0">
                <td className={cn(miniTd, "pr-2")}>
                  <input
                    aria-label={D.termNameLabel(i)}
                    value={term.name}
                    maxLength={100}
                    onChange={(e) => onChange(updateTerm(draft, i, { name: e.target.value }))}
                    className={cn(inputCls, "w-full font-semibold")}
                  />
                </td>
                <td className={cn(miniTd, "pr-2 max-sm:order-2")}>
                  <input
                    type="date"
                    aria-label={`${term.name} ${D.starts}`}
                    value={term.startDate}
                    onChange={(e) => onChange(updateTerm(draft, i, { startDate: e.target.value }))}
                    className={cn(inputCls, "w-full sm:w-[132px]")}
                  />
                </td>
                <td className={cn(miniTd, "pr-2 max-sm:order-2")}>
                  <input
                    type="date"
                    aria-label={`${term.name} ${D.ends}`}
                    value={term.endDate}
                    onChange={(e) => onChange(updateTerm(draft, i, { endDate: e.target.value }))}
                    className={cn(inputCls, "w-full sm:w-[132px]")}
                  />
                </td>
                <td className={cn(miniTd, "text-right whitespace-nowrap max-sm:order-1")}>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={100}
                    aria-label={`${term.name} ${D.weightage}`}
                    value={term.weightage}
                    onChange={(e) =>
                      onChange(updateTerm(draft, i, { weightage: Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0))) }))
                    }
                    className={cn(inputCls, "w-16 text-right tabular-nums")}
                  />
                  <span className="ml-1 text-muted-foreground">%</span>
                </td>
              </tr>
            ))}
            <tr className="max-sm:block">
              <td className="pt-[7px] text-ink-2 max-sm:block">{D.finalResult}</td>
              <td colSpan={3} className="pt-[7px] text-right text-muted-foreground max-sm:block max-sm:pt-0.5 max-sm:text-left">
                {termOneNever ? D.termOneNever : draft.terms.map((term) => `${term.name} ${term.weightage}%`).join(" · ")}
              </td>
            </tr>
          </tbody>
        </table>
        {problems.weightOff && !termOneNever ? <Info>{D.weightSum(problems.sum)}</Info> : null}
        {problems.badDates ? <Info>{D.badDates}</Info> : null}
        {termOneLater ? <Info calm>{D.termOneLater}</Info> : null}
      </Mini>

      <Mini title={D.grading}>
        <table className="w-full border-collapse text-[13px]">
          <tbody>
            {STARTER_GRADING.map((g, i) => (
              <tr key={g.gradeLabel}>
                <td className={cn("py-[7px]", i < STARTER_GRADING.length - 1 && "border-b")}>{g.gradeLabel}</td>
                <td className={cn("py-[7px] text-right text-muted-foreground", i < STARTER_GRADING.length - 1 && "border-b")}>
                  {Number(g.minMarks) === 0
                    ? D.andBelow(String(Number(g.maxMarks) - 1), g.descriptor)
                    : `${g.minMarks}–${Number(g.maxMarks) === 100 ? 100 : Number(g.maxMarks) - 1}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <Info calm>{D.gradingNote}</Info>
      </Mini>
    </div>
  );
}

function Mini({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl px-[18px] py-4 shadow-[inset_0_0_0_1px_var(--border)]">
      <h4 className="mb-2.5 text-[13.5px] font-semibold">{title}</h4>
      {children}
    </div>
  );
}

function Info({ calm, children }: { calm?: boolean; children: ReactNode }) {
  return (
    <div
      className={cn(
        "mt-3.5 flex gap-2.5 rounded-[11px] px-3.5 py-3 text-[13px]",
        calm ? "bg-sunk text-ink-2" : "bg-caution-tint text-[#7A2E0E]",
      )}
    >
      <InfoIcon className={cn("mt-px size-[15px] shrink-0", calm ? "text-muted-foreground" : "text-caution")} aria-hidden />
      <span>{children}</span>
    </div>
  );
}
