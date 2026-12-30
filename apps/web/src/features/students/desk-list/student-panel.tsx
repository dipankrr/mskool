"use client";

import { WhatsAppButton, WhatsAppIcon, useParentMessages, waCopy } from "@/components/whatsapp";
import { whatsappLink } from "@repo/contracts/whatsapp";
import { intlLocale } from "@/lib/i18n";
import {
  ArrowLeftRightIcon,
  CameraIcon,
  Maximize2Icon,
  PhoneIcon,
  PrinterIcon,
  ReceiptIcon,
  XIcon,
} from "lucide-react";
import Link from "@/components/link";
import { useState, type ReactNode } from "react";

import { buttonVariants } from "@/components/ui/button";
import { feesCopy } from "@/features/fees/desk/copy";
import { useActiveContext } from "@/features/session/active-context";
import { todayIso } from "@/lib/format";
import { cn } from "@/lib/utils";

import { deskCopy } from "./copy";
import { attendanceTone, capitalize, fullName, hasMoney, initials, longDate, monthYear, rupees, shortDate } from "./format";
import type { RosterRow } from "./types";
import { useStudentPanel, type PanelBlock, type StudentPanelData } from "./use-student-panel";

/**
 * The student beside the list (mockup `.panel`): green band, four actions,
 * Overview · Fees · Attendance · Results. Every block reads its own endpoint
 * (see use-student-panel.ts) and fails, loads and hides on its own, so a
 * missing fee permission never blanks the attendance squares.
 */

type PanelTab = "overview" | "fees" | "attendance" | "results";
const TABS: PanelTab[] = ["overview", "fees", "attendance", "results"];
const p = deskCopy.panel;

const DAY_TONE: Record<string, string> = {
  present: "bg-present",
  late: "bg-late",
  half_day: "bg-late",
  absent: "bg-absent",
  on_leave: "bg-area-fees/50",
  none: "bg-neutral-tint",
};

export const BLOOD: Record<string, string> = {
  a_positive: "A+",
  a_negative: "A−",
  b_positive: "B+",
  b_negative: "B−",
  ab_positive: "AB+",
  ab_negative: "AB−",
  o_positive: "O+",
  o_negative: "O−",
};

function Section({ title, link, children }: { title: string; link?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-b px-[18px] py-3.5 last:border-b-0">
      <h3 className="mb-2.5 flex items-center text-xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">
        {title}
        {link ? <span className="ml-auto text-[12.5px] tracking-normal normal-case">{link}</span> : null}
      </h3>
      {children}
    </section>
  );
}

function PanelLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="rounded-sm font-semibold text-primary-strong outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-primary/25">
      {children}
    </Link>
  );
}

function BlockState<T>({ block, children }: { block: PanelBlock<T>; children: (data: T) => ReactNode }) {
  if (block.state === "hidden") return null;
  if (block.state === "loading") {
    return (
      <div className="space-y-2" aria-hidden>
        <span className="block h-6 w-28 animate-pulse rounded bg-neutral-tint" />
        <span className="block h-3 w-44 animate-pulse rounded bg-neutral-tint" />
      </div>
    );
  }
  if (block.state === "error") {
    return (
      <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
        {p.failed}
        <button type="button" onClick={block.retry} className="rounded-sm font-semibold text-primary-strong outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-primary/25">
          {p.retry}
        </button>
      </p>
    );
  }
  return <>{children(block.data)}</>;
}

function NotAvailable({ children }: { children?: ReactNode }) {
  return <p className="text-[13px] text-faint">{children ?? p.notAvailable}</p>;
}

function FeesOverview({ data, row, collectHref }: { data: StudentPanelData; row: RosterRow; collectHref: string | null }) {
  return (
    <BlockState block={data.fees}>
      {(fees) => {
        const due = fees.totals.dueNow;
        if (hasMoney(due)) {
          const overdue = hasMoney(fees.totals.overdue) || hasMoney(fees.totals.previousDues);
          const oldest = row.dues?.oldestDueDate ?? null;
          const overdueMonths = fees.months.filter((m) => m.state === "overdue").length;
          return (
            <div className="flex items-center gap-3 rounded-xl bg-danger-tint px-3.5 py-3">
              <div>
                <div className="font-heading text-2xl leading-none font-medium text-danger tabular-nums">{rupees(due)}</div>
                <small className="mt-1 block text-[12.5px] text-muted-foreground">
                  {oldest
                    ? overdue
                      ? p.fees.overdueSince(shortDate(oldest), overdueMonths)
                      : p.fees.dueOn(shortDate(oldest))
                    : p.fees.dueNow}
                </small>
              </div>
              {collectHref ? (
                <Link href={collectHref} className={cn(buttonVariants({ size: "sm" }), "ml-auto")}>
                  {p.fees.collect}
                </Link>
              ) : null}
            </div>
          );
        }
        const next = fees.months.find((m) => m.state === "upcoming" || m.state === "due");
        return (
          <div className="flex items-center gap-3 rounded-xl bg-primary-tint px-3.5 py-3">
            <div>
              <div className="font-heading text-[17px] leading-none font-medium text-primary-strong">
                {fees.feeRecord ? p.fees.paidUp : p.fees.notBilledYet}
              </div>
              {fees.feeRecord ? (
                <small className="mt-1 block text-[12.5px] text-muted-foreground">
                  {next ? p.fees.nextBill(rupees(next.net), next.label) : p.fees.nothingBilled}
                </small>
              ) : null}
            </div>
          </div>
        );
      }}
    </BlockState>
  );
}

function DayStrip({ days }: { days: { date: string; status: string }[] }) {
  return (
    <div className="grid grid-cols-15 gap-1" role="list">
      {days.map((day) => {
        const label = p.attendance.status[day.status as keyof typeof p.attendance.status] ?? p.attendance.status.none;
        return (
          <i
            key={day.date}
            role="listitem"
            aria-label={p.attendance.dayTitle(longDate(day.date), label)}
            title={p.attendance.dayTitle(shortDate(day.date), label)}
            className={cn("block aspect-square rounded-[4px]", DAY_TONE[day.status] ?? DAY_TONE.none)}
          />
        );
      })}
    </div>
  );
}

/** The list's own figure first, so the row and the panel never disagree. */
function sessionPercent(row: RosterRow, session: { attendancePercentage: string | null } | null): number | null {
  if (row.attendancePercent != null) return row.attendancePercent;
  if (session?.attendancePercentage != null) return Math.round(Number(session.attendancePercentage));
  return null;
}

function AttendanceOverview({ data, row }: { data: StudentPanelData; row: RosterRow }) {
  return (
    <BlockState block={data.attendance}>
      {(att) => {
        if (!att.hasSection) return <NotAvailable>{p.attendance.noSection}</NotAvailable>;
        const percent = sessionPercent(row, att.session);
        const anyMarked = att.days.some((d) => d.status !== "none");
        if (percent == null && !anyMarked) return <NotAvailable>{p.attendance.nothingYet}</NotAvailable>;
        return (
          <>
            {percent != null ? (
              <div className="mb-2.5 flex items-baseline gap-2.5">
                <span className="font-heading text-[26px] leading-none font-medium tabular-nums">{deskCopy.row.attendance(percent)}</span>
                <span className="text-[13px] text-muted-foreground">
                  {p.attendance.thisTerm}
                  {percent < 75 ? (
                    <>
                      {" · "}
                      <b className="font-semibold text-danger">{p.attendance.lowWarning}</b>
                    </>
                  ) : null}
                </span>
              </div>
            ) : null}
            <DayStrip days={att.days} />
          </>
        );
      }}
    </BlockState>
  );
}

function ResultOverview({ data }: { data: StudentPanelData }) {
  return (
    <BlockState block={data.result}>
      {(result) => {
        if (!result) return <NotAvailable>{p.results.none}</NotAvailable>;
        const subjects = [result.best, result.weakest].filter(
          (s, i, all): s is NonNullable<typeof s> => s != null && all.findIndex((x) => x?.subjectId === s.subjectId) === i,
        );
        return (
          <>
            <div className="flex items-center gap-3.5">
              <span className="grid size-[46px] flex-none place-items-center rounded-xl bg-area-exams-tint font-heading text-lg font-semibold text-area-exams">
                {result.grade ?? "—"}
              </span>
              <div>
                <b className="block font-semibold">
                  {result.percentage != null
                    ? p.results.line(result.termName, result.percentage)
                    : p.results.lineNoPercent(result.termName)}
                </b>
                <span className={cn("text-[13px]", result.isPassed ? "text-muted-foreground" : "text-danger")}>
                  {result.isPassed ? p.results.passed : p.results.failed(result.subjectsFailedCount)}
                </span>
              </div>
            </div>
            {subjects.length > 0 ? (
              <div className="mt-3 grid gap-[7px]">
                {subjects.map((s) => {
                  const pct = Math.min(100, Math.round(Number(s.percent)));
                  return (
                    <div key={s.subjectId} className="grid grid-cols-[92px_1fr_34px] items-center gap-2.5 text-[13px]">
                      <span className="truncate text-muted-foreground" title={s.name}>{s.name}</span>
                      <span className="h-1.5 overflow-hidden rounded-full bg-neutral-tint" aria-hidden>
                        <i className="block h-full rounded-full bg-ink-2" style={{ width: `${pct}%` }} />
                      </span>
                      <b className="text-right font-semibold tabular-nums">{pct}</b>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </>
        );
      }}
    </BlockState>
  );
}

function OverviewTab({ data, row, collectHref, profileHref }: { data: StudentPanelData; row: RosterRow; collectHref: string | null; profileHref: string }) {
  const canEdit = useActiveContext().has("student:update");
  const guardian = row.guardian;
  const waText = useWhatsappText(row);
  return (
    <>
      {data.fees.state !== "hidden" ? (
        <Section title={p.fees.title} link={<PanelLink href={profileHref}>{p.fees.ledger}</PanelLink>}>
          <FeesOverview data={data} row={row} collectHref={collectHref} />
        </Section>
      ) : null}
      {data.attendance.state !== "hidden" ? (
        <Section title={p.attendance.title} link={<PanelLink href={profileHref}>{p.attendance.calendar}</PanelLink>}>
          <AttendanceOverview data={data} row={row} />
        </Section>
      ) : null}
      {data.result.state !== "hidden" ? (
        <Section title={p.results.title} link={<PanelLink href={profileHref}>{p.results.all}</PanelLink>}>
          <ResultOverview data={data} />
        </Section>
      ) : null}
      <Section title={p.family.title}>
        {guardian ? (
          <div className="flex items-center gap-3 py-1.5">
            <span className="grid size-7 flex-none place-items-center rounded-full bg-neutral-tint text-[11.5px] font-semibold text-neutral" aria-hidden>
              {initials(guardian.name)}
            </span>
            <div className="min-w-0">
              <b className="block truncate font-semibold">{guardian.name}</b>
              <span className="text-[12.5px] text-muted-foreground tabular-nums">
                {p.family.relationPhone(guardian.relation ? ((p.family.relations as Record<string, string>)[guardian.relation] ?? capitalize(guardian.relation)) : null, guardian.phone)}
              </span>
            </div>
            {guardian.phone ? (
              <a
                href={`tel:${guardian.phone.replace(/\s+/g, "")}`}
                aria-label={p.family.call(guardian.name)}
                title={p.family.call(guardian.name)}
                className="ml-auto grid size-8 place-items-center rounded-[9px] bg-primary-tint text-primary-strong outline-none hover:bg-primary/15 focus-visible:ring-[3px] focus-visible:ring-primary/25"
              >
                <PhoneIcon aria-hidden className="size-4" />
              </a>
            ) : null}
            <WhatsAppButton look="tile" digits={guardian.whatsapp} name={guardian.name} text={waText} why={whyNotAsk(row)} className={guardian.phone ? undefined : "ml-auto"} />
          </div>
        ) : (
          <NotAvailable>{p.family.none}</NotAvailable>
        )}
      </Section>
      <Section title={p.details.title} link={canEdit ? <PanelLink href={profileHref}>{p.details.edit}</PanelLink> : null}>
        <BlockState block={data.record}>
          {(student) => (
            <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-3">
              <Fact label={p.details.born} value={longDate(student.dateOfBirth)} />
              <Fact label={p.details.bloodGroup} value={student.bloodGroup ? (BLOOD[student.bloodGroup] ?? "—") : "—"} />
              <Fact label={p.details.gender} value={p.details.genders[student.gender]} />
              <Fact label={p.details.admitted} value={monthYear(student.admissionDate ?? row.admissionDate)} />
            </dl>
          )}
        </BlockState>
      </Section>
    </>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="m-0 font-medium tabular-nums">{value}</dd>
    </div>
  );
}

function FeesTab({ data, collectHref }: { data: StudentPanelData; collectHref: string | null }) {
  if (data.fees.state === "hidden") {
    return (
      <Section title={p.fees.title}>
        <NotAvailable>{p.noPermission}</NotAvailable>
      </Section>
    );
  }
  return (
    <>
      <Section title={p.fees.monthsTitle}>
        <BlockState block={data.fees}>
          {(fees) => {
            const months = fees.months.filter((m) => m.state !== "none" && m.state !== "planned");
            return (
              <div className="mt-1 text-[13px] tabular-nums">
                {months.length === 0 ? <NotAvailable>{p.fees.nothingBilled}</NotAvailable> : null}
                {months.map((m) => (
                  <div key={m.month} className="flex justify-between border-b border-dashed px-0.5 py-1.5 last:border-b-0">
                    <span className="text-muted-foreground">
                      {p.fees.monthRow(m.label, p.fees.monthState[m.state])}
                    </span>
                    <b className={cn("font-semibold", m.state === "overdue" && "text-danger", m.state === "paid" && "text-primary-strong")}>
                      {rupees(m.state === "paid" ? m.paid : m.balance)}
                    </b>
                  </div>
                ))}
                <div className="mt-2 border-t pt-2">
                  <Line label={p.fees.paidSoFar} value={rupees(fees.totals.paid)} tone="text-primary-strong" />
                  {hasMoney(fees.totals.concession) ? <Line label={p.fees.concession} value={rupees(fees.totals.concession)} /> : null}
                  {hasMoney(fees.totals.previousDues) ? <Line label={p.fees.previous} value={rupees(fees.totals.previousDues)} /> : null}
                  {hasMoney(fees.totals.later) ? <Line label={p.fees.later} value={rupees(fees.totals.later)} /> : null}
                  <Line label={p.fees.balance} value={rupees(fees.totals.dueNow)} strong tone={hasMoney(fees.totals.dueNow) ? "text-danger" : "text-primary-strong"} />
                </div>
              </div>
            );
          }}
        </BlockState>
      </Section>
      {collectHref ? (
        <section className="px-[18px] py-3.5">
          <Link href={collectHref} className={cn(buttonVariants(), "w-full")}>
            <ReceiptIcon aria-hidden />
            {p.fees.collectFee}
          </Link>
        </section>
      ) : null}
    </>
  );
}

function Line({ label, value, tone, strong }: { label: string; value: string; tone?: string; strong?: boolean }) {
  return (
    <div className="flex justify-between px-0.5 py-1.5">
      <span className={strong ? "font-semibold text-foreground" : "text-muted-foreground"}>{label}</span>
      <b className={cn("font-semibold", tone)}>{value}</b>
    </div>
  );
}

const MONTH = new Intl.DateTimeFormat(intlLocale, { month: "long", year: "numeric", timeZone: "UTC" });

function AttendanceTab({ data, row }: { data: StudentPanelData; row: RosterRow }) {
  if (data.attendance.state === "hidden") {
    return (
      <Section title={p.tabs.attendance}>
        <NotAvailable>{p.noPermission}</NotAvailable>
      </Section>
    );
  }
  return (
    <>
      <Section title={p.attendance.title}>
        <AttendanceOverview data={data} row={row} />
      </Section>
      <Section title={p.attendance.monthsTitle}>
        <BlockState block={data.attendance}>
          {(att) =>
            att.months.length === 0 ? (
              <NotAvailable>{p.attendance.nothingYet}</NotAvailable>
            ) : (
              <div className="grid gap-2">
                {[...att.months].reverse().map((m) => {
                  const pct = Math.round(Number(m.attendancePercentage ?? 0));
                  return (
                    <div key={`${m.year}-${m.month}`} className="grid grid-cols-[1fr_auto_44px_40px] items-center gap-2.5 text-[13px] tabular-nums">
                      <span className="font-medium">{MONTH.format(new Date(Date.UTC(m.year ?? 0, (m.month ?? 1) - 1, 1)))}</span>
                      <span className="text-muted-foreground">{p.attendance.monthLine(m.daysAttended, m.workingDays)}</span>
                      <span className="h-[5px] overflow-hidden rounded-full bg-neutral-tint" aria-hidden>
                        <i className={cn("block h-full", attendanceTone(pct))} style={{ width: `${pct}%` }} />
                      </span>
                      <b className="text-right font-semibold">{deskCopy.row.attendance(pct)}</b>
                    </div>
                  );
                })}
              </div>
            )
          }
        </BlockState>
      </Section>
    </>
  );
}

function ResultsTab({ data, profileHref }: { data: StudentPanelData; profileHref: string }) {
  if (data.result.state === "hidden") {
    return (
      <Section title={p.tabs.results}>
        <NotAvailable>{p.noPermission}</NotAvailable>
      </Section>
    );
  }
  return (
    <Section title={p.results.title} link={<PanelLink href={profileHref}>{p.results.all}</PanelLink>}>
      <ResultOverview data={data} />
      <p className="mt-3 text-[12.5px] text-faint">{p.results.onlyLatest}</p>
    </Section>
  );
}

const quick =
  "flex flex-col items-center gap-[5px] px-1 pt-3 pb-[11px] text-xs font-semibold text-ink-2 outline-none transition-colors duration-150 hover:bg-sunk focus-visible:bg-sunk focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-primary/25 [&+&]:border-l aria-disabled:pointer-events-none aria-disabled:opacity-45 [&>svg]:size-[18px] [&>svg]:text-primary-strong";

/** Why this family can't be asked for fees yet, when that is what the WhatsApp would do (ADR-113). */
const whyNotAsk = (row: RosterRow): string | undefined =>
  row.dues?.held && hasMoney(row.dues.amount) ? feesCopy.dues.settling.wait : undefined;

/** What a WhatsApp to this family says: the fees reminder when they owe, else a hello. */
function useWhatsappText(row: RosterRow): string | undefined {
  const { m, school } = useParentMessages();
  const name = fullName(row);
  const parent = row.guardian?.name ?? "";
  return row.dues && hasMoney(row.dues.amount)
    ? m?.dues({ parent, child: name, school, amount: row.dues.amount, since: row.dues.oldestDueDate })
    : m?.hello({ parent, child: name, school });
}

export function StudentPanel({ row, onClose }: { row: RosterRow; onClose: () => void }) {
  const [tab, setTab] = useState<PanelTab>("overview");
  const data = useStudentPanel(row);
  const name = fullName(row);
  const left = Boolean(row.leftOn);
  const profileHref = `/students/${row.id}`;
  // Teachers read the register but can't take money or move a child: those
  // actions show greyed out rather than leading to a refusal.
  const { has } = useActiveContext();
  const can = { collect: has("fee_payment:create"), move: has("enrollment:update") };
  const collectHref = can.collect ? `/fees/collect?studentId=${row.id}` : null;
  const phone = row.guardian?.phone?.replace(/\s+/g, "") ?? null;
  const waText = useWhatsappText(row);
  const notYet = whyNotAsk(row);
  const isNew = Boolean(row.admissionDate && row.admissionDate >= `${todayIso().slice(0, 8)}01`);
  const src = row.photo?.thumbUrl ?? row.photo?.url;

  return (
    <aside
      aria-label={p.label(name)}
      className="sticky top-4 flex max-h-[calc(100vh-32px)] flex-col overflow-hidden rounded-[14px] bg-card shadow-card"
    >
      <div className={cn("relative px-[18px] pt-4 pb-[18px] text-white", left ? "bg-neutral" : "bg-primary-strong")}>
        <div className="-mx-1.5 -mt-1 mb-1 flex justify-end gap-1">
          <Link
            href={profileHref}
            aria-label={p.openFull}
            title={p.openFull}
            className="grid size-[30px] place-items-center rounded-lg text-white/80 outline-none hover:bg-white/14 hover:text-white focus-visible:ring-2 focus-visible:ring-white/60"
          >
            <Maximize2Icon aria-hidden className="size-4" />
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label={p.close}
            title={p.close}
            className="grid size-[30px] place-items-center rounded-lg text-white/80 outline-none hover:bg-white/14 hover:text-white focus-visible:ring-2 focus-visible:ring-white/60"
          >
            <XIcon aria-hidden className="size-[18px]" />
          </button>
        </div>
        <div className="flex items-center gap-3.5">
          <div className="relative grid size-16 flex-none place-items-center rounded-[18px] bg-white/16 font-heading text-2xl font-medium">
            {src ? (
              <img src={src} alt="" width={64} height={64} className="size-16 rounded-[18px] object-cover outline outline-1 -outline-offset-1 outline-white/10" />
            ) : (
              <span aria-hidden>{initials(name)}</span>
            )}
            {!src && !left ? (
              <span
                title={p.noPhoto}
                className={cn(
                  "absolute -right-1.5 -bottom-1.5 grid size-6 place-items-center rounded-full bg-[#F4C38C] text-[#5a3200]",
                  "shadow-[0_0_0_2px_var(--primary-strong)]",
                )}
              >
                <CameraIcon aria-label={p.noPhoto} className="size-3.5" strokeWidth={2.2} />
              </span>
            ) : null}
          </div>
          <div className="min-w-0">
            <h2 className="m-0 font-heading text-2xl leading-[1.1] font-semibold tracking-[-0.01em] text-balance">{name}</h2>
            <div className="mt-1 text-[13.5px] text-white/78 tabular-nums">
              {row.className ? p.classLine(row.className, row.sectionName, row.rollNumber) : p.notPlaced}
            </div>
          </div>
        </div>
        <div className="mt-3.5 flex flex-wrap gap-1.5 tabular-nums">
          {[row.admissionNumber, left ? p.leftOn(shortDate(row.leftOn)) : p.studying, isNew ? p.joinedThisMonth : null]
            .filter((x): x is string => Boolean(x))
            .map((pill) => (
              <span key={pill} className="rounded-full bg-white/14 px-2.5 text-[12.5px] leading-6 font-medium">
                {pill}
              </span>
            ))}
        </div>
      </div>

      <div className={cn("grid border-b", row.guardian?.whatsapp ? "grid-cols-5" : "grid-cols-4")}>
        {collectHref ? (
          <Link href={collectHref} className={quick}>
            <ReceiptIcon aria-hidden />
            {p.actions.collect}
          </Link>
        ) : (
          <span aria-disabled title={p.actions.noAccess} className={quick}>
            <ReceiptIcon aria-hidden />
            {p.actions.collect}
          </span>
        )}
        {phone ? (
          <a href={`tel:${phone}`} className={quick}>
            <PhoneIcon aria-hidden />
            {p.actions.call}
          </a>
        ) : (
          <span aria-disabled title={p.actions.noPhone} className={quick}>
            <PhoneIcon aria-hidden />
            {p.actions.call}
          </span>
        )}
        {row.guardian?.whatsapp && notYet ? (
          <button
            type="button"
            aria-disabled
            title={notYet}
            aria-label={notYet}
            // The reason shows on hover, so this one keeps its pointer.
            className={cn(quick, "cursor-not-allowed aria-disabled:pointer-events-auto")}
          >
            <WhatsAppIcon />
            {waCopy.short}
          </button>
        ) : row.guardian?.whatsapp ? (
          <a href={whatsappLink(row.guardian.whatsapp, waText)} target="_blank" rel="noreferrer" className={cn(quick, "text-[#128C4A]")}>
            <WhatsAppIcon />
            {waCopy.short}
          </a>
        ) : null}
        <Link href={profileHref} className={quick}>
          <PrinterIcon aria-hidden />
          {p.actions.print}
        </Link>
        {can.move ? (
          <Link href={profileHref} className={quick}>
            <ArrowLeftRightIcon aria-hidden />
            {p.actions.move}
          </Link>
        ) : (
          <span aria-disabled title={p.actions.noAccess} className={quick}>
            <ArrowLeftRightIcon aria-hidden />
            {p.actions.move}
          </span>
        )}
      </div>

      <div role="group" aria-label={p.label(name)} className="flex gap-0.5 border-b px-3.5 pt-2.5">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={t === tab}
            onClick={() => setTab(t)}
            className={cn(
              "relative h-[34px] rounded-t-md px-2.5 text-[13px] font-semibold text-muted-foreground outline-none transition-colors duration-150 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-primary/20",
              t === tab && "text-foreground after:absolute after:inset-x-1.5 after:-bottom-px after:h-0.5 after:rounded-full after:bg-foreground",
            )}
          >
            {p.tabs[t]}
          </button>
        ))}
      </div>

      <div className="overflow-y-auto overscroll-contain pt-1 pb-2.5">
        {tab === "overview" ? <OverviewTab data={data} row={row} collectHref={collectHref} profileHref={profileHref} /> : null}
        {tab === "fees" ? <FeesTab data={data} collectHref={collectHref} /> : null}
        {tab === "attendance" ? <AttendanceTab data={data} row={row} /> : null}
        {tab === "results" ? <ResultsTab data={data} profileHref={profileHref} /> : null}
      </div>
    </aside>
  );
}
