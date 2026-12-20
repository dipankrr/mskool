# School onboarding (setup hub), web first

Status: **release 1 building on `feat/onboarding`** (from `feat/web-shell`). ADR-087.
Date: 2026-12-11. Mockup: `docs/design/web/prototype/setup-v4.html` (v1 to v3 kept beside it).

## 1. Why

A school that signs a deal gets an org, a school and an admin login from `pnpm db:provision`,
then nothing guides it. The pieces exist (sessions, classes, subjects, fees, exams, Add many,
calendar), but nothing says what is missing, in what order, or why a screen is empty. The goal:
good enough that a school can set itself up without us. Most schools join partway through a
session, so mid-year joining must work from day one.

## 2. Owner decisions (2026-12-10 to 12-11)

| # | Decision |
|---|---|
| D1 | Web first, mobile later. The admin does all setup for now (no handing stages to others) |
| D2 | Hub grouped by **modules** (not goals). "What works already" sits in the right column |
| D3 | First login asks **facts**, not "start or partway": session dates, first day on mskool, old dues (yes / no / not sure), fees already collected (yes / no), paid ahead (yes / no), and only when there is a gap: attendance so far, exams held, Term 1 marks (now / later / never) |
| D4 | No backfill means **the real session stays**, and everything before the first day is marked "before mskool" on screens. No one-day-term squeeze |
| D5 | Templates are recipes: a few questions, an editable draft grid, one Create. Merge, never overwrite. Unlinked once applied. Fee **amounts** never come from a template |
| D6 | "Which fees were already collected" is asked in Fee setup, where the school's real fee types exist, not on day one |
| D7 | Students come in through **Add many** (ADR-084), extended. No new import screen |
| D8 | Attendance before the first day: **generated day records from per-term totals**, disclosed as "filled from totals", editable, plus a Register mode to copy real absences. **Release 2** |
| D9 | Copy from another branch only when adding a second school. Copy from last session belongs to year end. Promotion and year end are designed separately (needed by March for a December school) |
| D10 | Our own cross-school progress view: later |
| D11 | Defaults: steps a sensible default covers show "Using default · Review" and don't count |
| D12 | Start over only until the first student or payment. Message us on every setup screen |

## 3. Release 1 (this branch)

### 3.1 Schema (one migration, 0080)
- `academic_years.on_mskool_from date null`: the first day this school used mskool in this
  session. Null means the session start. CHECK inside the session.
- `fee_session_settings.taken_before_mskool jsonb` (fee head ids): one-time and per-term fees
  already collected before the first day; not billed this session.
- `school_setup`: one row per school. Day-one answers, the session they belong to, when the
  first login finished, when setup finished.
- `setup_step_skips`: a step the school skipped on purpose, with a reason. Unique per school,
  session and step.

### 3.2 Server
- **Setup checks engine** (`setup-checks.service.ts`, `setup.*` router): a registry of checks,
  each with module, title, depends-on, permission, done-when from real data, default-or-not,
  deep link. One read `setup.status` returns modules with steps and facts. Replaces the
  separate academic and fee status reads over time (both stay until their screens move).
  Writes: `setup.answers.save`, `setup.skip` / `setup.unskip`, `setup.startOver` (refused
  once a student or payment exists), `setup.applyTemplate` (Create all of it).
- **Mid-year fee fixes**:
  - A student enrolled before billing starts gets a fee start of the later of the session
    start and `on_mskool_from` (today: the session start, which bills April onwards).
  - Fee heads in `taken_before_mskool` are not billed this session for once and per-term
    lines whose period starts before the first day.
  - In a mid-year school's first session, a student whose admission date is before the first
    day is not guessed as a new admission.
- **Attendance counting** starts at the later of the enrolment date and `on_mskool_from`.
  A coverage helper says, for a period, none / partly / fully covered, so screens say
  "not on mskool" or "since 15 Dec" instead of 0 / 0.

### 3.3 Web
- **Setup hub** `/setup`: modules, one open (the one with the next step), settled steps
  folded, waiting steps grouped by what they wait on, time and "why" per step, milestone
  banner, ••• menu (change answers, hide from sidebar, start over), Next up, What works
  already, Message us.
- **Sidebar entry** with progress ring until setup is done. **Setup bar** on real pages
  opened from the hub (`?setup=<step>`).
- **First login**: the facts screen with the live "Your setup will include" list, the
  template questions, the draft grid, Create all of it.
- **Before mskool** on screens: report card attendance, web attendance reports and register.
- **Add many**: old dues column; one school file split by class (release 1 if time allows,
  else first item of release 2).
- **Last slice of release 1**: check the totals before billing; teacher joining-codes sheet;
  family letters.

## 4. Release 2 (before the first mid-year school's March)
Generated attendance from per-term totals and the register copy mode; bulk paste of Term 1
marks; Paid up to; mobile hub.
Promotion and year end are their own design.

### 4.1 Attendance before mskool (owner, 2026-12-20; web only, on main)
The first question "Attendance so far" has four answers:
1. **Import the register.** On /attendance/register, "Import from paper": one section and one
   month, the page a paper register holds. mskool writes a question (the section's students and
   roll numbers, the month's days, the codes P A L H O); the office sends it with the photo to
   their own chatbot (no AI inside mskool, ever) and pastes the reply. A preview screen in the
   register's own layout shows what will be saved: rows whose marks don't add up to the
   register's total, days the calendar calls holidays, lines matching no student or the same
   student twice. Nothing is saved until Save; marks already in mskool are kept unless the office
   ticks "replace".
2. **Just totals.** Typed by hand, never read by a chatbot: days present for each student, month
   by month, for the months before the first day. mskool fills in which days (spread through the
   month) and labels them "filled from totals". Only unmarked days are filled.
3. **Leave out.** Attendance counts from the first day on mskool.
4. **Skip.** Decide later; the step stays open on the setup page.
"Mark those days" is dropped as an answer; empty past cells on the register become clickable, so
a past day can still be marked by hand.

Where a mark came from is one field on the day's row (`daily_attendance_status.source`:
marked, register, totals). A hand correction makes it "marked" again. "Before mskool" is never
stored: it comes from the session's first day. Counting is unchanged: a student whose marks start
earlier counts from their own first mark, everyone else from the first day.

Not in this slice: the phone app (it shows the days, not the labels); period-wise schools (the
import refuses with a plain message).

## 5. Gates
`pnpm check-types`; unit tests for the checks engine and the fee rules; the fee and attendance
integration files by name; `pnpm check:openapi`; a browser walk of every hub step against v4.

## 6. Walk log
(filled in as slices land)
- 2026-12-11 server: migration 0080 applied to dev. `setup.*` router (status, saveAnswers,
  setHidden, skip, unskip, startOver) over `setup-steps.ts` rules (8 unit tests). Start over
  only clears answers and skips; it deletes no records.
- 2026-12-11 fees: first-day billing start, fees taken before (skipped only for students who
  joined before the first day; a later admission still pays), late class not new.
  `fees-mid-year.integration.test.ts` 4/4, fees unit 53/53, check:openapi passes.
- 2026-12-11 web hub `/setup` + sidebar entry walked in the browser on the demo school (18 of
  22). Fixed: sidebar entry crashed before the context was ready; duplicate fact lines; day-one
  questions are now "next" while unanswered. "Message us" shows only when
  `NEXT_PUBLIC_SUPPORT_WHATSAPP` is set (no support number exists yet).
- Not yet: template draft + Create all of it (release 1, next slice); Ctrl K "setup";
  "before mskool" wording on screens (needs the attendance coverage fields).
- 2026-12-11 templates: recipes in `@repo/contracts/setup-template` (5 unit tests);
  `setup.applyTemplate` merges, bulk inserts in one transaction with scope nodes
  (`setup-template.integration.test.ts` 4/4: keeps an existing class, second run creates
  nothing). Web `/setup/template` (questions + draft grid). Walked on a new dev branch "Setup
  Walk School" (code SWS): first-login mid-year answers → template → added section C to
  Class 1 → Create: 13 classes, 27 sections + nodes, 96 class subjects, 2 terms, scale, pass
  rule, class teachers on. Create takes ~20 s against Neon. Fixed: a school with no session
  now gets "Session" as next.
- 2026-12-13 copy from another branch (D9) and a fully editable draft. Step 2 starts from another
  branch, a ready-made school or nothing; the draft has tabs for classes, terms (add and remove),
  grading and passing (edit every grade, three starter scales, pass mark) and subject types. No
  third language is assumed; the second language is a question. Fee types, months, due day, late
  fee and plans copy with their amounts, never billing. The caller needs `academic_year:create` at
  the other branch too, and `fee_structure:read` there for fees. Must-pass subjects, per-class
  results, report card designs and optional-subject groups are not copied. The draft is kept in the
  browser; "Templates and copying" on the hub reopens it any time. Walked on "Walk Branch One"
  copying the Main Campus: 12 of 21 steps done, all 12 fee lines equal to the source.
- 2026-12-13 staff list shows organisation-wide people in every branch, marked "All branches" and
  not counted there (they keep one record, ADR-074).
- 2026-12-13 the draft holds the whole setup. Six tabs: classes and subjects, subject types (the
  same three questions as Exam setup), terms (names and dates only), calendar (normal week, week
  changes, holidays), results and grading (each term's share of the final result now sits here),
  and fees (amount per class and fee type, how often, who pays, due day, months, late fee, or
  "leave for later"). Both starts fill them; a template never guesses an amount or a festival
  date. `setup.applyFees` writes the draft's fees and replaces `copyFees`. Walked copying the Main
  Campus (fee lines equal month by month, billing off) and a ready-made school with typed fees.
- 2026-12-13 full check of the draft against the normal screens. Fixed: every pass rule field
  (must-pass subjects, grace, failing grades, absent, exempt) in the draft and in a copy; core or
  elective per class; Class 11 and 12 streams; "only some students" fees (Bus); late fee editable;
  a different week for part of the year; the picked board saved to the school; a "state" board
  school no longer starts on CBSE. Results check and progress now expect marks only from students
  who take the subject (`loadTakers`).
- 2026-12-13 bug hunt: 35 problems found across setup, billing and results, all fixed with tests.
  Billing: a blank admission date or a ticked monthly fee no longer bills what was already
  collected; billing starts in the month a student joined; marking earlier days keeps the first
  day (`attendance_from_start`); the first day can't move once anyone is billed; optional
  services skip uncharged months. Results: an exam can't reach Results while a subject has no
  students picked. Create: classes match by name in any spelling, never by position
  (`matchClasses`, `placeClasses`); a Create that stopped halfway is finished by creating again;
  parts the school already has are not checked. Copy: dates and fee months keep their calendar
  month, hand-set due dates come, only the late fee in force today, the scale every class really
  uses, switched-off subject types still in use; what can't come is listed. Draft: months switch
  off and on without changing fees, typed fees stay if saving them fails, a warning before a
  changed answer replaces edits, browser Back steps back, classes can be reordered. Hub: answers
  and skips belong to one session (migration 0081), steps you have no right to are locked, the
  facts load together. Profile attendance stops at today on the web (`soFar`). Walked on a
  throwaway branch, since closed.
- Waiting on the owner: a simpler Results & grading tab, and how a copied or ready-made final
  result is saved (ready-made still saves 40/60; a copy that isn't weighted becomes an even split).
- Still open from release 1: Add many old dues column and class split; check the totals before
  billing; teacher codes sheet; family letters; "before mskool" wording. Paid ahead is asked but
  not used yet. A copy leaves behind report card designs, per-class rules and scales, section
  room/seats/shift/stream and subject short names.
- 2026-12-20 attendance before mskool (4.1), on main 74fc187..eb92c51. Register empty days are
  clickable. Migration 0086 (`daily_attendance_status.source`) applied to dev.
  `attendance-before-mskool.integration.test.ts` 3/3; register-draft unit 6/6; setup-steps 18/18.
  Walked in the browser on demo Class 6 A: a pasted chatbot reply for Oct 2026 (one misread name
  picked by hand, one "?" mark fixed, one total off, one holiday mark) saved 220 days, and the
  register showed them. Totals: pasted a 2×2 block from a spreadsheet, a 30 of 26 box was flagged,
  Apr/May filled for two students and showed faded with a dashed ring. First questions show the
  four answers (not saved on the demo). Phone width checked for both new pages.
  Not walked: a real register photo through a real chatbot; Keep vs Use the page on a re-import
  (covered by the database test); the hub step on a school with a first day; the student sheet
  shows no "filled from totals" label yet; the phone app shows no labels (web only).
- 2026-12-20 typed totals full walk on a throwaway branch (first day 15 Sep, Class 6 A, 42
  students added on the first day, one left 20 Oct, one joined 2 Nov; branch closed after).
  Months Apr–Sep offered to all, Sept as 1–14 (12 days); keyboard Enter/Tab; a whole-class
  paste (42×6) with one wrong box. Found and fixed (05dbcd2): one big save failed once after 31 s
  on the slow database, so saves go 14 students at a time with progress and a safe retry; the
  wrong box is named with a Show jump; the bottom bar wrapped. Register, student sheet (now labels
  filled days and months before mskool) and the setup step (Done at 1 of 1 section) all agree
  with the typed totals. Not walked: a teacher filling totals, a phone.
