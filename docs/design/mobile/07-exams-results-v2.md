# Journey 7: Exams and results v2 (ADR-079)

Slice plan for the staff Expo app, per the mobile contract in `docs/MOBILE_PLAN.md`.
The rules are in `docs/design/exam-result-rules.md`; the backend is built and tested
(`exam.resultsV2.*`, `exam.marks.saveBatch`). The owner asked for no mockups for these
revamps (2026-11-23): the screens follow the app's existing exam look and patterns, and
every changed screen is walked on a phone before it is called done.

## 1. Who and how often

| Actor | Task | How often |
|---|---|---|
| Admin / principal | Class subjects (parts, combined, optional, scale), subject types, pass rules, how each term and the final are made | Once a year, small edits after |
| Office | Who takes which optional subject; a student's stream | Start of year, then for admissions and switches |
| Subject teacher | Types marks (now batched), Medical, a subject remark | Every exam |
| Class teacher | Term grades (Discipline etc.) with the exam that carries them; result remarks | Every term |
| Principal | Publishes, confirms a default, re-issues after corrections, holds a result, locks / unlocks | Every exam and term |

## 2. Principles

- Teachers' daily screens stay as they are; only what the rules add is added.
- The setup an admin does once a year is where most change happens.
- A result never needs a button to "calculate": it is worked out when opened.
- Every refusal says what to do in plain words (the server's message is shown as is).
- Never show saved, published or re-issued before the server confirms it.

## 3. Screens: what changes

| Screen (route) | Today | Change |
|---|---|---|
| Subject types sheet (`exams/setup/subject-types`) | counts / graded / assessment mode switches | Three questions (entered, marks, counts); impossible pairs greyed; "Pass only" gone |
| Class subjects (`academic-setup` → subject sheets) | type, elective, order | + parts (name, full marks, pass %, must pass on its own), combined ("Made from", Average / Add up), "Part of", grading scale |
| Pass rules (`exams/setup/pass-criteria`) | one form per class | A list of named rules + presets; class default picker; the editor fields of rules page §5.3 |
| Result setup (`exams/setup/annual-rules` → also per term) | annual only, five labels | The five choices for any term or final; custom lines (Theory / Practical); display; rank; pass rule pick; the final's "when failed" and attendance |
| Exam form (`exams/exam-form`) | weight, counts toward term | No weight; "Term grades go with this exam" toggle |
| Paper parts (`exams/[examId]/setup/[scheduleId]`) | free names | Parts filled from the subject; add a part to the subject from here; date per part |
| Marks entry (`exams/[examId]/paper/[scheduleId]`) | one save per cell | Batched saves (same feel, per-cell state); Medical; subject remark; term-grade rows; only students who take the subject |
| Results (`exams/[examId]/class/[classId]`) | stored results, Recalculate | v2 view: no Recalculate; outcome and reasons; the default banner; "N cards differ" + Re-issue; hold; adjustment; result remark |
| Term and final results (`exams/final/...`, new term route) | annual generate + publish | v2 view and publish for a term and the final |
| Student subjects (new, from the class) | none | Ticks per student and in bulk; stream; "N have no optional subject" |
| Term grades (`exams/term-grades`) | separate screens | Removed; term grades are typed in the carrying exam's marks entry |

## 4. Journeys

### A. Set up the year (admin)
1. Exams → Setup → Pass rules: add a preset ("Classes 1-8", "ICSE Class 9"), edit, set the
   school default and any class default.
2. Academic setup → a class → a subject: parts; or Kind = Combined, Made from, Combine by.
3. Exams → Setup → Results: pick a term or the final, pick one of five choices, weights;
   the final's "when failed" and minimum attendance.
   Done = the result screens show "Term 1 = Unit Test 20% + Half-yearly 80%" instead of the
   default banner.

### B. Optional subjects (office)
1. Class → Student subjects: the optional subjects as columns, students as rows, ticks.
2. Select students → "Tick Physics, Chemistry, Biology". Done = the warning count is 0.

### C. One exam (teacher, then principal)
1. Marks entry as today; each cell shows saving → saved, or its reason.
2. Results: one card per class with pass / fail / compartment counts and reasons.
3. Publish: shows what will be frozen; a default over 2+ sources asks Confirm / Change once.
   Done = "Published · 40 cards".

### D. Corrections and changes after publish (principal)
1. Results → a student → a mark → Correct (reason). The card now says "differs".
2. The class card shows "3 cards differ · Re-issue"; Re-issue asks for the reason once.
3. A rule change shows the same "N cards differ".

### E. Term and final (principal)
1. Results → Term 1 (or Final): the v2 view; publish waits for the exams (or terms) it uses.
2. The final shows Promoted / Compartment / Re-exam / Not promoted with the reason.

## 5. Screen states (every data screen)

Loading (skeleton) · empty (what to do first, with the button) · error with Retry ·
offline (the cached view, writes queued only for marks) · no permission (the screen says
who can do it) · submitting (the button busy, the form locked) · success only after the
server answers · app resume (refetch) · unsaved changes (confirm on back).

Marks entry adds: per cell saving / saved / failed with the reason, and a retry that never
loses what was typed.

## 6. Acceptance

- Every screen in §3 walked on the Android emulator as admin; marks entry and term grades
  also as a teacher-only login.
- Board check: example A, B and C of the rules page set up through the screens give the
  page's numbers on the Results screen.
- Marks entry: 40 marks typed fast, the network cut halfway, every cell ends saved or shows
  its reason, nothing typed is lost.
- Publish: a stale preview is refused with its message; publish twice issues nothing new;
  a correction then Re-issue issues one card.
- `pnpm check-types` passes; the result engine, loader, setup and integration tests pass.

## 7. Build order

| Chunk | Screens |
|---|---|
| M1 | Results v2 view (exam, term, final) + publish / confirm / re-issue / correct |
| M2 | Marks entry: batched saves, Medical, remark, term-grade rows, lookup roster |
| M3 | Result setup (five choices, custom lines, final settings) + named pass rules |
| M4 | Class subjects: parts, combined, scale; subject types sheet; exam form toggle |
| M5 | Student subjects + stream |
| M6 | Holds, adjustments, result remarks, lock / unlock; remove the old term-grade screens |

Skills and docs checked per chunk are recorded in the commit that builds it.
