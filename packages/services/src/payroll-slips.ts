import { salarySlips, staffAdvanceReturns, staffAdvances, type SlipDetail } from "@repo/db/schema";
import { and, eq, inArray } from "drizzle-orm";

import { fromCents, toCents } from "./fees-maths";
import type { Deductions, PayKind, PayMonth } from "./payroll-maths";
import { advanceEffects, advancesWhere, payDate, rs, writeLedger, type AdvanceFact, type Branch, type LedgerLine, type PersonFact, type Tx } from "./payroll-store";
import { refuse } from "./service-error";

/**
 * Writing slips, for both ways of running payroll: the slip, the advance it
 * takes back and the ledger line always go in together, and come out together
 * when a month is reopened.
 */

export type NewSlip = {
  person: PersonFact;
  figures: Deductions & { payKind: PayKind; salary: bigint; days: number; daysInMonth: number; earned: bigint };
  advances: readonly { advance: AdvanceFact; amount: bigint }[];
  change: bigint;
  changeReason: string | null;
  net: bigint;
  held?: string | null;
  detail?: SlipDetail;
};

export async function addSlips(tx: Tx, b: Branch, createdBy: string | null, month: PayMonth, slips: readonly NewSlip[]): Promise<number> {
  if (!slips.length) return 0;
  const date = payDate(month);
  const takenOf = (s: NewSlip) => s.advances.reduce((n, a) => n + a.amount, 0n);
  const rows = await tx
    .insert(salarySlips)
    .values(
      slips.map((s) => ({
        ...b,
        staffId: s.person.staffId,
        month,
        payKind: s.figures.payKind,
        salary: fromCents(s.figures.salary),
        days: String(s.figures.days),
        daysInMonth: s.figures.daysInMonth,
        earned: fromCents(s.figures.earned),
        pf: fromCents(s.figures.pf),
        esi: fromCents(s.figures.esi),
        professionalTax: fromCents(s.figures.professionalTax),
        tds: fromCents(s.figures.tds),
        advance: fromCents(takenOf(s)),
        change: fromCents(s.change),
        changeReason: s.change ? s.changeReason : null,
        net: fromCents(s.net),
        heldAt: s.held ? new Date() : null,
        heldReason: s.held ?? null,
        detail: s.detail ?? null,
        createdBy,
      })),
    )
    .returning({ id: salarySlips.id, staffId: salarySlips.staffId });
  const slipOf = new Map(rows.map((r) => [r.staffId, r.id]));

  const returns = slips.flatMap((s) =>
    s.advances.map((a) => ({
      organizationId: b.organizationId,
      schoolId: a.advance.schoolId,
      advanceId: a.advance.id,
      slipId: slipOf.get(s.person.staffId)!,
      amount: fromCents(a.amount),
      returnedOn: date,
      createdBy,
    })),
  );
  if (returns.length) await tx.insert(staffAdvanceReturns).values(returns);

  await writeLedger(
    tx,
    b,
    createdBy,
    slips.flatMap((s): LedgerLine[] => {
      const slipId = slipOf.get(s.person.staffId)!;
      const { here, elsewhere } = advanceEffects(b, s.advances, month, slipId, date);
      const cuts = s.figures.earned + s.change - s.net;
      const note = [`Earned ${rs(s.figures.earned)}`, cuts ? `deductions ${rs(cuts)}` : "", s.change ? `changed by ${rs(s.change)}: ${s.changeReason}` : ""];
      return [
        { staffId: s.person.staffId, kind: "month_added", due: s.net, advance: -here, month, date, note: note.filter(Boolean).join(", ").slice(0, 500), slipId },
        ...elsewhere,
      ];
    }),
  );
  return rows.length;
}

/**
 * Take slips out again (B7). The rows stay, voided; the advances they took
 * back are owed again; and the ledger gets a line for the opposite amount on
 * the same date, so every total is as if the month had never been added.
 */
export async function voidSlips(tx: Tx, b: Branch, userId: string, slips: readonly (typeof salarySlips.$inferSelect)[], note: string) {
  if (!slips.length) return;
  const ids = slips.map((s) => s.id);
  const returns = await tx.select().from(staffAdvanceReturns).where(inArray(staffAdvanceReturns.slipId, ids));
  const advances = returns.length ? await advancesWhere(tx, b, inArray(staffAdvances.id, returns.map((r) => r.advanceId))) : [];
  if (advances.some((a) => a.closedReason !== null)) {
    throw refuse("CONFLICT", "An advance this month took back from was closed after it, so it has to stay as it is. Put it right in the next month.");
  }
  await tx.update(staffAdvanceReturns).set({ amount: "0" }).where(inArray(staffAdvanceReturns.slipId, ids));
  await tx.update(salarySlips).set({ voidedAt: new Date() }).where(and(eq(salarySlips.organizationId, b.organizationId), inArray(salarySlips.id, ids)));
  await writeLedger(
    tx,
    b,
    userId,
    slips.flatMap((s): LedgerLine[] => {
      const date = payDate(s.month);
      const back = returns
        .filter((r) => r.slipId === s.id)
        .flatMap((r) => {
          const advance = advances.find((a) => a.id === r.advanceId);
          return advance ? [{ advance, amount: -toCents(r.amount) }] : [];
        });
      const { here, elsewhere } = advanceEffects(b, back, s.month, s.id, date);
      return [{ staffId: s.staffId, kind: "month_reopened", due: -toCents(s.net), advance: -here, month: s.month, date, note, slipId: s.id }, ...elsewhere];
    }),
  );
}
