# Fee rules: what must always be true

> **Status: agreed 2026-11-26, built as ADR-082.** Every rule that can be read from stored
> rows is a check in `fees-integrity.service.ts`, run after every step of the random test
> and daily in production (`POST /api/cron/fees`). Section 11 says what each rule's state
> is after the build; sections 1 to 7 keep the state found by the review.

Each rule says what must be true, why it matters, and where it stands today:

| Mark | Means |
|---|---|
| **Holds** | The code makes it true, and we checked. |
| **Broken** | We found a real case where it fails. The finding number is from the 2026-11-25 review. |
| **Suspected** | The code reads like it can fail, but nobody has reproduced it yet. |
| **Unchecked** | Probably true, but no test or check proves it. |
| **Decide** | Depends on a choice in section 8. |

Plain words used on this page:

| Word | Means |
|---|---|
| **Schedule** | A fee line's rows: one per period, with its amount and due date (`fee_line_periods`). |
| **Period** | What one due charges for: a month, a quarter, a half-year, a term, or once. |
| **Due** | One charge on one student for one period (`fee_installments`). |
| **Live due** | A due that is unpaid, part-paid or paid. Not cancelled or waived. |
| **Fee record** | A student's link to a fee structure for a session (`student_fee_assignments`). |
| **Previous dues** | Money owed from before this session (`opening_balances`). |
| **Payment** | One receipt. It can pay several dues and previous dues. |
| **Ledger** | The add-only money log (`financial_transactions`). |

---

## 1. Who owes what

**R1. One charge per month.** A student never has two live dues for the same fee
type that cover the same month. Monthly, quarterly, term and once all count, so a
quarterly due for April to June and a monthly due for May cover the same month.
*Why:* this is double billing, the worst bug a fee system can have.
**Broken (#1):** changing a line from monthly to quarterly after billing keeps the
monthly dues and adds quarterly ones. It shows up on a dev student today.
**Suspected:** editing the session's dates after billing gives the quarters new
names, so the same thing can happen.

**R2. Only what the schedule says.** When a due is created, its amount is the
schedule row's amount, or less for a joiner part-way through a period (ADR-050).
Never more.
**Unchecked.** True by the code's design, but no test checks it.

**R3. Nothing for time away.** No live due for a period the student was entirely
away for: before their fee start date, after they left, or between leaving and
rejoining.
**Broken (#8):** services (transport and the like) ignore the time away.
**Broken (new):** suspending a fee record ("long medical leave") only delays the
dues. Restoring it creates every month of the suspension, all dated the day it
was restored, because nothing records when it was suspended.

**R4. Nothing goes missing.** Every period a student should pay for gets a due:
on the schedule, attended, structure started, and due by today in automatic mode.
The only exception is a due staff cancelled on purpose.
**Broken (#7):** a due dated between leaving and rejoining stays cancelled, even
when the period runs past the rejoin date, and it can never be created again.
That also hits a monthly due in the rejoin month.
**Broken (new), same cause:** restoring a cancelled fee record never reopens its
cancelled future dues, so every month already created is lost for good. The same
happens to a service stopped and started again after "Create remaining months":
the months in between stay cancelled and the student rides free.
**Decide (#6):** a due cancelled by mistake can never come back.

**R5. A created due keeps its price, unless staff correct it.** Editing a plan never
changes a due already made. Its `amount` changes only through "Correct their dues" or a
move to another plan: shown first, never below what was paid, and the old price stays on
the due (`price_history`). Otherwise only its concession, discount, paid amount and
status can change. **Holds** (ADR-103).

**R6. Concessions give exactly what was granted.** A percentage gives that share
of each due it covers. A flat concession gives its amount spread over the dues it
covers, never more in total, and the full amount once all of them exist.
A percentage also covers what is added after it was given, on its fee and inside its dates: a fee put
on the plan, a month, the admission fee of a student marked new (owner, 2026-12-27). A due already
made keeps what was decided for it. Services stay outside, and a flat amount never grows.
**Broken (#10):** if the schedule's amounts change after some of those dues exist,
the total given drifts away from the amount granted.

**R7. Net never below zero.** Net = amount − concession − discount, and it is never
negative.
**Holds** (database check).

**R30. A retired structure stops billing, or says it doesn't.** Today retiring a
structure only hides it and frees its sections. Its students keep their fee
records on it, and the monthly run keeps creating dues from its schedule.
**Decide:** that may be wanted (the old price for students already on it), but
nothing tells staff, and a replacement structure doesn't move anyone across.

**R8. The right students pay the right lines.** A "new students only" line bills
only new students. An optional fee type is never on a structure; it is paid
through a service.
**Holds** (verified on live data).

## 2. Money in

**R9. Paid matches the records.** What a due shows as paid equals what payments
put on it, minus what refunds took back off it. The same goes for previous dues.
**Unchecked.** The test helper `assertAgreement` does *not* check this. Refunds
store no record of which due they came off. The split is worked out again from a
fixed order each time, so it can't be checked later from stored rows alone.

**R10. Never more than owed.** Paid never exceeds net on a live due.
**Holds** (database check).

**R11. A payment adds up.** A payment's amount equals the sum of what it put on
dues and on previous dues. Its late fee equals the sum of the late fees on its
lines.
**Unchecked.** Old dev data has one payment that breaks the late-fee half (#39).

**R12. A retry never pays twice.** Sending the same payment again, with the same
reference, gives back the same payment or a refusal. Never a second payment, and
never the old payment for a different amount.
**Holds** for normal collection. **Broken (#21):** the one-off charge path doesn't
compare the amount.

**R13. Receipt numbers.** Unique within a school. Never reused, never going
backwards.
**Holds** (unique index, and the counter can't be set lower).

**R14. Late fee, once.** A due is charged a late fee at most once, by the rule in
effect when it fell due. Undoing the payment removes exactly what that payment
charged.
**Holds** (verified).

**R15. Two cashiers at once.** Two collections for the same student at the same
moment never put the same rupee of a due on two receipts.
**Unchecked.** The locks look right, but nobody has tested it in parallel.

## 3. Money back and undo

**R16. Undo puts things back exactly.** A bounce, reversal or cancel returns every
due and previous due to what it was before that payment, including late fee and
discount.
**Holds** (verified).

**R17. Never refund more than was received.** Refunds on a payment never exceed
what it took in, including late fee.
**Holds** (`refundPosition`). **Unchecked** under two refunds at once.

**R18. No money on a cancelled due.** A due with any payment on it can't be
cancelled.
**Holds.**

## 4. The ledger

**R19. Add only.** Ledger rows are never changed or deleted.
**Holds** (database trigger).

**R20. Cash agrees.** For every student, cash in the ledger equals the cash on
payments that stand, minus refunds and reversals.
**Unchecked** outside tests, and the tests only check payments that were undone.

**R21. The day book is the counter.** The day book for a date lists every rupee
that came in or went out that day.
**Broken (#22):** reversals are left out.

## 5. Sessions and dates

**R22. A closed session is frozen.** Once a session is closed, nothing can bill,
collect, give a concession or change a schedule in it. Only bounce, reversal and
refund still work, because money that went wrong must be recorded whenever it
turns up.
**Broken (#2):** nothing can close a session. All 879 sessions in the dev database
are "upcoming". Even with a closed session, most writes never check: only
creating a line, editing a line, adding a service, adding a concession, starting
billing, settings, previous dues, one-offs, dues runs and collection do. These
skip it: schedule row edit (#14), rejoining (#15), leaving, waive, cancel a due,
cancel previous dues, withdraw a concession, stop a service, suspend or cancel a
fee record, retire a structure and change its sections.

**R23. Changing a setting never changes what's owed by surprise.** Changing the
session's dates, charged months or due day after billing either leaves every
existing due as it is, or is refused, or shows staff exactly what changes before
saving.
**Suspected:** session dates (see R1). **Decide (#16):** charged months and due day
don't reach existing lines at all, and the screen doesn't say so.

**R24. Money dates make sense.** Payment and refund dates are inside the session
and never in the future. All fee dates are IST.
**Holds** for payments and refunds. **Broken (#20):** a one-off charge's due date
is not checked.

**R25. Reports show the right month.** A due counts toward the month it charges
for. Its due date decides only whether it's late.
**Broken (#5):** dues created late are dated the day they were made, so November
shows April to October's fees.

## 6. Who can see what

**R26. Tenancy.** Every fee read and write is limited to the caller's organisation
and branch (hard rule 1, ADR-067).
**Holds** where checked. Not every path was checked.

**R27. Families see only their own child, and only family fields.**
**Decide (#36):** the family copy of a receipt shows the staff remarks, which goes
against the portal's own rule.

## 7. Running in production

**R28. Automatic means automatic.** A school on automatic gets each month's dues
without anyone doing anything.
**Broken (#3):** the worker is off on Hostinger, and nothing else runs it.

**R29. Someone is told.** If a dues run fails, or the money stops adding up
(R9, R11, R20), someone sees it within a day.
**Broken (#4):** failures only go to the server log.

---

## 8. Decisions for the owner

The audit's fixes depend on these. Each one has a suggestion. **Agreed** marks the
ones the owner accepted on 2026-11-26; the rest are still open.

1. **Changing a line after billing has started** (R1). Refuse a frequency change
   once any due exists for that line? Or allow it, cancelling the unpaid dues and
   creating new ones, with a preview first? *Suggestion:* refuse for now. It's the
   safe choice. *Correction:* a line can't be removed today, so "retire it and add a
   new one" isn't possible; the likely answer is "change from a chosen month". The same question
   applies to unticking a period whose dues already exist: today those dues stay
   owed, and the screen doesn't say so.
   **Agreed:** once a line has any dues, how often it's charged is locked; price,
   months and who pays can still change, and the screen says that dues already
   created keep their price. "Change from a chosen month" comes later.
2. **Session dates after billing** (R1, R23). Refuse moving the start date once
   billing has started? *Suggestion:* yes. Allow extending the end date only.
   **Agreed.**
3. **Bringing a cancelled due back** (R4, #6). Should staff be able to restore one?
   *Suggestion:* yes, for a due cancelled by hand, with a ledger-free status change
   and an audit note. **Agreed.**
4. **Rejoining in the middle of a period** (R4, #7). Charge the full period, part of
   it, or nothing? *Suggestion:* the same rule as a new joiner (ADR-050), so the
   answer doesn't depend on whether they left before.
   **Decided (owner left it to the agent):** a student back for any part of a
   period owes it, by the joiner rule. Leaving marks its cancelled dues "left";
   rejoining reopens only those whose period ends after the rejoin date, never
   one staff cancelled by hand. The price on a due never changes, so where the
   school prorates a joining month, the part-way reduction is a recorded
   discount ("rejoined on …"). The same works when all dues were created upfront.
5. **Which month a late-created due belongs to** (R25). *Suggestion:* the month it
   charges for, in every report and month view. The due date only decides late.
   **Agreed.**
6. **One-off charges when a student leaves.** Today an unpaid one-off dated after
   the leaving day is cancelled; one dated before it stays. Keep that, or always
   keep one-offs because the goods were handed over?
   **Agreed:** leaving never cancels a one-off charge. Staff cancel one by hand.
7. **Staff remarks on the family receipt** (R27). Show, hide, or a separate
   "note for parents" field?
   **Agreed:** hide staff remarks on the family copy now; a parents' note later.
8. **Closing a session** (R22). Who closes it, when, and can it be reopened?
   **Agreed:** Upcoming → Active (by itself, when it becomes current) → Closing
   (by itself, when the next session becomes current: old dues can still be
   collected, nothing new is billed) → Closed (the principal or admin, by hand).
   Only the org admin can reopen, with a reason, and it is logged.
9. **Suspending a fee record** (R3). *Correction:* the restore sheet already says
    missed dues are created, so today's behaviour is stated, not a bug. The hint
    "no new dues until restored" still reads as if those months are free. Should the months of a suspension be owed
    on restore, or skipped like time away? *Suggestion:* skipped, recorded the
    same way as leaving. **Agreed:** paused months are not owed.
10. **Retiring a structure** (R30). Keep billing its students, or refuse to retire
    it while students are on it?
    **Decided (owner left it to the agent):** for now, refuse retiring a structure
    while students are billed from it, and say how many. Later, with "change from a
    month" (#1), add "move these students to another structure from a month":
    the old structure's unpaid dues from that month are cancelled ("moved"), the
    new one's are created, and dues already paid stay at the old price. The
    difference is shown to staff, never charged or refunded by itself.
    **Built** 2026-12-24 (ADR-103), except moving a whole plan's students at once.
11. **Writes in a closed session** (R22). Which of waive, cancel a due, withdraw a
    concession and stop a service should still work after closing?
    *Suggestion:* none. Only bounce, reversal and refund, as ADR-058 says.
    **Agreed:** a closed session is read-only. Bounce, reversal and refund still
    work, because the money really moved, but whatever becomes owed again is added
    to the current session as a new previous-dues entry linked to the receipt;
    the carried entry never changes. The old due is reopened too, so the closed
    year's record stays true, but nothing can be collected there. A refund in a
    closed session asks: "money back only" (owes nothing again) or "they owe this
    again". Closing is refused while any cheque, DD or NEFT payment is pending.
    Closing carries each student's unpaid dues into the current session as one
    previous-dues entry, so the same money can't be collected in both years.
12. **Charged months and due day** (R23, #16). Should changing them update lines
   not yet billed, or stay "new lines only" with a clear note on the screen?
    **Agreed:** on save, offer to update existing lines for months not yet
    created. Dues already created never change.

13. **New admission** (raised by the owner). **Agreed:** admission gets a "New
    admission" yes/no, filled in by today's rule as a guess and changeable. It can
    also be changed on the student's fee page until a new-students-only fee has
    money on it. Bulk onboarding defaults to "no".

## 9. Already written down wrong

ADR-058 says "Editing months or frequency cannot skip or duplicate a due." That
is not true (R1). It gets corrected when the fix is decided.

## 10. How these become checks

- **R1, R3, R4, R7, R9 to R11, R13, R18 and R20** are facts about stored rows. Each
  becomes one SQL check that returns the rows breaking it.
- The **random-sequence test** runs realistic chains of actions against the test
  database: bill, change, leave, rejoin, concession, pay, refund, undo. It runs
  every check after each step and prints the steps that broke one.
- The **same SQL checks run daily in production** and alert when any row comes
  back (R29).
- R15 and R17 get their own parallel tests. R22 to R25 get one test per write path.

## 11. After the build (2026-11-26)

| Rule | Now | How |
|---|---|---|
| R1 one charge per month | Holds | Frequency locked once a line has dues; session start can't move after billing. Checked. |
| R2 only what the schedule says | Holds | Checked daily by the second calculation (section 12.2). |
| R3 nothing for time away | Holds | Services skip time away; pauses are spans. A refund, bounce or reversal that reopens a due for time away cancels it ("left" or "paused"), or writes off the rest if part is still paid. Checked by the tests. |
| R4 nothing goes missing | Holds | Cancel reasons; rejoin, restore and services reopen their own. Closing a session bills what the hourly run had not. Checked daily (12.2). |
| R5, R7, R8, R10, R13, R14, R16, R18, R19 | Hold | Unchanged; R7, R10, R18 are checked. |
| R6 concessions exact | Holds | A flat split is fixed when granted; dropping a period it covers is refused. Checked daily (12.2). |
| R9 paid matches records | Holds | Checked, refunds worked out in the service's order (newest due first). |
| R11 a payment adds up | Holds | Checked (old dev rows may still break the late-fee half). |
| R12 a retry never pays twice | Holds | The one-off path compares the amount. |
| R15 two cashiers at once | Holds | Parallel tests: one due, one late month, ten receipts, a double-tapped Save. Reads inside a payment use its own transaction (the pool deadlocked at 10 at once). |
| R17 refunds | Holds | Parallel tests: two refunds, a bounce and a refund. Refunds come off the newest dues first. |
| R20 ledger cash | Holds | Checked. |
| R21 day book | Holds | Reversals counted on their own day; the day's money from every session. |
| R22 closed is frozen | Holds | Statuses move; close and reopen; every fee write share-locks the session row, so a write and Close can't overlap (parallel tests). A closing session still bills its own months; Close waits until its last day has passed. |
| R23 settings | Holds | Offer to update existing lines; start date locked. |
| R24 money dates | Holds | One-off dates inside the session. |
| R25 reports' month | Holds | Dashboard months by the month charged. |
| R26 tenancy | Holds where checked | Unchanged. |
| R27 family fields | Holds | Family receipt leaves out remarks. |
| R28 automatic is automatic | Built | Cron route; needs the scheduler set up. |
| R29 someone is told | Built | Cron answers 500 on any break; needs the scheduler's email on. |
| R30 retired structure | Holds | Refused while students are billed from it. |

Not done: "change from a chosen month" (frequency, moving students to another structure),
prorating the rejoin month, performance items (#13 lease heartbeat, #26 parallel dashboard
queries, #27 day book and cheque filters in SQL, #28 search index), and a phone walk of the
new screens.

### 11.1 The year simulation, the parallel tests and a second review (2026-11-26)

`fees-year.integration.test.ts` walks a faked clock through a whole session and into the
next April for 13 students (prompt, never pays, always late, cheques with a bounce, a
mid-year new admission, a pause, a bus service, a leave and rejoin, a concession, two who
pay the year ahead, a leaver, a refund) with every rule, each student's tuition months and
the dashboard's cash checked on the 28th of every month, then the year made current
early, closed, reopened, closed again and money moved after the close.
`fees-concurrency.integration.test.ts` fires writes together. An independent review read
the whole change. What they found, now fixed:

- **A leaver's refund made the family owe again.** A family paid the year, the child left
  in November, the school refunded December to March: the refund came off April to June
  (oldest first), so those were owed again, and the paid months after leaving stayed paid.
  Refunds now come off the newest dues first, and a due reopened for a period wholly away
  is cancelled.
- **Ten cashiers at once hung the API.** Pricing the late fee read through the pool while
  the payment held its own connection; at 10 (the pool size) every connection waited for
  an 11th. Reads inside a payment now use its transaction. `DB_POOL_MAX=1` in a test run
  makes any such read hang at once.
- **A payment or bounce at the moment of Close could be owed twice or lost.** Every fee
  write now share-locks the session row; Close takes it for update.
- **A double-tapped Save showed an error** (the second tap found the due paid). It now gets
  the first payment back.
- **Last year's dues couldn't be collected once it ended.** A payment had to be dated inside
  the session, so on 5 April nothing could be taken for March or before. A closing session
  now takes payments dated after its end (never in the future).
- **Making next year current in February lost March.** A closing session still bills its own
  months; Close is refused until the session has ended.
- **Closing, reopening and closing again** left a revived carried row that the next reopen
  missed, and a second owed-again refund added to a withdrawn amount. Both start over now.
- **A reversal after "money back only"** owed the whole receipt again. Refused.
- **Reopening a year whose carried fees are in a closed year** edited a closed year. Refused.
- **Leaving or rejoining on an enrollment in a closed session** failed. The fee step is
  skipped there.
- **Reopen was open to principals.** It needs `org_settings:update` (org admin) now.
- **The day book** showed one session's money; it shows the day's, from every session.
- **Older sessions stayed "upcoming"** after 0072 (they could bill and never be closed).
  0074 marks them closing.
- **The session start could move** when dues existed without "Start billing". Any due locks it.
- **A flat concession lost its share** when a period it covers was dropped. Refused.
- **The daily check flagged terms that meet mid-month** (R1 by month) and could see a
  half-saved payment. R1 compares dates; the check reads one snapshot.
- **Decision 3 was not built.** A due staff cancelled can be owed again with a note
  (`fees.installment.restore`, 0075); automatic cancellations are undone by their cause.

- **A refund of part of a month the student was wholly away for** left the rest owed (found
  by a random sequence). The rest is written off as a discount, with a non-cash ledger row.
- **A month ahead part paid, then leaving or pausing** left the rest owed, and staff had no
  way to clear it (waiving is for never-paid dues). Leaving or pausing now writes off the
  rest; the amount sits on the due (`away_written_off`, 0076) so rejoining or restoring
  for any part of that month puts it back.

Known and left: an online payment after a close would try the closed year's dues (no
gateway is live). Money already paid for time away stays paid until staff refund it.

## 12. The checks (ADR-108, 2026-12-25)

### 12.1 On every save

Every write that changes fees goes through `moneySave` (`fees-guard.ts`): one transaction
that names the students it touched. Just before it commits, the rules in
`fees-integrity.service.ts` run on those students only.

| `FEES_CHECK_ON_SAVE` | What a broken rule does |
|---|---|
| `watch` (default) | The save goes through. The problem is recorded and mailed to us. |
| `block` | The save is undone and refused, unless the same problem was there before it. |
| `off` | Nothing is checked. |

- An old mismatch never blocks or blames a new payment.
- If the check fails or takes over 5 seconds, only the check is dropped. The payment is saved.
- Integration tests run in `block`, so a check that cries wolf fails the tests.
- Cost, measured on 300 students with 12 dues each: about 10 ms beside the database, 120 to
  180 ms with the database 30 ms away.

### 12.2 A second calculation, once a day

`fees-second-look.service.ts` works out what each student should have been charged from the
plan, the dates and the concessions, and compares. It shares no code with the biller, so a
mistake there can't hide itself. It covers R4 (a due missing or wrongly cancelled; only for
active schools on automatic), R2 (a price the plan never had), R6 (a concession that isn't
what was granted) and R14 (a late fee higher than any of the school's rules could ask for that
day; not checked for a student who left and came back, whose due dates move). It only reads.

The day counts as checked only once the check has finished. If the server is stopped halfway, the
running mark runs out after 30 minutes and the next hourly call checks again. One job of the hourly
run failing never stops the others, and one school failing never stops the next school's dues.

### 12.3 Who is told

Problems go to `fee_alerts` and are mailed to `ALERT_EMAIL_TO` (us, never the school) once
each, and again if one comes back. The hourly job also says so if it stops running: the next
save that notices sends it.

### 12.4 Rules that got looser

- **A payment can be dated before the session starts.** April's fees can be taken in March.
  It shows in the new session and in the day book of the day it was taken.
- **The rest of a part-paid due can be waived**, and any waiver can be undone with a reason.
- **The same amount for the same student within 15 minutes asks first**: "Take it again?"
  A yes saves it. The one-off "charge and pay" doesn't ask.

### 12.5 What reading the code found

- **Closing a session lost months never charged.** On automatic they are charged and carried
  forward. When billing is paused, staff are told how much and asked.
- **A No Dues paper ignored** money still owed in an earlier open session, a cheque waiting
  there, and months not charged yet. It is refused for all three.
- **Changing how often a line is charged** could race the hourly run and leave both. It waits now.
- **A withdrawn concession stayed on a month** whose payment was undone, or that was cancelled
  and came back, until some other concession changed. It comes off at once, as the screen promises
  (found by a random school).
- **A month refunded while billing was paused**, for a student who had changed plan, was marked
  as the old plan's and never charged again after the pause (found by a random school).
- **"Charge again" on a new-students-only fee** worked for a student no longer marked new. Refused.
- **Undoing a payment while another was being saved** for the same student could make the
  database fail one of the two. Every fee write that changes dues now locks the student's dues in the
  one order a payment does (`lockDuesOf`).
- **Billing started after a session had ended** dates its dues late, and closing missed them.
- **The web Ledger** didn't take off fees written off for time away.

Known and left: "Today collected" and the overview are per session, so April's money taken in
March is not in this session's figures. The day book has it. A flat concession given while a student is
away skips the months cancelled for that. Concessions never cover services; the screen says so.

## 13. Fees already paid (ADR-113, 2026-12-26)

- A draft on the sheet is not money. Nothing counts it until billing starts for that student.
- Received on the sheet = drafts + payments in mskool that are cleared or waiting. A bounced, reversed
  or cancelled one counts as nothing.
- A payment on the sheet can never cover more than what is left of a fee. More than that is typed as a
  month ahead, or it stops billing.
- One student is saved whole or not at all. Pressing twice, or two people pressing, saves once.
- Two people changing the same student: the first is kept and the second is told.
- A fee's own date never moves the bill: a December payment for January pays January's bill.
- While a class is not Finished: no amount, reminder or late fee reaches a family.
- "From when" can move back to the session's start after billing, never forward. It gives the same
  bills as a school that chose the start first; bills already made stay as they are.
- A tick with no day picked is "day not known" and counts the day before the school joined, never today.
  Set up before the session starts, it counts as yesterday.
- Paying a coming fee early makes that fee only. April's exam fee isn't due in March because April's
  tuition was paid in March.
- A student moved to a billing class before their old payments are saved opens that class's sheet again.
- Typing, Start billing and Finished on one class wait for each other (`lockSheet`), so a row is
  counted or refused, never saved behind a closed sheet.
- A session can't be closed while a class in it is started and not Finished. While the session is
  closing, a started sheet can still be filled and finished; a new one can't be started.
- Not possible on the sheet: letting off a whole fee when nothing was paid (give a concession after
  billing), and a refund given on paper before mskool.

## 14. Broken on purpose (2026-12-27)

`fees-break.integration.test.ts` attacks the fees code: connections cut mid-save, everybody pressing
everything on one student, 90 payments against 20 connections, closing a session while its billing
changes, rows changed behind the app, ids of another school, rubbish input, Redis down with six
hourly runs at once. What it changed, besides sections 12.2 and 13:

- **A refund above what the receipt took in** (R17) is now also stopped by the check on every save.
- **An online payment** never puts more in the books than the gateway sent: when a late fee has come on
  top, it is refused, not added. The same order number for another student or amount is refused too.
  Open for when a gateway is chosen: a refused online payment is money received with no receipt, so
  it needs a place to wait for staff. The same goes for one payment covering two sessions.
- **A concession of ₹0** is refused with a reason.

## 15. Everything mixed with everything (2026-12-27)

`fees-combos.integration.test.ts` mixes 19 parts: session calendar, due day, months charged, when the
school came to mskool, how often each fee is charged, who pays it, late fee rules, joining day,
concessions, bus, sections, and three events in a row out of 28 (leave, pause, move plan, refund, price
change and so on). 844 mixes cover every pair of values and every event followed by every other. Each
is lived billed monthly, billed upfront, and by a twin whose steps are all preceded by something done
and undone, then closed, reopened and closed. What is owed is worked out in the test from these rules.

What it found, all needing two things to meet:

- **Service stopped while the student was away**, then they came back: the service's months came back
  too and were charged. Marked not new while away: the same with new-students-only fees.
- **A fee for new students on one plan and for everybody on the next.** Moving to the second left it
  cancelled, and changing new or old after moving cancelled it. Never charged either way.
- **Marked new after moving plan part-way**: two plans' admission fees, and which one was billed was
  luck. It is the first plan's.
- **A percentage given while a student was away** missed the months already made, so they came back to
  full price. A flat amount is spread only over months they are here for.
- **Service started again in a month it was stopped in**: that month was never charged.
- **A due that comes back** (moved, marked new, service restarted) kept its old date and could take a
  late fee for days it wasn't owed. It is due the day it comes back, unless undone the same day.
- **Months or due day refused for the plans** (a flat concession sat on that month) were still saved for
  the session: services stopped billing that month while the screen said it had failed. Both or neither.

Left as they are: a student away while prices are corrected keeps the old price on dues already made; it
shows in the plan's list of old prices once they are back. Someone who has left gets no new dues.

### Done early, undone late (2026-12-27)

A second round of 1,033 mixes (`COMBO_ROUND=2`): one of two children has something done in the fourth
month (paid, a cheque, the year paid ahead, a waiver, a cancelled due, a concession, marked new, moved
plan) and undone in the ninth, with three other events between. Afterwards both must owe the same. It also
adds back-dated payments and one month's price or date changed by hand. It found:

- **Bus paid ahead, stopped, then refunded**: the refunded months were owed again. They are cancelled as
  "service stopped", or the rest written off when only part went back.
- **Service stopped with part of a later month paid**: the rest was still asked for. It is written off,
  and owed again if the service is started again.
- **Paid or waived, moved to another plan, then the cheque bounced (or it was refunded, or the waiver
  undone)**: it came back at the old plan's price. It is the new plan's, as for any unpaid month. That
  happens once: the move lists the dues it left at the old price (`kept`), and one leaves the list when it
  takes the new price. Before 2026-12-31 this went by the day of the payment, so a payment made and undone
  after the move could bring in a price the plan was given since (random schools 1230033 and 1260023).

It also showed that a percentage on "All fees" did not reach a fee added to the plan later. The owner
decided it should (R6).

### Editing a running service (2026-12-28)

A service (transport, hostel) could only be stopped and added again. Its price, route and dates can now be
edited (`feesService.updateSubscription`):

- **A new price or route holds from a chosen month**, up to next month. Earlier months are billed first at the
  old price. A month with money on it keeps the old price, and the screen says how many did.
- **Dates**: a month left out is cancelled as "service stopped"; one taken in is owed again. If money is on a
  month being left out, the change is refused until it is refunded.
- **While any month still has the old price**, that price stays on the student's list as "Earlier price", so
  the daily check can tell where it came from (R2).

The yearly amount is no longer asked for. Nothing was ever billed from it; it is worked out and kept.
