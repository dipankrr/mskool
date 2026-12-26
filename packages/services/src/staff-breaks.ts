import { payrollLines, staff, staffBreaks } from "@repo/db/schema";
import { and, asc, eq, exists, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";

import { dayShift } from "./calendar-tools";
import { inSpan, monthEnd, monthStart, type PayMonth, type Span } from "./payroll-maths";
import type { Branch, Reader, Tx } from "./payroll-store";

/**
 * DAYS SOMEBODY WASN'T HERE, OR WAS SUSPENDED (ADR-111). The staff row says how
 * things are now. A month's pay and attendance ask how they were on each day,
 * and get it from here.
 */

export type Breaks = { away: Span[]; suspensions: Span[]; moves: { schoolId: string; on: string }[] };
/** Suspended with no date on record: every day counts as suspended, so somebody is asked. */
const ALWAYS: Span = { from: "0001-01-01", to: null };

export async function breaksOf(tx: Reader, organizationId: string, people: readonly { staffId: string; status: string }[]): Promise<Map<string, Breaks>> {
  const rows = people.length
    ? await tx
        .select({ staffId: staffBreaks.staffId, schoolId: staffBreaks.schoolId, kind: staffBreaks.kind, from: staffBreaks.fromDate, to: staffBreaks.toDate })
        .from(staffBreaks)
        .where(and(eq(staffBreaks.organizationId, organizationId), inArray(staffBreaks.staffId, people.map((p) => p.staffId))))
        .orderBy(asc(staffBreaks.fromDate), asc(staffBreaks.id))
    : [];
  const out = new Map<string, Breaks>(people.map((p) => [p.staffId, { away: [], suspensions: [], moves: [] }]));
  for (const { staffId, schoolId, kind, from, to } of rows) {
    const mine = out.get(staffId)!;
    if (kind === "moved") mine.moves.push({ schoolId, on: from });
    else mine[kind === "away" ? "away" : "suspensions"].push({ from, to });
  }
  for (const p of people) {
    const mine = out.get(p.staffId)!;
    if (p.status === "suspended" && !mine.suspensions.some((s) => s.to === null)) mine.suspensions.push(ALWAYS);
  }
  return out;
}

export const suspendedOn = (person: Pick<Breaks, "suspensions">, date: string): boolean => inSpan(person.suspensions, date);

/**
 * Someone who moved away, as this branch sees them in a month: here if they
 * moved in it or after it, and away for all of it otherwise, so an amount that
 * was waiting is paid without a salary beside it.
 */
export const asPaidHere = <P extends Breaks & { schoolId: string }>(person: P, b: Branch, month: PayMonth): P =>
  person.schoolId === b.schoolId || person.moves.some((m) => m.schoolId === b.schoolId && m.on > monthStart(month))
    ? person
    : { ...person, away: [...person.away, { from: monthStart(month), to: monthEnd(month) }] };

/**
 * People this branch still pays for a month although they are somewhere else
 * now (A15): they moved in that month or after it, or an amount is waiting for
 * them in it, and the branch they are in doesn't run payroll for it. Without
 * this, nobody would.
 */
export async function stillPaidHere(tx: Reader, b: Branch, month: PayMonth): Promise<string[]> {
  const rows = await tx
    .selectDistinct({ staffId: staffBreaks.staffId })
    .from(staffBreaks)
    .innerJoin(staff, eq(staff.id, staffBreaks.staffId))
    .where(
      and(
        eq(staffBreaks.organizationId, b.organizationId),
        eq(staffBreaks.schoolId, b.schoolId),
        eq(staffBreaks.kind, "moved"),
        or(
          gt(staffBreaks.fromDate, monthStart(month)),
          exists(tx.select({ one: sql`1` }).from(payrollLines).where(and(eq(payrollLines.staffId, staffBreaks.staffId), eq(payrollLines.month, month), isNull(payrollLines.removedAt)))),
        ),
        ne(staff.schoolId, b.schoolId),
        sql`not exists (select 1 from payroll_settings s where s.school_id = ${staff.schoolId} and s.first_month <= ${month})`,
      ),
    );
  return rows.map((r) => r.staffId);
}

type Who = { organizationId: string; schoolId: string; staffId: string; createdBy: string | null };

export const addBreak = (tx: Tx, who: Who, kind: typeof staffBreaks.$inferInsert.kind, span: Span) => tx.insert(staffBreaks).values({ ...who, kind, fromDate: span.from, toDate: span.to });

/** The first day they are no longer suspended. Lifted as a mistake, the suspension has no days at all. */
export async function endSuspension(tx: Tx, organizationId: string, staffId: string, firstDayAfter: string | null) {
  const open = await tx
    .select({ id: staffBreaks.id, from: staffBreaks.fromDate })
    .from(staffBreaks)
    .where(and(eq(staffBreaks.organizationId, organizationId), eq(staffBreaks.staffId, staffId), eq(staffBreaks.kind, "suspended"), isNull(staffBreaks.toDate)));
  for (const b of open) {
    const end = firstDayAfter !== null && firstDayAfter > b.from ? firstDayAfter : b.from;
    await tx.update(staffBreaks).set({ toDate: dayShift(end, -1) }).where(eq(staffBreaks.id, b.id));
  }
}
