# Exam and result rules — DRAFT for review

> **Status: draft, updated 2026-11-23 after the design discussion.** Everything here
> was agreed in discussion unless it is marked **Not discussed** or listed in
> section 15. It is still a draft: no code or ADR changes until the owner signs
> it off. Scope: the staff Expo app first. Parent app and web come later. The
> whole of Classes 1–12 is built before the first school goes live.

Plain words used on this page:

| Word | Means |
|---|---|
| **Exam** | One sitting across classes, e.g. "Half-yearly 2026". Has papers and marks. |
| **Paper** | One subject in one class inside an exam, e.g. "Class 6 Maths, Half-yearly". |
| **Part** | A named piece of a subject: Theory, Practical, Internal. Every subject has at least one. |
| **Result** | Totals, pass/fail and rank worked out from marks. Three kinds: exam, term, final. |
| **Report card** | A result frozen at publish. Parents see this. It never changes by itself. |
| **Pass rule** | A named set of rules: pass mark, minimum subjects, must-pass subjects, grace, overall %. |
| **Subject type** | How a subject is entered and whether it counts toward the result. |

---

## 1. The chain

```
Class subjects (type, parts, combined, optional) + who takes what
        │
Exam → Papers (parts: full marks, pass mark, date) → Marks
       └─ term grades, if this exam carries them (no paper, no date)
        │
Result: exam / term / final (worked out when opened)
   1. each paper → the subject's marks in that exam
   2. sources joined → subject score (Weighted, Average, Add up, One only, Best N)
   3. members → combined subject (Physics + Chemistry + Biology → Science)
   4. pass ladder: part → subject → result
   5. totals, grade, rank;  final only: promotion outcome
        │
Publish → Report card (frozen; corrections make new versions)
```

**Results are worked out when opened.** No stored "stale" copy and no
Recalculate button. A published result reads its frozen report card. A final
that uses a published term reads that term's frozen copy.

---

## 2. Subjects (class setup)

Each subject in a class (a "class subject") has:

| Setting | Values |
|---|---|
| **Type** | a subject type (2.4). Hidden for a member of a combined subject. |
| **Parts** | named parts, each with a default pass mark and "must pass on its own: yes/no" |
| **Kind** | Normal / Combined |
| **Made from** (combined) | members, and **Combine by**: Average / Add up |
| **Part of** (normal) | a combined subject in the same class, or none |
| **Optional** | yes/no (today's `isElective`, unused until now) |
| **Order** | position on the report card (as today) |

### 2.1 Parts

- Parts live on the class subject. Example: Class 11 Physics = Theory + Practical, both must pass on their own.
- **A subject with "no parts" has one part, "Written".** When there's only one part, screens hide parts completely, so it looks like a plain subject. There is no special case in the code.
- **A paper references the part and copies its numbers.**
  - The reference gives the part's identity. That's how the year check knows Theory in PT 1 and Theory in the Annual are the same part.
  - The paper copies the part's numbers and can edit them for that exam: full marks, pass mark, must-pass, date.
  - Renaming a part renames it everywhere. Deleting a part that papers use is blocked.
- **A new paper fills in the subject's parts automatically.** From the paper screen you can add a new part to the subject.

### 2.2 Combined subjects

Used for ICSE Science (Physics, Chemistry, Biology) and English (Language, Literature).

```
Class 9 › Subjects › Science      Kind: Combined   Made from: Physics, Chemistry, Biology   Combine by: Average
Class 9 › Subjects › Physics      Part of: Science
```

- Members are normal class subjects with their own teachers, papers, dates and parts. Chemistry can have Theory + Practical.
- Members show on the report card, but **only the combined subject counts** toward the total, pass and rank. That's why the type sits on Science, and members follow it.
- **Average** is the mean of the members' percentages. **Add up** adds the members' marks, then makes a percentage.
- **Combine per term, then join the terms.** When a member is missing a term, the order changes the answer, so it's fixed this way.
- Stored as a link from the member's class subject row to the combined row, plus the method on the combined row.

### 2.3 Who takes which subject

- **Compulsory subjects:** every student in the class takes them. Nothing is stored per student.
- **Optional subjects:** nobody takes them until ticked.
- **Stored per student, both ways:**
  - "does **not** take" a compulsory subject, e.g. excused from the third language
  - "**takes**" an optional subject
- The office ticks one student at a time or in bulk ("tick Physics, Chemistry, Biology for all Science students").
- **One lookup** answers "subjects this student takes this year" = class subjects ± the student's exceptions.
  - Marks sheets, results, admit cards and homework use **only** this lookup.
  - A test checks that the marks sheet, results and admit card agree.
- **Change log:** every tick records who changed it and when. The calculation doesn't read it. It answers "why did this change?", and it allows a later move to a per-student table with dates. That move costs about the same later as now, as long as the lookup stays the only reader.

Guards:
1. Making a subject optional after marks exist ticks every current student, so nobody disappears.
2. Results and marks sheets warn: "4 students have no optional subject picked".
3. A student who doesn't take a subject gets a dash on the report card, never 0 or Fail.
4. **Unticking a subject that has marks warns first:**

   > Ravi has marks in Computer (Term 1: 70). His Term 1 card keeps them. In the final, Computer is dropped and Hindi counts on Term 2 only. Continue?

**Mid-year switch rule:** published term cards stay frozen. In the final, the dropped subject is left out. The new subject counts only on the terms it has, scaled like a late joiner (4.4).

### 2.4 Subject types

Three settings:

| Setting | Choices | Rule |
|---|---|---|
| **Entered** | in exam papers / **once per term** | Either can be marks or a grade |
| **Marks** | Number / Grade | Grade forces Counts = No |
| **Counts toward result** | Yes / No | |

**Counts = Yes** means the subject goes into the total, the percentage, the rank and "minimum subjects". **Counts = No** means it's shown only. The calculation still works out its own marks or grade, for example Drawing 40/50. It's just left out of the total.

Grade + Counts can't go together: a total is a sum of numbers, and letters can't be added. Old CBSE grade points could be; that system ended in 2017.

**Must pass is not part of the type.** It's set in the pass rule (section 5) and can apply to any subject, counted or not. ICSE SUPW is Not counted + must pass, with grade E failing. The old "Pass only" choice is dropped, because it meant exactly that.

Four ready-made types:

| Type | Entered | Marks | Counts | Example |
|---|---|---|---|---|
| **Main** | papers | number | yes | Maths, English |
| **Extra** | papers | number | no | GK, Moral Science with marks |
| **Co-curricular** | papers | grade | no | Drawing, SUPW, Computer practical with a date |
| **Term grade** | once per term | grade | no | Discipline, Neatness |

A school can also make **once per term + marks**, counted or not: Project out of 20, Health & PE out of 50. Its full marks come from the class subject's parts, like any subject's (Class 6 → Project → Written 20). Counted, it goes into the term's total, percentage, rank and "minimum subjects", and on into the final.

The type editor shows the three questions and greys out the combinations that can't work. Dates live on the paper, and hiding is a report card setting.

### 2.5 Term grades

- **On the exam form:** a toggle, **"Term grades go with this exam"**. It's on by default for the first regular exam of a term, off for the rest.
- **When it's on**, the class's term-grade subjects appear in that exam's marks entry like normal subjects: progress, missing count, and a block on Publish until they're done. They never show on the Papers list, admit cards or date sheets.
- **More than one exam in a term may carry them**, for example Discipline graded in the UT and the Half-yearly. The term card shows the **latest** one.
  - Turning the toggle on for a second exam says: "Term 1 grades also go with Unit Test 2; the card shows the latest."
  - If no exam in a term carries them: "Nobody is asked for Term 1 grades."
- Publishing a term result with term grades missing warns first.
- **Once-a-term marks** (Project 17/20) are typed the same way. The hidden entry copies the class subject's parts and full marks, and keeps following them until a mark is typed. With no full marks set, the marks screen says "Set Project's full marks on Class 6's subjects first", and Publish refuses with the same words. When more than one exam in a term carries them, the term takes the **latest** exam's marks.
- On a carrying exam's own result, a once-a-term subject shows and counts as its type says, like any subject in that exam.
- **The class teacher enters them by default.**
- **Storage:** the toggle adds a hidden, date-less entry for each term-grade subject to that exam. Grades are saved **in the normal marks table**, so statuses, missing counts, the publish block and the correction record all work with no extra code.
  - The separate `term_assessments` table is removed. There's no real data to move.
  - It had per-subject teacher remarks and a descriptor. The normal marks table has neither, so a **remark field is added** to the marks row.

### 2.6 Stream (Classes 11–12)

- Stream is a **label**. It doesn't decide subjects (2.3 does).
- The student's own stream if set, otherwise their section's stream (`sections.stream`, unused today), otherwise none.
- The student's own stream is for sections that mix streams. It's one field, one picker with bulk set, and it's only shown where sections have streams.
- Used for rank within stream, filters on Results and marks sheets, and bulk ticking.
- With no stream anywhere, rank by class and section, as today.

### 2.7 Grading scale

Today: a school default scale, with an override per paper part (`exam_components.gradingScaleId`).

Agreed, the owner left the choice to me. Each level picks a scale or follows the level above:
1. the school default
2. the class
3. the class subject
4. the part

The paper copies the part's scale, like its other numbers. Example: SUPW on A–E while Main subjects use A1–E2.

---

## 3. Exams and papers

- **Exam:** name, term, kind, classes, and the "Term grades go with this exam" toggle.
- **Exam kinds:**
  - Regular
  - Test
  - Mock (never counts)
  - Supplementary, Improvement, Medical retest, Re-exam (section 7)
- **No weightage on the exam.** How exams join is set on the term result (section 4). "Counts toward term" becomes "is this exam a source of the term result".
- **Paper:** class and subject; parts from the subject with full marks, pass mark, must-pass and date per part; the teachers.
- **Sections:** an exam, or one paper, can be limited to some sections ("Class 3, section A only"). Today this works per paper; the exam form gets a section picker that limits all its papers at once. A paper's students are the students who take the subject (2.3) in the chosen sections.
  - **A student whose section has no paper is not absent.** That exam simply isn't a source for them, like a late joiner (4.4): it drops out and the rest are scaled back to 100.
  - If that leaves a student with no source at all (for example a term set to "One only: Half-yearly" and section B never sat it), the result setup warns: "Section B has no paper in Half-yearly, so its Term 1 Maths will be empty."
  - Class rank then compares students who sat different exams. The result setup notes this and suggests section rank for that result.
- **A mark is one of:**
  - a number or grade, plus an optional remark
  - **Absent:** counts as zero, and fails the paper if the rule says so
  - **Exempt:** left out of full marks
  - **Medical:** zero until a medical retest replaces it
- **Not enrolled yet** (a late admission) is worked out from the admission date, not entered. It's treated like Exempt.

---

## 4. Results

### 4.1 Three fixed kinds

| Kind | Exists | Only this kind does |
|---|---|---|
| **Exam result** | one per exam, per class | that sitting's totals, pass, rank |
| **Term result** | one per term, per class, as soon as the term has an exam for that class | the term report card |
| **Final result** | **exactly one per class per academic year**; its terms come from the year's setup | promotion outcome, attendance, compartment / re-exam / promote anyway, second chances, the year-end card; what the promotion job and TC read |

Nobody "creates" a term or final result. Each is a **setup rule plus a
calculation run when opened**. The setup follows today's annual policy
pattern: a **school default plus an optional class override**, saved only when
someone changes it.

- **A term with one counting exam:** that exam **is** the term result. One screen, one Publish. The card reads "Half-yearly (Term 1)".
- **A term with several exams, or a year with several terms:** the default is used until the school changes it (4.3).

### 4.2 How sources join (the same choices for terms and finals)

| Choice | What it does |
|---|---|
| **Weighted** | you set a % for each source; they must add up to 100 |
| **Average** | equal weights |
| **Add up** | real marks summed |
| **One only** | one exam or term is the result |
| **Best N** | best N of the chosen sources |

A term's sources are its exams. A final's sources are terms, exams, or both. KVS Class 9: best 2 of 3 PTs + the annual exam.

Underneath, these choices build **lines**. Each line has sources, best N, which parts (for example "Theory only"), a weight, and a "must pass" flag. The school only sees the choices above. Lines show up only for the uncommon setups, like Class 11 Theory and Practical.

**Must-pass sources:** a line can be marked "must pass", meaning the student must have passed that exam's or term's result.
- School 1 ("all terms must pass"): mark both term lines.
- School 2 ("last term decides"): mark only the last one, or use One only.

### 4.3 Defaults — shown, never silent

- **Term with several exams:** the **last exam**. **Final:** the **last term**.
- The result screen shows the default: "Final = Term 2 only (default). **Change**".
- **The first publish asks once:** "This final uses the default: Term 2 only. **Confirm** / **Change**".

### 4.4 Late admission and switched subjects

Sources a student has no marks for (not enrolled yet, or a subject taken mid-year) drop out, and the rest are scaled back to 100. The report card notes "Joined on 12 Aug".

### 4.5 Full marks shown on results

**Every subject is shown out of its own full marks. Always.**

| Method | Maths: T1 60/100, T2 40/50 | Computer: 40/50, 40/50 |
|---|---|---|
| Add up | 100 / 150 | 80 / 100 |
| Weighted 50–50 | 70 / 100 | 40 / 50 |

- **One exam, or Add up:** real marks. Nothing is scaled.
- **Weighted or Average:** the result is a percentage, shown × the subject's full marks.
  - The full marks are worked out automatically: if all the subject's papers have the same full marks, use that (Computer → 50); otherwise use the largest (Maths → 100).
  - A display choice on the result: **Out of the subject's full marks** (default) / **As a percentage**. Today's annual "average / sum" display was this choice.
- The grand total adds the subjects that count, e.g. 520 / 650.
- **The full marks are the class's, not the child's** (ADR-118). A child exempt from the practical once, or who joined late, is still shown out of the same full marks as everyone else.
- Marks are never rounded on the way, not even by a term inside a final or a second paper on another scale. Only the number shown is.
- **Pass goes by the number printed.** An average that prints as 33.00 passes a 33 line, even if it is 32.996 underneath. Typed and added marks are compared exactly.
- The total adds the subjects' marks as printed, so the column adds up on a calculator. The overall percentage is that total.
- **Grade point** is the average of the counted subjects' points, rounded to two decimals.
- **Parts count by their real marks.** There is no part weight to type: Theory 80 and Internal 20 count 80 and 20.

### 4.6 Rank

- **Everyone is ranked.** If the result ranks by grade point but the scale has no points, it ranks by percentage.
- **Rank by:** percentage / total / grade point.
- **Groups:** class, section, stream.
- **Ties:** 1, 1, 3 or 1, 1, 2.
- **Show on the report card:** yes/no.

### 4.7 Final result settings (promotion)

There's no separate promotion rule. **Final passed = Promoted.** In the last class it reads "Passed". The final has two extra settings:

| Setting | Choices |
|---|---|
| **When the final is failed** | Not promoted / Compartment (up to N subjects, more = Not promoted) / Re-exam (Classes 5 and 8) / Promote anyway (no detention, "needs support in …") |
| **Minimum attendance** | e.g. 75%. Below it → Not promoted (attendance), unless the principal overrides with a reason |

**Order:**
1. Attendance.
2. The pass ladder (section 5), with grace.
3. Promoted, or the "when failed" choice.

- **Final publish** is possible only after every term it uses is published. When the last term is published, Results shows "**Final result ready: review and publish**".
- **Withheld** is separate (section 9).
- Actually moving students into next year's class is the **promotion job**. It's separate and not built yet, and it reads this outcome.

---

## 5. Pass rules and the pass ladder

### 5.1 The ladder

| Level | Passes when |
|---|---|
| **Part** | its marks ≥ its pass mark |
| **Subject** | score ≥ pass line **and** every must-pass part passed |
| **Result** (exam / term / final) | the pass rule's subject requirements are met (minimum subjects, must-pass subjects, overall %) **and** every must-pass source passed |

- **Inside an exam's own result**, the ladder works as today: a failed must-pass part fails the paper, and a failed paper fails the subject in that exam.
- **A term or final doesn't chain "any exam failed = failed".** It recalculates the subject's score over the result against its pass line, and each must-pass part's score over the result against its own line.
  - The PT result still shows Fail. It just doesn't fail the year by itself.
  - Between results, failures pass upward **only** through must-pass sources (4.2).
  - Today a term subject passes only if it passed **every** exam, so a student with 75 can fail the term.

### 5.2 Which pass mark wins

- **An exam's own result:** always the paper's pass marks: the one the school typed for the whole paper (phone), else its parts' pass marks added up.
- **A term or final:** the pass rule's **subject pass %** if set (ISC 35). If it's blank, the pass line is built from the papers' pass marks with the same weights as the marks.
- **Must-pass parts over a result:** the subject's part setting, with lines built from the papers' part pass marks.

### 5.3 Named pass rules

Named and reusable, like grading scales:
1. **Each class has a default:** a rule, or **No pass or fail** for all its exams, terms and final (ADR-134). That wins
   over a rule picked on a result for every class; a rule picked on this class's own result wins over it.
2. **Each result (exam, term or final) uses it, picks another, or picks "No pass/fail".** A unit test can pick No pass/fail, and the half-yearly can pick "ICSE Class 9".

This replaces today's one form per class and the annual policy's own copy (`useOwnPassRules`).

| Field | Example | Today |
|---|---|---|
| Subject pass % (blank = from papers) | 33 | final only (`annualSubjectPassPercent`) |
| Minimum subjects to pass (blank = all that count) | 5 | exists |
| Must-pass subjects (any subject, counted or not) | English, SUPW | exists |
| Failing grades | E | **new** (grade subjects always pass today) |
| Overall % minimum | 33 | **new** |
| Grace marks (per subject and total caps) | 5 / 10 | exists |
| Absent fails a paper | on | exists |
| Exempt leaves full marks | on | exists |

Attendance, compartment, re-exam and no detention moved to the final's settings (4.7).

Ready-made rules, which the school can edit:

| Name | Main settings |
|---|---|
| Simple 33% | 33% per subject, every subject that counts must pass |
| ICSE Class 9 | 33%, 5 subjects including English, SUPW must pass, E fails |
| ISC Class 11 | 35%, 5 subjects including English |
| CBSE Class 9 / 11 | 33%, overall 33% |

### 5.4 Manual adjustment

- Staff with permission can add or remove marks on a subject result, for example for sports or moderation.
- **A reason is required.** The change is logged and shown to staff on the result.
- It's separate from grace, which works automatically within the rule's caps.
- The subject must be the class's, and the result must stay between 0 and the subject's full marks.

### 5.5 Nothing to judge

A child with no marks in a result (joined after it, or exempt from all of it) has no pass, fail or outcome, and gets no card.

---

## 6. Publishing, corrections and lock

- **Preview:** Results shows the live calculation.
- **Publish** freezes one report card per student. If marks changed after the preview was opened, publish stops and lists what changed.
- **Corrections after publish work as today.**
  - The app opens the revision window by itself on the first correction.
  - Parents keep the old card while staff fix things.
  - **Re-issue N cards** sends the changes and closes the window.
  - A correction obeys the same limits as marks entry: full marks, negative marking, the subject's own grades.
- **A child added after publishing:** their empty marks can still be typed on the marks sheet, then re-issued. Marks already published change only by a correction.
- **Attendance alone never marks a card as changed.** It grows every school day. If it changes the outcome, the card differs.
- **Every result is worked out twice before it is published** (ADR-118). If the two differ, nothing is published.
  - A grade subject's correction changes the grade. Today the sheet sends a number and erases the grade.
- **Too many versions:**
  - Version numbers stay internal. Parents see "Updated on 4 Dec".
  - Parents are told only when **their own child's** marks or outcome changed. A rank that moved because of someone else's correction updates quietly.
  - Under the button: "Finish all corrections first. Each re-issue updates every card whose rank moved."
  - On the 3rd re-issue of a class: "This class has been re-issued 3 times."
- **Rule changed after publish** (method, weights, pass rule, defaults): Results shows "**Rule changed after publish: 34 cards differ**". Re-issue works the same way.
  - If the promotion job has already moved students and an outcome flips: "Riya was already moved to Class 7; fix her class by hand."
- **Lock:** today a locked exam is final. There's no way back, and corrections are refused.
  - Agreed: **unlock is allowed**, with a reason, by whoever holds `exam:publish` (by default the principal and org admin). It is logged with who, when and why.
  - After unlock, corrections and re-issue work as usual, and the exam can be locked again.
  - Manual lock as today. Lock on year close comes with the year-close feature.

---

## 7. Second chances

| Kind | What it does |
|---|---|
| **Supplementary** | Replaces the failed subject's marks in the linked result. With "capped at pass", the score can't go past the pass line. Class 11 variant: theory part only. |
| **Improvement** | The better of the old and new marks counts. |
| **Medical retest** | Replaces a Medical mark fully, with no cap. |
| **Re-exam (Classes 5 and 8)** | Like supplementary, for the Re-exam outcome. Held within two months. |

A second chance on a paper with other full marks or parts is read on the first paper's full marks. A supplementary never changes a subject the child had passed. A child who changed section keeps the marks of the paper they wrote.

Each is an exam linked to what it fixes. Only students with that outcome or mark are on its marks sheets. Afterwards the result is re-issued as a new version. **Medical retest and Re-exam are not built as exam kinds yet**: use Correct a mark on the first exam.

---

## 8. Report card settings (per result)

- Show or hide rank, parts, combined subjects' members, attendance and remarks.
- Hide a subject that doesn't count. A subject that counts can't be hidden.
- Grade only, or marks and grade.
- Full marks display (4.5).
- Template, as today.

---

## 9. Withheld

- **Manual hold:** set on a student's result, with a reason and who set it. The card is still frozen at publish, but parents see "Result withheld, contact the school" until staff press **Release**.
- **Auto-withhold for dues:** **off by default**, and the school turns it on.
  - It's checked **when the parent opens the card**, so paying releases it automatically.
  - Settings: which dues count (up to which month) and the minimum amount. It reuses the dues logic admit cards already have (ADR-077).
  - Staff can release one student by hand.
  - Caution: withholding results for unpaid fees has been challenged in some states, hence off by default.

---

## 9a. Remarks

Two places:

| Remark | Where entered | Who | Shows on |
|---|---|---|---|
| **Subject remark** | on the mark, in marks entry ("Weak in algebra") | the subject teacher; also principal, vice principal, admin | the report card's subject row |
| **Result remark** | per student, per exam, term or final result, in Results ("Good progress, keep it up") | the class teacher; also principal, vice principal, admin | the report card's remarks box |

A "report card remark" is the result remark: the card is the frozen result.
Results are worked out when opened, so result remarks get a small table of their own.

Attendance figures on the card (days present / working days) come from the
attendance module, and the report card shows them. The result module only needs
the year's attendance % for the final's minimum (4.7).

---

## 10. Worked examples

The numbers were checked with a script.

### A. Class 6 Maths, Term 1, then the final (no detention)

| Source | Marks | % | Weight |
|---|---|---|---|
| Unit Test 1 (Written 40) | 32 / 40 | 80 | 20 |
| Half-yearly (Written 80 + Internal 20) | 52 + 18 = 70 / 100 | 70 | 80 |

- **Weighted:** 80 × 0.20 + 70 × 0.80 = **72.00**, shown as **72 / 100**.
- **Add up:** (32 + 70) / 140 = **72.86%**, shown as **102 / 140**.
- **Default** (last exam only): **70 / 100**, with the banner "Term 1 = Half-yearly only (default)".
- Pass line from the papers: 33. **Pass.**
- Final: if the student fails Sanskrit (25) with "When failed: Promote anyway", the outcome is **Promoted**, needs support in Sanskrit. In Class 8 with "Re-exam", the outcome is **Re-exam**.

### B. ICSE Class 9 final (Weighted: Term 1 40, Term 2 60)

Pass rule "ICSE Class 9". Final settings: when failed = Not promoted, attendance 75%.

| Subject | Type | Term 1 | Term 2 | Final | Result |
|---|---|---|---|---|---|
| English (combined: Language + Literature) | Main, must pass | 25 | 45 | 37.0 | Pass (cumulative, though Term 1 failed) |
| Hindi | Main | 58 | 61 | 59.8 | Pass |
| History, Civics, Geography | Main | 50 | 58 | 54.8 | Pass |
| Mathematics | Main | 35 | 26 | 29.6 | **Fail** |
| Science (combined: Physics 45, Chemistry 28, Biology 50) | Main | — | — | 41.0 | Pass (Chemistry 28 alone doesn't fail) |
| Computer Applications | Main | 70 | 70 | 70.0 | Pass |
| SUPW | Co-curricular, must pass | — | — | B | Pass |

- 5 of 6 counted subjects pass, English among them. SUPW isn't E. Attendance is 82%.
- Outcome: **Promoted**.
- With SUPW = E: **Not promoted**. With attendance at 70%: **Not promoted (attendance)**, unless the principal overrides.

### C. Class 11 Physics final (Theory 70 + Practical 30, each must pass on its own at 33%)

| Line | Source | Part | Marks | Weight |
|---|---|---|---|---|
| Periodic test | PT 1 | Theory | 8 / 40 = 20% | 14 |
| Half-yearly | Half-yearly | Theory | 28 / 70 = 40% | 21 |
| Annual theory | Annual | Theory | 31.5 / 70 = 45% | 35 |
| Annual practical | Annual | Practical | 24 / 30 = 80% | 30 |

- Score: 2.8 + 8.4 + 15.75 + 24 = **50.95**.
- Theory over the year: 26.95 / 70 = **38.5%**, a pass, even though the 20% PT failed on its own. Practical: **80%**. **Physics passes.** Today's code fails this student.
- Variant: Theory 10% then 20% with full practicals gives 40.5 overall, but Theory over the year is 15%, so **Physics fails**. Today's code passes this student.
- Rank within the **Science** stream across Class 11.
- With "When failed: Compartment up to 1": one failed subject → **Compartment**; two or more → **Not promoted**.

---

## 11. What exists today and what changes

| Thing | Today | In this design |
|---|---|---|
| Exam weightage (`exams.weightageInTerm`) | on the exam | on the term result's setup |
| "Counts toward term" | on the exam | the exam is a source of the term result |
| Paper parts (`exam_components`) | free names per paper | from the class subject's parts; date per part |
| Term subject pass | every exam must pass | weighted pass line over the term |
| Best N | final over terms only | any result |
| Annual methods | 5 labels over 3 methods, final only | the same 5 choices for terms and finals |
| Default final | weighted, every term, equal weights | last term, shown + confirmed on first publish |
| Pass rules (`pass_criteria`) | one per school or class per year; annual has its own copy | named rules; class default; each result picks |
| Attendance minimum | exam eligibility only | also the final's outcome |
| Compartment | in pass criteria | the final's "when failed" setting |
| Grade subjects | always pass | failing grades in the pass rule |
| Subject type | counts / graded only / assessment mode | entered / marks / counts; "Pass only" dropped |
| Term grades (`term_assessments`) | separate table, no status or correction record | normal marks table, carried by an exam (toggle) |
| Combined subjects | none | new |
| Optional subjects (`isElective`) | stored, unused | lookup + per-student exceptions + change log |
| Stream (`sections.stream`) | stored, unused | section stream + student override |
| Supplementary / improvement | saved, ignored by results | replace or better-of in the linked result |
| No detention, re-exam, late admission, manual adjustment, withheld | none | new |
| Stored results (`student_subject_results`, term, final) | the source; can go stale | worked out on open; frozen report cards stay |
| Grade correction | sends a number, erases the grade | corrects the grade |
| Lock | final, with no way back | unlock with a reason, by `exam:publish` |

---

## 12. Permissions

Reuse what exists. No new permission is needed.

| Action | Permission | Today |
|---|---|---|
| Subject types, grading scales, pass rules, result setup, final settings | `exam:update` | the same for today's equivalents |
| Class subject parts, combined, optional | `subject:update` | the same for class subjects |
| Tick a student's subjects, set a student's stream | `enrollment:update` | new use of an existing action |
| Enter marks, subject remarks | `marks:create`, limited to the teacher's own subjects | the same |
| Enter term grades and result remarks | `marks:create`, the class teacher for their section | the same for term grades |
| Check marks | `marks:verify` | the same |
| Publish | `exam:publish` | the same |
| Corrections, re-issue, manual adjustment | `marks:publish` | the same for corrections |
| Withhold and release | `report_card:publish` | new use |
| Unlock a locked exam | `exam:publish` (principal and org admin by default) | none |

## 13. Speed rules for the build

Slow screens aren't only about database distance. Today's code has patterns
that would be slow even next to the database:

- **One mark saved per call.** Each call makes about 7 database calls. A 40-student paper means 40 calls, about 280 database calls.
- **Publishing a class** runs 3 database calls for each paper, inside a loop.
- **Publishing a whole exam** publishes one class after another.
- **Every correction** recalculates and rewrites the class's stored results before re-issue.

The rules for the rebuild:
1. **One user action = one call.**
   - Marks entry sends the cells typed in the last moment together ("save these 12 cells").
   - Bulk ticks, bulk verify, publish a class and publish an exam are each one call.
2. **A fixed, small number of database calls per call, whatever the class size.** No database call inside a loop over students, papers or classes. Read everything needed in a few queries, work it out in memory, and write with one multi-row insert or update.
3. **One read per screen.** A screen asks for its data in one call, not one call per row or section.
4. **Calculate on open removes the heaviest writes.** Nothing is rewritten on each correction. Writing happens only at publish and re-issue. Measured: the calculation for 192,000 marks takes about 80 ms. Fetching the marks is the cost, which is why rule 2 matters.
5. **The screen never waits on a save.** Marks show as saved-pending at once, and retry on failure. The marks screen already keeps a draft store.
6. **Tests count database calls.** Key calls (save a batch, publish a class, open Results, re-issue) get a test that fails if the number of database calls grows with the number of students.

## 14. Definition of done (before saying "ready for real schools")

1. The 13 board cases and the three examples above pass as automated tests.
2. A test school with known answers: a realistic seeded school whose every result is worked out by hand first, then matched by the app. The owner can't share a real school's past results, so this takes their place.
3. CBSE's own scheme documents are checked. They couldn't be opened (certificate error); KVS, ICSE 2027 and ISC 2027 texts were read instead.
4. Every changed screen is walked on a phone as admin, office and teacher. The owner doesn't need mockups for revamps; the screens follow the app's existing look and UX.
5. The speed tests in section 13 pass.

## 15. Still open

1. Nothing on the rules. Owner sign-off of the whole page.

## 16. Not covered here

- **Printing report cards** (layout, PDF, printer). This needs its own discussion. The data side is covered: every number a card can show comes out of the result, including per-part marks, per-exam and per-term columns, combined subjects' members, grades, ranks, remarks and attendance. Things a card shows that aren't results (health, signatures, reopening date) belong to the card design.
- The **promotion job** (moving students into next year's class). Later.
- Holistic Progress Card (Classes 1–5), a separate module.
- Parent app results, and the web. Later.

## 17. Build order (after sign-off)

1. Calculation and its tests first (section 14, items 1 and 2).
2. Class subject setup: type, parts, combined, optional, grading scale; term grades in the marks table.
3. Result setup (the 5 choices, lines, defaults) and named pass rules; final settings.
4. Student subjects screen and the lookup in marks, results, admit cards and homework.
5. Publish, corrections, re-issue, withheld, remarks, lock and unlock.
6. Second chances.
