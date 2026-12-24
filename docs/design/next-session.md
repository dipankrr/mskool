# Moving a school to the next session

Status: **draft for the owner, 2026-12-24. Nothing here is built.**

Schools here run April to March, so the first real use is **March 2027**.

## The problem

A school can add the next session, make it current and close the old one. Nothing moves the
students. Someone has to place every child in their new class one at a time, make the sections
again, and type every fee plan again. A 600-student school can't do that in the last week of March.

What goes wrong with money if a child is missed (seen in `fees-first-year.integration.test.ts`):
last year's dues follow the child, but the child has no class, so **no fee is charged in the new
session**. Fees check does list them ("no class"), but only once the new session is current, and
fixing 600 of them is still one at a time.

## What the school does

One screen, **Start the next session**, under Settings, Sessions (web, and phone for the parts
that aren't typing). It opens from February. Steps can be done in any order over many days, and
each shows what is left.

1. **Add the session.** Name and dates are filled in.
2. **Copy the setup.** Sections, class subjects, class teachers and teaching, terms, weekly
   offs, fee plans, fee due day and months. Each is a tick. The draft from "Copy from another
   branch" (ADR-087) already moves a setup to other dates; this reads the same branch's last
   session instead of another branch.
   - Fee plans come with **last year's prices, not started**, and one box: "Raise all by __ %",
     rounded to ₹10. Then each price can be edited. Billing never starts by itself.
3. **Decide who goes where.** One class at a time, a list of its students. Each has one choice:
   - **Moves up** to the next class (chosen at first)
   - **Stays in the same class**
   - **Leaves the school** (chosen at first for the last class)
   - **Not decided**

   If the class has a published final result, it is shown beside the name, and a failed child
   starts as Not decided. Results only suggest; staff choose.
   Sections: same letter at first, or "share out evenly", or pick by hand. Roll numbers are given
   again by name, or left empty.
4. **Check and start.** Shows what is left: 12 not decided, Class 4 has no fee plan. Then
   **Make 2027-28 current**.
5. **After the old session ends: close it.** Unpaid dues move, as today.

## Rules

- **A move adds a new record for the new session. The old one is never changed** except to say how
  the session ended (`completed` and `promotionStatus`), and only once the new session is current.
- **Nothing decided shows to families** until the new session is current.
- **Undo** for one child or a whole class, until the child has attendance, marks or a fee in the
  new session. After that, use change class (with its fee step, `fee-corrections.md`).
- **Pressing twice, or two people at once, adds nothing twice.** One child has one record per
  session; the database already refuses a second.
- A child who left, or leaves between the decision and the start, is skipped and listed.
- A child moved up is **not a new admission**, so admission fees aren't charged.
- A child who stays back is charged the same class's new plan, like everyone in it.
- "Leaves the school" records the leaving date as the session's last day. Unpaid dues still
  follow the child, as they do for anyone who left.
- Concessions **don't** follow by themselves. The screen lists who had one last year with a tick
  to give it again: many are decided year by year, and a free one nobody noticed costs money.
- Bus and other services: ticked to continue, at the new session's price.
- Money paid ahead for April is not possible before the new session has a plan and has started
  billing; this doesn't change.
- The new session can be made current before 1 April. Its April dues are made when billing starts.

## Fees check gains a line

**Had a concession last session, not this one** (amber), with "It's meant to be like this".
"No class" is there already and catches a child who was missed.

## In the code

- `session_moves`: student, from session, to session, choice, to class, to section, who, when. It is
  a draft; making the session current turns it into enrolments, one transaction per class, and can be
  run again after a failure.
- Enrolments go through the same insert as an admission, so its checks apply. The "you were placed
  in a section" notice is sent once, on the day the session becomes current.
- `student_enrollments` already has the fields for this (`promotionStatus`, `promotionPending`,
  the bulk flag), and `annualVerdict` already works out pass or fail. Nothing writes them yet.
- Web first, since this is a list-and-keyboard job. The phone gets step 3 for one class.

## Checks

- The first-year test goes on to a second and third year with this instead of moving by hand.
- `fees-school-fuzz` gets a session change, with leavers, returners and staying back around it.
- Reply lost while starting; two people starting at once; 600 students in under a minute.

## For the owner to decide

1. **Do students move up unless someone says otherwise?** Suggested: yes, except those who failed.
   Most schools here move nearly everyone up.
2. **Do concessions follow into the next session?** Suggested: no, list them with a tick.
3. **Should a family with unpaid fees be stopped from moving up?** Suggested: no. Show the amount
   beside the name; the dues move with the child anyway.

## Order

1. Copying the setup and the fee plans.
2. Deciding who goes where, and starting.
3. The Fees check line for concessions.
4. The phone.
