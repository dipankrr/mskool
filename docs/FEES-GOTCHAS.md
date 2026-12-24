# Fees — gotchas and bugs found

Read this before changing the fee system. Each entry is something that
bit us (or nearly did), why it happens, and the rule that prevents it.

Related: `docs/DOMAIN.md` §5 (the flow), `docs/DECISIONS.md` ADR-058 (the
current model), ADR-009 and ADR-049 (ledger and collection),
`.kilo/plans/2026-11-01-fees-overhaul.md` (every issue, decision and defer).

## Money and maths

- **Never use floats for money.** Amounts are `numeric(10,2)` strings on
  the wire; the server works in integer paise (`toCents`/`fromCents`), the
  mobile app in `bigint` paise (`lib/money.ts`). `parseFloat` is a bug.
- **Prices come from `fee_line_periods`, never from a division.** There is no
  yearly amount any more. A year total is the sum of the rows.
- **A due's identity is `period_key`** (`2026-11`, `q:2026-10`, `term:<id>`,
  `once`). A row number would skip or duplicate dues when months or frequency
  change, and that bug class is why the key exists.
- **A created due never changes.** Structure edits only reach dues not yet
  created. A rule change does not fix rows already written.
- **Concessions record `coveredPeriods` when created.** Spreading over "dues
  that exist now" drifted as new months arrived. *Proved in tests:* the old code
  turned a ₹1,000 concession into ₹1,600.
- **A late fee is charged once on a due.** Each part payment used to charge it
  again (₹300 in place of ₹100). `allocations.late_fee_amount` records what a
  payment charged, so a bounce undoes exactly that.
- **The rule is the one in effect when the due fell due** (`pickLateFeeRule`),
  not the one in effect today.
- **Discount is not cash.** It sits in `discount_amount`, reduces the net and
  writes a non-cash ledger row. An allocation can now be ₹0 cash with a discount,
  which is why its check is `>= 0`.
- **The total on the screen is the total that's saved.** Collect sends `expectedTotal` and the
  server refuses anything else, so a late fee or a discount can't change it unseen.
- **The amount box is fees, not cash handed over.** The late fee goes on top,
  because which dues the amount reaches decides the late fee. The bottom bar is
  the full amount.

## The fee rules (ADR-082)

- **Run the checks in any new money test.** `feesIntegrityService.check({ schoolId,
  studentIds })` returns every stored row that breaks a rule in
  `docs/design/fee-rules.md`; an empty list is clean. `fees-rules.integration.test.ts`
  runs it after every step of random action sequences (`FEES_FUZZ_RUNS`,
  `FEES_FUZZ_SEED` to widen or replay).
- **A check that never fires looks like a clean school.** *Bug found 2026-12-10:* R1's
  period patterns lost their backslashes (`d{4}` for `\d{4}`) and the overlap check
  matched nothing for two weeks while every test passed. R1 now reuses `periodSpanOf`, and
  "the daily check names each kind of break" corrupts rows on purpose and expects each
  rule's name. Add a case there for any new rule.
- **In the random run, only a refusal counts as a right answer** (`isRefusal`). A database
  error or a `TypeError` is a crash even when its text says "cannot".
- **Every cancel says why** (`cancel_reason`), and a database check refuses a cancelled
  due without one. A step that brings a student back reopens only its own reason; never
  write `paymentStatus: "cancelled"` without a reason, and never reopen "staff".
- **"Back for any part of a period" is the rule** for leaving, rejoining and pausing,
  through `periodSpanOf` and `wholeInsideAway`. Don't compare due dates for it: a due
  created late carries today's date, not its period's.
- **How often a line charges is locked once it has dues**, and a session's start can't move
  once billing has started. Both rename periods, which bills the same months twice.
- **Pass the mode to `assertSessionOpen`.** `"bill"` for anything that creates or
  reprices dues (refused in a closing session); the default for every other fee write.
  Bounce, reverse and refund skip it on purpose.
- **Run `fees-school-fuzz` after any change to fees.** It makes a small school per seed
  (terms, late-fee rule, mid-month joiners, a moving calendar), takes random staff actions,
  sometimes two at once, and after each one works every total out again from the rows, the
  screens' included. `FEES_SCHOOL_RUNS`, `FEES_SCHOOL_STEPS` and `FEES_SCHOOL_SEED` widen or
  replay it. It wants a local Postgres 18: against the cloud database it is about 100 times slower.
- **Lock order:** enrollment, fee record (`lockFeeRecord`), its dues in id order, previous
  dues, receipt counter. Take `lockFeeRecord` before reading a record you're about to bill,
  reprice, cancel or reopen: *the dues run used to bill a student in the second they left.*
- **A student can be away for two reasons at once.** After reopening dues for one, call
  `cancelIfStillAway`. Absences that touch are one (`wholeInsideAway` joins them), and a
  cancelled record is time away like a pause.
- **Undoing a payment restates the status from the money**, discount included. *Bug:* a due
  settled by discount alone stayed "paid" with ₹0 on it after its cheque bounced.
- **A per-month late fee looks only at dues that are late.** *Bug:* it used the month's oldest
  due, paid or not, so paying on the 20th a fee due on the 28th was charged.
- **ON CONFLICT DO NOTHING still runs the check constraints first.** *Bug:* a price cut after
  a big concession made the dues run fail for that student for good. Insert only what's missing.
- **A closed session's money lands in the running one.** `owedAgainAfterClose` adds what
  is owed again as previous dues linked to the receipt. Previous dues are now unique per
  (student, session, origin, source receipt).
- **Month views read `FEE_MONTH`** in the dashboard service, not `due_date`.
- **Inside a money transaction, read through it, never `db`.** *Bug found by the
  parallel tests:* late-fee pricing read the rules on the pool while the payment held its
  own connection, and ten payments at once (the pool is 10) hung the API for good. Pass
  `tx` down. Run new money tests once with `DB_POOL_MAX=1`: a stray pool read then hangs
  at once.
- **A fee write share-locks its session** (`assertSessionOpen` / `lockSessionRow` inside
  the transaction), so Close can't land between its check and its write. A check made on
  `db` before the transaction starts doesn't count; repeat it inside.
- **A lost reply is not a refusal.** The work may be done though the screen says it failed, and
  staff press again. Every write that moves money needs its own answer to the second press.
  *Bugs, found by cutting the reply off in a browser:* the second press refunded twice,
  charged twice, and showed an old receipt as "received" for a different month. Payments and
  charges send a `clientReference` made when the form opens; the server hands back the first
  one only if it pays exactly the same (`paidTheSame`), and otherwise refuses and names the
  receipt. Refunds send `alreadyRefunded`, what the box showed when it opened. The same
  concession twice is refused. On the screen, make a new reference only after a refusal
  (`isConflict`), never after a network error, and don't refresh what the open box is holding.
- **A save must never wait for the internet.** React Query's default holds a mutation pressed
  offline and sends it when the signal is back. *Bug:* on the web a ₹250 charge landed by
  itself after staff had closed the box. Both apps set `networkMode: "always"` for mutations.
- **Anything that makes a student owe more makes the due at once** (billing, resuming, a
  service). *Bug:* a bus added at the counter had no dues until the next sweep, so Collect
  asked for too little.
- **The student's Ledger tab must end on what is owed.** It is built on the web from dues and
  payments, not read from the ledger table. A due's net already has a counter discount off, and
  a refund past the fees gives late fee back. `ledger-rows.test.ts` holds both.
- **Refunds come off the newest dues first**, in `heldLines` and in the R9 check alike;
  change one, change both. After reopening dues, call `cancelReopenedForTimeAway` (cancels a
  wholly-away due back at nothing paid, writes off the rest of one still part paid).
- **A closing session still bills its own months**; only a closed one bills nothing, and
  Close waits for the session's last day.
- **`fees-year.integration.test.ts` is the whole-year walk** (faked clock, 13 students,
  close and reopen). Add a student to it for a new kind of fee change rather than a new
  one-off test; its expected totals are worked out by hand from the rules, not read back.

## Creating dues

- **Timing never changes an amount, but a paused school reads low.** While
  automatic is paused, dues nobody added don't exist, so "Due now" is too small.
  That's why the dashboard shows a card while any are waiting.
- **A period key must match what the schedule generates.** *Bug found on the walk:*
  0039 keyed old one-time dues `n:1`, a one-time line's period is `once`, and the
  next sweep created every such fee a second time (₹5,000 extra on two demo
  students). Any key change needs a check that a re-run inserts nothing.
- **The sweep bills too.** With `pnpm dev` the worker is on, so it bills unbilled
  admissions of any started structure, across every school in that database. Use
  `FEES_WORKER_DISABLED=true` if you're checking fixed numbers.
- **"Create remaining months" freezes those months.** A created due never changes,
  so a fee increase afterwards won't reach them.
- **`billingStartedAt` must be stamped before billing.** Otherwise a first due
  isn't moved up to Start billing and turns late the moment it's created.
- **Only move a due date up once a structure has started.** Flooring dates to
  today on an unstarted structure gave wrong dates.
- **Production runs the sweep from `POST /api/cron/fees`**, not the in-process worker
  (Hostinger stops idle processes). It needs `CRON_SECRET` and answers 500 when anything
  failed or a rule is broken.
- **The sweep bills active sessions** (and a current one still marked upcoming). A closing
  or closed session bills nothing new.
- **The sweep is on by default.** `FEES_WORKER_DISABLED=true` is for local walks.
  It covers all open sessions, bills unbilled admissions, reports failures and
  shows in `/health` as `feesSweeper`.
- **A sweep killed mid-run leaves its Redis lease** (`lock:fees-monthly-sweep`)
  for up to 10 minutes; every run until then reports "skipped". A test that runs
  the sweep must clear the key first, or it silently tests nothing.
- **The sweep is database-wide.** Tests pass `runMonthlySweep({ schoolIds })`.
- **`generateThrough` is one transaction per student, in sequence.** Fine for an
  hourly job; batch it before running it inside a request for thousands.

## Ledger (ADR-009, ADR-049)

- **`financial_transactions` is append-only** (a database trigger refuses
  updates/deletes). Corrections are new offsetting rows, never edits.
- **`direction` is not cash.** Opening balances, concessions, waivers and
  discounts change what is *owed*. Use `cashEffect` (`in`/`out`/`none`).
- **A refund's ledger row references the `fee_refunds` row, not the payment.**
  A reversal also writes `fee_refund` but references the payment.
- **A bounce is refused after a refund**, and a refund can include late fee
  (`refundPosition`).
- **A receipt keeps its full amount for ever.** "Paid so far" can be lower than
  the receipts add up to, so the student page shows a Refunded chip on the row.
- **Opening balances are paid through the ledger link**, not
  `payment_allocations`.
- **Concessions reach the ledger as they land on billed months.**
  `syncConcessionLedger` compares a fee record's live dues (everything but
  cancelled) with its `concession_applied` rows (`reference_table =
  'student_fee_assignments'`) and writes one row for the difference. Call it
  after anything that changes a due's concession or cancels or reopens a due.
  Counter discounts keep their own rows, referencing the payment. Records from
  before this need `scripts/backfill-concession-ledger.ts` once.
- **Assert all three agree.** `assertAgreement` in
  `fees-overhaul.integration.test.ts` compares dues, payments and ledger. Use it
  in any new money test.

## Permissions

- **Only the principal (and org admins) hold `fee_payment:approve`** by default.
  The accountant can collect and refund but can't clear, cancel, bounce or reverse.
- **Refunds go by `fee_refund:create`.** There is no approval step.
- **The fee tab is gated on `fee_report:read` or
  `student_fee_assignment:read`**; `fee_payment:read` alone has no student-bearing
  read and would open onto a denial.

## Sessions and dates

- **All fee dates are IST** (`todayInIst`).
- **Money dates are checked after the locks** (`assertMoneyDate`), so the date
  check and the write see the same row.
- **Previous dues entered by hand don't close the earlier session's dues.** Closing that
  session does (ADR-082): it carries unpaid fees forward and freezes the old dues. Until
  it's closed, staff must not collect both.
- **Demo data must sit in a current session.** With the seed's 2025-26 in October
  2026 every due was overdue and late fees fired on every payment. Seed with
  `pnpm db:seed -- --current-session`.
- **A "Pending" UPI in old demo data is not current behaviour.** UPI and card
  clear immediately now.

## Mobile

- **A money screen must not carry on past a failed read.** *Bug found on the
  device walk:* if the previous-dues read failed, collect prefilled without them
  and quoted ₹13,800 instead of ₹18,300, and Retry refetched only the dues. A
  read counts as settled only on success, and Retry refetches whatever failed.
- **A student can owe with no fee record**, through previous dues. A row must not
  print "Not billed" with no amount, and "of N" must count them, or it reads "3/2".
- **Same-date dues need a fixed order** (`oldestFirst`: date, then name). A month's
  fees share a due date, and the order decides where a part payment lands.
- **Amount inputs must stop at two decimals** (`sanitizeAmountInput`);
  `parseMoney` rejects a third decimal and the value would silently vanish.
- **Format money with `formatMoney`** and dates with `formatReadableDate` wherever
  a person reads them. A raw wire string ("400.00", "2026-04-01") is a bug.
- **Invalidate `utils.fees.dashboard`** with any mutation that moves money or dues,
  or the dashboard shows old figures.
- **`FormSheet` needs keyboard avoidance on Android** (`behavior="padding"`).
- **A dead stored session must go to sign-in**, not a Retry.
- **Device walks with `adb shell input text`:** if the target field is not
  focused, keystrokes reach the React Native dev menu — "r" reloads the app.
- **Git Bash rewrites `/sdcard` in adb arguments** unless `MSYS_NO_PATHCONV=1` is
  set. The emulator's screenshots can also freeze while the app runs on: if the
  clock stops, trust `uiautomator dump` and cycle the screen.

## OpenAPI

- **A REST input can't repeat `id` inside `data`.** The generator crashes at
  startup with `Unrecognized key: "id"`. Keep `id` at the top level.
- **List inputs don't fit a REST body.** `payment.quote` has no OpenAPI meta for
  that reason. Paging inputs use `z.coerce.number()`.

## Corrections (ADR-103)

- **Which plan a month belongs to comes from `student_fee_assignments.plans`**, not only
  `feeStructureId` (that is the latest one). Use `rowsOfPlans`, `billedFromPlan` and
  `onOnePlan`; a query on `feeStructureId` alone misses students who moved.
- **Previews are the real change, rolled back.** Don't write a second calculation for a screen:
  the two would drift, and the save checks the total the person saw (`expected`).
- **Reopening a due** (bounce, refund, restore, rejoin) must ask `leftBehindByMove` first.
- **Fees check only reads.** A new way for a school to lose money quietly belongs there.

## Billing by the month, or all up front

- **There is no "up front" setting.** A school bills up front by pressing "Create all remaining
  months" (`fee_dues_runs`). From then on `throughOf` gives late joiners, moved students and new
  services the whole session too, for the whole school or the class it was pressed for.
- **Only what is coming up may differ** between the two kinds of school. What is owed, overdue,
  printed or shown to a parent about now must be the same;
  `fees-monthly-upfront.integration.test.ts` runs one school both ways for a year.
- **A due in a coming month doesn't mean the school billed it.** One family paying ahead has dues in
  every month. Use `billedMonths`, not "does any row exist".
- **Group by the month a due is for, not its due date.** A school that starts mid-session has every
  earlier month's due dated the day it was billed.
- **A due reopened after time away is dated no earlier than the day they came back**, or it is late
  on arrival.
- **Never hide a month that isn't billed from a parent.** It is "still to come", with its amount.
  Otherwise one month paid reads as the whole session paid.
- **`generateThrough` reads 500 students at a time and writes 100.** If a group fails it is done one
  student at a time, so one bad record can't stop a school. Don't put a query inside its loops.

## Open

- Promotion and carry-forward, gateway, receipt PDF, CSV import, class-wide
  one-off charges, web parity: section 7 of the overhaul plan.
