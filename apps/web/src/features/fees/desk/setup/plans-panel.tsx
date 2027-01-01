"use client";

import { CheckIcon, CopyIcon, MoreHorizontalIcon, PlusIcon } from "lucide-react";
import Link from "@/components/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState, useEffect, useRef } from "react";
import { toast } from "sonner";

import { Dialog as Modal, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Check, Pick, Text } from "@/features/students/profile/fields";
import { todayIso } from "@/lib/format";
import { isMoneyString } from "@/lib/money";
import { trpc } from "@/lib/trpc/client";
import { useCreateParam } from "@/lib/use-create-param";
import { cn } from "@/lib/utils";

import { useAskFirst, useBeforeEdit } from "../corrections/ask-first";
import { correctionsCopy } from "../corrections/copy";
import { firstPeriods, periodName } from "../corrections/logic";
import { OldPricesNotice } from "../corrections/old-prices";
import { longDate, monthShort, paise, rupees, rupeesOf } from "../format";
import { Shell } from "../student/dialogs";
import { Card, CardHead, Seg, Skeleton, Tag, btn, td, th } from "../ui";
import { readBreakup, type BreakupRow } from "@repo/contracts/fee-breakup";
import { BreakupEditor } from "./breakup-editor";
import { setupCopy } from "./copy";
import {
  PLAN_COLOURS,
  periodMonth,
  sessionMonths,
  tileLabel,
  type Line,
  type SetupData,
  type SetupWrites,
} from "./use-setup";

const t = setupCopy.plans;

type Dialog =
  | { kind: "newPlan" }
  | { kind: "line"; line: Line | null }
  | { kind: "month"; month: string }
  | { kind: "copy" }
  | { kind: "rename" }
  | { kind: "sections" }
  | { kind: "remove" };

export function PlansPanel({
  data,
  writes,
  classId,
  onClass,
}: {
  data: SetupData;
  writes: SetupWrites;
  classId: string | null;
  onClass: (id: string) => void;
}) {
  const { status, desk, structures } = data;
  const [planId, setPlanId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);

  useCreateParam(data.can.structure, () => setDialog({ kind: "newPlan" }));

  const classes = status?.classes ?? [];
  const colourOf = useMemo(() => {
    const map = new Map<string, string>();
    (structures ?? []).forEach((s, i) => map.set(s.id, PLAN_COLOURS[i % PLAN_COLOURS.length]!));
    return map;
  }, [structures]);

  const current = classId ?? classes.find((c) => c.hasStructure)?.id ?? classes[0]?.id ?? null;
  const plans = (structures ?? []).filter((s) => s.classId === current);
  const plan = plans.find((p) => p.id === planId) ?? plans[0] ?? null;
  const klass = classes.find((c) => c.id === current);

  return (
    <>
      <Card className="mb-4">
        <CardHead
          title={t.coverTitle}
          meta={t.coverMeta}
          right={
            data.can.structure ? (
              <button type="button" className={cn(btn.pri, "h-[30px] px-2.5 text-[12.5px]")} onClick={() => setDialog({ kind: "newPlan" })}>
                <PlusIcon aria-hidden />
                {t.newPlan}
              </button>
            ) : null
          }
        />
        {!status ? (
          <div className="p-[18px]">
            <Skeleton className="h-14 w-full" />
          </div>
        ) : (
          <div className="flex flex-wrap gap-1.5 px-[18px] pt-3.5 pb-[18px]">
            {classes.map((c) => {
              const own = (structures ?? []).filter((s) => s.classId === c.id);
              const students = desk?.classes.find((x) => x.id === c.id)?.students ?? 0;
              const miss = own.length === 0 && students > 0;
              const on = c.id === current;
              return (
                <button
                  key={c.id}
                  type="button"
                  title={c.name}
                  onClick={() => {
                    onClass(c.id);
                    setPlanId(null);
                  }}
                  className={cn(
                    "relative min-w-[68px] max-w-[132px] rounded-[10px] bg-card px-1 pt-2 pb-[7px] text-center shadow-[inset_0_0_0_1px_var(--line-strong)] hover:shadow-[inset_0_0_0_1px_var(--primary)]",
                    miss && "bg-caution-tint shadow-[inset_0_0_0_1px_#F0B45A]",
                    on && "bg-foreground text-white shadow-none hover:shadow-none",
                  )}
                >
                  {/* "Board A · Class 6": the branch goes small on top so the class itself stays readable. */}
                  {c.name.includes(" · ") ? (
                    <small className={cn("-mt-0.5 mb-0.5 block truncate px-1 text-[10px] font-semibold tracking-[0.02em] text-muted-foreground uppercase", on && "text-white/60")}>
                      {c.name.split(" · ").slice(0, -1).join(" · ")}
                    </small>
                  ) : null}
                  <b className="block truncate px-1 font-heading text-[17px] leading-[1.1] font-semibold">{tileLabel(c.name.split(" · ").at(-1)!)}</b>
                  <small className={cn("mt-0.5 block truncate text-[10.5px] text-muted-foreground", miss && "font-semibold text-caution", on && "text-white/70")}>
                    {own.length === 0 ? t.noPlan : own.length === 1 ? own[0]!.name : t.plansCount(own.length)}
                  </small>
                  {own.length ? (
                    <span className="mx-2 mt-1.5 flex h-[3px] gap-0.5">
                      {own.map((s) => (
                        <i key={s.id} className="block flex-1 rounded-sm" style={{ background: colourOf.get(s.id) }} />
                      ))}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}
      </Card>

      {!klass ? null : plan ? (
        <PlanView
          key={plan.id}
          data={data}
          writes={writes}
          plan={plan}
          className={klass.name}
          siblings={plans}
          onPlan={setPlanId}
          onDialog={setDialog}
        />
      ) : (
        <Card className="grid place-items-center px-6 py-14 text-center">
          <div>
            <h2 className="font-heading text-2xl font-semibold">{klass.name}</h2>
            <p className="mt-2 font-semibold">{t.emptyClass}</p>
            <p className="mt-1 text-[13px] text-muted-foreground">{t.emptyClassSub}</p>
            {data.can.structure ? (
              <button type="button" className={cn(btn.pri, "mt-4")} onClick={() => setDialog({ kind: "newPlan" })}>
                <PlusIcon aria-hidden />
                {t.newPlan}
              </button>
            ) : null}
          </div>
        </Card>
      )}

      {dialog?.kind === "newPlan" ? (
        <NewPlanDialog
          data={data}
          writes={writes}
          classId={current}
          onClose={() => setDialog(null)}
          onMade={(id, cls) => {
            onClass(cls);
            setPlanId(id);
            setDialog({ kind: "line", line: null });
          }}
        />
      ) : null}
      {plan && dialog && dialog.kind !== "newPlan" ? (
        <PlanDialogs dialog={dialog} data={data} writes={writes} planId={plan.id} planName={plan.name} classId={plan.classId} onClose={() => setDialog(null)} />
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// One plan: its fees, month by month, what a family pays, billing
// ---------------------------------------------------------------------------

function PlanView({
  data,
  writes,
  plan,
  className,
  siblings,
  onPlan,
  onDialog,
}: {
  data: SetupData;
  writes: SetupWrites;
  plan: NonNullable<SetupData["structures"]>[number];
  className: string;
  siblings: NonNullable<SetupData["structures"]>;
  onPlan: (id: string) => void;
  onDialog: (d: Dialog) => void;
}) {
  const lines = trpc.fees.structure.listLines.useQuery({ ...writes.scope(), id: plan.id }, { staleTime: 60 * 1000 });
  const [who, setWho] = useState<"old" | "new">("old");
  const [billing, setBilling] = useState(false);
  const [asking, setAsking] = useState(false);
  const firstDay = data.session?.onMskoolFrom;
  const midYear = firstDay && firstDay > (data.session?.startDate ?? "") && !data.oldFees?.billFromStart ? firstDay : null;
  // Fees already paid (ADR-113): a class with a sheet in use is billed from there,
  // so its old payments are saved with its dues.
  const old = data.oldFees?.classes.find((c) => c.classId === plan.classId);
  const sheet = `/fees/old/${plan.classId}`;
  const filled = old?.state === "filling" && old.looked > 0;
  const viaSheet = filled || old?.state === "started" || (old?.waiting ?? 0) > 0;
  const askFirst = Boolean(data.oldFees?.session.joinedOn) && old?.state === "filling" && old.looked === 0 && old.students > 0;
  // Setup's "Start billing" link: straight to the button, below the long fee table.
  const toBilling = useSearchParams().get("find") === "unbilled" && Boolean(lines.data);
  const billingBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (toBilling) billingBox.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [toBilling]);
  const info = data.desk?.structures.find((s) => s.id === plan.id);
  const status = data.status?.structures.find((s) => s.id === plan.id);
  const sectionsOfClass = data.desk?.classes.find((c) => c.id === plan.classId)?.sections ?? [];
  const sectionNames = (info?.sectionIds ?? []).map((id) => sectionsOfClass.find((s) => s.id === id)?.name).filter(Boolean) as string[];
  const months = sessionMonths(data.session?.startDate, data.session?.endDate);
  const thisMonth = new Date().toISOString().slice(0, 7);
  const made = new Set((data.desk?.months ?? []).filter((m) => m.made).map((m) => m.month));
  const headName = (id: string) => data.heads?.find((h) => h.id === id)?.name ?? "—";
  const started = Boolean(plan.billingStartedAt);
  const waiting = status?.waitingStudents ?? 0;
  const billed = info?.billedStudents ?? 0;

  const grid = useMemo(() => {
    return months.map((month) => {
      let old = 0n;
      let fresh = 0n;
      let edited = false;
      const oldParts: string[] = [];
      const newParts: string[] = [];
      for (const line of lines.data ?? []) {
        for (const p of line.periods) {
          if (periodMonth(p) !== month) continue;
          const v = paise(p.amount);
          if (p.amountEdited) edited = true;
          if (v === 0n) continue;
          fresh += v;
          newParts.push(headName(line.feeHeadId));
          if (line.whoPays === "everyone") {
            old += v;
            oldParts.push(headName(line.feeHeadId));
          }
        }
      }
      return { month, old, fresh, edited, oldParts, newParts };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines.data, months.join(","), data.heads]);

  const pick = (row: (typeof grid)[number]) => (who === "old" ? row.old : row.fresh);
  const partsOf = (row: (typeof grid)[number]) => (who === "old" ? row.oldParts : row.newParts);
  const total = grid.reduce((sum, row) => sum + pick(row), 0n);

  const bill = async () => {
    setBilling(true);
    try {
      const out = await writes.startBilling.mutateAsync({ ...writes.scope(), id: plan.id });
      await writes.refresh();
      toast.success(out.refusal ?? setupCopy.billing.done(out.billedCount, out.refusedCount));
    } catch {
      // toast shown by the mutation
    } finally {
      setBilling(false);
    }
  };

  return (
    <Card className="overflow-hidden">
      {siblings.length > 1 ? (
        <div className="flex gap-1.5 px-5 pt-4">
          {siblings.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onPlan(s.id)}
              className={cn("rounded-lg px-2.5 py-1 text-[12.5px] font-semibold text-muted-foreground hover:bg-sunk", s.id === plan.id && "bg-sunk text-foreground")}
            >
              {s.name}
            </button>
          ))}
        </div>
      ) : null}
      <div className="flex items-start gap-3 px-5 pt-5 pb-3.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-heading text-[22px] leading-tight font-semibold tracking-[-0.01em]">{siblings.length > 1 ? plan.name : className}</h2>
            {started ? <Tag tone="pos">{t.billingSince(longDate(String(plan.billingStartedAt).slice(0, 10)))}</Tag> : <Tag tone="cau">{t.notBilling}</Tag>}
          </div>
          <div className="mt-1.5 text-[13px] text-muted-foreground">
            {sectionNames.length ? (
              <>
                {t.sections}
                {sectionNames.map((n) => (
                  <b key={n} className="ml-1 inline-block rounded-md bg-neutral-tint px-1.5 leading-5 font-semibold text-foreground">
                    {n}
                  </b>
                ))}
              </>
            ) : (
              t.allSections
            )}
            {" · "}
            {t.studentsBilled(billed)}
          </div>
        </div>
        {data.can.structure ? (
          <div className="ml-auto flex gap-1.5">
            <button type="button" className={btn.secSm} onClick={() => onDialog({ kind: "copy" })} disabled={!lines.data?.length}>
              <CopyIcon aria-hidden />
              {t.copyTo}
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger render={<button type="button" className={btn.iconSm} aria-label={t.more} />}>
                <MoreHorizontalIcon aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => onDialog({ kind: "rename" })}>{t.rename}</DropdownMenuItem>
                <DropdownMenuItem onClick={() => onDialog({ kind: "sections" })}>{t.chooseSections}</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => onDialog({ kind: "remove" })}>
                  {t.remove}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : null}
      </div>

      {started && data.can.correct ? <OldPricesNotice planId={plan.id} scope={writes.scope()} /> : null}

      <table className="w-full border-separate border-spacing-0 text-[13.5px]">
        <thead>
          <tr>
            <th className={cn(th, "border-t pl-5")}>{t.cols.fee}</th>
            <th className={cn(th, "border-t")}>{t.cols.often}</th>
            <th className={cn(th, "border-t")}>{t.cols.who}</th>
            <th className={cn(th, "border-t text-right")}>{t.cols.amount}</th>
            <th className={cn(th, "border-t text-right")}>{t.cols.year}</th>
            <th className={cn(th, "w-14 border-t")} />
          </tr>
        </thead>
        <tbody>
          {!lines.data ? (
            <tr>
              <td className={td} colSpan={6}>
                <Skeleton className="h-16 w-full" />
              </td>
            </tr>
          ) : lines.data.length === 0 ? (
            <tr>
              <td className={cn(td, "py-6 text-center text-muted-foreground")} colSpan={6}>
                {t.noLines}
              </td>
            </tr>
          ) : (
            lines.data.map((line) => {
              const year = line.periods.reduce((s, p) => s + paise(p.amount), 0n);
              const changed = line.periods.filter((p) => p.amountEdited).length;
              return (
                <tr key={line.id} className="hover:[&>td]:bg-sunk">
                  <td className={cn(td, "py-3 pl-5")}>
                    <b className="font-semibold">{headName(line.feeHeadId)}</b>
                    {line.breakup.length ? (
                      <div className="text-xs text-muted-foreground" title={line.breakup.map((part) => `${part.name} ${rupees(part.amount)}`).join("\n")}>
                        {setupCopy.line.breakup.count(line.breakup.length)}
                      </div>
                    ) : null}
                  </td>
                  <td className={td}>
                    <span className="rounded-md bg-area-fees-tint px-[7px] text-xs leading-[21px] font-semibold text-area-fees">{setupCopy.freq[line.frequency]}</span>
                  </td>
                  <td className={td}>{line.whoPays === "new_students" ? <Tag tone="neu">{setupCopy.who.new_students}</Tag> : setupCopy.who.everyone}</td>
                  <td className={cn(td, "text-right tabular-nums")}>{rupees(line.amount)}</td>
                  <td className={cn(td, "text-right tabular-nums")}>
                    <b className="font-semibold">{rupeesOf(year)}</b>
                    {changed ? <div className="text-xs text-muted-foreground">{t.monthsChanged(changed)}</div> : null}
                  </td>
                  <td className={cn(td, "pr-4 text-right")}>
                    {data.can.structure ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger render={<button type="button" className={btn.iconSm} aria-label={t.more} />}>
                          <MoreHorizontalIcon aria-hidden />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => onDialog({ kind: "line", line })}>{t.editFee}</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : null}
                  </td>
                </tr>
              );
            })
          )}
          {data.can.structure ? (
            <tr>
              <td colSpan={6} className="border-b px-3 py-1.5">
                <button type="button" className={cn(btn.ghostSm, "text-primary-strong")} onClick={() => onDialog({ kind: "line", line: null })}>
                  <PlusIcon aria-hidden />
                  {t.addFee}
                </button>
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>

      <div className="flex flex-wrap items-center gap-2 px-5 pt-5">
        <h3 className="text-sm font-semibold">{t.familyTitle}</h3>
        <span className="text-[12.5px] text-muted-foreground">{t.monthMeta}</span>
        <div className="ml-auto flex items-center gap-3">
          <span className="text-[12.5px] text-muted-foreground">
            <b className="font-heading text-xl font-medium text-foreground tabular-nums">{rupeesOf(total)}</b> {t.aYear}
          </span>
          <Seg
            value={who}
            label={t.familyTitle}
            onChange={setWho}
            options={[
              { value: "old", label: t.returning },
              { value: "new", label: t.newStudent },
            ]}
          />
        </div>
      </div>
      <div className="grid gap-1.5 px-5 pt-3.5 pb-2.5" style={{ gridTemplateColumns: `repeat(${Math.max(grid.length, 1)}, minmax(0, 1fr))` }}>
        {grid.map((row) => {
          const v = pick(row);
          const parts = partsOf(row);
          const isBilled = started && made.has(row.month);
          return (
            <button
              key={row.month}
              type="button"
              title={parts.join(" + ")}
              disabled={!data.can.structure || !lines.data?.length}
              onClick={() => onDialog({ kind: "month", month: row.month })}
              className={cn(
                "rounded-[10px] bg-card px-0.5 py-2.5 text-center shadow-[inset_0_0_0_1px_var(--line-strong)] enabled:hover:shadow-[inset_0_0_0_1px_var(--primary)]",
                isBilled && "bg-primary-tint shadow-none",
                row.edited && "bg-caution-tint shadow-[inset_0_0_0_1px_#F0B45A]",
                v === 0n && "bg-sunk shadow-none",
                row.month === thisMonth && "shadow-[inset_0_0_0_1.5px_var(--foreground)]",
              )}
            >
              <small className="block text-[11.5px] font-semibold text-muted-foreground">{monthShort(row.month)}</small>
              <b className={cn("mt-0.5 block text-[14px] font-semibold tabular-nums", v === 0n && "text-faint")}>{v > 0n ? rupeesOf(v).replace("₹", "") : "—"}</b>
              <span className="mt-px block truncate px-0.5 text-[10.5px] text-faint">{parts.length > 1 ? t.fees(parts.length) : parts[0] ?? t.free}</span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-4 px-5 pb-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <i className="size-3 rounded bg-primary-tint" />
          {t.legend.billed}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="size-3 rounded bg-caution-tint shadow-[inset_0_0_0_1px_#F0B45A]" />
          {t.legend.edited}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="size-3 rounded bg-sunk" />
          {t.legend.none}
        </span>
        <span className="ml-auto">{t.beforeConcessions}</span>
      </div>

      {started ? (
        <div className="mx-5 mb-5 flex flex-wrap items-center gap-3.5 rounded-xl bg-primary-tint px-[18px] py-3.5">
          <CheckIcon className="size-5 text-primary" aria-hidden />
          <div className="min-w-0 flex-1">
            <b className="block font-semibold text-primary-strong">{t.billedFrom(billed)}</b>
            <span className="text-[12.5px] text-ink-2">
              {waiting ? t.missed(waiting) : t.noneMissed} {waiting && viaSheet ? t.missedInSheet : t.changeNote}
            </span>
          </div>
          {waiting && data.can.bill && viaSheet ? (
            <Link href={sheet} className={cn(btn.pri, "h-[30px] px-3 text-[12.5px]")}>
              {t.openSheet}
            </Link>
          ) : waiting && data.can.bill ? (
            <button type="button" className={cn(btn.pri, "h-[30px] px-3 text-[12.5px]")} disabled={billing || data.oldFeesLoading} onClick={() => void bill()}>
              {t.billMissed(waiting)}
            </button>
          ) : null}
        </div>
      ) : (
        <div ref={billingBox} className="mx-5 mb-5 flex flex-wrap items-center gap-3.5 rounded-xl bg-caution-tint px-[18px] py-3.5">
          <div className="min-w-0 flex-1">
            <b className="block font-semibold text-caution">{t.notStarted}</b>
            <span className="text-[12.5px] text-ink-2">
              {viaSheet ? (
                filled ? t.sheetFilled : t.sheetStarted
              ) : (
                <>
                  {t.notStartedSub(waiting)}
                  {midYear ? ` ${t.fromFirstDay(longDate(midYear))}` : ""}
                </>
              )}
            </span>
          </div>
          {data.can.bill && viaSheet ? (
            <Link href={sheet} className={cn(btn.pri, "h-[30px] px-3 text-[12.5px]")}>
              {t.openSheet}
            </Link>
          ) : data.can.bill ? (
            <button
              type="button"
              className={cn(btn.pri, "h-[30px] px-3 text-[12.5px]")}
              disabled={billing || data.oldFeesLoading || !lines.data?.length}
              onClick={() => (askFirst ? setAsking(true) : void bill())}
            >
              {t.start}
            </button>
          ) : null}
        </div>
      )}

      {asking ? (
        <Modal open onOpenChange={(open) => (open ? undefined : setAsking(false))}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t.paidFirst.title}</DialogTitle>
              <DialogDescription>{t.paidFirst.body}</DialogDescription>
            </DialogHeader>
            {midYear ? <p className="text-[13.5px]">{t.paidFirst.from(longDate(midYear))}</p> : null}
            <DialogFooter>
              <button
                type="button"
                className={btn.sec}
                onClick={() => {
                  setAsking(false);
                  void bill();
                }}
              >
                {t.paidFirst.no}
              </button>
              <Link href={sheet} className={btn.pri}>
                {t.paidFirst.yes}
              </Link>
            </DialogFooter>
          </DialogContent>
        </Modal>
      ) : null}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Dialogs
// ---------------------------------------------------------------------------

function NewPlanDialog({
  data,
  writes,
  classId,
  onClose,
  onMade,
}: {
  data: SetupData;
  writes: SetupWrites;
  classId: string | null;
  onClose: () => void;
  onMade: (id: string, classId: string) => void;
}) {
  const w = setupCopy.newPlan;
  const classes = data.status?.classes ?? [];
  const [cls, setCls] = useState(classId ?? classes.find((c) => !c.hasStructure)?.id ?? "");
  const className = classes.find((c) => c.id === cls)?.name ?? "";
  const [name, setName] = useState(className ? w.nameFor(className) : "");
  const [secs, setSecs] = useState<string[]>([]);
  const sections = data.desk?.classes.find((c) => c.id === cls)?.sections ?? [];
  const pending = writes.createPlan.isPending || writes.setSections.isPending;

  const submit = async () => {
    const plan = await writes.createPlan.mutateAsync({ ...writes.scope(), data: { academicYearId: data.yearId, classId: cls, name: name.trim() } });
    if (secs.length) await writes.setSections.mutateAsync({ ...writes.scope(), id: plan.id, sectionIds: secs });
    await writes.refresh();
    toast.success(w.made);
    onMade(plan.id, cls);
  };

  return (
    <Shell title={w.title} confirm={w.create} pending={pending} disabled={!cls || !name.trim()} onClose={onClose} onSubmit={() => void submit().catch(() => undefined)}>
      <Pick
        id="plan-class"
        label={w.klass}
        value={cls}
        placeholder={w.klass}
        options={classes.map((c) => ({ value: c.id, label: c.name }))}
        onChange={(v) => {
          setCls(v);
          setSecs([]);
          const n = classes.find((c) => c.id === v)?.name;
          if (n) setName(w.nameFor(n));
        }}
      />
      <Text id="plan-name" label={w.name} value={name} onChange={setName} maxLength={150} />
      {sections.length > 1 ? (
        <div className="grid gap-2">
          <span className="text-[13px] font-medium">{w.sections}</span>
          <div className="flex flex-wrap gap-3">
            {sections.map((s) => (
              <Check key={s.id} id={`sec-${s.id}`} label={s.name} checked={secs.includes(s.id)} onChange={(on) => setSecs((x) => (on ? [...x, s.id] : x.filter((y) => y !== s.id)))} />
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{w.sectionsHint}</p>
        </div>
      ) : null}
    </Shell>
  );
}

function PlanDialogs({
  dialog,
  data,
  writes,
  planId,
  planName,
  classId,
  onClose,
}: {
  dialog: Exclude<Dialog, { kind: "newPlan" }>;
  data: SetupData;
  writes: SetupWrites;
  planId: string;
  planName: string;
  classId: string;
  onClose: () => void;
}) {
  const lines = trpc.fees.structure.listLines.useQuery({ ...writes.scope(), id: planId }, { staleTime: 60 * 1000 });
  const done = async (message: string) => {
    await writes.refresh();
    toast.success(message);
    onClose();
  };

  if (dialog.kind === "line") return <LineDialog data={data} writes={writes} planId={planId} line={dialog.line} taken={(lines.data ?? []).map((l) => l.feeHeadId)} onClose={onClose} />;

  if (dialog.kind === "month") return <MonthDialog data={data} writes={writes} month={dialog.month} lines={lines.data ?? []} onClose={onClose} />;

  if (dialog.kind === "rename") return <RenameDialog writes={writes} planId={planId} name={planName} onDone={done} onClose={onClose} />;

  if (dialog.kind === "sections") {
    return <SectionsDialog data={data} writes={writes} planId={planId} classId={classId} onDone={done} onClose={onClose} />;
  }

  if (dialog.kind === "remove") {
    const w = setupCopy.removePlan;
    return (
      <Shell
        title={w.title}
        body={w.body}
        confirm={setupCopy.plans.remove}
        danger
        pending={writes.removePlan.isPending}
        onClose={onClose}
        onSubmit={() =>
          void writes.removePlan
            .mutateAsync({ ...writes.scope(), id: planId })
            .then(() => done(w.done))
            .catch(() => undefined)
        }
      />
    );
  }

  return <CopyDialog data={data} writes={writes} planId={planId} onDone={done} onClose={onClose} />;
}

function RenameDialog({ writes, planId, name, onDone, onClose }: { writes: SetupWrites; planId: string; name: string; onDone: (m: string) => Promise<void>; onClose: () => void }) {
  const [value, setValue] = useState(name);
  return (
    <Shell
      title={setupCopy.renamePlan.title}
      confirm={setupCopy.months.save}
      pending={writes.updatePlan.isPending}
      disabled={!value.trim() || value.trim() === name}
      onClose={onClose}
      onSubmit={() =>
        void writes.updatePlan
          .mutateAsync({ ...writes.scope(), id: planId, data: { name: value.trim() } })
          .then(() => onDone(setupCopy.renamePlan.done))
          .catch(() => undefined)
      }
    >
      <Text id="rename" label={setupCopy.newPlan.name} value={value} onChange={setValue} maxLength={150} />
    </Shell>
  );
}

function SectionsDialog({
  data,
  writes,
  planId,
  classId,
  onDone,
  onClose,
}: {
  data: SetupData;
  writes: SetupWrites;
  planId: string;
  classId: string;
  onDone: (m: string) => Promise<void>;
  onClose: () => void;
}) {
  const sections = data.desk?.classes.find((c) => c.id === classId)?.sections ?? [];
  const [secs, setSecs] = useState<string[]>(data.desk?.structures.find((s) => s.id === planId)?.sectionIds ?? []);
  return (
    <Shell
      title={setupCopy.sectionsDialog.title}
      body={setupCopy.newPlan.sectionsHint}
      confirm={setupCopy.months.save}
      pending={writes.setSections.isPending}
      onClose={onClose}
      onSubmit={() =>
        void writes.setSections
          .mutateAsync({ ...writes.scope(), id: planId, sectionIds: secs })
          .then(() => onDone(setupCopy.sectionsDialog.done))
          .catch(() => undefined)
      }
    >
      <div className="flex flex-wrap gap-3">
        {sections.map((s) => (
          <Check key={s.id} id={`ps-${s.id}`} label={s.name} checked={secs.includes(s.id)} onChange={(on) => setSecs((x) => (on ? [...x, s.id] : x.filter((y) => y !== s.id)))} />
        ))}
      </div>
    </Shell>
  );
}

function LineDialog({
  data,
  writes,
  planId,
  line,
  taken,
  onClose,
}: {
  data: SetupData;
  writes: SetupWrites;
  planId: string;
  line: Line | null;
  taken: string[];
  onClose: () => void;
}) {
  const w = setupCopy.line;
  const heads = (data.heads ?? []).filter((h) => h.isActive && !h.isSystem && h.category !== "optional" && h.category !== "fine" && (line ? true : !taken.includes(h.id)));
  const [head, setHead] = useState(line?.feeHeadId ?? heads[0]?.id ?? "");
  const usual = (id: string): Line["frequency"] => (data.heads?.find((h) => h.id === id)?.category === "one_time" ? "once" : "monthly");
  const [freq, setFreq] = useState<Line["frequency"]>(line?.frequency ?? usual(head));
  const [amount, setAmount] = useState(line ? String(Number(line.amount)) : "");
  // Null: no breakup. Only a fee charged once can have one (ADR-133).
  const [rows, setRows] = useState<BreakupRow[] | null>(line?.breakup.length ? line.breakup.map((p) => ({ name: p.name, amount: String(Number(p.amount)) })) : null);
  const split = freq === "once" && rows ? readBreakup(rows) : null;
  const price = split ? split.total : amount.trim();
  const [who, setWho] = useState<Line["whoPays"]>(line?.whoPays ?? "everyone");
  const options = trpc.fees.structure.periodOptions.useQuery({ ...writes.scope(), academicYearId: data.yearId, frequency: freq }, { staleTime: 5 * 60 * 1000 });
  const [keys, setKeys] = useState<string[] | null>(line && line.frequency === freq ? line.periods.map((p) => p.periodKey) : null);
  // Each type starts from how often it is usually charged: "Once" left over from
  // the admission fee would bill tuition a single time.
  const pickHead = (id: string) => {
    setHead(id);
    if (usual(id) !== usual(head)) {
      setFreq(usual(id));
      setKeys(null);
    }
  };
  // A fee added to a plan already billing must not charge past months unasked.
  const plan = data.structures?.find((s) => s.id === planId);
  const billing = !line && Boolean(plan?.billingStartedAt);
  const billed = data.desk?.structures.find((s) => s.id === planId)?.billedStudents ?? 0;
  const today = todayIso();
  const chosen = keys ?? firstPeriods(options.data ?? [], billing && freq !== "once", today);
  const past = billing && freq !== "once" && (options.data ?? []).some((o) => o.startDate <= today && chosen.includes(o.key));
  const n = correctionsCopy.newFee;
  const first = useAskFirst();
  const before = useBeforeEdit();
  const pending = writes.addLine.isPending || writes.updateLine.isPending;
  const valid = head && isMoneyString(price) && !split?.problem && chosen.length > 0;

  const dropped = async () => {
    if (!line || line.periods.every((p) => chosen.includes(p.periodKey))) return null;
    const would = await before.edit({ kind: "drop_months", lineId: line.id, keep: chosen });
    const ask = correctionsCopy.ask.months;
    return would.students > 0
      ? { title: ask.title, body: ask.body(would.names.map(periodName).join(", "), would.students, rupees(would.amount)), confirm: ask.confirm }
      : null;
  };

  const save = async () => {
    const body = { frequency: freq, amount: price, whoPays: who, periodKeys: chosen, breakup: split?.parts ?? [] };
    if (line) await writes.updateLine.mutateAsync({ ...writes.scope(), id: line.id, data: body });
    else await writes.addLine.mutateAsync({ ...writes.scope(), id: planId, data: { ...body, feeHeadId: head } });
    await writes.refresh();
    toast.success(w.saved);
    onClose();
  };

  // In place of the form, which keeps what was typed for when they go back.
  if (first.asking) return first.dialog;

  if (!line && heads.length === 0) {
    return <Shell title={w.add} body={w.noTypes} confirm={setupCopy.months.save} pending={false} disabled onClose={onClose} onSubmit={onClose} />;
  }

  return (
    <Shell wide title={line ? w.edit : w.add} confirm={setupCopy.months.save} pending={pending || first.checking} disabled={!valid} onClose={onClose} onSubmit={() => void first.start(dropped, save)}>
      {line ? (
        <p className="text-[13.5px] font-semibold">{data.heads?.find((h) => h.id === line.feeHeadId)?.name}</p>
      ) : (
        <Pick id="line-head" label={w.type} value={head} placeholder={w.type} options={heads.map((h) => ({ value: h.id, label: h.name }))} onChange={pickHead} />
      )}
      <div className="grid gap-2">
        <span className="text-[13px] font-medium">{w.often}</span>
        <Seg
          value={freq}
          label={w.often}
          onChange={(v) => {
            setFreq(v);
            setKeys(null);
          }}
          options={(["monthly", "quarterly", "half_yearly", "term_wise", "once"] as const).map((v) => ({ value: v, label: setupCopy.freq[v] }))}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        {split ? (
          <div className="grid content-start gap-2 text-sm">
            <span className="font-medium">{w.amount}</span>
            <div className="flex h-9 items-center gap-2">
              <b className="text-base font-semibold tabular-nums">{rupees(split.total)}</b>
              <span className="text-xs text-muted-foreground">
                {isMoneyString(amount.trim()) && paise(amount.trim()) !== paise(split.total) ? w.breakup.was(rupees(amount.trim())) : w.breakup.locked}
              </span>
            </div>
          </div>
        ) : (
          <Text id="line-amount" label={w.amount} value={amount} onChange={setAmount} placeholder="0" />
        )}
        <Pick
          id="line-who"
          label={w.who}
          value={who}
          placeholder={w.who}
          options={[
            { value: "everyone", label: setupCopy.who.everyone! },
            { value: "new_students", label: setupCopy.who.new_students! },
          ]}
          onChange={(v) => setWho(v as Line["whoPays"])}
        />
      </div>
      {freq === "once" ? (
        rows ? (
          <BreakupEditor
            rows={rows}
            onChange={setRows}
            problem={split?.problem ?? null}
            onRemove={() => {
              if (split && split.parts.length) setAmount(String(Number(split.total)));
              setRows(null);
            }}
          />
        ) : (
          <button type="button" className={cn(btn.ghostSm, "justify-self-start text-primary-strong")} onClick={() => setRows([])}>
            <PlusIcon aria-hidden />
            {w.breakup.add}
          </button>
        )
      ) : null}
      {line ? <p className="text-[12.5px] text-muted-foreground">{w.keeps}</p> : null}
      <div className="grid gap-2">
        <span className="text-[13px] font-medium">{w.periods}</span>
        <div className="flex flex-wrap gap-1.5">
          {(options.data ?? []).map((o) => {
            const on = chosen.includes(o.key);
            return (
              <button
                key={o.key}
                type="button"
                aria-pressed={on}
                onClick={() => setKeys(on ? chosen.filter((k) => k !== o.key) : [...chosen, o.key])}
                className={cn(
                  "h-8 rounded-lg px-2.5 text-[12.5px] font-semibold text-faint shadow-[inset_0_0_0_1px_var(--line-strong)]",
                  on && "bg-primary-tint text-primary-strong shadow-[inset_0_0_0_1px_rgb(15_122_68/0.4)]",
                )}
              >
                {o.label}
              </button>
            );
          })}
        </div>
        {billing ? (
          <p className="text-[12.5px] text-muted-foreground">
            {freq === "once" ? (who === "new_students" ? n.onceNew : billed ? n.once(billed) : null) : n.begun}
          </p>
        ) : null}
        {past ? <p className="text-[12.5px] text-caution">{who === "new_students" ? n.pastNew : billed ? n.past(billed) : null}</p> : null}
      </div>
    </Shell>
  );
}

function MonthDialog({ data, writes, month, lines, onClose }: { data: SetupData; writes: SetupWrites; month: string; lines: Line[]; onClose: () => void }) {
  const w = setupCopy.month;
  const rows = lines.flatMap((line) => line.periods.filter((p) => periodMonth(p) === month).map((p) => ({ line, p })));
  const [values, setValues] = useState<Record<string, { amount: string; due: string }>>(() =>
    Object.fromEntries(rows.map(({ p }) => [p.id, { amount: String(Number(p.amount)), due: String(p.dueDate).slice(0, 10) }])),
  );
  const changed = rows.filter(({ p }) => {
    const v = values[p.id];
    return v && (paise(v.amount || "0") !== paise(p.amount) || v.due !== String(p.dueDate).slice(0, 10));
  });
  const valid = changed.every(({ p }) => isMoneyString((values[p.id]?.amount ?? "").trim() || "0"));
  const billed = (data.desk?.months ?? []).some((m) => m.month === month && m.students > 0);

  const submit = async () => {
    await writes.updatePeriods.mutateAsync({
      ...writes.scope(),
      periods: changed.map(({ p }) => {
        const v = values[p.id]!;
        const amount = v.amount.trim() || "0";
        return {
          id: p.id,
          ...(paise(amount) !== paise(p.amount) ? { amount } : {}),
          ...(v.due !== String(p.dueDate).slice(0, 10) ? { dueDate: v.due } : {}),
        };
      }),
    });
    await writes.refresh();
    toast.success(w.saved);
    onClose();
  };

  return (
    <Shell
      title={w.title(monthShort(month))}
      body={billed ? w.billed : w.body}
      confirm={setupCopy.months.save}
      pending={writes.updatePeriods.isPending}
      disabled={!changed.length || !valid}
      onClose={onClose}
      onSubmit={() => void submit().catch(() => undefined)}
    >
      {rows.length === 0 ? <p className="text-[13px] text-muted-foreground">{setupCopy.plans.free}</p> : null}
      {rows.map(({ line, p }) => (
        <div key={p.id} className="grid grid-cols-[1fr_120px_150px] items-end gap-2">
          <div className="pb-2 text-[13.5px]">
            <b className="font-semibold">{data.heads?.find((h) => h.id === line.feeHeadId)?.name}</b>
            <div className="text-xs text-muted-foreground">{p.label}</div>
          </div>
          {line.breakup.length ? (
            <div className="pb-2 text-[13.5px]">
              <b className="font-semibold tabular-nums">{rupees(p.amount)}</b>
              <div className="text-xs text-muted-foreground">{setupCopy.line.breakup.locked}</div>
            </div>
          ) : (
            <Text
              id={`amt-${p.id}`}
              label={setupCopy.line.amount}
              value={values[p.id]?.amount ?? ""}
              onChange={(v) => setValues((x) => ({ ...x, [p.id]: { ...x[p.id]!, amount: v } }))}
            />
          )}
          <Text id={`due-${p.id}`} label={w.due} type="date" value={values[p.id]?.due ?? ""} onChange={(v) => setValues((x) => ({ ...x, [p.id]: { ...x[p.id]!, due: v } }))} />
        </div>
      ))}
    </Shell>
  );
}

function CopyDialog({ data, writes, planId, onDone, onClose }: { data: SetupData; writes: SetupWrites; planId: string; onDone: (m: string) => Promise<void>; onClose: () => void }) {
  const w = setupCopy.copyPlan;
  const open = (data.status?.classes ?? []).filter((c) => !c.hasStructure);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      await writes.copyPlan.mutateAsync({
        ...writes.scope(),
        id: planId,
        classes: picked.map((classId) => ({ classId, name: setupCopy.newPlan.nameFor(open.find((c) => c.id === classId)?.name ?? "") })),
      });
      await onDone(w.done(picked.length));
    } catch {
      // toast shown by the mutation
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title={w.title} body={w.body} confirm={w.copy(picked.length)} pending={busy} disabled={!picked.length} onClose={onClose} onSubmit={() => void submit()}>
      <div className="grid max-h-[300px] grid-cols-2 gap-2 overflow-y-auto">
        {open.map((c) => (
          <Check key={c.id} id={`cp-${c.id}`} label={c.name} checked={picked.includes(c.id)} onChange={(on) => setPicked((x) => (on ? [...x, c.id] : x.filter((y) => y !== c.id)))} />
        ))}
      </div>
    </Shell>
  );
}
