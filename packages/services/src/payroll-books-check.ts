import { db } from "@repo/db";
import { sql } from "drizzle-orm";

import type { Branch, Reader, Tx } from "./payroll-store";
import { refuse } from "./service-error";

/**
 * THE BOOKS ARE CHECKED INSIDE EVERY SAVE (ADR-112). Slips, payments, advances
 * and the ledger say the same thing in different rows. After any payroll write,
 * and before it is kept, they are added up against each other. If a person's
 * rows stopped agreeing, the whole save is undone.
 */

export type BookFault = { staffId: string; what: string };

export async function bookFaults(tx: Reader, b: Branch): Promise<BookFault[]> {
  const rows = await tx.execute<{ staff_id: string; what: string }>(sql`
    with people as (
      select distinct staff_id from payroll_ledger_entries where organization_id = ${b.organizationId} and school_id = ${b.schoolId}
      union select staff_id from salary_slips where organization_id = ${b.organizationId} and school_id = ${b.schoolId}
      union select staff_id from staff_advances where organization_id = ${b.organizationId} and school_id = ${b.schoolId}
      union select staff_id from salary_opening_dues where organization_id = ${b.organizationId} and school_id = ${b.schoolId}
    ),
    slips as (select s.* from salary_slips s join people using (staff_id)),
    paid as (select slip_id, sum(amount) amount from salary_payments join people using (staff_id) where cancelled_at is null and slip_id is not null group by 1),
    old_paid as (select opening_due_id, sum(amount) amount from salary_payments join people using (staff_id) where cancelled_at is null and opening_due_id is not null group by 1),
    lent as (select a.* from staff_advances a join people using (staff_id)),
    back as (select r.advance_id, r.slip_id, r.amount from staff_advance_returns r join lent a on a.id = r.advance_id),
    back_slip as (select slip_id, sum(amount) amount from back where slip_id is not null group by 1),
    back_advance as (select advance_id, sum(amount) amount from back group by 1),
    typed as (select staff_id, month, sum(amount) amount from payroll_lines join people using (staff_id) where removed_at is null group by 1, 2),
    due as (
      select staff_id, sum(v) v from (
        select staff_id, due_change v from payroll_ledger_entries join people using (staff_id)
        union all select staff_id, paid - net from slips where voided_at is null
        union all select staff_id, paid - amount from salary_opening_dues join people using (staff_id) where closed_at is null
      ) x group by 1
    ),
    owing as (
      select staff_id, sum(v) v from (
        select staff_id, advance_change v from payroll_ledger_entries join people using (staff_id)
        union all select staff_id, -amount from lent where closed_at is null
        union all select a.staff_id, r.amount from back r join lent a on a.id = r.advance_id where a.closed_at is null
      ) x group by 1
    )
    select staff_id, 'slip ' || month || ' does not add up' what from slips where earned + change - pf - esi - professional_tax - tds - advance <> net
    union all select staff_id, 'slip ' || month || ' printed lines differ from its pay' from slips where detail is not null
      and (select coalesce(sum((l->>'amount')::numeric), 0) from jsonb_array_elements(detail->'earnings') l) - (select coalesce(sum((l->>'amount')::numeric), 0) from jsonb_array_elements(detail->'deductions') l) <> net
    union all select s.staff_id, 'slip ' || s.month || ' one-time amounts differ' from slips s left join typed t on t.staff_id = s.staff_id and t.month = s.month where s.voided_at is null and s.detail is not null and s.change <> coalesce(t.amount, 0)
    union all select s.staff_id, 'slip ' || s.month || ' paid differs from its payments' from slips s left join paid p on p.slip_id = s.id where s.paid <> coalesce(p.amount, 0)
    union all select s.staff_id, 'slip ' || s.month || ' advance differs from what came back' from slips s left join back_slip r on r.slip_id = s.id where (case when s.voided_at is null then s.advance else 0 end) <> coalesce(r.amount, 0)
    union all select staff_id, 'two slips for ' || month from slips where voided_at is null group by staff_id, month having count(*) > 1
    union all select o.staff_id, 'old amount paid differs from its payments' from salary_opening_dues o join people using (staff_id) left join old_paid p on p.opening_due_id = o.id where o.paid <> coalesce(p.amount, 0)
    union all select a.staff_id, 'more came back than the advance' from lent a join back_advance r on r.advance_id = a.id where r.amount > a.amount
    union all select staff_id, 'ledger and salary due differ' from due where v <> 0
    union all select staff_id, 'ledger and advances differ' from owing where v <> 0
  `);
  return [...rows].map((r) => ({ staffId: r.staff_id, what: r.what }));
}

/** Undo the save if it broke something. What was already wrong before it doesn't stop the school from working. */
export async function assertBooks(tx: Tx, b: Branch): Promise<void> {
  const now = await bookFaults(tx, b);
  if (!now.length) return;
  const before = new Set((await bookFaults(db, b)).map((f) => `${f.staffId}|${f.what}`));
  const fresh = now.filter((f) => !before.has(`${f.staffId}|${f.what}`));
  console.error(`[payroll] books don't agree in school ${b.schoolId} (${fresh.length} new):`, now.slice(0, 20));
  if (fresh.length) throw refuse("CONFLICT", "The payroll books didn't add up after this change, so nothing was saved. Contact mskool support.");
}
