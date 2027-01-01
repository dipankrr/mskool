"use client";

import { FEE_FREQUENCIES, type FeeFrequency, type TemplateDraft } from "@repo/contracts/setup-template";
import { ArrowDownToLineIcon, ChevronDownIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { Popover } from "@base-ui/react/popover";
import { useEffect, useMemo, useRef, useState } from "react";

import { rupees } from "@/features/fees/desk/format";
import { setupCopy as feeSetup } from "@/features/fees/desk/setup/copy";
import { btn } from "@/features/fees/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { Seg } from "../shared/ui";

import { templateCopy as t } from "./copy";
import { Box, Have, Info, KeptName, NumberBox, Pick, addBtn, inputCls } from "./draft-bits";
import {
  addFeeType,
  canBeAdmission,
  canFill,
  cellNote,
  classesWithoutFees,
  feeRows,
  fillColumn,
  isOptional,
  lineOf,
  removeFeeType,
  renameFeeType,
  sessionMonths,
  setAdmission,
  setAmount,
  setWhoPays,
  toggleMonth,
  updateFeeType,
  whoPaysOf,
  yearTotals,
  type FeeLine,
  type FeeType,
  type WhoPays,
} from "./fees-logic";
import type { Edit } from "./logic";

const F = t.draft.fees;
const inr = (n: number) => rupees(n.toFixed(2));

/**
 * Fees in the draft: when they're due, and one table of amounts, class by
 * class. Amounts are typed or come from the other branch, never guessed.
 * Creating makes fee types and plans; it never bills anyone.
 */
export function FeesTab({
  draft,
  session,
  mayCreate,
  haveSettings,
  haveTerms,
  yearId,
  onChange,
  run,
}: {
  draft: TemplateDraft;
  session: { startDate: string; endDate: string };
  mayCreate: boolean;
  haveSettings: boolean;
  haveTerms: boolean;
  yearId: string;
  onChange: (draft: TemplateDraft) => void;
  run: (edit: Edit) => void;
}) {
  const fees = draft.fees;
  // What the school already chose is what gets charged, so the year adds up by it.
  const { scopeArgs, has } = useActiveContext();
  const year = { ...scopeArgs(), academicYearId: yearId };
  const reads = { enabled: mayCreate && has("fee_structure:read") };
  const settings = trpc.fees.settings.getSession.useQuery(year, reads);
  const plans = trpc.fees.structure.list.useQuery({ ...year, includeHistory: false }, reads);
  const terms = trpc.academic.term.list.useQuery(year, { enabled: haveTerms && has("academic_year:read") });
  const lateRules = trpc.fees.structure.listLateFeeRules.useQuery(scopeArgs(), reads);
  const hasPlans = Boolean(plans.data?.length);
  const charged = useMemo(() => {
    const keys = sessionMonths(session).map((m) => m.key);
    const own = haveSettings || hasPlans ? settings.data?.chargedMonths : undefined;
    return {
      ...draft,
      terms: haveTerms && terms.data?.length ? terms.data.map((x) => ({ name: x.name, startDate: x.startDate, endDate: x.endDate, weightage: 0 })) : draft.terms,
      fees: own ? { ...fees, months: own.map((k) => keys.indexOf(k)).filter((i) => i >= 0) } : fees,
    };
  }, [draft, fees, session, haveSettings, hasPlans, haveTerms, settings.data, terms.data]);
  if (!mayCreate) return <Info calm>{F.noRight}</Info>;
  return (
    <div className="space-y-4 pt-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Seg
          label={F.when}
          value={fees.on ? "now" : "later"}
          onChange={(v) => onChange({ ...draft, fees: { ...fees, on: v === "now" } })}
          options={[
            { value: "now", label: F.now },
            { value: "later", label: F.later },
          ]}
        />
        <p className="text-[13px] text-muted-foreground">{fees.on ? F.nowNote : F.laterNote}</p>
      </div>
      {fees.on ? (
        <>
          <Amounts draft={draft} charged={charged} session={session} onChange={onChange} run={run} />
          <Due draft={draft} session={session} have={haveSettings || hasPlans} haveLate={Boolean(lateRules.data?.length)} onChange={onChange} />
        </>
      ) : null}
    </div>
  );
}

const th = "border-b border-line-strong bg-sunk px-2 py-2 align-top text-left text-[13px] font-semibold lg:sticky lg:top-0 lg:z-[2]";
// The row being typed in. Its cells are painted one by one, as the first and last stay put while the rest scroll.
const td = "border-b px-2 py-2 align-top group-last/row:border-b-0 group-focus-within/row:bg-primary-tint";
// The year stays in sight while the fees scroll under it, where there's room.
const lastCol = "z-[1] min-w-[112px] pr-3.5 text-right sm:sticky sm:right-0 sm:shadow-[-10px_0_10px_-10px_rgb(16_24_40/0.18)]";
const firstCol = "sticky left-0 z-[1] min-w-[92px] pl-3.5 sm:min-w-[96px]";
/** Who pays keeps one colour: on the fee, and on what it adds to the year. */
const whoColour: Record<WhoPays, string> = { everyone: "text-muted-foreground", new_students: "text-area-fees", some: "text-area-staff" };

function Amounts({
  draft,
  charged,
  session,
  onChange,
  run,
}: {
  draft: TemplateDraft;
  /** The draft with the school's own months and terms, for adding up the year. */
  charged: TemplateDraft;
  session: { startDate: string; endDate: string };
  onChange: (draft: TemplateDraft) => void;
  run: (edit: Edit) => void;
}) {
  const { fees } = draft;
  const columns = fees.types;
  const rows = feeRows(draft);
  const optional = fees.types.filter(isOptional).map((x) => x.name);
  const blank = classesWithoutFees(draft);
  // The fee names stick to the top of whatever scrolls. Fees that fit across leave that to the tab;
  // ones that don't scroll in a frame of their own, which then has to scroll downwards too.
  const frame = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const box = frame.current;
    if (!box) return;
    const look = () => setWide(box.scrollWidth > box.clientWidth + 1);
    const watch = new ResizeObserver(look);
    watch.observe(box);
    if (box.firstElementChild) watch.observe(box.firstElementChild);
    return () => watch.disconnect();
  }, []);
  // "Fill down" sits under the first amount of a column, while classes are still empty.
  const fillFrom = new Map(columns.filter((x) => !isOptional(x) && canFill(draft, x)).map((x) => [x.name, rows.find((r) => r.plan !== null && lineOf(fees.plans[r.plan], x.name))?.key]));
  // The line as it was when its box was entered; see setAmount.
  const base = useRef<FeeLine | undefined>(undefined);
  const hints = F.suggestions.filter((s) => !fees.types.some((x) => x.name.toLowerCase() === s.name.toLowerCase()));
  return (
    <Box title={F.amounts} note={F.amountsNote}>
      <div ref={frame} className={cn("overflow-auto rounded-[11px] shadow-[inset_0_0_0_1px_var(--line-strong)]", wide ? "lg:max-h-[max(320px,calc(100dvh-230px))]" : "lg:overflow-visible")} data-fee-table>
        <table className="w-full border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              <th className={cn(th, firstCol, "rounded-tl-[11px] pt-3 lg:z-[3]")}>{F.class}</th>
              {columns.map((x, i) => (
                // By place, so renaming a fee doesn't close its own menu.
                <th key={i} className={cn(th, "min-w-[138px]")}>
                  <FeeHead type={x} draft={draft} onChange={onChange} run={run} />
                </th>
              ))}
              <th className={cn(th, lastCol, "rounded-tr-[11px] pt-3 lg:z-[3]")}>{F.year}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const plan = r.plan === null ? undefined : fees.plans[r.plan];
              const year = yearTotals(plan, charged, session);
              return (
                <tr key={r.key} className="group/row">
                  <td className={cn(td, firstCol, "bg-card leading-8 font-semibold group-focus-within/row:text-primary-strong")}>
                    {r.className}
                    {r.sections.length ? <small className="block text-xs leading-4 font-medium text-muted-foreground">{r.sections.join(", ")}</small> : null}
                  </td>
                  {columns.map((x) => {
                    if (isOptional(x)) {
                      return (
                        <td key={x.name} className={cn(td, "text-[12.5px] leading-8 text-muted-foreground")}>
                          {F.perStudent}
                        </td>
                      );
                    }
                    const line = lineOf(plan, x.name);
                    const note = cellNote(line, x);
                    return (
                      <td key={x.name} className={td}>
                        <Amount
                          label={F.amountFor(x.name, [r.className, ...r.sections].join(" "))}
                          column={x.name}
                          value={line?.amount ?? null}
                          onEnter={() => {
                            base.current = line;
                          }}
                          onChange={(amount) => onChange(setAmount(draft, r, x, amount, base.current))}
                        />
                        {note ? <small className="mt-0.5 block text-xs text-muted-foreground">{note}</small> : null}
                        {line && fillFrom.get(x.name) === r.key ? (
                          <button type="button" className="mt-1 inline-flex items-center gap-1 text-xs leading-4 font-semibold text-primary-strong hover:underline [&_svg]:size-3" title={F.fillTitle} onClick={() => onChange(fillColumn(draft, x))}>
                            <ArrowDownToLineIcon aria-hidden />
                            {F.fill}
                          </button>
                        ) : null}
                      </td>
                    );
                  })}
                  <td className={cn(td, lastCol, "bg-card leading-8 font-semibold whitespace-nowrap tabular-nums")}>
                    {plan?.lines.length ? inr(year.everyone) : <span className="font-normal text-faint">–</span>}
                    {year.fresh ? <small className={cn("-mt-1 block text-xs leading-4 font-medium", whoColour.new_students)}>{F.freshExtra(inr(year.fresh))}</small> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <AddFeeType hints={hints} onAdd={(name, frequency, some) => run(addFeeType(draft, name, frequency, some))} />
      {optional.length ? <Info calm>{F.optional(optional.join(", "))}</Info> : null}
      {blank ? <Info calm>{F.blank(blank)}</Info> : null}
    </Box>
  );
}

/** A fee at the top of its column: its name, how often and who pays. Click it to change them. */
function FeeHead({ type: x, draft, onChange, run }: { type: FeeType; draft: TemplateDraft; onChange: (draft: TemplateDraft) => void; run: (edit: Edit) => void }) {
  const [open, setOpen] = useState(false);
  const who = whoPaysOf(x);
  const ask = "mb-1 block text-xs font-semibold text-muted-foreground";
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        aria-label={F.change(x.name)}
        className="-mx-1 block w-[calc(100%+8px)] rounded-lg px-2 py-1 text-left outline-none hover:bg-card hover:shadow-[inset_0_0_0_1px_var(--line-strong)] focus-visible:ring-[3px] focus-visible:ring-ring/25 data-popup-open:bg-card data-popup-open:shadow-[inset_0_0_0_1.5px_var(--primary)]"
      >
        <span className="flex items-center justify-between gap-1.5">
          <span className="line-clamp-2">{x.name}</span>
          <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        </span>
        <span className="block text-xs font-medium whitespace-nowrap text-muted-foreground">
          {/* A service is always billed by the month, whatever the fee was before. */}
          {`${F.freq[isOptional(x) ? "monthly" : x.frequency]} · `}
          <span className={cn("font-semibold", whoColour[who])}>{F.who[who]}</span>
        </span>
        {x.partOfAdmission && canBeAdmission(x) ? <span className="block text-xs font-medium whitespace-nowrap text-primary-strong">{F.onSlip}</span> : null}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="isolate z-50 outline-none" side="bottom" align="start" sideOffset={6} collisionPadding={12}>
          <Popover.Popup aria-label={F.change(x.name)} className="w-[272px] space-y-3.5 rounded-xl bg-popover p-3.5 text-[13px] text-popover-foreground shadow-pop outline-none">
            <div>
              <span className={ask}>{F.name}</span>
              <KeptName name={x.name} label={F.rename(x.name)} maxLength={150} onRename={(name) => run(renameFeeType(draft, x.name, name))} />
            </div>
            <div>
              <span className={ask}>{F.whoAsk}</span>
              <Pick
                label={`${x.name}: ${F.whoPays}`}
                value={who}
                options={(["everyone", "new_students", "some"] as const).map((w) => ({ value: w, label: F.who[w] }))}
                onChange={(w) => onChange(setWhoPays(draft, x.name, w))}
                className="w-full"
              />
            </div>
            {isOptional(x) ? (
              <p className="text-xs leading-[1.5] text-muted-foreground">{F.someMonthly}</p>
            ) : (
              <div>
                <span className={ask}>{F.oftenAsk}</span>
                <Pick<FeeFrequency>
                  label={`${x.name}: ${F.often}`}
                  value={x.frequency}
                  options={FEE_FREQUENCIES.map((f) => ({ value: f, label: F.freq[f] }))}
                  onChange={(frequency) => onChange(updateFeeType(draft, x.name, { frequency }))}
                  className="w-full"
                />
              </div>
            )}
            {canBeAdmission(x) ? (
              <label className="flex items-start gap-2.5">
                <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={x.partOfAdmission ?? false} onChange={(e) => onChange(setAdmission(draft, x.name, e.target.checked))} />
                <span>
                  <span className="font-semibold">{feeSetup.types.admission}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{feeSetup.types.admissionHint}</span>
                </span>
              </label>
            ) : null}
            <div className="border-t pt-2.5">
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-[12.5px] font-semibold text-danger hover:bg-danger-tint [&_svg]:size-3.5"
                aria-label={F.remove(x.name)}
                onClick={() => {
                  setOpen(false);
                  onChange(removeFeeType(draft, x.name));
                }}
              >
                <Trash2Icon aria-hidden />
                {F.removeFee}
              </button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

const show = (n: number | null) => (n === null ? "" : String(n));
const commas = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

/** A rupee box: 5,000 at rest, 5000 while typing. Enter goes to the class below. */
function Amount({
  label,
  column,
  value,
  onEnter,
  onChange,
}: {
  label: string;
  column: string;
  value: number | null;
  onEnter: () => void;
  onChange: (n: number | null) => void;
}) {
  const [text, setText] = useState(show(value));
  const [seen, setSeen] = useState(value);
  const [typing, setTyping] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  // The commas go as it's entered, which would drop the selection.
  useEffect(() => {
    if (typing) box.current?.select();
  }, [typing]);
  // Changed from outside (filled down, undone by removing the plan): show that.
  if (seen !== value) {
    setSeen(value);
    if ((text === "" ? null : Number(text)) !== value) setText(show(value));
  }
  return (
    <span className="relative block">
      <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground" aria-hidden>
        ₹
      </span>
      <input
        ref={box}
        inputMode="decimal"
        aria-label={label}
        data-fee-column={column}
        value={typing || value === null ? text : commas.format(value)}
        onFocus={() => {
          onEnter();
          setTyping(true);
        }}
        onBlur={() => setTyping(false)}
        onChange={(e) => {
          const raw = e.target.value.replace(/,/g, "");
          if (!/^\d{0,7}(\.\d{0,2})?$/.test(raw)) return;
          setText(raw);
          onChange(raw === "" || raw === "." ? null : Number(raw));
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          const all = [...(e.currentTarget.closest("[data-fee-table]")?.querySelectorAll<HTMLInputElement>("[data-fee-column]") ?? [])].filter((x) => x.dataset.feeColumn === column);
          const next = all[all.indexOf(e.currentTarget) + 1];
          next?.focus();
        }}
        className={cn(inputCls, "w-full pl-6 text-right font-semibold tabular-nums")}
      />
    </span>
  );
}

function AddFeeType({ hints, onAdd }: { hints: readonly { name: string; frequency: FeeFrequency; some?: boolean }[]; onAdd: (name: string, frequency?: FeeFrequency, some?: boolean) => void }) {
  const [name, setName] = useState("");
  const add = () => {
    if (!name.trim()) return;
    onAdd(name);
    setName("");
  };
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <input
        aria-label={F.addPlaceholder}
        placeholder={F.addPlaceholder}
        value={name}
        maxLength={150}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && add()}
        className={cn(inputCls, "w-44")}
      />
      <button type="button" className={btn.secSm} disabled={!name.trim()} onClick={add}>
        <PlusIcon aria-hidden />
        {F.add}
      </button>
      {hints.map((h) => (
        <button key={h.name} type="button" className={cn(addBtn, "mt-0")} onClick={() => onAdd(h.name, h.frequency, h.some)}>
          <PlusIcon aria-hidden />
          {h.name}
        </button>
      ))}
    </div>
  );
}

function Due({
  draft,
  session,
  have,
  haveLate,
  onChange,
}: {
  draft: TemplateDraft;
  session: { startDate: string; endDate: string };
  have: boolean;
  haveLate: boolean;
  onChange: (draft: TemplateDraft) => void;
}) {
  const { fees } = draft;
  const months = sessionMonths(session);
  return (
    <Box title={F.due}>
      {have ? (
        <Have text={F.haveSettings} href="/fees/setup" link={F.openSettings} />
      ) : (
        <div className="space-y-3.5 text-[13px]">
          <label className="flex flex-wrap items-center gap-2">
            {F.dueDay}
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={31}
              value={fees.dueDay}
              onChange={(e) => onChange({ ...draft, fees: { ...fees, dueDay: Math.max(1, Math.min(31, Math.round(Number(e.target.value) || 1))) } })}
              className={cn(inputCls, "w-16 text-right tabular-nums")}
            />
            <span className="text-muted-foreground">{F.dueDayNote}</span>
          </label>
          <div role="group" aria-label={F.months} className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1">{F.months}</span>
            {months.map((m, i) => {
              const on = fees.months.length === 0 || fees.months.includes(i);
              return (
                <button
                  key={m.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onChange(toggleMonth(draft, i, months.length))}
                  className={cn(
                    "h-8 rounded-lg px-2.5 text-[12.5px] font-semibold text-faint shadow-[inset_0_0_0_1px_var(--line-strong)] hover:bg-sunk",
                    on && "bg-primary-tint text-primary-strong shadow-none hover:bg-primary-tint",
                  )}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className="mt-4 border-t pt-4">
        {haveLate ? <Have text={F.lateKept} href="/fees/setup" link={F.openSettings} /> : <LateFee late={fees.lateFee} onChange={(lateFee) => onChange({ ...draft, fees: { ...fees, lateFee } })} />}
      </div>
    </Box>
  );
}

type Late = NonNullable<TemplateDraft["fees"]["lateFee"]>;
const L = feeSetup.late;

/** The same sentence Fee setup asks with. */
function LateFee({ late, onChange }: { late: Late | null; onChange: (late: Late | null) => void }) {
  const set = (patch: Partial<Late>) => late && onChange({ ...late, ...patch });
  return (
    <div>
      <p className="mb-2 text-[13px] font-semibold">{F.late}</p>
      <Seg
        label={F.late}
        value={late ? "yes" : "no"}
        onChange={(v) => onChange(v === "no" ? null : (late ?? { calculationType: "flat", value: 50, gracePeriodDays: 5, maxLateFee: null, applyPer: "month" }))}
        options={[
          { value: "no", label: F.lateNo },
          { value: "yes", label: F.lateYes },
        ]}
      />
      {late ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-2.5 text-[13.5px] text-ink-2">
          {L.charge}
          {late.calculationType === "percentage" ? null : " ₹"}
          <NumberBox label={L.amount} value={late.value} max={late.calculationType === "percentage" ? 100 : 9_999_999} onChange={(value) => set({ value: value ?? 0 })} className="w-20" />
          <Pick
            label={F.lateHow}
            value={late.calculationType}
            options={(["flat", "percentage", "per_day"] as const).map((k) => ({ value: k, label: L.types[k]! }))}
            onChange={(calculationType) => set({ calculationType, value: calculationType === "percentage" ? Math.min(100, late.value) : late.value })}
          />
          <Pick label={F.latePer} value={late.applyPer} options={(["month", "fee"] as const).map((k) => ({ value: k, label: L.per[k]! }))} onChange={(applyPer) => set({ applyPer })} />
          {L.after}
          <NumberBox label={L.grace} whole value={late.gracePeriodDays} max={365} onChange={(n) => set({ gracePeriodDays: n ?? 0 })} className="w-14" />
          {L.days} {L.ofDue}, {L.upTo} ₹
          <NumberBox label={L.cap} value={late.maxLateFee} max={9_999_999} placeholder={L.noCap} onChange={(maxLateFee) => set({ maxLateFee })} className="w-24" />
        </div>
      ) : null}
    </div>
  );
}
