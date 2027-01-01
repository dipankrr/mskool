"use client";

import { templateDraftSchema, type TemplateDraft } from "@repo/contracts/setup-template";
import { ArrowDownIcon, ArrowLeftIcon, ArrowRightIcon, ArrowUpIcon, CheckIcon, MinusIcon, PencilIcon, PlusIcon, Trash2Icon, XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Card, btn } from "@/features/fees/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { CalendarTab } from "./calendar-tab";
import { templateCopy as t } from "./copy";
import { GradingTab, TermsTab, TypesTab } from "./draft-tabs";
import { plansMade } from "./fees-logic";
import { FeesTab } from "./fees-tab";
import {
  MAX_SECTIONS,
  MIN_SECTIONS,
  addClass,
  addSubject,
  bands,
  createdMessage,
  draftProblem,
  forCreate,
  moveClass,
  removeClass,
  removeSubject,
  renameClass,
  renameSection,
  renameSubject,
  setSections,
  summaryParts,
  toggleSubject,
  type DraftTab,
  type Edit,
  type SessionDates,
} from "./logic";
import { MoreBelow } from "./more-below";

const D = t.draft;

const TAB_ORDER: DraftTab[] = ["grid", "types", "terms", "calendar", "grading", "fees"];

/** What the school already has, which creating leaves alone. */
export type Already = { terms: boolean; calendar: boolean; scale: boolean; rule: boolean; feeSettings: boolean };

/**
 * "Check the draft" (mockup frame "draft"): the classes × subjects grid, then
 * subject types, terms, calendar, results and fees, each a tab the main button
 * walks through, and one Create. Creating merges: what the school already has
 * is kept as it is.
 */
export function DraftStep({
  draft,
  session,
  third,
  branch,
  sectionsPerClass,
  already,
  firstDay,
  tab,
  onTab: setTab,
  onChange,
  onBack,
  onCreated,
}: {
  draft: TemplateDraft;
  session: SessionDates & { id: string };
  /** The third-language subject's name, labelled "3rd lang." in its column. */
  third: string | null;
  /** The branch it was copied from, if it was. */
  branch: string | null;
  sectionsPerClass: number;
  already: Already;
  /** The school's first day on mskool, when it joined partway. */
  firstDay: string | null;
  onChange: (draft: TemplateDraft, third?: string | null) => void;
  tab: DraftTab;
  onTab: (tab: DraftTab) => void;
  onBack: () => void;
  onCreated: () => void;
}) {
  const router = useRouter();
  const utils = trpc.useUtils();
  const { scopeArgs, has } = useActiveContext();
  const canWrite = has("school_settings:update");
  // On a phone the strip scrolls: keep the open tab in it.
  const openTab = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    openTab.current?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [tab]);
  const next = TAB_ORDER[TAB_ORDER.indexOf(tab) + 1];

  const apply = trpc.setup.applyTemplate.useMutation();
  const applyFees = trpc.setup.applyFees.useMutation();
  const mayFees = has("fee_structure:create");
  const [busy, setBusy] = useState(false);
  const foot = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLSpanElement>(null);

  const problem = draftProblem(draft, { terms: already.terms, grading: already.scale, calendar: already.calendar, rule: already.rule }, session);

  /** The classes first, then the fee plans that hang off them. */
  const onCreate = async () => {
    const parsed = templateDraftSchema.safeParse(forCreate(draft, already, session));
    if (!parsed.success) {
      toast.error(D.invalid);
      return;
    }
    setBusy(true);
    try {
      toast.success(createdMessage(await apply.mutateAsync({ ...scopeArgs(), draft: parsed.data })));
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(false);
      return;
    }
    if (mayFees && parsed.data.fees.on) {
      try {
        const out = await applyFees.mutateAsync({ ...scopeArgs(), draft: parsed.data });
        if (out.plans || out.feeTypes) toast.success(t.created.fees(out));
        if (out.skipped.length) toast.info(t.created.feesSkipped([...new Set(out.skipped.map((x) => x.name))].join(", ")));
      } catch (e) {
        // Stay here with everything typed: creating again skips what's there and adds the fees.
        toast.error(`${t.created.feesFailed} ${errorMessage(e)}`, { duration: 12_000 });
        setBusy(false);
        setTab("fees");
        await utils.setup.invalidate();
        return;
      }
    }
    onCreated();
    await utils.invalidate();
    router.push("/setup");
  };

  const run = (edit: Edit, third?: string | null) => {
    if ("error" in edit) toast.error(edit.error);
    else onChange(edit.draft, third);
  };

  return (
    <Card className="px-5 pt-5 pb-7 sm:px-6 lg:flex lg:h-full lg:min-h-0 lg:flex-col lg:pt-0 lg:pb-0">
      {/* On a wide screen the steps on the left say this. */}
      <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1 lg:sr-only">
        <h1 className="font-heading text-[22px] leading-[1.2] font-semibold tracking-[-.01em]">{D.title}</h1>
        <p className="text-[13.5px] text-muted-foreground">{branch ? D.leadCopy(branch) : D.lead(draft.board)}</p>
      </div>

      <div role="tablist" className="-mx-5 flex shrink-0 gap-1 overflow-x-auto border-b [scrollbar-width:none] px-5 py-3 sm:-mx-6 sm:px-6">
        {TAB_ORDER.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            ref={tab === key ? openTab : undefined}
            onClick={() => setTab(key)}
            className={cn(
              "flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13.5px] font-semibold whitespace-nowrap text-muted-foreground",
              tab === key ? "bg-foreground text-white" : "hover:bg-sunk hover:text-foreground",
            )}
          >
            {D.tabs[key]}
            {problem?.tab === key ? <span className="size-1.5 rounded-full bg-caution" aria-hidden /> : null}
          </button>
        ))}
      </div>

      <fieldset disabled={busy} className="contents">
        <div
          key={tab}
          className={cn("lg:min-h-0 lg:flex-1", tab === "grid" ? "lg:flex lg:flex-col" : "lg:-mx-6 lg:overflow-y-auto lg:px-6 lg:pb-5")}
        >
          {tab === "grid" ? (
            <>
              <Legend />
              <Grid draft={draft} third={third} sectionsPerClass={sectionsPerClass} onChange={onChange} run={run} />
            </>
          ) : tab === "terms" ? (
            <TermsTab draft={draft} have={already.terms} onChange={onChange} />
          ) : tab === "calendar" ? (
            <CalendarTab draft={draft} have={already.calendar} session={session} onChange={onChange} />
          ) : tab === "grading" ? (
            <GradingTab
              draft={draft}
              haveTerms={already.terms}
              haveScale={already.scale}
              haveRule={already.rule}
              firstDay={firstDay}
              onChange={onChange}
            />
          ) : tab === "fees" ? (
            <FeesTab draft={draft} session={session} mayCreate={mayFees} haveSettings={already.feeSettings} haveTerms={already.terms} yearId={session.id} onChange={onChange} run={run} />
          ) : (
            <TypesTab draft={draft} onChange={onChange} run={run} />
          )}
          <span ref={end} aria-hidden className="block" />
        </div>
      </fieldset>

      <div
        ref={foot}
        className="sticky bottom-0 z-[6] -mx-5 mt-5 -mb-7 flex shrink-0 flex-wrap items-center justify-end gap-3 rounded-b-[14px] border-t border-primary/25 bg-primary-tint px-5 py-3 sm:-mx-6 sm:px-6 lg:relative lg:mt-0 lg:mb-0"
      >
        <MoreBelow key={tab} foot={foot} end={end} />
        <span className={cn("min-w-0 flex-1 basis-64 text-[13px] text-ink-2", canWrite && !problem && "max-sm:hidden")} aria-live="polite">
          {!canWrite ? (
            D.readOnly
          ) : problem ? (
            <span className="text-caution">
              {problem.text}{" "}
              {problem.tab !== tab ? (
                <button type="button" className={btn.link} onClick={() => setTab(problem.tab)}>
                  {D.fix}
                </button>
              ) : null}
            </span>
          ) : (
            <Summary draft={draft} already={already} feePlans={mayFees ? plansMade(draft) : 0} />
          )}
        </span>
        <button type="button" className={btn.ghost} onClick={onBack} disabled={busy}>
          <ArrowLeftIcon aria-hidden />
          {D.back}
        </button>
        {canWrite ? (
          <button
            type="button"
            className={cn(next ? btn.sec : btn.pri, "h-[42px] rounded-[11px] px-[18px] text-sm")}
            disabled={Boolean(problem) || busy}
            onClick={() => void onCreate()}
          >
            {applyFees.isPending ? D.addingFees : busy ? D.creating : D.create}
            {next ? null : <ArrowRightIcon aria-hidden />}
          </button>
        ) : null}
        {next ? (
          <button type="button" className={cn(btn.pri, "h-[42px] rounded-[11px] px-[18px] text-sm")} disabled={busy} onClick={() => setTab(next)}>
            {D.nextTab(D.tabs[next])}
            <ArrowRightIcon aria-hidden />
          </button>
        ) : null}
      </div>
    </Card>
  );
}

function Summary({ draft, already, feePlans }: { draft: TemplateDraft; already: Already; feePlans: number }) {
  const all = summaryParts(draft);
  const parts = [...(already.terms ? all.slice(0, -1) : all), ...(already.calendar ? [] : [D.oneCalendar]), ...(already.scale ? [] : [D.oneGradingScale]), ...(already.rule ? [] : [D.onePassRule]), ...(feePlans ? [t.count.feePlans(feePlans)] : [])];
  return (
    <>
      {D.creates}{" "}
      {parts.map((p, i) => (
        <Fragment key={p}>
          <b className="font-semibold text-foreground">{p}</b>
          {i < parts.length - 2 ? t.listSep : i === parts.length - 2 ? t.listAnd : t.listEnd}
        </Fragment>
      ))}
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
      className={cn("group/name inline-flex cursor-text items-center gap-1 rounded-md px-1.5 py-[3px] text-left hover:bg-sunk", className)}
    >
      {children}
      <PencilIcon className="size-3 shrink-0 text-faint opacity-0 transition-opacity group-hover/name:opacity-100 group-focus-visible/name:opacity-100" aria-hidden />
    </button>
  );
}

const thBase = "sticky top-0 z-[2] h-12 border-b border-line-strong bg-sunk px-0 pb-2 align-bottom text-[12.5px] font-semibold text-ink-2";
const tdBase = "h-[42px] border-b p-0 text-center";
const clsCell = "sticky left-0 z-[1] min-w-[96px] pl-3 text-left font-semibold sm:min-w-[124px]";
const addBtn =
  "inline-flex items-center gap-1 rounded-[7px] px-2 py-1 text-[12.5px] font-semibold text-primary-strong hover:bg-primary-tint [&_svg]:size-[13px]";
const electiveBox = "bg-primary-tint text-primary-strong shadow-[inset_0_0_0_1.5px_var(--primary)] hover:bg-primary-tint hover:shadow-[inset_0_0_0_1.5px_var(--primary)]";
const chipBtn =
  "grid size-[26px] place-items-center rounded-[7px] text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] hover:bg-sunk hover:text-foreground [&_svg]:size-[13px]";

/** What the two kinds of tick mean. */
function Legend() {
  return (
    <p className="flex flex-wrap items-center gap-x-5 gap-y-1.5 py-3 text-[12.5px] text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <span className="grid size-[18px] shrink-0 place-items-center rounded-[5px] bg-primary text-white" aria-hidden>
          <CheckIcon className="size-2.5" strokeWidth={2.6} />
        </span>
        <span>
          <b className="font-semibold text-foreground">{D.core}</b>: {D.coreNote}
        </span>
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className={cn("grid size-[18px] shrink-0 place-items-center rounded-[5px] text-[10px] font-bold", electiveBox)} aria-hidden>
          E
        </span>
        <span>
          <b className="font-semibold text-foreground">{D.elective}</b>: {D.electiveNote}
        </span>
      </span>
    </p>
  );
}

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
    <div className="overflow-auto rounded-xl border border-line-strong lg:mb-4 lg:min-h-0">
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
                  <NameButton title={D.rename(s)} onClick={() => setEditing({ kind: "subject", name: s })} className="text-center">
                    {s}
                  </NameButton>
                )}
                {s === third ? <small className="block text-[11px] font-medium text-faint">{D.thirdLang}</small> : null}
              </th>
            ))}
            <th className={cn(thBase, "min-w-16 pb-1.5 text-center")}>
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
                  className="h-[30px] border-b bg-[#FAFBFC] pl-3 text-left text-[11.5px] font-semibold tracking-[.05em] text-muted-foreground uppercase"
                >
                  <span className="sticky left-3">{g.name}</span>
                </td>
              </tr>
              {g.classes.map((c) => (
                <tr key={c.name} data-class-row className="group [&>td]:bg-card hover:[&>td]:bg-[#EEF6F1] focus-within:[&>td]:bg-[#EEF6F1]">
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
                    const elective = on && Boolean(c.electives?.includes(s));
                    const state = elective ? D.elective : on ? D.core : D.off;
                    return (
                      <td key={s} className={tdBase}>
                        <button
                          type="button"
                          aria-label={`${D.toggle(s, c.name)}: ${state}`}
                          title={state}
                          onClick={() => onChange(toggleSubject(draft, c.name, s))}
                          className={cn(
                            "inline-grid size-7 place-items-center rounded-lg text-white shadow-[inset_0_0_0_1.5px_var(--line-strong)] transition-[background-color,box-shadow] duration-100 hover:shadow-[inset_0_0_0_1.5px_rgb(16_24_40/0.3)]",
                            on && "bg-primary shadow-none hover:bg-primary-strong hover:shadow-none",
                            elective && electiveBox,
                          )}
                        >
                          {elective ? <b className="text-[12px] font-bold">E</b> : <CheckIcon className={cn("size-[13px]", !on && "opacity-0")} strokeWidth={2.4} aria-hidden />}
                        </button>
                      </td>
                    );
                  })}
                  <td className={cn(tdBase, "whitespace-nowrap")}>
                    {([-1, 1] as const).map((by) => {
                      const Icon = by < 0 ? ArrowUpIcon : ArrowDownIcon;
                      const label = by < 0 ? D.moveUp(c.name) : D.moveDown(c.name);
                      return (
                        <button
                          key={by}
                          type="button"
                          className={cn(btn.iconSm, "text-faint opacity-0 group-hover:opacity-100 focus-visible:opacity-100")}
                          title={label}
                          aria-label={label}
                          onClick={() => onChange(moveClass(draft, c.name, by))}
                        >
                          <Icon aria-hidden />
                        </button>
                      );
                    })}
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
            <td className={cn(tdBase, clsCell, "border-b-0 bg-card")} colSpan={2}>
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
            <td className={cn(tdBase, "border-b-0")} colSpan={cols - 2} />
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
