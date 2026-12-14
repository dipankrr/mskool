# Full payroll (ADR-091)

Goal: the second way of running payroll. Absent days, unpaid leave and one-time amounts change the
pay. The month is a draft until someone finalises it. Rules: `docs/design/staff-pay-rules.md`
(S, P, D, T rows). Mockups: `staff-pay.html`, web and mobile.

## How it works

- **The way is per month.** `payroll_ways` keeps "from this month, track / full". A change counts
  from a month that has not started (T11). Nothing saved = track, so today's branches need no backfill.
- **A draft is not stored.** It is worked out on every read from salaries, staff attendance, leave and
  advances (P2). Only what a person typed is stored: `payroll_answers` (hold, typed days, pay while
  suspended, advance this month) and `payroll_lines` (one-time amounts, arrears, corrections).
- **Finalising copies the figures into `salary_slips`**, with every line of the slip in `detail`, and
  adds the ledger lines. After that the existing payments, dues, ledger and slips work unchanged.
- **Reopening voids the slips** (`voided_at`) and the month (`reopened_at`, reason) and takes the
  figure out of the ledger with a `month_reopened` line. Finalising again makes new slips. Nothing is
  deleted. Only the newest month, and only when nobody is paid (P6).
- **On hold**: the slip is made and marked held, as in track. The school owes it, so it shows in the
  ledger and in Salary due (B5, D2). "Finalise now" works it out again and removes the hold. Someone
  with no salary has no slip until they have one.
- **The open month** is the one after the newest added month. Its draft fills all month. It can be
  finalised from its last day. That is also the day the month before moves to Salary due (D1).
- **Attendance is locked** for a finalised month: marks and leave are refused on the server, whoever
  asks (P5, A9). The staff calendar may still change; pay does not (C10).
- Finalising and reopening need `payroll:pay`; the rest `payroll:manage` (W3).

## Choices made here

- Monthly PF, ESI and tax are not cut in a month with no pay at all. Otherwise, deductions above the
  pay stop the finalise (S9).
- Arrears scale with what the old month paid, so a day cut then is also cut from the raise.
- Finalising sends the total the person saw. If the draft moved, it is refused and shown again.

## Slices

1. Schema and migration 0085.
2. `payroll-full-maths.ts` with tests on the sample month of the rules.
3. Drafts, finalise, reopen, finalise one, lines, answers, arrears, settlement, attendance lock.
4. Contract, router, integration tests, openapi.
5. Web: settings and setup, month page (draft / finalised), slip, home, arrears preview, settlement,
   attendance lock strips.
6. Phone: the same.
7. Walk both against the mockups. Docs: ADR-091, TASKS, MOBILE_PLAN row.
