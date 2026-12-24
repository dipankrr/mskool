# Fixing a wrong price or a wrong plan after billing

Status: **built, 2026-12-24 (ADR-103)**, server, web and phone. The owner accepted the
suggestions in section 4. Section 6 says where the build differs from this text.

Two mistakes are easy to make in a school's first weeks, and today neither can be put right for
more than one student at a time (tested 2026-12-24 on a local copy):

1. A price was typed wrong and dues were already made from it.
2. A student is on the wrong plan: put in the wrong class, or moved to a section that has its
   own plan.

One idea for both: **staff see exactly what will change before it changes, and money already
received is never touched.**

## 1. Correct dues already made

**Where:** Fee setup, Fee plans. After a price is changed on a fee that already has dues, the
screen says "38 students were already billed at the old price" and offers **Correct their dues**.
Skipping it leaves today's behaviour: only new dues get the new price.

**Preview, before anything is saved:**

| Due | What happens |
|---|---|
| Nothing paid | Gets the new price |
| Part paid, paid less than the new price | Gets the new price; the rest is owed |
| Part paid, paid exactly the new price | Gets the new price and is now fully paid |
| Paid more than the new price, or fully paid | Not changed. Listed by name, so staff can refund if they want |
| Cancelled, waived, or has a discount given at the counter | Not changed. Listed |

It shows how many dues change, the total before and after, and the list that needs a person.
Staff can pick which months to correct; all months that have dues are ticked at first.

**Rules**

- It uses the same planner that makes dues, so a joiner's part month stays a part month.
- A percentage concession is worked out again on the new price. A flat concession keeps its
  share, never more than the new price.
- Late fees already paid stay. Late fees still owed follow the new price.
- Raising a price asks once more, because families may already have a printed notice.
- Each corrected due keeps its old price, who changed it and when, and shows it on the student's
  Ledger.
- Each student is saved on their own. A payment taken at the same moment wins, and that due is
  listed instead of changed.
- Not in a closed session.

**This changes an agreed rule.** R5 says a due's price never changes after it is made. It would
become: a due's price changes only through this tool, never below what was paid, and always with
a record.

*Other way considered:* cancel the old due and make a new one. Rejected: a student can only have
one due per fee per month (that is what stops double billing), and a part payment would have to
be moved between them.

## 2. Move a student to another plan from a month

Decision 10 in `fee-rules.md` already agreed the outline. This fills it in.

**Where it appears**

- **Changing section**, when the new section is on a different plan: the dialog asks "Class 8 B
  pays ₹2,000 a month, 8 A pays ₹1,000. Charge the new plan from?" with a month, or "Keep the old
  plan".
- **Correcting the class** of a billed student: allowed, with the same question, starting from
  the first month. Marks or a report card in the old class still block it, as today.
- **The student's fee page:** "Change plan", for a class with two plans.

**What happens from the chosen month**

- Dues of the old plan with nothing paid are cancelled, marked "moved".
- Dues of the new plan are made as usual.
- Dues with money on them stay as they are. The preview shows the difference, for example "April
  was paid at ₹1,000; the new plan is ₹1,500". Nothing is charged or refunded by itself.
- Months before the chosen month stay on the old plan, and any not made yet are made first.
- The move can't start in the middle of a quarter or term already billed. Only months where both
  plans begin a new period are offered.
- A one-time fee both plans have (Annual Fee) is not charged twice. One that only the new plan
  has is shown and can be unticked.
- Concessions stay with the student. One given for a fee the new plan doesn't have is listed.
- Bus and other services don't change.
- Moving back is another move. Dues marked "moved" become owed again; no second copy is made.

**In the code:** the fee record keeps a list of which plan applies from which month, because
today it holds only one plan for the whole session. The planner then reads each month from the
plan that covers it. The nightly job, the "missing dues" count and "this plan has students, so it
can't be retired" must read the list too. That is the risky part, so this one is built second.

## 3. How it gets checked

- Random schools: add both actions to `fees-school-fuzz`, with payments, bounces, refunds,
  leaving and pausing around them. The daily rule check must stay clean.
- Two people at once: correcting while a payment is taken; moving while the nightly job runs.
- The reply lost after pressing: pressing again changes nothing more.
- A walk on web and in the phone app.

## 4. For the owner to decide

1. **May a due's price change after it is made (section 1)?** Suggested: yes, only through this
   tool and never below what was paid.
2. **When a section change means another plan, ask or switch by itself?** Suggested: ask, with
   next month chosen at first. For a wrong class, the first month is chosen.

## 5. Order

1. Correct dues already made: smaller, and the likeliest first-week mistake.
2. Move to another plan.

On the web and in the phone app for both.

## 6. What the build does differently

- **The same fee in the same month is repriced, not cancelled and made again.** A student can
  have only one due per fee per month. A part-paid due takes the new price when that isn't below
  what was paid; otherwise it stays and is listed.
- **The start offered** is a period both plans begin, today or earlier. If there is none yet, the
  preview gives the next day there will be one. A month the student was wholly away isn't offered.
- **A bounce or refund after a move** doesn't bring an old-plan due back for a month the new plan
  covers; it is cancelled as "moved".
- **Dues marked "moved" can't be owed again one by one.** Moving the student back does it.
- **After the session is closed**, the unpaid rest of an old-plan due stays in what was carried.
- **Before you save** warnings came with it: an admission date that adds fees, removing a late fee
  rule, retiring a fee type still charged, unticking a month that has dues.
