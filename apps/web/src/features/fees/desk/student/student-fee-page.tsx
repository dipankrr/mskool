"use client";

import { WhatsAppButton, useParentMessages } from "@/components/whatsapp";
import type { ThermalPaper } from "@repo/contracts";
import { whatsappDigits } from "@repo/contracts/whatsapp";
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  BusIcon,
  CheckIcon,
  MessageSquareIcon,
  MoreHorizontalIcon,
  PhoneIcon,
  PlusIcon,
  PrinterIcon,
  ReceiptIcon,
} from "lucide-react";
import Link from "@/components/link";
import { useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { fromPaise } from "@/lib/money";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { feesCopy } from "../copy";
import {
  hasMoney,
  initials,
  longDate,
  modeLabel,
  monthLong,
  monthLongYear,
  monthShort,
  monthSpan,
  paise,
  printHtml,
  rupees,
  rupeesOf,
  shortDate,
} from "../format";
import { Card, CardHead, Mode, Seg, Skeleton, Tabs, Tag, btn, td, th, type Tone } from "../ui";
import { correctionsCopy } from "../corrections/copy";
import { istDay } from "../corrections/logic";
import { MovePlanDialog } from "../corrections/move-plan-dialog";
import { StudentFeeDialog, type DialogState } from "./dialogs";
import {
  dueName,
  feeMonthOf,
  isOpen,
  leftOn,
  ledgerRows,
  paidUpTo,
  useStudentFees,
  yearBoxes,
  type Due,
  type Payment,
  type Summary,
  type YearBox, waivedOn,
} from "./use-student-fees";

const t = feesCopy.student;

/** Still in class: only their plan can change (someone who left is billed no further). */
const ENROLLED = ["admitted", "studying"];

/**
 * THE STUDENT FEE PAGE — one student's whole fee story for the session:
 * who they are and what's due now, the year at a glance, then dues,
 * payments and the running account, with the plan, concessions and
 * printouts beside. Mockup: docs/design/web/prototype/fees-desk.html#student.
 */
export function StudentFeePage({ studentId }: { studentId: string }) {
  const fees = useStudentFees(studentId);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const { activeSession, sessionsLoading } = useActiveContext();

  const back = (
    <Link href="/fees/dues" className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted-foreground hover:text-foreground">
      <ArrowLeftIcon className="size-4" aria-hidden />
      {t.back}
    </Link>
  );

  if (!fees.yearId && sessionsLoading) return <div className="py-2">{back}<Loading /></div>;
  if (!fees.yearId) return <div className="py-6">{back}<p className="text-muted-foreground">{feesCopy.common.noSession}</p></div>;
  if (fees.summary.isPending) return <div className="py-2">{back}<Loading /></div>;
  if (fees.summary.isError || !fees.summary.data) {
    const missing = fees.summary.error?.data?.code === "NOT_FOUND";
    return (
      <div className="py-2">
        {back}
        <Card className="p-6">
          <p className="text-muted-foreground">{missing ? t.notFound : feesCopy.common.loadFailed}</p>
          {!missing ? (
            <button type="button" className={cn(btn.secSm, "mt-3")} onClick={() => void fees.summary.refetch()}>
              {feesCopy.common.retry}
            </button>
          ) : null}
        </Card>
      </div>
    );
  }

  const data = fees.summary.data;
  return (
    <div className="pb-10">
      {back}
      <Header data={data} fees={fees} />
      <YearCard data={data} sessionName={fees.sessionName} />
      <div className="mt-4 grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Tables data={data} fees={fees} studentId={studentId} onDialog={setDialog} />
        <Side data={data} fees={fees} studentId={studentId} onDialog={setDialog} />
      </div>
      {dialog?.kind === "movePlan" ? (
        <MovePlanDialog studentId={studentId} yearId={fees.yearId} planName={data.feeRecord?.structureName ?? ""} onClose={() => setDialog(null)} />
      ) : dialog ? (
        <StudentFeeDialog
          state={dialog}
          data={data}
          yearId={fees.yearId}
          sessionStart={activeSession?.startDate ?? ""}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  );
}

type Fees = ReturnType<typeof useStudentFees>;

function Loading() {
  return (
    <div className="grid gap-4" aria-busy>
      <Card className="flex items-center gap-4 p-5">
        <Skeleton className="size-16 rounded-[18px]" />
        <div className="grid gap-2">
          <Skeleton className="h-7 w-56" />
          <Skeleton className="h-4 w-72" />
        </div>
      </Card>
      <Card className="p-5">
        <Skeleton className="h-20 w-full" />
      </Card>
      <Card className="p-5">
        <Skeleton className="h-64 w-full" />
      </Card>
    </div>
  );
}

// ── Header ──────────────────────────────────────────────────────────────────

function Header({ data, fees }: { data: Summary; fees: Fees }) {
  const s = data.student;
  const record = data.feeRecord;
  const dueNow = paise(data.totals.dueNow);
  const oldest = data.dues.filter((d) => isOpen(d) && leftOn(d) > 0n).map((d) => d.dueDate).sort()[0];
  const owesOld = paise(data.totals.previousDues) > 0n;
  const overdue = paise(data.totals.overdue) > 0n || owesOld;
  const parent = (fees.guardians.data ?? []).filter((g) => !g.endedOn).sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))[0];
  const parentName = parent ? [parent.firstName, parent.lastName].filter(Boolean).join(" ") : null;
  const relation = parent ? parent.relation.charAt(0).toUpperCase() + parent.relation.slice(1).replace(/_/g, " ") : "";
  const services = (fees.services.data ?? []).filter((sv) => sv.status === "active");
  const { m, school } = useParentMessages();
  const headName = new Map((fees.heads.data ?? []).map((h) => [h.id, h.name]));
  const where = [s.admissionNumber, [s.className, s.sectionName].filter(Boolean).join(" "), s.rollNumber ? t.roll(s.rollNumber) : null]
    .filter(Boolean)
    .join(" · ");

  return (
    <Card className="grid lg:grid-cols-[minmax(0,1fr)_220px_240px]">
      <div className="flex items-center gap-4 px-[22px] py-5">
        <span className="grid size-16 flex-none place-items-center rounded-[18px] bg-area-students-tint font-heading text-[22px] font-semibold text-area-students" aria-hidden>
          {initials(s.name)}
        </span>
        <div className="min-w-0">
          <h1 className="font-heading text-[28px] leading-[1.1] font-semibold tracking-[-0.01em]">{s.name}</h1>
          <div className="mt-1 text-[13.5px] text-muted-foreground">
            {where}
            {fees.can.profile ? (
              <>
                {" · "}
                <Link href={`/students/${s.id}`} className={btn.link}>
                  {t.profile}
                </Link>
              </>
            ) : null}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {record ? (
              <Tag tone="neu">{record.isNewStudent ? t.planNew(record.structureName) : t.planReturning(record.structureName)}</Tag>
            ) : (
              <Tag tone="cau" dot>
                {t.noPlan}
              </Tag>
            )}
            {record && record.status !== "active" ? (
              <Tag tone="cau" dot>
                {record.status === "suspended" ? t.paused : t.stopped}
              </Tag>
            ) : null}
            {data.concessions.map((cn_) => (
              <Tag key={cn_.id} tone="pos" dot>
                {concessionTitle(cn_)}
              </Tag>
            ))}
            {services.map((sv) => (
              <Tag key={sv.id} tone="neu">
                <BusIcon className="size-3" aria-hidden />
                {[headName.get(sv.feeHeadId), sv.serviceDetail].filter(Boolean).join(" · ")}
              </Tag>
            ))}
          </div>
        </div>
      </div>

      <div className="border-t px-[18px] py-5 lg:border-t-0 lg:border-l">
        {parent ? (
          <>
            <small className="block text-xs font-medium text-muted-foreground">{relation}</small>
            <b className="mt-0.5 block font-semibold">{parentName}</b>
            <span className="text-[13px] text-muted-foreground tabular-nums">{parent.phone}</span>
            {parent.phone ? (
              <div className="mt-2 flex gap-1.5">
                <a href={`tel:${parent.phone}`} className={btn.secSm}>
                  <PhoneIcon aria-hidden />
                  {t.call}
                </a>
                <a href={`sms:${parent.phone}`} className={btn.secSm}>
                  <MessageSquareIcon aria-hidden />
                  {t.message}
                </a>
                <WhatsAppButton
                  look="labelled"
                  digits={whatsappDigits(parent)}
                  name={parentName ?? ""}
                  why={data.held && dueNow > 0n ? feesCopy.dues.settling.wait : undefined}
                  text={
                    dueNow > 0n
                      ? m?.dues({ parent: parentName, child: s.name, school, amount: fromPaise(dueNow), since: oldest })
                      : m?.hello({ parent: parentName, child: s.name, school })
                  }
                />
              </div>
            ) : null}
          </>
        ) : (
          <span className="text-[13px] text-faint">{fees.guardians.isPending && fees.can.profile ? "" : t.parentNone}</span>
        )}
      </div>

      <div
        className={cn(
          "flex flex-col border-t px-5 py-[18px] lg:rounded-r-[14px] lg:border-t-0 lg:border-l",
          dueNow > 0n ? (overdue ? "bg-danger-tint" : "bg-caution-tint") : "bg-primary-tint",
        )}
      >
        <small className="block text-xs font-medium text-muted-foreground">{t.dueNow}</small>
        <div className={cn("mt-0.5 mb-1.5 font-heading text-[34px] leading-[1.1] font-medium", dueNow > 0n ? (overdue ? "text-danger" : "text-caution") : "text-primary-strong")}>
          {rupeesOf(dueNow)}
        </div>
        <span>
          {dueNow > 0n ? (
            overdue ? (
              <Tag tone="cri" dot>
                {oldest ? t.overdueSince(shortDate(oldest)) : t.year.overdue}
              </Tag>
            ) : (
              <Tag tone="cau" dot>
                {oldest ? t.dueOn(shortDate(oldest)) : t.dueNow}
              </Tag>
            )
          ) : (
            <Tag tone="pos" dot>
              {t.allPaid}
            </Tag>
          )}
        </span>
        {fees.can.collect ? (
          <Link href={`/fees/collect?student=${s.id}`} className={cn(btn.pri, "mt-2.5")}>
            <PlusIcon aria-hidden />
            {t.collect}
          </Link>
        ) : null}
      </div>
    </Card>
  );
}

function concessionTitle(c: Summary["concessions"][number]): string {
  const kind = t.concessions.types[c.concessionType] ?? t.concessions.types.other!;
  return c.calculationType === "percentage" ? `${kind} · ${t.concessions.percent(String(Number(c.value)))}` : `${kind} · ${rupees(c.value)}`;
}

// ── The year at a glance ────────────────────────────────────────────────────

const BOX: Record<YearBox["state"], { box: string; bar: string; note: string }> = {
  paid: { box: "bg-sunk", bar: "bg-present", note: "text-faint" },
  overdue: { box: "bg-danger-tint", bar: "bg-[#E0574B]", note: "font-semibold text-danger" },
  due: { box: "bg-caution-tint", bar: "bg-[#F0B45A]", note: "font-semibold text-caution" },
  later: { box: "bg-sunk", bar: "bg-[#E4E7EC]", note: "text-faint" },
  none: { box: "bg-sunk", bar: "bg-[#E4E7EC]", note: "text-faint" },
};

function YearCard({ data, sessionName }: { data: Summary; sessionName: string }) {
  const boxes = yearBoxes(data);
  const run = paidUpTo(data);
  // Billed and paid count the same things: this session's fees and what came over
  // from last session. A waived fee is asked for no longer, so it is in neither.
  const billedNow =
    data.dues.filter((d) => d.paymentStatus !== "waived").reduce((acc, d) => acc + paise(d.netAmount), 0n) +
    data.previousDues.filter((r) => r.status !== "waived").reduce((acc, r) => acc + paise(r.amount), 0n);
  const paidInAll = paise(data.totals.paid) + data.previousDues.reduce((acc, r) => acc + paise(r.paidAmount), 0n);
  const later = paise(data.totals.later);
  const notBilled = paise(data.totals.notBilled);
  const lateFee = data.payments
    .filter((p) => p.paymentStatus === "cleared" || p.paymentStatus === "pending")
    .reduce((acc, p) => acc + paise(p.lateFeeAmount), 0n);
  const concession = paise(data.totals.concession) + paise(data.totals.discount);
  const laterMonths = data.months.filter((m) => m.state === "upcoming" || m.state === "planned").map((m) => m.month);

  return (
    <Card className="mt-4">
      <CardHead
        title={sessionName}
        // Part of a month paid is not "nothing paid", and not a month either.
        meta={[run.upTo ? t.year.paidUpTo(monthLong(run.upTo)) : paidInAll > 0n ? null : t.year.nothingPaid, t.year.monthsPaid(run.paid, run.billed)]
          .filter((x) => x !== null)
          .map((x) => `· ${x}`)
          .join(" ")}
        right={
          <div className="hidden gap-3.5 text-[12.5px] text-muted-foreground md:flex">
            {(
              [
                ["bg-present", t.year.legend.paid],
                ["bg-[#E0574B]", t.year.legend.overdue],
                ["bg-[#F0B45A]", t.year.legend.due],
                ["bg-[#E4E7EC]", t.year.legend.later],
              ] as const
            ).map(([swatch, label]) => (
              <span key={label} className="inline-flex items-center gap-1.5">
                <i className={cn("size-2 rounded-[3px]", swatch)} aria-hidden />
                {label}
              </span>
            ))}
          </div>
        }
      />
      <div className="overflow-x-auto">
        <div className="grid min-w-[760px] gap-1.5 px-[18px] py-3.5" style={{ gridTemplateColumns: `repeat(${boxes.length}, minmax(0, 1fr))` }}>
          {boxes.map((box) => {
            const look = BOX[box.state];
            const note =
              box.isOld
                ? box.state === "paid"
                  ? t.year.paid
                  : t.previous.title
                : box.state === "none"
                  ? t.year.noFee
                  : box.state === "paid"
                    ? t.year.paid
                    : box.state === "overdue"
                      ? box.paidPct > 0
                        ? t.year.part
                        : t.year.overdue
                      : box.state === "due"
                        ? box.note
                          ? t.year.dueOn(box.note)
                          : t.year.legend.due
                        : box.planned
                          ? t.year.notBilled
                          : t.year.notYet;
            return (
              <div
                key={box.key}
                className={cn(
                  "rounded-xl px-1.5 pt-[9px] pb-2 text-center",
                  look.box,
                  box.isOld && box.state === "overdue" && "bg-danger-tint",
                  box.isNow && "shadow-[inset_0_0_0_1.5px_var(--foreground)]",
                )}
                title={box.isOld ? t.previous.title : monthLongYear(box.key)}
              >
                <small className="block text-[11.5px] font-semibold text-muted-foreground">{box.isOld ? t.year.old : box.label}</small>
                <b className={cn("mt-[3px] mb-1 block text-[13.5px] font-semibold tabular-nums", box.state === "later" && "text-faint")}>
                  {box.state === "none" ? "—" : rupeesOf(box.amount)}
                </b>
                <i className="flex h-[5px] overflow-hidden rounded-full bg-[#E4E7EC]" aria-hidden>
                  {box.state === "none" ? null : box.state === "paid" ? (
                    <em className="h-full w-full bg-present" />
                  ) : (
                    <>
                      <em className="h-full bg-present" style={{ width: `${box.paidPct}%` }} />
                      <em className={cn("h-full flex-1", look.bar)} />
                    </>
                  )}
                </i>
                <span className={cn("mt-1 block truncate text-[10.5px]", look.note)}>{note}</span>
              </div>
            );
          })}
        </div>
      </div>
      <div className="grid grid-cols-2 border-t sm:grid-cols-5">
        <Fig label={t.year.billed} value={rupeesOf(billedNow - later)} />
        <Fig label={t.year.paidTotal} value={rupeesOf(paidInAll)} className="text-primary-strong" />
        <Fig label={t.year.concession} value={rupeesOf(concession)} />
        <Fig label={t.year.lateFee} value={rupeesOf(lateFee)} />
        <Fig
          label={t.year.later}
          value={rupeesOf(later + notBilled)}
          extra={laterMonths.length ? monthSpan(laterMonths) : undefined}
        />
      </div>
    </Card>
  );
}

function Fig({ label, value, extra, className }: { label: string; value: string; extra?: string; className?: string }) {
  return (
    <div className="border-l px-[18px] py-3 first:border-l-0 max-sm:[&:nth-child(odd)]:border-l-0">
      <small className="block text-xs text-muted-foreground">{label}</small>
      <b className={cn("font-heading text-[19px] font-medium tabular-nums", className)}>{value}</b>
      {extra ? <span className="ml-1.5 text-xs text-faint">{extra}</span> : null}
    </div>
  );
}

// ── Dues, payments, ledger ──────────────────────────────────────────────────

type TabKey = "dues" | "pays" | "ledger";
type Show = "open" | "paid" | "all";
type Group = "month" | "fee";

function Tables({ data, fees, studentId, onDialog }: { data: Summary; fees: Fees; studentId: string; onDialog: (d: DialogState) => void }) {
  const initialTab = useSearchParams().get("tab");
  const [tab, setTab] = useState<TabKey>(initialTab === "pays" || initialTab === "ledger" ? initialTab : "dues");
  const [show, setShow] = useState<Show>("open");
  const [group, setGroup] = useState<Group>("month");

  return (
    <Card className="overflow-hidden">
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "dues", label: t.tabs.dues },
          { value: "pays", label: t.tabs.payments, count: data.payments.length },
          { value: "ledger", label: t.tabs.ledger },
        ]}
        right={
          tab === "dues" ? (
            <>
              <Seg
                label={t.tabs.dues}
                value={show}
                onChange={setShow}
                options={[
                  { value: "open", label: t.show.open },
                  { value: "paid", label: t.show.paid },
                  { value: "all", label: t.show.all },
                ]}
              />
              <Seg
                label={t.group.month}
                value={group}
                onChange={setGroup}
                options={[
                  { value: "month", label: t.group.month },
                  { value: "fee", label: t.group.fee },
                ]}
              />
            </>
          ) : null
        }
      />
      <div className="overflow-x-auto">
        {tab === "dues" ? (
          <DuesTable data={data} fees={fees} studentId={studentId} show={show} group={group} onDialog={onDialog} />
        ) : tab === "pays" ? (
          <PaymentsTable data={data} fees={fees} onDialog={onDialog} />
        ) : (
          <LedgerTable data={data} />
        )}
      </div>
    </Card>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="px-5 py-10 text-center text-[13.5px] text-muted-foreground">{children}</p>;
}

function DuesTable({
  data,
  fees,
  studentId,
  show,
  group,
  onDialog,
}: {
  data: Summary;
  fees: Fees;
  studentId: string;
  show: Show;
  group: Group;
  onDialog: (d: DialogState) => void;
}) {
  const d = t.dues;
  const keep = (due: Due) =>
    show === "all" ? true : show === "open" ? isOpen(due) : due.paymentStatus === "paid" || due.paymentStatus === "waived";
  const dues = data.dues.filter(keep);
  const prev = data.previousDues.filter((row) =>
    show === "all" ? true : show === "open" ? row.status === "unpaid" || row.status === "partial" : row.status === "paid",
  );
  const cancelled = show === "all" ? data.cancelledDues : [];

  if (!data.feeRecord && data.dues.length === 0 && data.previousDues.length === 0) return <Empty>{d.noPlan}</Empty>;
  if (dues.length + prev.length + cancelled.length === 0) return <Empty>{d.none[show]}</Empty>;

  const groups = new Map<string, Due[]>();
  for (const due of dues) {
    const key = group === "month" ? feeMonthOf(due) : due.feeHeadName;
    groups.set(key, [...(groups.get(key) ?? []), due]);
  }
  const ordered = [...groups.entries()].sort(([a], [b]) => (group === "month" ? a.localeCompare(b) : a.localeCompare(b)));

  const groupRow = (label: string, total?: bigint) => (
    <tr>
      <td colSpan={7} className="border-b bg-sunk px-3.5 py-[7px] text-xs font-semibold text-muted-foreground">
        {label}
        {total !== undefined && total > 0n ? <span className="float-right tabular-nums">{rupeesOf(total)}</span> : null}
      </td>
    </tr>
  );

  return (
    <table className="w-full min-w-[760px] border-separate border-spacing-0 text-[13.5px]">
      <thead>
        <tr>
          <th className={th}>{group === "month" ? d.cols.fee : t.dues.cols.dueOn.replace("Due on", "Month")}</th>
          <th className={th}>{d.cols.dueOn}</th>
          <th className={cn(th, "text-right")}>{d.cols.amount}</th>
          <th className={cn(th, "text-right")}>{d.cols.concession}</th>
          <th className={cn(th, "text-right")}>{d.cols.paid}</th>
          <th className={cn(th, "text-right")}>{d.cols.left}</th>
          <th className={cn(th, "w-[110px]")} />
        </tr>
      </thead>
      <tbody>
        {prev.length ? (
          <>
            {groupRow(d.lastSession, prev.reduce((acc, r) => acc + paise(r.amount) - paise(r.paidAmount), 0n))}
            {prev.map((row) => {
              const left = paise(row.amount) - paise(row.paidAmount);
              return (
                <tr key={row.id} className="group hover:[&>td]:bg-sunk">
                  <td className={cn(td, "font-medium")}>{row.description?.trim() || d.previous}</td>
                  <td className={cn(td, "text-muted-foreground")}>—</td>
                  <td className={cn(td, "text-right tabular-nums")}>{rupees(row.amount)}</td>
                  <td className={cn(td, "text-right text-faint")}>—</td>
                  <td className={cn(td, "text-right tabular-nums")}>{hasMoney(row.paidAmount) ? rupees(row.paidAmount) : <span className="text-faint">—</span>}</td>
                  <td className={cn(td, "text-right font-semibold tabular-nums")}>{rupeesOf(left)}</td>
                  <td className={cn(td, "text-right")}>
                    {left > 0n && fees.can.collect ? (
                      <span className="opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                        <Link className={btn.ghostSm} href={`/fees/collect?student=${studentId}`}>
                          {d.pay}
                        </Link>
                      </span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </>
        ) : null}
        {ordered.map(([key, rows]) => (
          <GroupRows key={key}>
            {groupRow(group === "month" ? monthLong(key) : key, rows.reduce((acc, r) => acc + leftOn(r), 0n))}
            {rows.map((due) => (
              <DueRow key={due.id} due={due} group={group} fees={fees} studentId={studentId} onDialog={onDialog} />
            ))}
          </GroupRows>
        ))}
        {cancelled.length ? (
          <>
            {groupRow(d.cancelledTitle)}
            {cancelled.map((due) => (
              <tr key={due.id} className="group text-faint">
                <td className={cn(td, "line-through")}>
                  {dueName(due)}
                  {due.periodMonth ? ` · ${monthShort(feeMonthOf(due))}` : ""}
                </td>
                <td className={td}>{shortDate(due.dueDate)}</td>
                <td className={cn(td, "text-right tabular-nums")}>{rupees(due.amount)}</td>
                <td className={cn(td, "text-right")}>—</td>
                <td className={cn(td, "text-right")}>—</td>
                <td className={cn(td, "text-right")}>{d.cancelled}</td>
                <td className={cn(td, "text-right")}>
                  {fees.can.manage ? (
                    <button type="button" className={btn.ghostSm} onClick={() => onDialog({ kind: "restore", due })}>
                      {d.chargeAgain}
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </>
        ) : null}
      </tbody>
    </table>
  );
}

function GroupRows({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

function DueRow({
  due,
  group,
  fees,
  studentId,
  onDialog,
}: {
  due: Due;
  group: Group;
  fees: Fees;
  studentId: string;
  onDialog: (d: DialogState) => void;
}) {
  const d = t.dues;
  const open = isOpen(due);
  const left = leftOn(due);
  const concession = paise(due.concessionAmount) + paise(due.discountAmount);
  const canWaive = fees.can.waive && open && left > 0n;
  const waived = paise(waivedOn(due));
  const canUnwaive = fees.can.waive && waived > 0n;
  const canCancel = fees.can.manage && due.paymentStatus === "unpaid" && paise(due.paidAmount) === 0n;
  const first = group === "month" ? dueName(due) : monthLong(feeMonthOf(due));
  return (
    <tr className="group hover:[&>td]:bg-sunk">
      <td className={cn(td, "font-medium")}>
        {first}
        {waived > 0n ? <Tag tone="neu" className="ml-2">{due.paymentStatus === "waived" ? d.waived : d.partWaived(rupeesOf(waived))}</Tag> : null}
        {paise(due.lateFeeCharged) > 0n ? (
          <span className="ml-2 text-xs text-muted-foreground">
            + {d.lateFee} {rupees(due.lateFeeCharged)}
          </span>
        ) : null}
        {due.priceHistory.length > 0 ? <span className="ml-2 text-xs text-muted-foreground">{d.oldPrice(rupees(due.priceHistory.at(-1)!.from))}</span> : null}
      </td>
      <td className={cn(td, "text-muted-foreground")}>{shortDate(due.dueDate)}</td>
      <td className={cn(td, "text-right tabular-nums")}>{rupees(due.amount)}</td>
      <td className={cn(td, "text-right tabular-nums")}>
        {concession > 0n ? <span className="text-primary-strong">−{rupeesOf(concession)}</span> : <span className="text-faint">—</span>}
      </td>
      <td className={cn(td, "text-right tabular-nums")}>{hasMoney(due.paidAmount) ? rupees(due.paidAmount) : <span className="text-faint">—</span>}</td>
      <td className={cn(td, "text-right font-semibold tabular-nums")}>{open ? rupeesOf(left) : <CheckIcon className="ml-auto size-4 text-present" aria-label={t.year.paid} />}</td>
      <td className={cn(td, "text-right")}>
        <span className="inline-flex gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 has-[[data-popup-open]]:opacity-100">
          {open && fees.can.collect ? (
            <Link className={btn.ghostSm} href={`/fees/collect?student=${studentId}&due=${due.id}`}>
              {d.pay}
            </Link>
          ) : null}
          {canWaive || canUnwaive || canCancel ? (
            <DropdownMenu>
              <DropdownMenuTrigger render={<button type="button" className={btn.iconSm} aria-label={d.more} />}>
                <MoreHorizontalIcon aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {canWaive ? <DropdownMenuItem onClick={() => onDialog({ kind: "waive", due })}>{d.waive}</DropdownMenuItem> : null}
                {canUnwaive ? <DropdownMenuItem onClick={() => onDialog({ kind: "unwaive", due })}>{d.unwaive}</DropdownMenuItem> : null}
                {canCancel ? (
                  <DropdownMenuItem variant="destructive" onClick={() => onDialog({ kind: "cancel", due })}>
                    {d.cancel}
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </span>
      </td>
    </tr>
  );
}

const STATUS_TONE: Record<string, Tone> = { pending: "cau", cleared: "pos", bounced: "cri", reversed: "cri", cancelled: "neu" };

function PaymentsTable({ data, fees, onDialog }: { data: Summary; fees: Fees; onDialog: (d: DialogState) => void }) {
  const p = t.payments;
  const utils = trpc.useUtils();
  const { scopeArgs } = useActiveContext();
  const [printing, setPrinting] = useState<string | null>(null);
  if (data.payments.length === 0) return <Empty>{p.none}</Empty>;

  const reprint = async (pay: Payment) => {
    setPrinting(pay.id);
    try {
      const doc = await utils.fees.document.receipt.fetch({ ...scopeArgs(), id: pay.id });
      printHtml(doc.html, () => toast.error(feesCopy.common.popupBlocked));
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPrinting(null);
    }
  };

  return (
    <table className="w-full min-w-[760px] border-separate border-spacing-0 text-[13.5px]">
      <thead>
        <tr>
          <th className={th}>{p.cols.receipt}</th>
          <th className={th}>{p.cols.date}</th>
          <th className={th}>{p.cols.for}</th>
          <th className={th}>{p.cols.mode}</th>
          <th className={th}>{p.cols.status}</th>
          <th className={cn(th, "text-right")}>{p.cols.amount}</th>
          <th className={cn(th, "w-[90px]")} />
        </tr>
      </thead>
      <tbody>
        {data.payments.map((pay) => {
          const undone = pay.paymentStatus === "bounced" || pay.paymentStatus === "reversed" || pay.paymentStatus === "cancelled";
          const covers = [pay.coversPrevious ? p.lastSession : null, monthSpan(pay.coverMonths) || null].filter(Boolean).join(", ") || p.oneOff;
          const refundable = subtractPaise(pay.totalAmount ?? pay.amount, pay.refundedAmount) > 0n;
          const actions = {
            clear: fees.can.approve && pay.paymentStatus === "pending",
            bounce: fees.can.approve && pay.paymentMode === "cheque" && (pay.paymentStatus === "pending" || pay.paymentStatus === "cleared"),
            reverse: fees.can.approve && pay.paymentMode !== "cheque" && pay.paymentMode !== "cash" && pay.paymentStatus === "cleared",
            cancel: fees.can.approve && pay.paymentStatus === "pending",
            refund: fees.can.refund && pay.paymentStatus === "cleared" && refundable,
          };
          const any = Object.values(actions).some(Boolean);
          return (
            <tr key={pay.id} className="group hover:[&>td]:bg-sunk">
              <td className={cn(td, "font-semibold")}>{pay.receiptNumber}</td>
              <td className={cn(td, "text-muted-foreground")}>{shortDate(pay.paymentDate)}</td>
              <td className={cn(td, "whitespace-normal")}>{covers}</td>
              <td className={td}>
                <Mode>{modeLabel(pay.paymentMode)}</Mode>
              </td>
              <td className={td}>
                <Tag tone={STATUS_TONE[pay.paymentStatus] ?? "neu"} dot>
                  {p.status[pay.paymentStatus as keyof typeof p.status] ?? pay.paymentStatus}
                </Tag>
                {hasMoney(pay.refundedAmount) ? <span className="ml-2 text-xs text-muted-foreground">{p.refunded(rupees(pay.refundedAmount))}</span> : null}
              </td>
              <td className={cn(td, "text-right font-semibold tabular-nums", undone && "text-faint line-through")}>{rupees(pay.totalAmount ?? pay.amount)}</td>
              <td className={cn(td, "text-right")}>
                <span className="inline-flex gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 has-[[data-popup-open]]:opacity-100">
                  <button type="button" className={btn.iconSm} title={p.reprint} aria-label={p.reprint} disabled={printing === pay.id} onClick={() => void reprint(pay)}>
                    <PrinterIcon aria-hidden />
                  </button>
                  {any ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger render={<button type="button" className={btn.iconSm} aria-label={p.more} />}>
                        <MoreHorizontalIcon aria-hidden />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {actions.clear ? <DropdownMenuItem onClick={() => onDialog({ kind: "payment", action: "clear", payment: pay })}>{p.clear}</DropdownMenuItem> : null}
                        {actions.refund ? <DropdownMenuItem onClick={() => onDialog({ kind: "refund", payment: pay })}>{p.refund}</DropdownMenuItem> : null}
                        {(actions.clear || actions.refund) && (actions.bounce || actions.reverse || actions.cancel) ? <DropdownMenuSeparator /> : null}
                        {actions.bounce ? (
                          <DropdownMenuItem variant="destructive" onClick={() => onDialog({ kind: "payment", action: "bounce", payment: pay })}>
                            {p.bounce}
                          </DropdownMenuItem>
                        ) : null}
                        {actions.reverse ? (
                          <DropdownMenuItem variant="destructive" onClick={() => onDialog({ kind: "payment", action: "reverse", payment: pay })}>
                            {p.reverse}
                          </DropdownMenuItem>
                        ) : null}
                        {actions.cancel ? (
                          <DropdownMenuItem variant="destructive" onClick={() => onDialog({ kind: "payment", action: "cancel", payment: pay })}>
                            {p.cancelPay}
                          </DropdownMenuItem>
                        ) : null}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : null}
                </span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function subtractPaise(a: string, b: string): bigint {
  return paise(a) - paise(b);
}

function LedgerTable({ data }: { data: Summary }) {
  const l = t.ledger;
  const rows = ledgerRows(data, {
    carried: l.carried,
    late: l.late,
    payment: l.payment,
    undone: l.undone,
    refund: l.refund,
    lateBack: l.lateBack,
    notOwed: l.notOwed,
    discount: l.discount,
    waived: l.waived,
    away: l.away,
    mode: modeLabel,
  });
  if (rows.length === 0) return <Empty>{l.none}</Empty>;
  return (
    <>
      <table className="w-full min-w-[760px] border-separate border-spacing-0 text-[13.5px]">
        <thead>
          <tr>
            <th className={th}>{l.cols.date}</th>
            <th className={th}>{l.cols.what}</th>
            <th className={th}>{l.cols.ref}</th>
            <th className={cn(th, "text-right")}>{l.cols.charged}</th>
            <th className={cn(th, "text-right")}>{l.cols.received}</th>
            <th className={cn(th, "text-right")}>{l.cols.balance}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className={cn("hover:[&>td]:bg-sunk", row.undone && "text-faint")}>
              <td className={cn(td, "text-muted-foreground")}>{shortDate(row.date)}</td>
              <td className={cn(td, row.undone && "line-through")}>
                {row.what}
                {row.oldPrices?.map((p, j) => (
                  <span key={j} className="block text-xs text-muted-foreground">
                    {l.oldPrice(rupees(p.from), longDate(istDay(p.at)))}
                  </span>
                ))}
              </td>
              <td className={cn(td, "text-muted-foreground")}>{row.ref}</td>
              <td className={cn(td, "text-right tabular-nums")}>
                {row.charged === 0n ? "" : row.charged < 0n ? <span className="text-primary-strong">{rupeesOf(row.charged)}</span> : rupeesOf(row.charged)}
              </td>
              <td className={cn(td, "text-right tabular-nums", !row.undone && "text-primary-strong")}>{row.received ? rupeesOf(row.received) : ""}</td>
              <td className={cn(td, "text-right font-semibold tabular-nums")}>{rupeesOf(row.balance)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="px-3.5 py-3 text-xs text-muted-foreground">{l.note}</p>
    </>
  );
}

// ── The side: concessions, plan, print, last session ────────────────────────

function Side({ data, fees, studentId, onDialog }: { data: Summary; fees: Fees; studentId: string; onDialog: (d: DialogState) => void }) {
  const record = data.feeRecord;
  const utils = trpc.useUtils();
  const { scopeArgs } = useActiveContext();
  const [printing, setPrinting] = useState<string | null>(null);
  const services = (fees.services.data ?? []).filter((sv) => sv.status === "active");
  const headName = new Map((fees.heads.data ?? []).map((h) => [h.id, h.name]));
  const dueNow = data.totals.dueNow;
  const owes = hasMoney(dueNow);
  const later = hasMoney(data.totals.later);

  const print = async (which: "statement" | "notice" | "noDues", paper?: ThermalPaper) => {
    setPrinting(which);
    try {
      const doc =
        which === "statement"
          ? await utils.fees.document.statement.fetch({ ...scopeArgs(), academicYearId: fees.yearId, studentId })
          : which === "noDues"
            ? await utils.fees.document.noDues.fetch({ ...scopeArgs(), academicYearId: fees.yearId, studentId })
            : await utils.fees.document.notices.fetch({ ...scopeArgs(), data: { academicYearId: fees.yearId, studentIds: [studentId], perPage: 1, paper } });
      printHtml(doc.html, () => toast.error(feesCopy.common.popupBlocked));
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPrinting(null);
    }
  };

  const previousTotal = data.previousDues.reduce((acc, r) => acc + paise(r.amount), 0n);

  return (
    <div className="grid gap-4">
      <Card>
        <CardHead
          title={t.concessions.title}
          right={
            fees.can.concession && record ? (
              <button type="button" className={cn(btn.ghostSm, "text-primary-strong")} onClick={() => onDialog({ kind: "concession" })}>
                <PlusIcon aria-hidden />
                {t.concessions.add}
              </button>
            ) : null
          }
        />
        <div className="grid gap-2 px-[18px] pt-2.5 pb-4">
          {data.concessions.length === 0 ? <p className="text-[13px] text-faint">{t.concessions.none}</p> : null}
          {data.concessions.map((cn_) => {
            const title = concessionTitle(cn_);
            const range =
              cn_.validTo
                ? `${t.concessions.from(shortDate(cn_.validFrom))}, ${t.concessions.until(shortDate(cn_.validTo))}`
                : t.concessions.whole;
            const created = longDate(String(cn_.createdAt).slice(0, 10));
            return (
              <div key={cn_.id} className="flex items-start gap-2.5 rounded-xl bg-primary-tint p-3">
                <div className="min-w-0">
                  <b className="block font-semibold text-primary-strong">{title}</b>
                  <span className="mt-0.5 block text-[12.5px] text-ink-2">
                    {[cn_.feeHeadName ?? t.concessions.all, range, `−${rupees(cn_.concessionAmount)}`].join(" · ")}
                  </span>
                  <span className="mt-0.5 block text-[12.5px] text-ink-2">
                    {cn_.createdByName ? t.concessions.by(cn_.createdByName, created) : t.concessions.on(created)}
                    {cn_.reason ? ` · “${cn_.reason}”` : ""}
                  </span>
                </div>
                {fees.can.concession ? (
                  <button type="button" className={cn(btn.ghostSm, "ml-auto")} onClick={() => onDialog({ kind: "withdraw", concession: cn_, label: title })}>
                    {t.concessions.withdraw}
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      </Card>

      <Card>
        <CardHead title={t.plan.title} />
        {record ? (
          <>
            <div className="grid gap-2 px-[18px] pt-2.5 pb-3 text-[13px]">
              <Kv label={t.plan.plan} value={record.structureName} />
              <Kv label={t.plan.from} value={longDate(record.effectiveFrom)} />
              <Kv
                label={t.plan.newAdmission}
                value={
                  <>
                    {record.isNewStudent ? t.plan.yes : t.plan.no}
                    {fees.can.manage ? (
                      <button type="button" className={cn(btn.link, "ml-1.5 text-[12.5px]")} onClick={() => onDialog({ kind: "newStudent" })}>
                        {t.plan.change}
                      </button>
                    ) : null}
                  </>
                }
              />
              {record.status !== "active" ? <Kv label={t.plan.title} value={t.plan.status[record.status] ?? record.status} /> : null}
              {services.map((sv) => (
                <Kv
                  key={sv.id}
                  label={headName.get(sv.feeHeadId) ?? t.plan.services}
                  value={`${t.plan.perMonth(rupees(sv.monthlyAmount))} · ${t.plan.since(monthShort(sv.subscribedFrom.slice(0, 7)))}`}
                />
              ))}
            </div>
            {fees.can.manage ? (
              <div className="flex flex-wrap gap-1.5 px-[18px] pb-4">
                <button type="button" className={btn.secSm} onClick={() => onDialog({ kind: "charge" })}>
                  <PlusIcon aria-hidden />
                  {t.plan.addCharge}
                </button>
                {fees.can.movePlan && record.status === "active" && ENROLLED.includes(data.student.enrollmentStatus ?? "") ? (
                  <button type="button" className={btn.secSm} onClick={() => onDialog({ kind: "movePlan" })}>
                    {correctionsCopy.move.button}
                  </button>
                ) : null}
                {record.status === "active" ? (
                  <button type="button" className={btn.secSm} onClick={() => onDialog({ kind: "pause" })}>
                    {t.plan.pause}
                  </button>
                ) : record.status === "suspended" ? (
                  <button type="button" className={btn.secSm} onClick={() => onDialog({ kind: "resume" })}>
                    {t.plan.resume}
                  </button>
                ) : null}
              </div>
            ) : null}
          </>
        ) : (
          <div className="px-[18px] pt-2.5 pb-4 text-[13px]">
            <p className="text-muted-foreground">{data.structureChoices.length ? t.plan.none : t.plan.noChoices}</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {fees.can.assign && data.structureChoices.length && data.student.enrollmentId ? (
                <button type="button" className={btn.secSm} onClick={() => onDialog({ kind: "assign" })}>
                  {t.plan.choose}
                </button>
              ) : null}
              {fees.can.manage ? (
                <button type="button" className={btn.secSm} onClick={() => onDialog({ kind: "charge" })}>
                  <PlusIcon aria-hidden />
                  {t.plan.addCharge}
                </button>
              ) : null}
            </div>
          </div>
        )}
      </Card>

      <Card>
        <CardHead title={t.print.title} />
        <div className="grid p-2">
          <DocButton icon={<ReceiptIcon />} title={t.print.statement} sub={t.print.statementSub} busy={printing === "statement"} onClick={() => void print("statement")} />
          <DocButton
            icon={<AlertTriangleIcon />}
            title={t.print.notice}
            sub={owes ? t.print.noticeSub(rupees(dueNow)) : t.print.noticeNone}
            disabled={!owes}
            busy={printing === "notice"}
            onClick={() => void print("notice")}
          />
          {owes ? (
            <div className="flex flex-wrap gap-1.5 pb-1.5 pl-[52px]">
              {(["thermal_58", "thermal_80"] as const).map((paper) => (
                <button key={paper} type="button" className={btn.secSm} disabled={printing !== null} onClick={() => void print("notice", paper)}>
                  {t.print.noticeRoll(paper === "thermal_58" ? 58 : 80)}
                </button>
              ))}
            </div>
          ) : null}
          <DocButton
            icon={<CheckIcon />}
            title={t.print.noDues}
            sub={owes ? t.print.noDuesBlocked(rupees(dueNow)) : later ? t.print.noDuesLater : t.print.noDuesSub}
            disabled={owes || later}
            busy={printing === "noDues"}
            onClick={() => void print("noDues")}
          />
        </div>
      </Card>

      {data.previousDues.length ? (
        <Card>
          <CardHead title={t.previous.title} />
          <div className="grid gap-2 px-[18px] pt-2.5 pb-4 text-[13px]">
            <Kv label={t.previous.carried} value={rupeesOf(previousTotal)} />
            <Kv
              label={t.previous.left}
              value={<span className={hasMoney(data.totals.previousDues) ? "text-danger" : ""}>{rupees(data.totals.previousDues)}</span>}
            />
          </div>
        </Card>
      ) : null}
    </div>
  );
}

function Kv({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <b className="text-right font-semibold">{value}</b>
    </div>
  );
}

function DocButton({
  icon,
  title,
  sub,
  disabled,
  busy,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  sub: string;
  disabled?: boolean;
  busy?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      className="group flex w-full items-center gap-3 rounded-[10px] p-2.5 text-left hover:bg-sunk disabled:cursor-not-allowed disabled:hover:bg-transparent [&_svg]:size-4 [&_svg]:text-area-fees disabled:[&_svg]:text-faint"
    >
      {icon}
      <span>
        <b className="block text-[13.5px] font-semibold group-disabled:text-faint">{title}</b>
        <small className={cn("text-xs text-muted-foreground", disabled && "text-faint")}>{busy ? "…" : sub}</small>
      </span>
    </button>
  );
}
