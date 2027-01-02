# Onboarding walk with the owner, 2027-01-01

A new school set up from zero on the development database, owner clicking, web desk.
School: Ramkrishna School, session 1 Jan to 31 Dec 2027, first day on mskool 1 Jan 2027.
A ticked box is fixed on `fix/onboarding-polish`. The owner wants the full type check and all tests
run once at the end of the walk, not after every change: **still to run**.

## Creating the school

- [x] **1. The command's message doesn't say where to sign in.** `pnpm db:provision` prints "the app",
      with no link. Print the web address and a short message ready to send on WhatsApp: phone, code, expiry.
- [ ] **2. No screen for creating a new trust.** Idea, not agreed: a private site only for us
      (all schools, setup progress, new joining code, pause a school). Not before the first real school.
      A second school under the same trust already has its place (add a branch).

## First screen: "Where is your school right now?" (`/setup/start`)

- [x] **3. No language switch** (owner). This screen has its own header, so EN / বাং is missing.
      Switching reloads the page and the answers aren't saved yet, so they must survive it.
- [x] **4. "Did some families pay ahead, past 1 Jan?" is unclear** (owner). Nobody can tell whether January
      counts. It means fees due after the current month, so February onwards. The answer only
      changes a tip in the side list, yet it is required. Done: removed, and the sheet says
      "Paid for later months too?" beside + Add February. Seen in the browser with made-up data.
- [x] **5. Schools that run January to December are treated as unusual.** The choices are only 2026-27 and
      2027-28 (April starts). With own dates typed, neither is selected. Proposal: add 2027 (Jan to Dec).
- [x] **6. Hints don't follow the chosen dates.** "Many schools take admission and annual fees in March" and
      "this session's before 1 Jan" are wrong when the session itself starts on 1 Jan.
- [x] **7. Fees already collected is asked for nothing when joining partway.** Their sheet always shows, so the
      question now shows only when the first day is the session's first day.
- [x] **8. Dates and questions showed before a session was picked**, based on a guess. They wait for the choice now.
- [x] **12. The old dues question mixed two things** (owner). Now "Do any families still owe money from last session?",
      with the session's start date in the hint. This session's months are left to the fee sheet.
- [x] **13. Yes and Not sure yet did the same thing** (owner). Now only Yes and No, with "Not sure? Choose Yes." A saved
      "Not sure yet" reads as Yes.

- [x] **18. "Exams already held: Term 1 / None" guessed at terms nobody had set up** (owner). Wrong for half-yearly and
      three-term schools. Now "Have any exams been held this session?", Yes or No. Now, later and never are gone.
- [x] **19. The setup list said "Term 1 marks".** Now "Marks from exams already held".
- [x] **20. "Never" promised "Term 2 alone" whatever the terms were.** Now a term that ended before the first day has
      "Leave out" under Final result on the draft screen, and the setup list then says it was left out.

## Check the draft (`/setup/template?step=draft`)

- [x] **21. The title and its explanation took too much height** (owner). Now one line. On a computer the screen is one
      window tall: the title, tabs and buttons stay put and only the table scrolls.
- [x] **22. Hard to tell which tab is open** (owner). Now the open tab is filled dark.
- [x] **23. Nothing said the table went on behind the bottom bar** (owner). Now the table has a frame, fades at the cut, and
      a button says "2 more classes" and scrolls there. Other tabs say "More below". The row in use is tinted green.

- [x] **24. "Final result" took it for granted that every school adds up its terms by %** (owner). Now it asks how the
      year's result is made: by term weights, average of the terms, last term only, or decide later. Copying a branch
      brings its answer too, and says so when that branch uses a way this screen doesn't have.
- [x] **25. "Passing" showed nine settings and didn't say what they were for** (owner). Now it shows the pass mark and
      "every subject / at least N". The rest is under "More rules", which names what's set while it's closed.
- [x] **26. "Failing grades" had to be typed, and was hard to follow** (owner). Gone from this screen. In Exam setup, on
      web and phone, it's now ticks on the scale's own grades. Typing also had a fault: a grade like "Low" was saved as
      "LOW" and never matched.
- [x] **27. Nursery to UKG need "no pass or fail"** (owner). It existed only per class and per result in Exam setup, and
      never for a single exam. Now the school taps the classes under Passing, and it covers every exam, term and the
      final. Also in Exam setup's "Defaults by class", on web and phone (ADR-134, migration 0107).

- [x] **28. "Every subject" and ticked must-pass subjects together made no sense** (owner). The ticks now show beside
      "At least" only, and going back to "Every subject" drops them. A grade-only subject that must be passed stays.
- [x] **29. The rest of Passing was hard to follow** (owner). "Minimum total %" and "Don't count what a student is excused
      from" each have an example, the name says it's optional, and "Absent fails the paper" is gone from here: an absent
      child gets 0 anyway. Exam setup uses the same words.
- [x] **30. The bottom bar looked like part of the form** (owner). Now pale green.
- [x] **31. "Check the draft" took a whole row above the tabs** (owner). Its sentence now sits under step 3 on the left. On a
      phone it stays above the tabs.
- [x] **32. The Fees tab was heavy to read** (owner). Each fee shows its name, how often and who pays; a click opens a
      small menu to change them. Fee names stay in sight, amounts have commas, the row being typed in is highlighted, and
      who pays has its own colour. "Fill down" sits under the first amount. Due dates and late fee share one box.
      Transport stays a column (owner).
- [x] **33. "Part of admission fees" was missing on the Fees tab.** It's in the fee's menu, for fees charged once.
      Admission Fee starts ticked, in older saved drafts too. Breakups stay in Fee setup (owner).
- [x] **34. A fee only some students pay didn't say it is always monthly** (owner). The column now says "Monthly", and the
      menu says so and points to Add a charge for a one-time fee.

## School setup (`/setup`)

- [x] **35. Nothing in setup asked for the school's logo** (owner). It has its own row under School details, which opens the
      logo box there and can be skipped. The School details form has the logo at the top as well.
- [ ] **36. "What works already" names things that are done.** "Collecting fees" still says it needs fee plans after they
      are made, and "Marking attendance" asks for working days that are set. Name only what's missing.
- [x] **37. Two branches with the same name looked the same everywhere** (owner). Same names stay allowed. Where staff pick
      or see a branch, one that shares its name also shows its city, or its code when the city is missing or shared
      (`@repo/contracts/branch-name`, web and phone). The form suggests adding the area and keeps it out of the
      registered name. What parents read and what prints keep the plain name.
- [x] **39. Setup left out settings that matter on day one** (owner). Three additions. "Who marks attendance" (Go live), done
      by choosing a rule or by "Looks right". "Timetable" (People), which can wait and isn't counted, until the school marks
      every period or goes by the timetable. "Check how things work" (`/setup/check`), one page that says each default as
      what happens, with Change, and "Looks right" at the end. "Looks right" is kept in `setup_step_skips`, so no migration.
      "Start staff attendance" now names the steps that follow it, and start times are one of them.
- [x] **40. Settings said families can't see the attendance rank while they could.** With no saved rules the switch showed off
      (web and phone), and saving any other attendance setting there turned the ranking off. Both now read it as on.
- [ ] **38. Pictures can't be uploaded from the walk's address.** The development file storage only accepts
      `localhost:3000`. Before going live: the live server's `CORS_ORIGIN` must list `https://web.mskool.in` and
      `https://app.mskool.in`, then run `pnpm storage:cors` once with the live settings.

## Fees already paid (`/fees/old`)

- [x] **14. "Bring in fees from when?" was asked even when a school joined in the session's first month.** Now the session
      start is saved for them when the first day is set, and it can still be changed on the sheet. Schools that set their
      first day before this fix still see the question.
- [x] **15. Its two choices didn't say which to pick.** Now the session start says "Best for most schools", and each has a
      small example.
- [x] **16. The old due box said "Still unpaid from last year".** Now it names the sheet's first month: "Still unpaid from
      before June 2027". A month, not the joining day, because that whole month is on the sheet.
- [ ] **17. The bottom row is labelled "Paid, 2 students" but its Old due cell adds up what is owed.** Seen while checking 16.

## Sign-in (`/login`)

- [x] **9. Continue could be pressed before 10 digits** (owner). Now it stays grey, the field counts
      the digits left, and a tick shows at 10.
- [x] **10. Looked plain** (owner). Each step has its own icon and colour; "New here?" stands apart with a key.
- [x] **11. The page jumped down when the joining code step opened**, leaving a blank strip. An old fault.

## Start times (Setup, Staff attendance)

- [x] **41. One start time for every day and every teacher** (owner). Schools run morning and day shifts, and some days
      start early. Now teachers' times come from the published timetable, a weekday can start at another time, and
      one or many people can have times of their own (ADR-137, migration 0109). Web and phone. The publish notice
      hasn't been looked at on screen yet.
- [x] **42. Setup's Start times and Leave types opened the top of a long page**, and the phone hid start times until
      check-in was on. Setup now opens at the right part, and the phone always shows them.
