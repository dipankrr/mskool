# Tasks

Phased backlog. The next agent starts with **Resume here**.

---

## ▶ Resume here

What is still open, one line each. Last checked against git and the code on 2026-11-18.

**How to keep this list true:**

- **Git is the record for branches, merges and pushes. Do not write them here.** Check
  `git status -sb`, `git branch --no-merged main` and `git log origin/main..main` instead.
- When you finish something, **edit its line here**: delete it, or rewrite what is left.
  Do not add a new paragraph on top. A new piece of work gets one line.
- The full record of a chunk (gates, what was walked, file paths) goes in the **Done log**
  below, newest first, or in its plan under `.kilo/plans/`. Keep it out of this list.
- Before you call something unbuilt or unmerged, check the code and git. Words in the Done
  log about branches and pushes were true on the day they were written, and are often stale now.

### To decide or build

- **School admin and Front desk (ADR-136)**: both roles on the web and the phone, each tried by signing in. Migration 0108, on the shared development database and not on the live one. Run it on the live database together with the new API, never ahead of it: older code can't read the new role names. 0107 is `fix/onboarding-polish`'s and has an older time, so a database that runs 0108 first skips it without a word: merge that branch before the next live migration, or give its migration a later number and time. Its schema snapshot needs making again at that merge. Not walked: a real phone, iOS.
- **All schools page (ADR-135)**: `apps/admin`, every school's setup, students, activity and fees for the person who runs mskool. Open: its Vercel project and `admin.mskool.in` (`docs/DEPLOYMENT.md`), the owner's login on the live database, a production build, a real phone.
- **Onboarding walk with the owner (2027-01-01)**: problems and ideas found while setting up a new school together, ticked off as they are fixed, in `docs/ONBOARDING-WALK-2027-01-01.md`. The full type check and tests are left for the end of the walk.
- **Start times (ADR-137)**: teachers due from the published timetable, weekdays that start at another time, one or many people with their own; web and phone, on `fix/onboarding-polish`, migration 0109. Not walked: every phone screen, the publish notice, and a real check-in against a two-shift timetable.
- **Fee breakup (ADR-133)**: the parts of a once-only fee, typed on the fee plan, printed on receipts and admission slips, a slip choice "Admission fees only" (with the first month on request), and a "Part of admission fees" tick on fee types, on web and phone. Migrations 0105 and 0106 are on the shared development database, not on the live one. Not walked: a real printer, a real phone, iOS.
- **Receipt-roll printing (ADR-132)**: 58mm and 80mm for the receipt, the admission slip, the day's totals, one student's due notice and joining codes, on web and phone (a class's codes on web only). Not walked: any real roll printer, the paper choice on the web admission Done card, the share sheet on Payments, iOS. Open: a whole class's due notices on a roll; printing straight over Bluetooth or Wi-Fi.
- **No internet and server down (ADR-130)**: built on the phone app and the web desk. Not walked: a real phone, iOS, switching between Wi-Fi and mobile data, the strip with the keyboard open, the web family pages.
- **Setup break-it pass (ADR-131)**: built; the notes walked on the web, and the section one in the phone app in a browser. Not walked: the same-Aadhaar warning on a phone, a real phone. Repeated names, rolls or admission numbers already in live data have not been looked for.
- **Web app as static files (ADR-120)**: built and walked on a local production build (students list and panel, admit, fees in Bangla, sign-in redirects, family page, a school's site and its 404). Open: a check on Vercel itself, publishing from the editor, signing in and out by typing, the enquiry form, Cloudflare. Still heavy: Bangla copy and the database schema in the browser code.
- **School website (ADR-101)**: `/site` rebuilt (eight templates; the premium one is Skyline, look `grand`; Copybook, look `paper`, added 2026-12-28, typing on the page, autosave, undo, extra pages, publish check), admission enquiries at `/site/enquiries`, `{slug}.mskool.in` routing. Open: the owner's DNS records (`docs/DEPLOYMENT.md`), then a check on a real address; the bell opening an enquiry end to end; a school's own domain name; enquiries on the phone app; a real phone. Demo Trust's site is a sample, offline, with one closed test enquiry.
- **Settings (ADR-098)**: web `/settings` built (home with what needs a look and search, ten sections, dialogs that save through each area's own calls; the School settings group is one Settings row at the sidebar foot; every old settings page kept). Mockups `docs/design/web/prototype/settings-v2.html`, `docs/design/mobile/prototype/settings.html`. Phone built 2026-12-22 (home, ten sections + My account, search, sheets incl. the mockup late fee sheet; Settings line at the drawer foot and a Settings chip after School on More; walked in the phone web build: due day, late after, a switch, search landing, both entries). 2026-12-23: a What goes out page (a switch per message) and a branch switch on the Settings home; every sheet's save walked and put back in the phone web build. Phone not walked: Android/iOS device, teacher login, uploading a UPI QR. One school logo per branch (ADR-099): set in Settings on web and phone, shown in both apps and the family app, printed on receipts, slips, admit cards, report cards and ID cards; the school website keeps its own. Walked on web and the phone web build; admit cards and slips not re-printed, printer not tried. Still to build: editing your own name and phone, which branch the app opens on, the nicer late fee / receipt / check-in editors from the mockup (the fee ones open Fee setup's own editors for now). Walked in the browser in Bangla: home, every section, a number save, switches, the late fee editor. Not walked: a teacher login, English, every dialog save.
- **Family joining codes (ADR-097)**: parents join with phone + a 6-digit code from the school (60 days, once, 5 tries); admission number + date of birth no longer work anywhere. Send code on the web profile and the phone Family app screen (WhatsApp message ready), "Forgot password?" takes a new code, Add another child on the family Profile. **Printed slips for a class (ADR-100)** are on the web at Print > Family codes: English or Bangla, 4 to 12 a sheet, black and white or colour, a preview, and a list for parents to sign. The admission slip carries a code too, on web and phone. Not walked: a real printer, a class of 50 or more, the phone's Share. Still to add: printing a class from the phone, email codes for parents with an email. Not walked: a real phone or iOS (walked on the phone web build), `smoke:authz` (needs an empty database).
- **WhatsApp to parents (ADR-096, ADR-102)**: parents' WhatsApp number and email on every parent form; the WhatsApp logo beside every parent Call button, on receipts, dues, absent and low attendance, unfinished homework, published results and admission done (web and phone); one language and own wording per branch at `/whatsapp-messages`. Still to add: homework on the web (it has no checking screen), statements, admission slip and card files (a link can't carry a file, so these need the phone's Share menu). Not walked: iOS, a phone with WhatsApp installed, the new-payment receipt, admission done, a teacher login.
- **Web desk in Bangla (ADR-095)**: whole web desk translated, EN / বাং switch in the top bar; rules in `docs/design/web/bangla-copy.md`. Walked in the browser: Home, Students, Add many, Attendance today, Fees overview and dues, Exams, Classes, Staff, Payroll, Ctrl K. Not walked: every dialog and form save, login page, print previews, a real school clerk reading it. Still English: server-built month names and setup facts, page tab titles, the phone app.
- **Onboarding fixes, still open** (the code review of 2026-11-26; the eight must-fix items are done, see the Done log): auto-numbered admission numbers per school (format setting, pre-filled); guardian phone edit moving only one sibling's family link; staff-move writes and the login moves after a guardian's phone change not in one transaction; subject teacher for a subject the class lacks; terms that overlap, can't be removed, or fall outside a shortened session; deactivate-from-profile not cancelling later dues or family access; admit screen reloading the whole register after each admission; the two public account-status endpoints with no error handling (Express 4); teacher assignment dates in UTC.
- **Results v2 (ADR-079)**: rules in `docs/design/exam-result-rules.md`; mobile slice plan `docs/design/mobile/07-exams-results-v2.md`. Built on `feat/exam-results-v2` (not pushed): backend (engine, 0063-0065, loader, setup, batch marks, publish / re-issue / correct / lock / unlock, remarks, holds, adjustments, term grades in the carrying exam) and staff mobile M1-M6 (results screen for exam, term and final; batched marks with Medical and remark; pass rules; how results are made; class subject parts / combined / scale; exam form term-grades switch; student subjects and stream; withhold, remark, adjust, lock / unlock); old term-grade screens removed. Open: lock / unlock not walked on a phone (no v2-published exam in demo data); teacher-only login walk; board check A-C through the screens; 40 marks with the network cut; family side reading v2 cards and holds; hub readiness by the lookup; remove old result tables and `term_assessments`; web.
- **Exams after setup (ADR-078)**: Marks → Results → Published built from `exams-marks-to-publish.html` with the bead stage track. Not walked: a full save from the number pad, checking ticks with checking on, publish from the new sheet, a correction re-issue, iOS, a teacher-only login. Results still need Recalculate; background calculation and hosting the API near the database are open.
- **Payroll audit (ADR-110)**: last working day, late corrections, one id per Save, on web and phone. Random-school tester: `payroll-school-fuzz.integration.test.ts` (`PAY_SCHOOL_RUNS`, `PAY_SCHOOL_STEPS`, `PAY_SCHOOL_SEED`); run 100+ schools on a local database after any payroll change. Second round (ADR-111): days away, suspensions by date, moves, months that never paid someone. Migration 0098 is on Neon. Third round (ADR-112): every pay worked out twice, and the books added up inside every save. Open: iOS, a real phone, an alert when a check fails.
- **Payroll (ADR-088), staff attendance (ADR-089) and phone check-in (ADR-090)**: built on the web and on the phone; staff see their own days, leave and slips. What was not walked is in the three `.kilo/plans/2026-12-14-*.md` files. Needs a new app build (`expo-location`). Next parts: full payroll, staff asking for leave, a "Phones in use" list.
- **Fees tab (phone, `fees-tab-v7.html` in the Mint colours of `fees-tab-colors.html`)**: built, see the Done log. Not walked: iOS, TalkBack, a real phone, a closed session, paused dues, a teacher without `fee_report:read`. Open ideas: remind everyone who owes in one go; whether the Students tab takes the mint too. In Android menus the clock turns white on the mint while a menu is open.
- **Students tab (phone, `students-tab-v7.html`)**: built, see the Done log. Not walked: iOS, TalkBack, a real phone, a school with over 50 students in one list on the new side labels. A phone search skips a parent's second number.
- **Marks desk (bulk marks entry)**: mockup `docs/design/mobile/prototype/marks-desk.html` (role-aware queue of papers, own keypad with auto-next, down a subject / across a student / class grid, bulk fill). Waiting on the owner's review and 6 open questions; needs `exam.marks.desk` and `exam.marks.classSheet` reads. Not built.
- **Timetable** (ADR-104): built on the web, on local `main`, not pushed. Migrations 0093 to 0095 are on the shared database since 2026-12-24. On the phone since 2026-12-25 (ADR-107): see it, and change teacher, subject, swap, free, publish. One-day cover for an absent teacher since 2026-12-25 (ADR-109). Left: what families see, iOS, a real phone, TalkBack.
- **Web Home** (ADR-106): built from `home.html` plus the day's timetable. Not walked: a branch with a real published timetable (checked with sample data in the browser), rows for students absent 3 days or more, a period-wise school, Bangla read by a school clerk.
- **Who marks attendance** (ADR-105): built on web and phone, on local `main`, not pushed. Migration 0096 is on the shared database since 2026-12-25. Not walked: iOS, a real phone, the pushes arriving on a device.
- **One round trip per query (ADR-122)**: merged to local `main` 2026-12-30, not pushed. The driver patch halves the trips; class billing is fixed too (ADR-123, `perf/class-billing`); add many students and editing saved ones are fixed (ADR-124, ADR-125), and so is copying a fee plan (ADR-126) and exam eligibility, publishing many classes and previous dues (ADR-127), and class, subject and teacher setup (ADR-128), all on `perf/bulk-saves`. Every changed save was clicked through on 2026-12-30 at a test school on the shared database, on the web and in the phone app run in a browser; four faults found there are fixed on the branch (a class teacher's seat slowing a handover, a changed phone in the saved sheet refused, a changed admission number dropped silently, previous dues not naming who failed). Not walked: a real phone, iOS. Still slow: changing the phone numbers of 30 saved students (about 18 s), adding 32 students from the phone (about 20 s), roles for a new staff member (one request each). Every page was timed too, and on the same branch: photo day opened from the phone side menu asks for a class, payroll's menu number is its own read after the page, the setup counts are three queries, and the low attendance report is about three times faster. The phone's Payments and Ledger load in pages (`feat/monthly-report`, merged too). Not fixed: Results and the web exam page load every class at once.
- **Family app, new look (ADR-114)**: Home, Attendance, Fees, Exams and Homework built, Home from `student-home-v6.html` and the rest from `student-*-v5.html`; screenshots in `docs/design/mobile/built/`. Home was walked on sample data for every situation, and signed in as the test parent, whose school has no published timetable; not walked: a real timetable, a real exam day, switching between two real children. Profile, Notifications and family sign-in followed (ADR-116; the first screen and staff sign-in keep their look, owner), checked in the browser on sample data and made-up answers from the server; not walked: joining with a real code, notifications switched off on a phone, large text. Homework was walked end to end on the emulator (tick, undo, photos, change, sent back, quiz, question); not walked: the camera, a photo that fails on a bad connection, a long answer waiting for marks. Not walked in Fees and Exams: a real fee bill (the test school is still adding earlier payments; the sums were checked on 60 real students instead), a real admit card, a held result from the real server. `smoke:authz` not run (new exam checks added). Needs a teacher side first: arrival time, reason for an absence, asking for leave. Walked again on 2026-12-28 as a parent with two children, at a test school that lived a whole year (`apps/api/scripts/walk-school.ts`): published timetable with a cover, real bills and receipts, a report card and an admit card, joining with a real code, questions, notifications. That covers the timetable, fee bill, admit card, real code and two-children gaps above. Still not walked: a real exam day, saving the PDFs, iOS, TalkBack, a real phone, a second language. The class ranking takes over 4 seconds against the shared dev database. **Home's loading (2026-12-28)**: from 6.6-7 s to about 3-4 s the first time and under a second when the app is opened again (the last Home is kept on the phone), measured on the web build against the shared database; not timed on a phone. Every query with values still takes two trips (`prepare: false` in `packages/db/src/client.ts`): fixing that would speed up every screen.
- **Attendance, owner decisions**: Holidays tab with filter chips or holidays only; share the absentee list after a save; import a CSV/.ics file instead of paste (a file picker needs a native rebuild).
- **`ShellBar` on Attendance, Students, Homework and Fees**: waiting on the owner. Each screen has its own header now.
- **Homework (ADR-129)**: roles, messages, night hours, quiz fixes and the question bank built on `fix/homework`; walked in the phone app's web build at 390 as six staff and two families. Before a deploy: migrations 0103 and 0104 on the shared database, before the API. Open: a real phone (alerts arriving and what they open, photos, camera), iOS, TalkBack; match and file quiz types; homework on the web desk.
- **Web Staff, School settings, Print desks (2026-12-10)**: not walked: staff export CSV, move branch, extend a role, closing session fees, reopen and run a session, add or close a branch, adding an ID or report card design, a real printer. Staff attendance and Certificates stay Soon (no backend).
- **Landing site (`apps/site`)**: a native read of the Hindi and Bengali, a speed and look check on a real phone. After changing copy or icons the build may ask to regenerate trimmed fonts: steps at the top of `scripts/fonts.mjs` and `scripts/icons.mjs`. Its hosting is not written down in `docs/DEPLOYMENT.md`.
- **API in production**: the API is up on Hostinger with both workers off (see the API deploy entry in the Done log). Still open: a cron entry point so the workers can run there, a production Neon branch and migration run, and a mobile build against `https://api.mskool.in`.
- **Object storage in production**: bucket and env set-up.
- **Exam screens revamp (ADR-076)**: owner review fixes done 2026-11-20 (no-section column, draft exam = Papers, colours). Not yet walked: any Save from Papers (copy, Start fresh, Fill dates, Mark all, Same as, the sheet's parts), the Results view, a teacher-only login, iOS. Results still computed by hand from the class screen.
- **Admit cards and Print (ADR-077)**: built 2026-11-20 from `docs/design/mobile/prototype/print-admit-cards.html`; walked on the emulator as admin (list, Print sheet, dues day, one student, exam picker, menu, Android print preview of card + notice with UPI QR). Not walked: Collect then back (the paid message), a teacher-only login, an "All sections" print, a real printer, iOS. Instruction text per exam and seat numbers not built.
- **Cleanup**: `apps/mobile/src/screens/more/showcase-card.tsx` is no longer used. It carries an owner edit, so it was left in place.

- **Notices (ADR-119)**: built on web, staff phone and family app. On local `main` 2026-12-30, not pushed; migrations 0101 and 0102 are on the shared database since that day. Open: a real alert arriving on a phone and opening the notice; iOS; a cheap phone; TalkBack and large text; the pin's vibration; camera; who sees the approval switch without the right to change it.
- **Monthly fee report (ADR-117)**: built on web `/fees/report` and phone `/fees/report`, with print and Excel. No migration. Open: paper from a real printer; on a phone, Android back, print, share and the dialler; TalkBack and iOS; someone with `fee_report:read` but not `fee_payment:read`.
- **Phone Payments, Ledger, one payment, Fee types, class fees, Student services**: redrawn and built. Not walked: iOS, a real phone, TalkBack, a teacher login; bounce and reverse saves; adding a fee line, saving a late fee rule, saving previous dues; the PDFs and Excel files past the save prompt.
- **Results check themselves (ADR-118)**: every result is worked out twice before it is published. On local `main`, not pushed; migration 0101 (`pass_marks_own`) is on the shared database since 2026-12-30. On the web, a late child's marks and re-issue were walked, and the marking dialog opened; the phone app was walked in a browser at phone size as an admin on 2026-12-29 (setup, marks, publish, correct, re-issue); teacher login, publishing a term or final card, a real phone and iOS were not, and the web side of those fixes was only type-checked. Medical retest and Re-exam are not exam kinds yet. Publishing a term's only exam so far also issues that term's card (rule 4.1): right at the end of a term, early after its first unit test.
- **Fees check themselves (ADR-108, `docs/design/fee-rules.md` section 12)**: in local main, not pushed. Migration 0099 is on the shared database since 2026-12-27. Open: the email key and address in production, the hourly job, then `FEES_CHECK_ON_SAVE=block` after a few quiet weeks.
- **Onboarding walk (2026-12-28, `fix/onboarding-walk`)**: a pretend school that joined in December, taken from first sign-in to a parent seeing the right due. Fixed: the order and wording of the setup list, steps held open by empty classes, wrong "next release" tags, setup status lines in Bangla (`hub/facts.bn.ts`: a new line in `setup-steps.ts` needs its Bangla there, a test checks), old students shown as "New", tuition saved as "Once", and **new staff no longer get today as their joining date** (it cut the first month's salary). Then a messy school (half-filled sheets, wrong pastes, billed too soon, answers changed later): "nobody has paid" answered too soon no longer locks April onwards out, rows of another class stay out of a paste, future birth dates are caught, payments typed before a class move aren't forgotten, late old students get a warning. Then three more schools. April start, set up in March: asks which session, the sheet opens on the first month, early money makes only the fee it paid, Home and Attendance say "starts on 1 Apr". Bus, old dues, free and part-paying students: a setup step for services, bus fees named by their fee, the yearly bus price counts every month. Second branch copied from the first: money, receipts and ledgers stay apart. Open: waiting cheques in the bus school and the phone app are not walked; bus students are added one at a time; the web family pages are still placeholders; `students-bulk` integration needs a roll number in its fixture.
- **Fees broken on purpose (`docs/design/fee-rules.md`, last section)**: in local main since 2026-12-28, not pushed. No migration. Every fee setting and event mixed with every other (section 15, `fees-combos.integration.test.ts`, 844 mixes, and 1,033 more with something undone late) is clean. **Tests due:** percentage concessions now cover fees and months added later (R6), written after that run and never run; do every fees test, 200 random schools and both rounds of mixes before pushing. Open: 318 leftover test schools in the shared database need clearing before alert mails and the hourly job go on; a waiting place for refused online payments when a gateway is chosen.
- **Fees already paid (ADR-113, `docs/design/fee-rules.md` section 13)**: a sheet per class, then Start billing, on web. In local main, not pushed. Migration 0100 is on the shared database since 2026-12-27. Open: entering it on the phone, printing on a real printer, refunds given on paper.
- **Fees hardening (ADR-082, `docs/design/fee-rules.md`)**: built. Open: set `CRON_SECRET` and the daily cron-job.org call in production; "change from a chosen month" (frequency, moving students to another structure); prorating the rejoin month; an online payment after a close tries the closed year (no gateway live); performance (sweep lease heartbeat, parallel dashboard queries, day book and cheque filters in SQL, search index).

### Not checked on a device

- **Opening the app (ADR-121)**: a real phone, iOS, TalkBack on the waiting screen, a role taken away between two launches, the first launch after an over-the-air update.
- **Add many (ADR-084)**: Excel (template, Share, Download, our filled template, an old program's CSV with matching) walked on the emulator 2026-12-07, plus a register saved by Excel itself (merged title, Sr No, section column, 30 students saved with "Saving 12 of 30"); not walked: a WPS file, iOS (Download goes through the share sheet there). Sheet and editor rebuilt to mockup C1/C2/C4/D1 and walked on the emulator (board, sheet, field bar with Next and pickers, sideways scroll, row sheet, To fix, column menu, Add a row). Not walked: Save and the popup, photos after save, the paper flow with a real chatbot reply, "Same child?", Set all, the Columns sheet, the saved sheet, a whole-class draft, 1.3x text, a small phone.
- **The phone app in a browser (2026-12-14)**: pop-ups, date and time pickers, printing, Excel in and out, the staff export and photo uploads have web versions (`*.web.ts` in `src/lib`; `date-time-picker`, `bottom-sheet` and `switch` in `src/components`; lint blocks the originals). Dropdowns and small sheets work inside form sheets. All admin screens were swept at phone width for squeezed or cut-off text; a teacher login, the signed-in family app and wide windows were not. Open: pull to refresh does nothing. Before photos upload on the live site, its address must be in `CORS_ORIGIN` and `pnpm storage:cors` run against the prod buckets. Not checked: the print window in a phone browser (Android Chrome, iPhone Safari), Safari, Firefox, a printed page on paper.
- **Add many on the web (2026-12-10)**: walked in the browser (see Done log). Not walked: "Same child?" compare, Use the next number, Columns picker, template download opening in Excel, a real .xlsx, a real chatbot reply, a 200-row sheet's speed, Bengali/Hindi input-method typing, a teacher login.
- **Fees hardening (2026-11-26)**: none walked. Walk: a fee line with dues shows how often as locked; admit with New admission / Already studying; the fee page's new-admission tile both ways; pause and restore wording; months and due day with "also update fees"; a session moving to Closing, Close (with a pending cheque refused first), Reopen with a reason; a refund in a closed session with "money back only"; Every due → Cancelled → a due staff cancelled → "Owe it again" with a note, and an automatic one showing why it can't; Reopen hidden for a principal.

- **Onboarding fixes (2026-11-26)**: none walked on a phone yet. Walk a fresh school: provision, join with the code, session, classes and sections, deactivate and Bring back, admit with father and mother on one number, Move to another class or section, correct an admission number, a retried Admit on a cut network.
- **Teacher logins**: Staff Home and More v3 have only been walked as the org admin.
- **Sidebar and account popup**: never opened on a device. The fix for the sidebar stopping short of the bottom is unconfirmed.
- **Staff roles**: suspend and lift, paused sign-in, phone change warning, branch move, export share sheet. Test staff "Walk Roles" (8123450011) is still in the dev database.
- **Fees**: Start billing, held cheques, bounce and refund, most desk sheets.
- **Attendance calendar**: the session date sheets and the marked-day holiday confirm.
- **Family Home**: a tick sent to the server from Home, a second child, a real exam paper on the Tomorrow card.
- **Uploads**: any upload from a phone. Confirm `expo/fetch` sends Content-Length for a `File` body.
- **Everywhere**: iOS, TalkBack and 1.3x text have not been checked on any recent screen.

### Not run

- `pnpm smoke:authz`: needs an empty database. Not run since the family reads (ADR-061/062) and the calendar (ADR-069) added checks.
- Web Playwright since the fees overhaul.
- `check:builders` fails on two lines of `exam.router.ts` (an overlap gate on a write, a marks write without `subjectGate`). Old, not looked into.

---

## Done log (newest first)

### All schools page (ADR-135) - 2027-01-02

`apps/admin` (all schools, one school, sign-in), `platform.overview / setup / school`, `platformProcedure`,
`pnpm platform:owner`. Tests: `platform.integration.test.ts`, `platform-stuck.test.ts`, `schools.test.ts`.
Walked in a browser against the development database with over 1,380 schools, at 1440 and 375 wide: wrong password,
a login that isn't the owner, signed out, search, a stuck step as a filter, one school, an unknown school.
Not walked: a production build, Vercel, a real phone.

### 2027-01-01 — No internet and server down, on the phone app and the web desk

ADR-130. A connection watch per app (`lib/connection.ts`) tells "no internet" from "mskool isn't answering", with a strip on the phone and a chip on the web. Loaded content stays, screens fill themselves when mskool is back, sign-in never blames the password for a dead server, and nobody is signed out by one.

Then every screen that checked "loading" but not "failed": about 15 on the phone and 30 on the web said "nothing here" after a failed load. The serious ones: web attendance settings could save guessed values over the real ones, previous dues could be entered twice, the register import could not see marks already there, and a failed session list showed as "no session".

Walked in the phone web build with a proxy that answers, refuses, sends 503 or hangs: cold start, mid-use, staff and parent sign-in, a form save, all family tabs, recovery. A hanging server shows after 14 s (was 23). Web desk: reports, attendance settings, English and Bangla, recovery. Types and lint clean; 1,233 phone and 352 web tests pass. The other changed screens were not each opened with the server down.
### 2027-01-01 — Students, classes, attendance, teachers and parents: break-it pass

ADR-131. Seventeen faults found by attacking the real router on a local database, all fixed; each is a test in `packages/trpc/src/integration/setup-break.integration.test.ts`. No migration. New on web and phone: a "section is full" note and a repeated-Aadhaar warning, both only cautions.

### 2026-12-31 — Homework: audit fixes, roles, messages, quizzes

ADR-129. Reach by role kept in two parts, private and class questions, late joiners, whole-draft editing. Three reminders for work not sent, results at 8 pm, no two homework buzzes within 10 minutes, night hours set by the school (web Notifications page, phone Settings). Quizzes: hidden scores never sent to the phone, fair marking in Bangla, the clock's hand-in, part marks and the teacher's note shown to families, any mark can be changed. New screen `/homework/bank`.

At 80 ms a trip: give 1.8 to 1.2 s, open one 0.69 to 0.37, send 1.3 to 0.86, save checks 1.03 to 0.77, save a 20-question quiz 2.4 to 1.0, hand in 2.5 to 0.73.

Tests: `homework-roles`, `homework-notify`, `homework-quiz` integration suites on `homework-school.ts`; `homework-marking.test.ts`. Screenshots: `docs/design/mobile/built/homework-fixes/`. Not walked: photos, a real phone, alerts arriving.

### 2026-12-28 — Phone fee screens, second round

Student photos on Payments, cheques to clear, one payment and Student services. Payments days have no weekday and a light blue bar; shorter tabs. The Payments and Ledger lists print and share as PDF as well as Excel (`fees.document.payments` / `.entries`, at most 2,000 rows). Student services: an Add button, no yearly amount (it billed nothing; the server works it out), and a running service can be edited (`fees.subscription.update`; rules in `docs/design/fee-rules.md`). Previous dues left that screen: `/fees/setup/previous-dues` now has the session, note, paid and left. Month by month is a four-a-row calendar.

Gates: types, phone lint, 1,184 phone tests, services unit tests, `check:openapi`, 301 fee integration tests, 73 fee-rule tests, 112 random schools with service edits in the mix. One school (seed 9111) broke on something older than this: after a move to another plan and a price change on that plan, undoing a payment asked for the new price; fixed 2026-12-30 (`kept` on a plan move, `fee-rules.md`). Walked as admin in the phone's web build at 375: a service added and its price changed from January, the payments PDF, the other screens opened. Not on a device.

### 2026-12-28 — Phone fee screens redrawn

Payments, Ledger, Fee types, one class's fees and Student services, from `docs/design/mobile/prototype/fees-more-screens.html` (built past it in places: the Payments top is one white card, date tiles are blue, the Ledger filter takes several types). A payment and its receipt are one screen now: `/fees/receipt/{id}` opens the same one. Code in `apps/mobile/src/screens/fees/` (`books/`, `payment.tsx`, `setup-*`, `structure-*`, `services-sheets.tsx`). `fees.dashboard.receipts` and `.ledger` can also return totals by day and take several modes or types; no migration.

Gates: types (phone, web, services), phone lint and 531 unit tests, `check:openapi`, 323 fee integration tests, 100 random schools. Walked as admin in the phone's web build at 375: periods, filters, a cheque cleared, a payment collected, a part refund, a service added and stopped, a fee type and one month saved. Not on a device.

### 2026-12-28 — Notices (ADR-119)

Write to families of the whole school, classes or sections, and to staff; tags, photos and PDFs, now or later, private replies the writer can switch off, approval as a branch switch (off), take back, share to a WhatsApp group. Web `/notices`, phone `/notices`, family `/family/notices` (a felt notice board) and `/family/notice/<id>`. Server: `notice.service.ts`, `notice.router.ts`, `notify/kinds-notice.ts`. Gates: types, web, mobile, services and authz tests, 12 notice integration tests, builders and OpenAPI. Walked on a practice school: web as office, principal and teachers; approval sent back, changed and approved; on the Android emulator a teacher sending a PDF, and a parent reading, replying and watching a new notice drop in. Screenshots: `docs/design/mobile/built/student-notice*.png`.

### 2026-12-28 — Monthly fee report (ADR-117)

What a month brought in, what it was for, what was undone, who took it, and what parents still owed when it ended, by class. In the Fees menus on web and phone. Gates: types and lint for web and phone, unit tests, the report's own integration story, 100 random schools worked out a second way. Walked as admin on the demo school on web (English and Bangla, 1440 and 1024) and on the phone's web build at 390; totals match the Overview and the Fees tab. 1,203 students take about 0.3 seconds on a local database. Not on a device yet.
- **2026-12-30, printed marksheets read back** (`fix/exams-audit`): the random-school results test now saves a random editor design, prints it from the frozen cards and compares every number on the page (`results-printed.ts`). Found and fixed: a total, percentage or result with no column of its own printed under the last column, so an exam's total could sit under "Term 2". Open question: an absent child given grace prints AB while the total includes the grace.
- **2026-12-29, exam screens walked at phone size** (`fix/exams-audit`): a result with nothing in it no longer offers Publish; Pass rules shows the older rule still in use; a class that follows the every-class setup says so and starts from it (phone and web); an impossible mark stays on screen; Back works on a marks sheet opened directly; stage messages in plain words (locking can be undone); paper counts agree between list and exam. Mobile tests, lint, and mobile, web and services types pass.

### 2026-12-28 — Exams and results, broken on purpose (ADR-118)

About twenty faults found and fixed: wrong numbers, exams that could never be finished, saves that crossed, input
taken without looking. Every result is now worked out twice before publishing. `results-break` holds the tests;
`results-school-fuzz` caught every mistake planted in the calculation (19).

Then every kind of school: 25 settings, a fixed list of 82 schools in which every pair of settings that can occur
together does (3,668 pairs), about 80,000 results on the final code with no difference. Eleven schools as they really run
(CBSE, KVS, ICSE, ISC, West Bengal, small private, grades only, re-exam) are checked against hand-written sums in
`results-real-schools`. It found four more faults, all in rounding or ranking (ADR-118). Not checked: three
or more settings meeting in one exact way, phone screens, iOS, a printer. The checker itself also
read a setup's exams in no fixed order, which could have refused a good publish; fixed. The West Bengal lower classes' exact marks
come from one school's page; confirm with a real school.

### 2026-12-29 — The phone app opens without waiting for the server (ADR-121)

Staff open on their kept account and sessions (`lib/saved-start.ts`, families already did), a signed-out phone goes straight to sign-in, and a wait that is left shows a blinking Bookie with a line of text and Retry (`screens/shell/boot-screen.tsx`). Staff Home no longer says "You are all caught up" when something failed to load. Gates: mobile types, lint, 1,165 unit tests. Walked on the emulator with a release build and a server slowed by 8 to 30 s or switched off: staff, teacher, parent, signed out, sign-out, account switch, a session ended on the server, Retry.

### 2026-12-27 — Attendance on a day off (web)

On a holiday or weekly off, `/attendance` shows the reason, the next school day and the last marked day, with nothing to mark or remind. If some sections were marked that day, only those show. `deskReminders.attendance` refuses on a day off. Gates: types (services, web, api, mobile), web lint for the attendance desk, `desk-reminders`, `home` and `attendance-markers` integration. Walked as admin in English and Bangla. Not walked: a named holiday, a day off with saved marks (the demo has none).

### 2026-12-26 — Web Fees check, one problem at a time

`/fees/check` was a stack of equal boxes. Now the problems are a short list on the left (losing money, then also worth fixing, then ignored) and the chosen one is a table with its own columns. The choice is in the address (`?show=`), so Back from a fix returns to it. "This is intended" reads Ignore on the web. Types and lint pass; walked in English and Bangla, at 1440 and 800 wide, with one ignore and put back. Only five of the twelve kinds had data to look at. The phone screen is unchanged.

### 2026-12-25 — One-day cover, and menus that lead everywhere (ADR-109)

Phone `/timetable-cover`, web `/timetable/cover`: who is away, one tap to fill all their periods, change any, name someone else as away. Covers show on Home, the day view and Whole school, move attendance to whoever covers the first period, and tell the teachers. Migration `0097_timetable_covers` is **not on the shared database yet**. `fix/fees-audit` has its own 0097 and 0098: regenerate those after merging, or drizzle skips them. The phone sidebar gained Timetable (with its screens), Who marks attendance, Fees check, Add many students, Notifications, My attendance and My salary; More gained Timetable and Cover. The period running now is drawn flat. Walked on the Android emulator, a phone-size browser and the web desk on a local database; not on iOS or a real phone, and no push seen arriving.

### 2026-12-25 — Timetable on the phone (ADR-107)

Built to `docs/design/mobile/prototype/timetable-v2.html`: a teacher's day and week, any class or teacher, the whole school at one moment, a card on Home, and for the office changing a teacher (one period or all), subject, swap, free, review and publish on the same draft as the web. Code in `apps/mobile/src/screens/timetable/` and `staff-home/timetable-card.tsx`; the grid's rules, edits and autosave moved to `@repo/contracts/timetable-*`, shared with the web. Walked in a phone-size browser (clash, conflict, offline, small phone, before and after school, Sunday) and on the Android emulator (sheets, swipe, back button, pick, review).

### 2026-12-25 — Web Home (ADR-106)

Home at `/` built from `docs/design/web/prototype/home.html`, with today's timetable: quick actions, four tiles, Needs you, calendar, timetable (now, whole day, my periods), attendance, fees against last month, dues by class, latest, school at a glance, every section. Code in `apps/web/src/features/home/`, server in `home-desk.service.ts` and `feesDashboardService.home`. Tests: `home-desk` (5) and `fees-tab` (12) integration, 12 web unit. Walked in the browser as admin, class teacher and accountant, in English and Bangla, at 1440 and 1280 wide.

### 2026-12-24 — Timetable on the web (ADR-104)

Typed-in timetable at `/timetable`: School timings (morning, day and full-day shifts, half days, a class's own weekday), By class (type, drag, fill by numbers per subject), By teacher, Whole school, sections that sit together, clashes with one-click fixes, draft then publish from a date. Teaching stays in step: publishing assigns teachers and asks about those left with no periods; ending an assignment in Teaching asks who takes the periods. English and Bangla. Rules in `packages/contracts/src/timetable.ts`, server in `packages/services/src/timetable*.ts`, screens in `apps/web/src/features/timetable/`.

Walked in Edge on a local seeded database: first setup, filling ten classes, choosing teachers, publish now and later, cancel, two editors at once, a teacher's login, hand-over in Teaching, a different Wednesday, sitting together, Bangla at 1280, print to PDF. Not walked: a real printer, touch, a real 40-section school (made-up data only), and saving Separate on the real page.

### 2026-12-24 — WhatsApp: own wording, one language per branch, more places (ADR-102)

- Server: migration 0092 (applied to the shared database), `parentMessage` router, `student.parentContacts`,
  `attendanceDays` on the roster, `hasCard` on class results; text in `@repo/contracts/parent-messages`.
- Web: `/whatsapp-messages`; receipts, low attendance, results, admission done; a bell on each Dues row.
- Phone: WhatsApp's own logo; receipt, dues list, saved attendance, student attendance, checked homework,
  results, admission done; language choice in Settings. Plan: `.kilo/plans/2026-12-24-mobile-whatsapp.md`.
- The walk caught: "result is out" to families with no card; low attendance counted on unmarked days;
  families without a number listed above the ones you can message; homework follow-up only right after a save.
- Walked on the web and on an Android emulator (settings, dues, receipt, absent list, results list, homework,
  profile). `student-roster-desk` integration cleanup fails on a `notification_events` key, as before.

### 2026-12-24 — School website rebuilt (ADR-101)

- Server: `site_enquiries` (migration 0091, applied to the shared database), `publicSite.create / facts /
  staffToShow / submitEnquiry / enquiries / enquiryCounts / updateEnquiry`, conflict check on
  `saveDraft`, safe links, hidden parts stripped, notice kind `site.enquiry`. Ujjwal's lost photos repaired.
- Web: `features/site/` (templates, start, editor, fields, design, publish check, enquiries),
  `components/sites/` (three looks), `(public)/sites/[slug]/[[...page]]`, sitemap, robots, `proxy.ts`.
- Gates: web check-types, tests, lint on touched files, production build; services and API types;
  `check:openapi`; `public-site` and `storage` integration tests (18). The full integration suite was not run.
- Walked in the browser: every step from empty to published, sub-page, `ujjwal.localhost` on the dev
  server and on a production build, two tabs clashing, slow saves, phone width, English and Bangla.
- Found by walking: two saves waiting on a slow one went out together and clashed with each other.
- Second pass, same day: Undo after removing a photo lost the photo (files let go now wait a day for the
  sweeper, and a save takes one back); publishing skipped the "someone else changed this" check and the next
  save then wrote over them; publish and unpublish no longer count as edits; a busy API (429) showed "no such
  school"; changing an enquiry's status threw away a note being typed. "Admit student" on an enquiry now fills
  the admission form and marks the enquiry admitted after the save (that last step not walked: it would add a
  real student). The Enquiries button counts new ones.

**PLAY STORE: PRIVACY AND DELETE ACCOUNT LINKS, 2026-12-19.** `components/legal-links.tsx`, under the staff account popup and the family Profile screen; both open mskool.in pages, nothing is deleted in the app (9a37a6f). **Gates:** mobile check-types, lint on the touched files, jest 986; `@repo/site` check-types fails here on a missing `@emnapi/runtime`, and older test files in `@repo/trpc` do not type check. **Seen:** the staff popup in the web preview. **Not seen:** the family Profile screen, a phone build.

### 2026-12-15 — Fees tab on the phone, rebuilt around who owes and who is paying

- Home: this month's due and the total due are the switch. The month shows a ring (received of billed); the total shows
  one bar per month, received in green and due in red, with last session as "Old". Tapping a month changes the list
  below to who hasn't paid for it. "Who is paying?" with Collect stays on screen while scrolling.
- Students not billed, classes without a fee plan, paused dues and unfinished setup share one solid red block under
  Collect. It shows only when something is wrong.
- Highest dues keeps the full year of month boxes (`year-matrix.tsx`). Today shows the cash and UPI split, payments to
  clear and the latest three.
- Collect opens a list of every student: class, section, All / Owes / Paid up / Not billed with counts, four sorts,
  search, list or year view, and it keeps loading as you scroll. `collect-search.tsx` is gone.
- Server: `fees.dashboard.list` gains `month`, `cursor` and the `class` sort; `desk` gains `previous.paid` and the time
  of each recent payment. Independent reads in `overview`, `desk` and `list` now run together.
- Fixed on the way: cancelling, bouncing or reversing a payment left the Fees tab's totals old; Collect named late-made
  dues by the day they were made ("November" eight times instead of April to November), so Pay on one month missed them.

### 2026-12-14 — Students tab on the phone, rebuilt as a class register

- Design `docs/design/mobile/prototype/students-tab-v7.html`, with the owner's two changes: section is a dropdown (names can be long), and the missing-something chips are yellow with "no section" in solid red. Code: `apps/mobile/src/screens/students/index.tsx` and `list/`.
- Class and section pickers on top, search and pickers stay while the chips and tab bar slide away. Class and section names sit in green columns beside their rows and stay in view; a name longer than three letters runs up its column (`sideLabels`), cut short when the block has too few rows for it. No title row or print button (owner, 2026-12-14); Add floats at the bottom right.
- Search covers the whole school, people who left included, name matches first; 1 to 3 digits with a class picked is a roll number; 4 or more digits also finds a parent's phone. A row says which admission number or phone matched.
- Place puts a student in a section from the list. The ⋮ sheet has the parents with call buttons, fees, attendance, results and homework, and the jobs people open a profile for (collect fee, ID card, edit, photo, roll no., class, app sign-in, slip, statement, leaving). Every job was opened on the emulator; nothing was saved from one, and a login with few permissions was not tried.
- The list reopens on the class last used, kept per person, branch and session. A class teacher's first time opens their own section.
- Server: `student.roster` takes `rollNumber` and `sort: "match"`, rows carry `enrollmentId` and `todayStatus`; `student.rosterSummary` gives `sections` and narrows `attention` to a class or section. 12 tests in `student-roster-tab.integration.test.ts`.
- Walked on the emulator as admin and as a class teacher, at 1x and 1.5x text, with long and short class names, and in a browser. Placed one walk-test student (Walk10262) in 6-B on the dev database.
- Found on the way: Android draws an empty row when a clipped view's rounded corners change after it mounts, so `StudentRow` remounts on a shape change.

### 2026-12-10 — Web Add many students desk (ADR-084 on the web)

- Board `/students/add-many` (sidebar Students › Add many), start dialog, draft sheet `/students/add-many/<classId>?section=`, saved-students sheet `…/saved?section=`. Code in apps/web/src/features/students/add-many/. Uses the existing `studentDraft.*` procedures; no server change.
- The sheet is a spreadsheet: one input over the selected cell (IME-safe), Enter/Tab/arrows/F2/Delete, Ctrl C/V/Z/D, F8 next to fix, pick lists that read shorthand, Ctrl V of an Excel block (a header row is matched by name), column menu, row ticks with bulk set/delete, delete with undo. Photos are not in the web sheet: the Done dialog links to Students › Photos.
- Walked in the browser (Class 8, dev DB): typed rows, pasted a 4-row block with headers, fixed in To fix, Save with the "3 ready, 1 to fix" confirm → 3 students saved (A-101..A-103, still in Class 8 A), corrected one in the saved sheet, paper reply with a skipped line and a `?`, a CSV with old-software headers and matching, select all → delete. Gates: web check-types (src only; the other dev server's .next/dev types were mid-write) and lint on the touched files.

### 2026-12-10 — Web Exams & results desk (0d25467 on feat/web-shell, not pushed)

- Exams list, one exam (Papers date sheet, Marks progress, Results, Attendance check, moves), marks entry sheet, Results page and one class's result (publish, hold, release, adjust, correct, remarks, lock), Exam setup (six tabs). Old v1 web exam screens removed. No mockup (owner's call).
- Walked in the browser: new exam → papers added, dates filled, marking changed, saved → Finish papers → Start exam days → Open marks entry → marks, AB, MED, over-max and remarks on the sheet; a class result's remark, hold, release and publish; all six setup tabs load.
- Fixed in the walk: pressing A or M on the sheet lost the save; the parts lock showed the sheet read-only; over-max said "didn't save".
- Open: setup saves, eligibility allow/undo, lock/unlock, re-issue and correct not walked; teacher login not walked. **Server bug found:** the move to Results and `exam.progress` count every student in the class, not only those who take an optional subject, so a class with an optional subject can never move to Results (`findEntryGaps` in exam-config.service.ts).

### 2026-12-10 — Web desks: Staff, School settings, Print & documents (on feat/web-shell, not pushed)

- Staff (aeb6abc): list with tabs and search, a person's page (teaching, details, app sign-in, roles, history), add with live phone check, invite code, leave / suspend / mark as left with handover, move branch, export; Roles & access with a save review.
- School settings (9301356): Sessions (run, edit with calendar preview, close fees, reopen), Branches, Admission numbers (was Soon).
- Print & documents (12d0e70): Admit cards and Admission slips (new on web), ID cards (now the server HTML, one renderer), Report cards from published snapshots, Card designs with pictures. Old /students/id-cards and /exams/report-cards redirect.
- Gates: web check-types and lint on the touched files. Walked in the browser: every page loads; each print page produced its document; staff and settings saves listed in Resume here.

### 2026-12-07 — Add many students (ADR-084)

- Server (97c99a2): `student_draft_rows` (migration 0078), `@repo/contracts/student-draft`
  (cell rules, chatbot question and reply parser), `studentDraft.*` routes (board, sheet, edit,
  save, savedSheet, updateSaved), integration test (5 pass).
- Phone: Students tab "Add many" → board (class chips, saved and draft pills per section, dark +
  for a whole class), start sheet (already here?, section, Paper register / Empty sheet; Excel
  shows "Coming soon"), draft sheet (pinned names, edit bar with pickers, Fill down, Set all,
  Columns, To fix tab, "Same child?", save popup, Done with photo uploads), saved sheet
  (corrections and rows added at the bottom), paper flow (share the question, paste the reply,
  missing lines, ask the chatbot to fix). Unit tests `apps/mobile/src/lib/student-draft.test.ts`.
- Not built: Sort and Hide in the sheet, a Paste button (a paste box instead;
  `expo-clipboard` needs a native rebuild), web.
- Excel (later the same day): `studentDraft.template` / `readFile` (exceljs in
  `packages/services/src/student-draft-excel.ts`), phone route `students/add-many-excel` with
  the template card and the matching step, remembered matches on the phone. Tests:
  `student-draft-excel.test.ts` (services), `add-many-excel.test.ts` (mobile), two more in
  the Add many integration suite.
- Faster Save: four families at once, blank numbers given out up front, 12 rows per request
  with progress on the button; `edit` writes rows in one statement. Emulator: 30 students in
  ~140 s (was ~10 s each). Opening the sheet after an import is ~28 s for 30 rows: the phone
  loads the whole sheet about four times.

### 2026-12-05 — App id renamed to `in.mskool.school`

- `apps/mobile/app.json`: `android.package` is `in.mskool.school` (was `com.mskool.app`),
  version 1.4.0, versionCode 5. iOS `bundleIdentifier` left as `com.mskool.app`.
- `packages/services/src/admission-slip.service.ts`: the slip's `APP_STORE_URL` follows the
  same id, so the QR and the installed app can no longer disagree.
- `apps/mobile/e2e/` (three flows, `run-android.mjs`, README): `appId` updated to match.
- A different applicationId is a **different app** to Android: `com.mskool.app` installs must
  be uninstalled or they sit beside the new one, and this cannot upgrade them in place.

### 2026-12-03 — Admission slips (ADR-083)

- Server: contracts, fee lines and fitting rules, renderer, service, `student.admissionSlip.*`
  routes, unit and integration tests (b45dc1d).
- Phone: print sheet, Done-screen card with collect-first, profile ⋯ entry, Print screen type with
  date range, class and balance chips. Mockup `docs/design/mobile/prototype/admission-slip.html`.
- Walked on the emulator: Print screen list, print sheet, bulk PDF (two copies). **Not walked:**
  Done-screen card and collect-first, profile entry, range sheet, custom dates, full page, Share,
  a real printer, iOS. The app id is `in.mskool.school` and the slip's QR uses the same id
  (renamed 2026-12-05; it was `com.mskool.app` against a QR pointing at `in.mskool.app`).

### 2026-11-26 — Fees: year simulation, parallel tests, review fixes (ADR-082 amended)

`fees-year.integration.test.ts` (a faked clock through a whole session and its close, 13
students, checks every month) and `fees-concurrency.integration.test.ts` (8 races), plus an
outside review. Fixed: a leaver's refund owed the family again (refunds newest first; dues
reopened for time away are cancelled); ten payments at once hung the pool (reads inside a
payment use its transaction; `DB_POOL_MAX`); a write landing during Close (session row
share-locked); a double-tapped Save erroring; next year made current early losing March; last year's dues uncollectable after it ended;
close-reopen-close leaving a row the next reopen missed; owed-again adding to a withdrawn
amount; reversal after money back only; reopen into a closed year; leave/rejoin in a closed
session; reopen open to principals; day book one session only; old sessions left "upcoming"
(0074); start date movable with hand-billed dues; flat concession share lost when a period
is dropped; R1 false alarm on mid-month terms and a non-snapshot check. Built decision 3:
restore a staff-cancelled due with a note (0075, `fees.installment.restore`, phone
"Cancelled" filter and "Owe it again"). Random sequences then found two more, fixed: part
of a month away refunded, and a month ahead part paid before leaving, each left the rest
owed (now written off; `away_written_off`, 0076, put back on rejoin or restore). Details
in `docs/design/fee-rules.md` 11.1.

### 2026-11-26 — Fees hardening (ADR-082)

Rules and owner decisions in `docs/design/fee-rules.md`. Migrations 0072 (cancel reasons, pause spans, new admission, previous dues linked to a receipt, refund "money back only", session close fields; backfills cancelled dues as "staff" and the current session as active) and 0073 (fixed flat concession shares, two session-leading indexes). New `fees-integrity.service.ts` (the rules as checks), `fees-session.service.ts` (close, reopen, owed again after close), `apps/api/src/fees-cron.ts` (`POST /api/cron/fees`). Routes `fees.session.close/reopen`, `fees.assignment.setNewStudent`; `settings.setSession` takes `applyToFees`; refunds take `reopensDues`. Phone: frequency lock, pause wording, refund choice, Close / Reopen on the session screen, new admission on admit and the fee page, "also update fees" in months and due day.

Gates: services, trpc, api, web and mobile type-checks clean (outside the untracked `probe-*` tests); 352 services unit tests and 56 mobile fee tests pass; `fees-rules.integration.test.ts` (9 fix tests and the random-sequence run) and the three existing fee suites pass against the dev database; `check:openapi` lists the new routes. Not walked on a phone.

The full record of each finished chunk. Words about branches, merges and pushes below were
true on the day each entry was written. Check git for the current state.

**ONBOARDING FIXES - THE EIGHT MUST-FIX ITEMS, 2026-11-26.** From a code review of what a first school touches (provisioning, sessions, classes, sections, admission, guardians, staff). Each is its own commit with integration tests against the dev database:
- **Provisioning**: `--admin-phone`, one transaction, a joining code instead of `Password123!`; `--reissue-code`. Walked by script: phone → code → join → sign-in 200.
- **Org admin**: only an org-wide role manager can give it, at any scope (AZ-03).
- **Sign-in limits**: failures only; 10 per login, 40 per IP in 15 minutes; joins count failures only. Checked on a local API.
- **Guardians**: father and mother can share one number (ADR-037); matched by relation, then name.
- **Deactivate class/section**: refused with children in it; Bring back on Classes & sections; names freed (0070).
- **Move**: another section of the same class, or a corrected class while no fees, marks, cards or subject choices exist (`enrollment.move`, profile More list).
- **Admission number**: correctable and audited (0071); a lost reply on Admit no longer admits the child twice.
- **Attendance**: counts from the day the school started marking (ADR-081).
Migrations 0070 and 0071 are applied to the `.env` dev database. Not walked on a phone (see Not checked on a device).

**MOBILE EXAM SCREENS REVAMP - ADR-076, 2026-11-20.** Built from `docs/design/mobile/prototype/exams-revamp-v2.html` with v1's simple list in More › Exams. Server: `exam.exam.progress` (per paper per section, students entered/verified, teacher names behind `teacher_assignment:read`), `exam.list` gains `firstDate`/`lastDate`/`scheduledClassIds`/`paperCount`. Mobile: `screens/more/exams-area.tsx` (list + chips, no separate list screen; `/exams` forwards via `openMoreArea`), `screens/exams/hub.tsx` + `hub-views.tsx` (role views, grid), `exam-setup.tsx` + `paper-sheet.tsx` (Schedule | Marking) + `setup-sheets.tsx` + `fresh-steps.tsx`, pure helpers `lib/exam-view.ts`, `lib/exam-setup.ts` (presets, `shiftDates`, `layDates`), copy `lib/exam-copy.ts`. Fixed: the parts editor printed the pass mark as "Out of" and offered Save during marks entry. **Gates:** check-types (mobile, services, trpc, contracts, web), mobile jest `src/lib` 452, `exam.integration.test.ts` 28/28, `check:openapi`. **Walked (Android emulator, org admin, look only):** More › Exams list and chips, exam screen Overview / To verify / My papers / Whole exam on a marks-entry exam, a draft's date sheet, Papers list, the sheet's both tabs, Fill dates sheet. Nothing was saved.

**EXAM/MARKS/RESULT HARDENING - THE PUBLICATION-AUDIT FIXES, ON LOCAL `main`, 2026-11-19, NOT PUSHED.** The audit found eleven integrity holes in the exam domain; all closed in services (no schema change). **Publication:** `publishClass` refuses a class with an open revision window (the upsert used to reset `revision_open` to `published` and strand the window's ledgered corrections forever), gates entry completeness on CURRENT cohort rows (a departed student's leftover rows no longer mask a current student's missing cells), refuses a paper nobody computed (the freshness join only saw students WITH subject results — an uncomputed class published with zero cards), and re-issues a card only when its frozen data moved (publish-all clicked twice no longer bumps identical "version 2, re-issue" cards); the freshness gates now exclude published/locked rows — the publication flip's own `updatedAt` outran the compute, so a published class read "stale" forever and could never be re-published (gap 30's backend half); `publishExam` returns `failedClasses: [{classId, reason}]` and the web toasts them. **Windows/lock:** `openRevisionWindow` refuses a locked exam; `published → locked` refuses while any window is open (windows drain first); `marks_entry` now sets `exam_subject_schedules.is_locked` (the column was never written) and `saveComponents` refuses past blueprint-freeze even before the first mark. **Blueprint:** a `schedules.save` payload that omits `passMarks` preserves the derived/overridden value (gap 50 — the wipe that passed everyone); `updateExam` re-validates the term's sum-to-100 on post-scheduling weight edits and refuses flipping a mock/test to counting; a supplementary/improvement exam's `linkedExamId` must be same school+term. **Corrections:** `applyRevision` refuses over-max, negatives without the exam's opt-in, and a same-value re-submission (retry-safe ledger). **Access:** `marks.save` and `marks.verify`/`unverify` confine to the caller's scope (a section/class-scoped holder could reach other sections' cells or verify another class's paper); a component's grading-scale override must belong to the school (the FK alone accepted another branch's scale, and the compute graded against foreign bands). **Setup:** `applyCbsePreset` revive no longer overwrites the flags of a used type (the ADR-032 §1 lock holds on revive); the school's default grading scale cannot be retired or replaced by a retired one; `createExam` validates the linked exam's tenancy. **Cards/read:** `cards.versions` takes `kind: term|annual` (version numbers run per kind — the unfiltered read interleaved two histories and the web diff crossed kinds; web passes `term`); the profile tile `studentLatest` now derives best/weakest through `termSubjectScore` (the raw sum disagreed with the stored term result whenever weightages were unequal); the trpc unit mock caught up with the staff-join + current-today assignment fact (3 subjectGate tests had been failing on `main` since Nov 15). Web: readiness invalidation no longer sends the never-matching `classId: ""`, the `under_verification` consequence copy no longer claims entry closes, "Allow all" no longer leaks an unhandled rejection mid-loop. **Gates:** services/contracts/trpc/web check-types green; `check:openapi` generates; trpc unit 47/47; exam integration suites + new guard tests green (results in the run log). **Deferred, needs an owner decision:** ADR-024 year-history containment for exam reads (a closed year's marks/cards are still readable without `academic_year:read_history`); per-row `expectedUpdatedAt` on verify (gap 12); annual-correction windows (gap 49).

**PUBLIC LANDING PAGE (mskool.in) - BUILT ON `feat/landing-site`, 2026-11-16, NOT PUSHED OR MERGED.** ADR-075. `apps/site` is an Astro 6 static site moved from the approved mockup `docs/design/landing/landing-v5.html`: English at `/`, Hindi at `/hi/`, Bengali at `/bn/`, copy in `apps/site/src/i18n`, behaviour in `apps/site/src/scripts/landing.js`. `pnpm --filter @repo/site dev` (port 4321). **Gates:** repo check-types green (10/10), site build green; en and bn pages checked in the browser at phone size. **Open:** WhatsApp number (`apps/site/src/config.ts`), where the demo form sends (it sends nothing yet), Privacy and Terms pages, a native read of the Hindi and Bengali, self-hosted fonts, a share image, hosting, a real phone check. Astro 7 needs Node 22.23.4+; this machine runs 22.14, so the site is on Astro 6.

**MORE V3, AREA SCREENS BEHIND A TOP BAR - BUILT ON `feat/more-v3` (cut from `feat/staff-home`), MERGED TO LOCAL `main` 2026-11-16, NOT PUSHED; EMULATOR-WALKED AS THE DEMO ORG ADMIN.** Walk fixes: tabs size to their names, current branch first, matching staff counts, plain avatars, next term = next to start. ADR-073; mockup `docs/design/mobile/prototype/more-v3.html`. `screens/more/`: `area-bar.tsx` (pinned bar, chosen tab cut into the page, slims on scroll), `overview.tsx`, `exams-area.tsx`, `academics-area.tsx`, `staff-area.tsx`, `school-area.tsx`, `teaching-area.tsx`, shared `parts.tsx`, rules in `areas.ts` and `time.ts` (tested in `more-logic.test.ts`). Uses Home's reads, so it needs `feat/staff-home` merged first. Gates: mobile check-types, lint on `screens/more`, jest 60 suites green. **Open:** walked on Android as the org admin only (all five areas, slim bar, switching from the slim bar); teacher view, iOS and TalkBack not checked; `showcase-card.tsx` is no longer used (it carries an uncommitted owner edit, so it was left in place).

**STAFF HOME REBUILD - BUILT ON `feat/staff-home`, MERGED TO LOCAL `main` WITH `feat/more-v3` 2026-11-16, NOT PUSHED.** ADR-072; design `docs/design/mobile/prototype/staff-home-v5.html` (v1-v4 kept); plan `.kilo/plans/2026-11-16-staff-home.md`. Home is one long page assembled from assignments, permissions and scope, never a role's name: day card, your attendance (big card / list with who marked / folded from six / green line), waiting on you (Teaching or Admin tags when both), school today, you teach (by subject or a class grid, with marks state per pair), staff, fees, exams, students, coming up; teaching moves below the school once your own sections are marked. Org admins with 2+ branches get a Home-only All branches switch (dashboard figures only; the active branch never changes). New reads `home.attendanceToday`, `home.myPapers`, `home.org` (`packages/services/src/home.service.ts`); everything else reuses existing reads. **Gates:** check-types 9/9, mobile jest 59 suites / 840, lint 0 errors, `check:openapi`, `home.integration.test.ts` 6/6. **Seen** on the Android emulator as the demo org admin (branch view and All branches). **Not walked:** any teacher login on a device (render tests only), a holiday day, the marks card with an open exam, iOS, TalkBack, 1.3x text. **Left out (not in the data):** concession approval queue, marks deadlines, payment-mode split, week trends, absent streaks, birthdays, family sign-ins, past-session summary.

**MORE TAB, SIDEBAR AND ACCOUNT POPUP - FAST-FORWARDED INTO LOCAL `main`, 2026-11-16, NOT PUSHED; ONLY MORE AND HOME SEEN ON THE EMULATOR.** ADR-071; mockup `docs/design/mobile/prototype/more-and-sidebar-v2.html` (v1 kept beside it). Mobile only, no API change. Three surfaces, one job each. **More** (`screens/more/`) is now showcase cards for the areas with no tab: Exams, Academics, Staff (a teacher gets Teaching), School, and an inert Timetable "Soon" row; branch, session, profile and sign out left it. **Sidebar** (`screens/shell/sidebar.tsx`, list in `nav.ts`) is the web sidebar on a phone: web's Daily / Academics / Administration groups with fold-open items, a screen search, opened by the menu button only (no edge swipe). It lists only screens that open without a record, filtered line by line on permission hints. **Account popup** (`account-sheet.tsx`) opens from the avatar: name, roles, branch list or fact, session (amber block and one tap back while a past one is chosen), Profile and access, Change password, Sign out. `ShellProvider` mounts both once in `(staff)/_layout.tsx`; `ShellBar` (menu left, avatar right) is on **Home and More only**. Gates: mobile check-types, lint on the touched files, jest 58 suites green (17 new in `nav.test.ts`). Owner feedback the same day: the sidebar is pinned to the window (it stopped short above the tab bar), it gained create lines (class, term, subject, fee head, fee structure, grading scale; `?create=1` opens the add sheet on those four list screens) and then a wider set of action lines (Enter marks, Mark a holiday, Assign a teacher, Give a role and others), where an action that needs a choice first opens the screen for that choice, More's heading moved into the top row with the session first, the card rules are a darker full pixel, and School is blue. **Open:** the sidebar and account popup were not opened on a device (the emulator was in use); `ShellBar` on Attendance, Students, Homework and Fees waits on the owner (each has its own header, Attendance hides on scroll); screens web has and the phone lacks are left out of the sidebar, not tagged "On web"; the second fix for the sidebar stopping short of the bottom (transform-only slide, screen-height floor) is unconfirmed on a device; Exams and Fees fold open to 12-13 lines for a principal; iOS and TalkBack not checked; the More cards' reads fall back to plain text on failure and were not walked failing.

**ATTENDANCE MARKING REVAMP AND CALENDAR REVAMP - FAST-FORWARDED INTO LOCAL `main`, 2026-11-15, NOT PUSHED; EMULATOR-WALKED.** ADR-069, migrations 0057-0058 (applied to the `.env` dev database). Mobile only. **Marking (v2 mockup):** grid or list with a pill switch, a calmer day picker, a section picker grouped by class with search past 12 sections, the save button reading "7/10 – 3 more to save", and a MARKED stamp on a fully saved day. **Calendar (mockup `docs/design/mobile/prototype/attendance-calendar.html`):** guided set-up (normal week, holiday list from last session, a national list, pasted import or empty); Month | Year | Holidays tabs; a 3×4 Year grid, a session bar summary on Month and Year and a month-by-month breakdown; multi-day select and set; exam days indigo, working days green. "Academic week structure" sits behind the ⋮ menu: a week from a date with an optional Until, stored as date ranges (not a row per weekday per date), with Remove. Session date changes add or drop calendar days through a sheet, and dropping days with marks is refused. A marked day turned into a holiday keeps its marks but stops counting, after one confirm. Marking outside the session is a BAD_REQUEST with a plain message. **Gates:** check-types 9/9, lint 0 errors, calendar-tools and calendar-lib unit tests, integration attendance-counting, portal-family and authz 117/117. A 15-student save takes about 3 s on the remote database (150 students not measured, estimated 4-6 s). **Walked (emulator-5554):** month view, multi-select set, holiday list, Year view, week structure apply and remove. **Not walked:** the session date sheets and the marked-day holiday confirm on a phone; iOS; 1.3x text. **Not run:** `smoke:authz` (needs an empty database). **Open owner decisions:** Holidays tab filter chips or holidays only; sharing the absentee list after a save; import from a CSV/.ics file instead of paste. **Known issue:** the MARKED stamp's position.

**STAFF ROLES, STATUS AND PERMISSION EDITOR - BUILT ON `feat/staff-roles`, 2026-11-16, NOT PUSHED OR MERGED; PARTLY EMULATOR-WALKED.** ADR-070; mockup `docs/design/mobile/prototype/staff-roles.html` (R1-R24). Server: waiting roles (`staff_pending_roles`, migration 0059, applied to the dev database), real suspension, on leave, phone change moves the sign-in, branch move, role history, ending soon with extend, CSV export, sensitive list in the permission catalog. Mobile: role picks on Add staff, Roles card with give and take-away sheets, status sheet, leave and suspension banners, bring back, history, move, remove photo, More -> Roles with the permission editor, export from the staff list, paused sign-in message. **Gates:** check-types 9/9; integration staff-roles 8/8 and staff-login 9/9; mobile jest staff/teaching/auth 137/137 (7 new); lint clean on touched files. **Walked (emulator-5554, demo org admin):** add with Teacher + Principal (job title fill, waiting role, Added screen), give Accountant on the profile, status to On leave, Roles list, Accountant editor (toggle, review, save, reset). **Not walked:** suspend and lift on the phone, paused sign-in, phone change warning, branch move, remove photo, history with entries, ending soon, export share sheet, a caller without assign, iOS. Test data left in the dev DB: staff "Walk Roles" (8123450011), on leave, with two waiting roles.

**FAMILY HOME, THE EVENING LOOP - BUILT ON `feat/student-home-loop`, 2026-11-15, NOT PUSHED OR MERGED; EMULATOR-WALKED ON SAMPLE DATA.** The owner called the student side "very basic" and chose a Home built around a daily loop, for a student or a parent on the same phone (mockup `docs/design/mobile/prototype/student-home-v2.html`, shots in `prototype/shots/student-home/`). Mobile only; no API, contract or schema change. Home is now, top to bottom: Bookie's one line with six moods (`components/bookie.tsx`: calm, happy, cheer, worried, focus, sleepy); **Tonight**, everything due by the end of the next school day, where tick homework is ticked on Home (shown at once, put back if the server refuses) and photo or quiz work opens its page; **Pack the bag**, bring-to-class homework with ticks kept on the phone only (`lib/use-local-ticks.ts`, also used for homework that sends nothing back); **Tomorrow**, a day off with the reopening date, the exam paper with time and room, or a school day with the subjects that have something due; **Today at school**, a timeline of attendance, homework given today, work back from a teacher and unread teacher messages; then the three tiles. The rules are pure and tested in `family/lib/home.ts` (22 tests). Sign out moved to a new Profile page (`/family/profile`) behind the child's initial. Dev-only `mskool://family-home-preview` shows Home on sample data for five kinds of evening. **Gates:** mobile tsc clean, lint 0 errors, family and Bookie jest 67/67. **Walked (emulator-5554):** all five sample evenings, phone ticks, the real Home and Profile as the seed parent, sign out from Profile. **Not walked:** a server tick from Home (the seed child has no open tick homework), a second child, a holiday from the real calendar, a real exam paper on the Tomorrow card, iOS, TalkBack, 1.3x text. **Not built, needs backend first:** tomorrow's periods (timetable), what the class did (a class diary), exam marks on Home (results are still out of scope for families) and notices. The other four tabs are unchanged.

**STAFF, PHONE SIGN-IN AND TEACHER ASSIGNMENT - BUILT ON `feat/staff-teaching`, 2026-11-14, NOT PUSHED OR MERGED; NOT WALKED ON A DEVICE.** ADR-068; design `docs/design/mobile/06-staff-and-teaching.md` + `prototype/staff-teaching.html`. Backend: staff photos (0054), phone sign-in with office-issued joining codes (0055), assignments keyed on the staff record with two kinds, and assigning writes the section-level grant (0056, migrated on the `.env` dev database). Mobile: phone-first staff sign-in, join and welcome; More → Staff (list with join status, add with photo and live phone check, Added next steps, invite sheet with WhatsApp, profile, Mark as left with handover); More → Teaching (overview ring and gaps, section with assign / replace / cover until / remove, by teacher, settings with the class teacher switch); Home gaps card and "You teach" line; Academic setup's last row opens Teaching. Web: phone sign-in, invite dialog, no teacher roles in Roles. **Gates:** check-types 9/9; mobile jest 763/763 and lint clean on the new files; integration staff-login 9/9, teaching-access 6/6, staff 27/27, authz 100/100, exam-conformance green; homework 16/18 (the two failures are about which weekday homework falls due, seen on a Saturday, and not yet confirmed to predate this branch); `check:builders` only the known `public_site` failures. **Not done:** device walk of every new screen (Android and iOS); `smoke:authz` and Playwright/Maestro (they still sign in by email, which keeps working for seeded users); `pnpm db:seed` + auth cache flush on other environments for the new default permissions; fill from contacts (needs `expo-contacts` and a new build); copy assignments to the next session; "No teacher assigned" links from Exams and Homework; the old mobile `teacher-assignments` screens are now unlinked and can be deleted; the server still has the email `staff.createLogin/resetLogin` endpoints, used by the seed and smoke only.

**EVERY STAFF LIST NAMES ITS BRANCH - BUILT ON `fix/branch-scoped-lists`, 2026-11-13, NOT PUSHED OR MERGED; WEB WALKED, MOBILE CHECKED BY THE OWNER ON A PHONE.** ADR-067 (supersedes ADR-017's "lists send the org only"). Bug: an org admin saw every branch's fee heads (and on web subjects, students, staff and more). `staffListProcedure` now requires `schoolId` and refuses a class or section from another branch; `orgListProcedure` serves the branch list, role lists and the ID card gallery. Homework teaching pairs filter by branch. `me` returns `homeSchoolId` (the user's staff record). Web and mobile pick the last branch chosen, then the home branch, then the first, and show a "no branch" state except on Branches, Roles and Profile. Web role and permission calls send the org only, so a branch grant can't pass an org check. **Gates:** check-types 9/9; trpc unit 47; mobile jest 748; lint 0 errors; integration 386/387 (authz 100/100 with new ADR-067 tests); the one failure, a fees concession test, timed out on the cloud database and its re-run was cut off, so it's unconfirmed. **Walked (web, demo org admin):** fee heads per branch (Main 6, North 1), branch switch, Subjects, Branches, Roles. **Not done:** `smoke:authz` (updated, needs a throwaway database); deep links carrying `schoolId` when notifications land.

**MOBILE SESSION PICKER - MERGED TO LOCAL `main` (fast-forward), 2026-11-09, NOT PUSHED; WALKED ON A PHONE AS ORG ADMIN.** ADR-066 (supersedes ADR-047 points 2 and 5). More's Session row opens a picker sheet for `academic_year:read_history` holders whose branch has more than one session, same as web; every screen then works in that session. The choice is in memory only, so every launch opens on the running session. A past session shows: the session first in each heading line, "⚠️ non running" in More, an amber banner above the tab bar (× hides it per tab; "Tap to switch back"), Home and Homework Home with today's cards replaced by a "Viewing" note, Attendance opening on the session's last day. Writes stay open in a past session (owner chose web's behaviour). **Gates:** mobile `check-types`, lint (0 errors), jest 734/734. **Walked (Android phone, org admin):** picker, Fees, Attendance, Exams, Homework, Home, banner (×, reappears on the next tab, switch back), sheet, restart, branch switch. **Not done:** a class teacher login (should see no picker); iOS; the open decision on refusing writes into a non-running session on the server (one guard like fees' `assertSessionOpen`, for web too).

**ID CARD PRINTING FROM THE PHONE - BUILT ON `feat/id-card-print`, 2026-11-09, NOT PUSHED; NOT WALKED ON A PHONE.** ADR-065; plan `.kilo/plans/2026-11-09-id-card-print.md` (section 0 has the owner's decisions, section 8 the build record). A print icon beside Admit on Students (`id_card:print`) opens a sheet that prints the students the list shows: the API reads every match through the roster's own conditions (`rosterQueryParts`, now shared with `student.roster`), keeps those with a class this session, and returns exact HTML (`idCard.print.summary / document`, `packages/services/src/id-card-documents/`) that the phone turns into a PDF. A4 with column and row gaps and left-right and top-bottom margins (default 8mm, the user's call; remembered per phone, and the web print page has the same margin inputs) and a centred grid so backs line up, or card-size pages (share only). Photos and design images are embedded, Space Grotesk is embedded, a 50mm check line sits on each sheet. The web print page now centres its grid too (its backs were 14mm off). New optional env `WEB_APP_URL` for the QR. **Gates:** check-types 9/9, lint 0 errors, services unit 262 (16 new), mobile jest 720 (3 new), integration idcard + student-status 28/28 (3 new); HTML geometry checked in a browser (fronts at 17mm, backs at 107mm, ruler 50.00mm, font loaded); real dev data renders in about 2 s per document. **Not done:** a walk on a phone (only the owner's own phone was attached), a real printer and duplex check, iOS, a 200-card speed check on a cheap phone. **Next:** web print page reads the server HTML (one renderer).

**HOMEWORK HOME V3 - BUILT ON `feat/homework-rebuild`, 2026-11-09, NOT WALKED.** The owner found Home a dump yard of cards; v3 (mockup group 0 in `homework-v2.html`, approved) replaces it: a dark Needs you now card (check, review, mark; at most three) or a calm All checked line, a Monday to Saturday strip with dots and that day's homework one line each, and a card per class and subject. A class card opens the class page (on time, to check, owe work, out now, earlier; Give to 6A prefills the class). Backend: `homework.home` returns `weekStart` and `week`; new `homework.classView`. Gates: check-types 9/9, mobile jest 701/701, lint 0 errors, integration test for the week and class view.

**HOMEWORK TEACHER SIDE, MORE SCREENS - BUILT ON `feat/homework-rebuild`, 2026-11-09, NOT WALKED ON A PHONE.** After the H2 walk (Give 17 s, check 8 s, fixes for button widths, the Give toast and Undo, a jumping list, a one-UPDATE save and parallel reads): the homework detail (hero card, photos full screen, per-class progress with Check / Review / Ticks / Results, questions from students, edit, move due date, give to another class, stop taking work, cancel, give or delete a draft); review of work sent in the app (grouped list, one child at a time with photos, result, note, Save · next, Redo); reading ticks with Mark done; All homework (search, type filter, by month, older pages); quizzes in Give (questions with the first build's restored editor, add from the bank, close time and reveal rules) and quiz results with marking of written answers. **Gates:** check-types 9/9, mobile jest 701/701, lint 0 errors. **Not done:** a phone walk of all of these; the class diary, a child's homework record and the principal's week (need backend reads); a question-bank management screen; the student side; notifications.

**HOMEWORK H2 (TEACHER SCREENS) - BUILT ON `feat/homework-rebuild`, 2026-11-08, NOT PUSHED OR MERGED; NOT WALKED ON A PHONE.** Plan: the H2 slice plan in `docs/design/mobile/05-teacher-homework.md`. The Homework tab is back (for `homework:read`): Home (to check per section with Check now, out now with progress, drafts, a Give button, the toast with Undo); Give in four steps (type tiles with Same as last time, classes as subject cards with tick chips and the due-tomorrow dot, the work with photos uploaded as picked, when and how with every choice on screen starting from the teacher's last choices, Draft or Give); the checking list (All done, tap to cycle Done / Incomplete / Not done / Absent, absent-today children start Absent, marks / grade / remark pads moving down the roll, hold sheet with status and a note, Save sends only changes, then follow-ups and Next for another section). Helpers in `lib/homework.ts` with 10 unit tests. **Gates:** mobile typecheck and lint clean for these files; homework unit tests 10/10. **Not done:** the device walk against the 20 s Give and 60 s Check targets (the phone was locked); 1.3x text; Quiz in Give (H4); online review, reading ticks (H3); detail, all homework, move due, give again screens (H5); student screens.

**HOMEWORK H1 (BACKEND) - BUILT ON `feat/homework-rebuild`, 2026-11-08, NOT PUSHED OR MERGED; MIGRATED ON THE DEV DATABASE (0051-0052).** ADR-064 rebuilds the homework domain from the owner-reviewed design (`docs/design/mobile/05-teacher-homework.md`, mockups `prototype/homework-v2.html`). Five types with allowed ways back (brought, sent, tick, none, questions) and grading (none, marks, grade, remark); one homework for several sections; the check result (done, incomplete, not done, absent, plus marks, grade, remark and a note) on the child's row, overwritten, never versioned; one submission per child, replaced until checked, with Redo; one quiz attempt; photos only, with upload links for teacher and student under ADR-063; Give with Undo; scheduled giving, quiz hand-in at close and missing work in the worker. Dropped tables: settings, rubrics, series, revisions, extensions, evaluations, evaluation files, acknowledgements, summary. Fixes folded in: private threads no longer leak into the staff list, staff can remove comments, private bank questions stay with their author (who can retire them), giving to an empty class is refused. New procedures: `homework.home/pairs/defaults/register.get/register.save/students.get/sendBack/markTick/undoGive/deleteDraft/moveDue/giveAgain/fileUpload/comments.delete` and `portalHomework.list/get/tick/fileUpload/send/comments`. **Mobile:** the old homework screens and `lib/homework*` are deleted and the Homework tab hidden until H2; `ConfirmSheet` moved to `components/confirm-sheet.tsx`, `formatClock` to `lib/format.ts`. **Gates:** check-types 9/9; lint 0 errors; unit tests all green (services 245 with the new `homework-rules.test.ts`); integration homework 16/16 and homework-questions 7/7 against the dev database, plus attendance-counting, portal-family, student-status, storage and authz 135/135; `check:builders` only the known `public_site` failures. **Not done:** no screen uses the new API yet (H2 next: Home, Give, Check, device walk against the 20 s / 60 s targets); student screens not designed; read models for the review queue, quiz results, reading ticks, class diary, child record and principal; bank images are still shared between a bank question and a quiz copy (H4 copies them); `seed` has no homework demo data.

**OBJECT STORAGE - BUILT ON `feat/object-storage`, 2026-11-08, NOT PUSHED; MIGRATED ON THE DEV DATABASE (0048-0050).** **Every screen now uploads straight to the bucket** (student photos on mobile and web, the admit flow, bulk photos, fee printing images, the ID-card designer, the site editor) and reads ready-made image links; the base64 endpoints and `/api/storage` routes are gone. ID-card assets and site media have link tables (`id_card_template_assets`, `public_site_media`); site content stores `storage:{id}` tokens. Bucket CORS for web uploads: `pnpm storage:cors` (done on the dev buckets). **Gates for this part:** check-types 9/9, lint 0 errors, services unit 240, mobile photo-matching 8, integration storage + idcard + fees-documents 30/30. **Not walked:** any upload on a phone or in a browser (no device was connected); in particular, confirm `expo/fetch` sends Content-Length for a `File` body, which the signed upload link requires. **Earlier, the foundation:** ADR-063 (replaces ADR-038 and ADR-042). Bytes move to S3-compatible buckets (R2 first); Postgres keeps metadata only. Built: `ObjectStore` (S3 + in-memory), the purpose registry, `sharp` processing (re-encode, rotate, metadata dropped, per-purpose versions), `storageService.createUploads / complete / attach / markDeleted / ingest / copyToOrg / imageRefs`, `storage.complete`, signed read links in six-hour windows, the storage sweeper (third in-process worker, `/health` reports it), and `pnpm check:storage`. Migrations 0048 (clears every stored file and its references, then drops the byte columns) and 0049 (new columns, enums, foreign-key indexes). Current screens still upload base64 and read `/api/storage/:id`; both now go through the bucket until each moves to direct uploads. **Provider:** Neon Object Storage for now (R2 signup failed), S3-compatible, path-style only (`STORAGE_FORCE_PATH_STYLE=true`); one endpoint and key per Neon branch, so prod buckets must live on another branch. **Gates:** check-types 9/9, services unit 240, API bundle builds with `sharp` external; migrations 0048 and 0049 applied to the `.env` dev database (stored files cleared, as agreed); `pnpm check:storage` 20/20 against the Neon dev buckets (Neon refuses an upload larger than signed, HTTP 403); integration: storage, idcard and fees-documents 29/29, homework 24/24. The integration run caught two bugs, fixed in 1bf33ff: cached bytes were keyed by object id alone (a cross-organisation leak through the cache) and a `restrict` refusal is code 23001, not 23503. **Not run:** the other integration suites (none touch storage). `check:builders` fails on `public_site.router.ts`'s `publicProcedure`, as it already did on `main`. **Next:** owner sets the dev bucket env and approves the migration; then student photos move to direct uploads with image references, then fee images, ID-card assets, site media, and homework with its revamp.

**API DEPLOY PATH - BUILT AND VERIFIED LOCALLY, NOT DEPLOYED, 2026-11-04.** Record:
`docs/DEPLOYMENT.md`, ADR-060. `apps/api` now builds one self-contained `dist/index.mjs` (workspace
and npm dependencies bundled; a `createRequire` banner keeps Express's CJS requires working),
`main`/`start` point at it, and declaration emit is off (nothing consumes `@repo/api` types, and the
dts worker fails on TypeScript 6's `baseUrl` deprecation). Better-auth's limiter now reads
`x-client-ip`, which the `/api/auth` mount fills from Express's trusted `req.ip`; the hosting
proxy's multi-hop `X-Forwarded-For` otherwise put every user in one rate-limit bucket. Verified
against the real Neon/Upstash endpoints: production-mode boot, `/health`, `/docs`, `/openapi.json`,
CORS, sign-in → `me.get` → sign-out, a DB-backed public read, Redis ping, and the forwarded IP
recorded on the session. **Gates:** `pnpm check-types` 9/9, `pnpm build:api` green
(the generated `dist/` is gitignored); CI now builds that exact deploy artifact. **Not done:**
the Hostinger deploy itself (needs a pushed
`main`), a production Neon branch and migration run, a mobile build against
`https://api.mskool.in`, and a finishing cron entry point. Review 2026-11-05 corrected the
Hostinger settings: application type `Other` exposes the API-only `build:hostinger` selector (the
Express preset would auto-run the root all-workspace `build`); output stays empty and entry is
root-relative `apps/api/dist/index.mjs`. Hostinger stops idle processes, so both in-process workers must stay
disabled there until cron exists (or the API moves to an always-on host). First smoke test uses
the temporary URL and existing fake-data services; connect `api.mskool.in` after it passes.
The env review added every worker knob to `.env.example` and Turbo's pass-through, and hosted
OpenAPI now derives its server URL from `BETTER_AUTH_URL` instead of advertising localhost.
Hostinger's install honors `NODE_ENV=production` and skips devDependencies; its env-level pnpm
override was ineffective and its UI does not accept free-text commands, so the selectable root
script `build:hostinger` explicitly runs `pnpm install --prod=false --frozen-lockfile` before
delegating to `build:api`; `CI=true` and `confirmModulesPurge=false` make the replacement of
Hostinger's production-only module tree non-interactive. The running app remains in production
mode. The first hosted boot then failed on `HOMEWORK_WORKER_DISABLED`; the value in the hosting
dashboard was misspelled, not the application. Correcting it to `true` and redeploying brought
the API up (`/health` reports `ok: true` and both sweepers `enabled: false`).

**FAMILY READS BACKEND - ON `main`, 2026-11-07, NOT PUSHED.** ADR-062, migration 0047; plan `.kilo/plans/2026-11-07-family-reads.md`. New routes, ownership only: `portalAttendance.month / overview / ranking` (so-far counts, section ranking with ties, top 10 with full names, 15-day minimum for term and year, half the month's days so far for a month), `portalFees.summary / payment / receipt / statement` (the admin student fee page's figures, no concession reasons or staff fields), `portalExam.schedule.list / detail` (the child's date sheet, never drafts or marks). A child outside the login is NOT_FOUND; the school comes from the child. `attendance_policies.family_ranking_visible` (default on) hides the top 10, with a switch on the mobile marking policy. **Each environment:** `pnpm db:migrate` (done on the `.env` dev database). **Gates:** check-types 9/9, lint 0 errors, services 227, trpc 42, mobile attendance 102, `check:openapi`, `portal-family.integration.test.ts` 11/11, attendance counting integration 5/5. **Not run:** `smoke:authz` (new portal checks added; needs an empty database and a running API). **Not walked:** the ranking switch on a device. **Next:** the owner finalises the family design, then screens: login and shell first.

**ATTENDANCE COUNTING FIX (FAMILY STEP 0) - ON `main`, 2026-11-07, NOT PUSHED.** ADR-061, migration 0046; plan `.kilo/plans/2026-11-07-family-reads.md` section 0. Working days count from the day a student joined (minus left-and-rejoined gaps), late counts as present by a per-school switch (`attendance_policies.late_counts_as_present`, default on; flipping it re-counts the current session only), and term results, report cards, annual results and exam eligibility read the new "so far" figure (`attendanceToDate`) instead of the whole-period row. Saves write in batches: a 15-student save went from about 24 s to about 2.4 s on the remote database. Mobile marking policy gains the switch with a confirm sheet; web shows no switch. **Each environment:** `pnpm db:migrate`, then `pnpm attendance:recompute` once (done on the `.env` dev database). **Not walked:** the mobile switch on a device. **Next:** the family reads (fees, attendance with the section ranking, exams), per the same plan.

**FEES YEAR VIEW - BUILT ON `feat/fees-pdf`, 2026-11-04, NOT PUSHED.** The Fees tab gains a list/year toggle. The year view is one row per student and one box per month (paid, part paid, owed, not yet owed, no dues) from the same list read and filters; colour is never the only signal (ticks, crosses, split boxes, the row reads its months aloud). `feeDashboardListInputSchema` gains `view` (default `list`) and the output gains optional `months`, `monthStates` and `monthPaid`, so `FeesDashboardService.list` reads months only when asked and the list pays nothing extra. Boxes are too small to tap, so a row opens the student's page. **Gates:** `pnpm check-types` 9/9, mobile jest `fees` 40/40. **Not done:** the new year-view case in `fees-overhaul.integration.test.ts` has never run against a database; no device walk yet; no ADR for the `view` field.

**FEE PDFS - BUILT ON `feat/fees-pdf`, 2026-11-02, NOT PUSHED.** ADR-059; design and record in `.kilo/plans/2026-11-02-fees-pdf.md`. The API returns finished HTML for eight documents (receipt in six paper layouts, statement, due notices with optional UPI QR, who owes, day book, cheque list, no-dues certificate, structure sheet); the phone makes a named PDF and opens Android's print screen or the share sheet. Fee setup gains a Printing row (`fee_print_settings`, 0045, applied to the `.env` database). Needs a new app build (expo-print, expo-sharing, expo-file-system). **Gates:** check-types (only the owner's `tmp-seed-fees-demo.ts` fails), mobile lint, services 211, mobile 735, fee documents integration 9/9. **Walked on the emulator:** receipt share and print (A4 half, 58mm), 18 due notices with QR, logo and Bengali/Hindi heading in about 5 s, Printing sheet, structure print button; other documents rendered through the API in Chromium. **Not checked:** a real printer of any kind, a cheap phone, iOS, statement and no-dues from the student page on a device, the dashboard Print sheet's other choices on a device. The demo school now carries Bengali and Hindi heading lines, a footer, a test logo and a UPI ID set during the walk.

**FEES OVERHAUL - MERGED TO LOCAL `main`, 2026-11-02, NOT PUSHED.** ADR-058; full record, deferred list and commit hand-off in `.kilo/plans/2026-11-01-fees-overhaul.md` section 10. Fee lines bill from a schedule of periods instead of a divided yearly amount, and dues are identified by period. Start billing, several structures per class, new-students-only lines, rules-based concessions, a late fee charged once, discount at collect, one-off charges, previous dues without a session, leaving and rejoining, IST dates, and server refusal in closed sessions are all in. Mobile has the new dashboard from the owner's sketch, guided setup, and reworked student page, collect and receipt. Web only keeps working on the new model. The attendance calendar generator gains "start from". A second round replaced "when dues are created" with automatic dues, a Pause automatic switch and a Create remaining months button, rebuilt Fee setup, and lined web's totals up with the app. Migrations 0039 to 0044 are applied to the `.env` Neon database; run them on each environment with the new API. **Gates:** `check-types` 8/9 (the ninth fails only on the owner's untracked `tmp-seed-fees-demo.ts`), lint 0 errors, unit tests green, `db:verify` passes, full integration passes (356/357, the failure a test's reused class name, `fees-overhaul` then 28/28). On an empty database, migrations and `db:seed` pass and `smoke-authz` is 234/241 with every fee check passing; 3 `school.list` cells are stale and 4 family-link revoke checks are untraced. **Not run:** web Playwright. **Not walked:** Start billing and saving a line on a device, held cheques, bounce and refund on a phone, most desk sheets, web in a browser, iOS, TalkBack (full list in the record). **Before launch:** section 8 of the plan and a pilot. **Deferred:** promotion and carry-forward, so staff must not collect previous dues as well as the earlier session's dues.

**STUDENT STATUSES AND STUDENTS TAB - MERGED TO `main` LOCALLY, NOT PUSHED, 2026-11-01.** ADR-057, migration 0038. `students.status` is `active` or `inactive`; `enrollmentStatus` is `admitted`, `studying`, `completed`, `graduated`, `transferred_out`, `withdrawn`, `expelled`, with `leftOn`, `leavingReason`, `leftBy` and `leavingHistory`. Database triggers keep the two in step and `db:verify` checks it. Working lists read `ENROLLED_STATUSES`; `enrollment.list` leaves out students who left unless asked (`includeLeft`). Attendance follows the date, so a student stays on days before they left. `enrollment.leave` and `student.rejoin` replace `enrollment.transition`. Mobile: the Students tab is rebuilt on `student.roster` and `student.rosterSummary` (views with counts, needs-attention chips, filters, paging, photos in rows for this tab only), and the profile has the leaving and rejoin flows. Web only got its types and labels fixed, so it has no leaving flow and its student list is unchanged. **The promotion system is deferred** (see Later), so until it ships nothing sets `completed` or `graduated`, final-class students stay `studying`, and a school must not switch to a new session, because class lists would come up empty.

**STUDENT PROFILE AND FULL ADMISSION FORM - MOBILE ONLY, MERGED TO `main` LOCALLY, NOT PUSHED, 2026-11-01.** Record in `.kilo/plans/2026-11-01-admit-flow.md` (round two). Admit gains a Full form view and an optional photo on step 1. The profile is rebuilt: class, section and roll in the hero, one-tap calls, "Student is leaving" replacing Move along. Set photo is fixed. Web is untouched and has none of this. Not walked: iOS, TalkBack, a saved camera photo, restricted accounts.

**ADMIT FLOW REDESIGN - MERGED TO `main` LOCALLY, NOT PUSHED, 2026-11-01.** Design and build record: `.kilo/plans/2026-11-01-admit-flow.md`. Web and mobile replace the long form with Student, Class, Family, Check, Done. No API, contract or schema change. Admit no longer asks for address, background or health on mobile, or for student phone and email on web; they stay on the edit form. A parent now needs a name and a phone, or neither. Mobile `/student-form` is edit-only; admitting is `/admit-student`. **Walked:** Android emulator (1.0x full journey, 1.3x layout, back from every control, server refusal of a used number, forced save failure and Retry, Postgres rows) and web in Playwright (desktop light and dark, phone width, same failure cases). **Not walked:** iOS, TalkBack, a caller missing `enrollment:create` or `student:update` (their steps are hidden, unit-tested only), a multi-branch admin. **Gates:** `check-types` 8/9 (the ninth fails only on the owner's untracked `apps/api/scripts/tmp-seed-fees-demo.ts`), mobile jest 41 suites / 708, web vitest 115, `flows.spec.ts` admission test passes. **Found, not fixed:** `e2e/session-boundary.spec.ts` fails because a class teacher still sees Branches links in the sidebar; this branch doesn't touch that code. **Dev DB residue:** deactivated walk students `ADM12346`, `ADM12347`, `WEB-071301`, whose guardians (phones starting 91) remain.

**ACADEMIC SETUP REVAMP + SETUP CARD - MERGED TO `main` LOCALLY (not pushed), 2026-11-01.** Design: `.kilo/plans/2026-10-31-academic-setup-onboarding.md`, mockups: `docs/design/mobile/prototype/academic-setup.html` (the plan's revision 5 lists where the build departs from them at the owner's request). ADR-054 (`subject_mapping:*` merged into `subject:*`), ADR-055 (subject type required, real default), ADR-056 (first session runs automatically, `pnpm db:provision`). Five mobile screens became two: `/class-section` and `/subject-mapping`. Home has the setup card and a fresh-launch popup, from one `academic.setupStatus` read. A coverage read powers "13 of 15 classes" and map-to-every-class. The line under headings now shows the branch only for multi-branch staff. Also fixed: the mapping edit sheet opened blank, so any save reset the elective flag and position and cleared the type.

**Status:** migrations 0036 and 0037 are applied to the `.env` Neon database. `pnpm test:integration`, 2026-11-01: 303 passed, 1 failed, 11 skipped. The failure, homework's Missing sweep test, passed when rerun alone. The 11 skipped are the fees status matrix tests, whose setup lost its database connection (`ECONNRESET`); they weren't rerun. The owner walked the setup flow on a device from a freshly provisioned org and reported it working. That walk found and fixed Add class doing nothing on a school with no classes. Not confirmed yet: 1.3x text, a teacher login, a multi-branch admin, iOS, and web's Roles page. Run `pnpm db:migrate` on each environment before or with the new API. Gates at the last commit: `check-types` 8/9 (the ninth fails only on the owner's untracked `apps/api/scripts/tmp-seed-fees-demo.ts`), mobile jest 40 suites / 678 tests.

**ANNUAL (FINAL) RESULT SYSTEM - BUILT AND COMMITTED LOCALLY (not pushed), 2026-10-30, branch `feat/mobile-exams-7a` (ADR-053, chunk 7G).** The year is a saved annual policy (school-year default + class rows; weighted / one term / best-N; a subject pass mark; own promotion rules or the term pass rules) applied to per-subject term scores; generate is one transaction per class, set-based, with ranks; readiness reads the same paper resolver the compute does; publish writes version-2 annual cards (`term_id NULL`) and the family portal reads them. `terms.result_mode` is dropped (migration 0034) and `terms.weightage` now means the FEE share only (mobile term form relabelled). `computeFinal` is retired. The term class compute is set-based too: **63 s → 4 s** for 20 students × 3 subjects. Migrations 0033 + 0034 are applied to the dev DB. Tests: 33+15+13 pure, 12 annual + 2 exemption integration, mobile 633 - all green. **NOT walked on a device** (full list in the 7G build record at the end of `.kilo/plans/2026-10-26-mobile-exams.md`); known gaps 47-52 there (no staff print set for annual cards; publish/window-close still loop per student). **First device use found 3 bugs, all fixed with router-level tests (Final results SQL typo; rule Save blocked by a `classId` name collision; refusals shown as generic errors); the year pass mark is now optional (the papers' own pass marks decide) and term weights are sliders - see "7G after first device use" in the plan.** **Next: the device walk of 7G, then the owner splits/pushes.** Behavior change to know: a paper excused entirely is now excused everywhere (no zero, not failed).

**BACKEND — PER-SECTION EXAM PAPERS ARE NOW COMPUTABLE (ADR-052), 2026-10-30, branch `feat/mobile-exams-7a`, UNCOMMITTED (3-commit hand-off prepared).** The section-blind compute (one `schedules.find` per subject, whole-class cohort) is replaced in `exam-results.service.ts`: each (student, subject) resolves to the paper whose cohort holds it — a section paper or the class-wide one — so 2A and 2B can sit the same exam's subject on different dates, with different max marks (every subject score stays on the normalized 0–100 weighted scale) and different component blueprints. Per (exam, class, subject) the papers must PARTITION: one class-wide row or distinct-section rows, never mixed — refused at `schedules.save` with subject names (`exam-config.service.ts`), re-checked defensively at compute. A section that doesn't sit a subject gets NO subject row (never the old phantom zero-fail); its term aggregate renormalizes over the papers sat; recompute deletes stale DRAFT rows for uncovered pairs (published rows untouched). Files: `packages/services/src/exams-maths.ts` (pure partition validator + shared wording), `exams-partition.test.ts` (new, 9 tests), `exam-config.service.ts`, `exam-results.service.ts`, `docs/DECISIONS.md` (ADR-052). **LIVE-WALKED against the dev DB (17/17 checks, script deleted):** two fixture exams left behind on Demo Public School Class 6 (sections A=12/B=3 + 2 sectionless students) — "SECT-TEST Per-Section" (Math A /100 single-component vs Math B Theory-/80+Internal-/20 on a different date, class-wide Physics /50: per-section scores, weighted pass-mark snapshots 33/30/34, grace rescue of an absent 0, term folds) and "SECT-TEST Skip-Cleanup" (compute with the B paper → restructure it away pre-marks → recompute deletes B's stale Math rows, B's term renormalizes over Physics, sectionless students sit the class-wide paper and are skipped for Math from the first compute). **Pre-existing finding (NOT fixed here, reported):** `schedules.save` treats a payload row without `passMarks` as "return to the not-yet-snapshotted default" — a date-sheet-only edit WIPES the derived pass-mark snapshot to 0.00 (everyone passes). The web UI always sends the value, so it is latent; a proper fix needs to distinguish derived vs override (schema flag). The walk script sends `passMarks` back like the UI. Gates: services tsc + vitest 108 green; root `pnpm check-types` green except the pre-existing untracked `apps/api/scripts/tmp-seed-fees-demo.ts`; lint 0 errors; tests green (services 108, mobile 593, authz). The four school asks this closes: different date/time per section ✓, different max marks per section ✓, different components per section ✓, a section skipping a paper ✓ (no row, renormalized term, card prints only what was sat). NOT done: the section-gap advisory on the readiness panel (deferred by decision); gap 29 (compute batching — still ~45–75 s on Neon); gap 28 (final-results read/GPA branch).

**MOBILE STEP 2 IS COMPLETE AND OWNER-REWORKED ON `feature/mobile-step2` (2026-10-24): every endpoint group built, walked, and gate-green, plus the owner's pre-merge UI/UX pass — 14 commits, review `ca3cfc4` (rework) and `7edc621` (picker fixes) first, not pushed.** Plans: `.kilo/plans/2026-10-24-mobile-step2a-students.md`, `…step2b-academic.md`, `…step2c-people.md`.

F1 is RESOLVED by the owner: admission affordances are permission-gated — whoever holds `enrollment:create` admits. Chunk order was students → academic setup → people flows so the finale could run the whole acceptance arc in one journey.

**The owner's retest rework (`ca3cfc4` + `7edc621`) — read before touching these screens:**
- **Every class/subject/section/enrollment query in the app must carry `schoolId`** — three were org-addressed and showed both campuses' rows (the "duplicate Class 6/Mathematics" reports; the DB rows are legit, one per campus). Audited clean now; keep the rule on new screens.
- **Small forms are bottom sheets** (`components/form-sheet.tsx`): classes, subjects, mappings (single), and the enrollment acts (create/assign/roll) on the student record. Pushed screens remain for wide forms (student, section, term, teacher assignment, guardian). Mount sheets conditionally per open — a fresh mount is what re-runs a body's initialisers; never reset state in an effect (the React-Compiler lint forbids it and it's a cascading-render hazard).
- **Pickers must live in the `header` slot of `AcademicListFrame`**, never the children — the frame does not render children in the empty state, and the mappings screen's DEFAULT state is empty (the "picker not working" report).
- **Bulk subject mapping**: "Add subjects" on a class multi-selects unmapped subjects and maps them in one sequential pass, each carrying the school's **Result type** (`exam.subjectTypes.list`, ADR-032's report-card facts — shown only to `exam:read` holders).
- **Students is a bottom tab** (4th position, `student:read`-gated) beside its More entry; the roster gains a class filter + name/roll sort via the session's enrollments; the profile leads with the student's **photo** (set from the gallery / remove behind a confirm; rendered through the session-authenticated storage route via a fetched data URI — RN Image does not ride the session cookie).
- Yes/No dropdowns are `SwitchRow` switches now. Every add/edit closes with a saved banner on the list. Academic hub has a back button. Sections' class filter lives in the header (survives the empty state).

**Chunk records:** A — students roster/detail/admit/edit/deactivate (`73bc224`, `b079e63`); B — academic setup six surfaces, scope_nodes proven in Postgres (`2eb7a23`, `e4e3079`, `835d3a7`, `45f389f`); C — enrollment named operations, guardians, portal access, the full acceptance journey admit→enroll→assign→guardian→claimed-link verified in Postgres (`dc7aad5`, `92e43d8`, `6d33c50`); photo workbench (`ed1c4b1`): section-order/register matching, review-before-upload, resize ladder to the 512 KB ceiling, retry-failed-only — Android's photo picker anonymizes file names, so register matching is best-effort there.

**Gates:** `pnpm check-types` 9/9, mobile jest 21 suites / 233 tests, lint clean — green at every commit.

**Residual device exercises** (built + gate-green; server semantics covered by integration suites): mapping-end / guardian-detach / portal-revoke confirms once each, and a dedicated `enrollment.assignSection` walk.

**Answer on roles:** `co_teacher` and `activity_teacher` are backend data-model facts — the `teacher_assignment_role` enum on `section_teacher_assignments` (ADR-012's timetable/subject layer, from reference SQL table 11). Not app inventions; the web offers the same four. If they should not exist, that is a schema/contract change to decide, not a mobile fix.

**Retest round 2 (2026-10-24, `4eac403`):** the owner caught two more, both fixed and device-verified — (1) the bulk-map sheet mounted in the children slot, so a class with no mappings (Surya/Class 7) had no reachable popup; both mapping sheets mount in the header now, and Mathematics was bulk-mapped to Class 7 end-to-end; (2) the teacher-assignment subject query was org-addressed — both campuses' Mathematics appeared and a North subject hit the server's honest refusal (frontend fault; the API was right). schoolId rides it now; the picker shows Main Campus subjects only, and Physics → Vikram Iyer on 9-B was assigned through it. Result type round-trips (Mathematics = Main Subjects).

**Photo-upload fix (2026-10-25, `2428713`) — merged to `main` locally:** the owner hit "Something went wrong" on the student photo sheet; nothing reached the server. Two stacked causes: (1) `photoToWireBase64` loaded expo-image-manipulator via lazy `await import`, which Metro resolves through a cached pnpm virtual-store path — stale after any `pnpm install`, so every pick threw before the mutation. Static import now (jest-expo covers tests). (2) `loadPhoto`'s raw fetch used `credentials: "include"`, but the session cookie lives in SecureStore and must ride the header explicitly (the tRPC link's rule); the storage route 401'd silently and the avatar kept initials. Verified end-to-end on emulator-5554 (pick → upload → pointer → photo renders); the bulk workbench shares the fixed utility but its own walk still rides the residual exercises. Rule for new screens: never lazy-import an Expo module, and never rely on the native cookie jar.

**Next: Step 4 — homework (28 staff + 12 portal)** per `MOBILE_PLAN.md` §9 (Step 3 attendance shipped earlier). iOS stays parked by owner decision.

**Staff homework slice (branch `feat/mobile-homework-slice`, 2026-10-25) — built, gate-green, device-walked.** Plan: `.kilo/plans/2026-10-25-mobile-homework.md`. Four commits: diary + assign/publish/close/cancel (`88864ab`), grading (`678c5dd`), questions/bank/comments (`5ed3583`), settings/rubrics (`6198649`). The Homework tab is the fifth bottom tab (gated `homework:read`) with a week agenda plus an All list; detail, create/edit, publish/close/cancel, grade grid and student desk, question-set editor, question bank, comment threads, branch settings and rubrics all run against the existing staff endpoints — no backend change. Walked on emulator-5554 at 1.0× and 1.3×: create → draft → publish → close/cancel, completion/marks grading, resubmit/extend/excuse, question-set save/reorder, bank create/retire, class and private comments, class override save/discard, rubric create → retire → restore. Not device-walked: attempts grading (no seeded attempts or portal-access rows) and the `created=1` rubric saved notice (walked the detail itself). Backend gaps, recorded in the plan and not fixed here: `settings.upsert` cannot address the school-default row (the endpoint needs `classId`, the staff-scope parser rejects `classId: null`), so the school default is view-only; no rubric update endpoint; rubric list carries no criteria counts; `allowedSubmissionTypes`, `questionsEnabled` and file limits are stored but not enforced; bank `visibility` is not enforced on reads; no upload endpoint, so attachments stay out of v1. Next: portal homework (Step 9) and the backend fixes above.

**App typeface is Clash Grotesk (2026-10-26):** the four static weights (Regular/Medium/Semibold/Bold) live in `apps/mobile/assets/fonts/`, load in the root layout behind the splash gate, and reach the app exclusively through the `fontFamily` token in `theme/tokens.ts` — `ThemedText` variants and the raw `TextInput`s that bypass it all read the token, so changing fonts later is a three-file edit (font files, the `FONTS` map in `_layout.tsx`, the token). **Android rule that cost us a retest: never pair a custom `fontFamily` with a numeric `fontWeight`** — RN Android silently falls back to the system font (verified by pixel-diff: the headline with the pairing was byte-identical to a nonexistent-font fallback). The weight is the token key; the `fontWeight` property is unused anywhere a custom family is set. Typecheck green; verified on emulator-5554.

**Step 7A — staff exams: FIND THE PAPER + MARKS ENTRY IS BUILT, GATE-GREEN, DEVICE-WALKED (2026-10-26), branch `feat/mobile-exams-7a`; COMMITTED 2026-10-27 (`2380fab`, `f335a0e`, `ace7f75`, `7820672`, `e678b4b`, `968f778` + docs; unpushed).** Plan + build record + walk record: `.kilo/plans/2026-10-26-mobile-exams.md`; ledger in `MOBILE_PLAN.md` §12 (7A rows ◐). Owner approved D1–D5: Exams is a pushed destination (More → Teaching → Exams, plus a Home "Marks to enter" card), not a 7th tab. Built: exams list (segments), exam hub (stage track, class chips, papers with Your/Not-your-paper from teaching assignments, one stage move behind a confirm that shows the server refusal inline), and the marks-entry screen — one input per row, keyboard stays up through the IME Next key, per-cell save queue outside React (`lib/exam-draft.ts`, 28 tests), client-side over-max/negative checks (the server has no friendly wording for either — plan gap #8), AB chip, exempt + type via the student sheet, multi-component switch, `canEnter` read-only reasons, offline "Not saved · Tap to retry" + Retry all, leave guard. **Rules for later chunks:** drafts live in the store, never in rows; pass it `version` when a React-Compiler-memoized read depends on it; the grid `passMarks` is the 0–100 weighted scale — show the sum of component pass marks instead; the web consequence copy for under_verification ("entry closes") is wrong, the service keeps entry open until a row is verified (mobile says so; fix the web). **Gates:** `pnpm check-types` green for every package except the pre-existing untracked `apps/api/scripts/tmp-seed-fees-demo.ts`; mobile jest 31 suites / 452 tests; mobile lint 0 errors. **Not walked:** iOS (accessory bar unverified), graded-only paper, two-writer stale-cell conflict (unit-tested only), the Options/back-move sheet, a 100+ roster, a second section picker. Walk fixture left in the dev DB (exams "Unit Test 1 (walk)" at marks_entry and "Unit Test 2 (walk)" at ongoing, 11 `WALK-0xx` students in Class 6-A); the fixture script is deleted. **Step 7B — VERIFY, REOPEN AND READINESS ARE BUILT, GATE-GREEN, DEVICE-WALKED (2026-10-27), on the same branch (its screens and hooks landed inside `7820672` and `e678b4b`).** Owner approved D6–D11 (readiness moved from 7C into 7B; 7C is now 13 endpoints, staff total still 46). Built: Review mode on the paper screen (read-first rows, per-mark summary, filters, section picker for class-wide papers with the sectionless students riding along), one verify sheet that re-reads the paper and excludes anything that changed since the reviewer saw it, seals only after the server answers, "Reopen these" undo plus per-student reopen in the student sheet, role-aware locked-row notes, and the reviewer hub (class readiness, per-paper pills and counts, needs-review-first order). **Also fixed (7A gap found in the walk):** a class-wide paper with several sections listed the other sections' students in Enter and their saves failed — the roster now narrows to the chosen section via `enrollment.list`. **Gates:** mobile tsc/eslint clean, jest 31 suites / 467 tests; `pnpm check-types` green except the untracked `apps/api/scripts/tmp-seed-fees-demo.ts`. **Not walked:** iOS, 1.3× text on Review/verify sheet/hub reviewer card, post-publish refusal, a class teacher granted `marks:verify`, TalkBack. Build + walk record, backend gaps 18–20 and the commit hand-off: the plan's "7B build record". Walk fixture left in the dev DB (exams Unit Test 1/2/3 (walk), students `WALK-001`..`WALK-015`, section 6-B); fixture scripts deleted. **Step 7C — RESULTS, PUBLICATION, CORRECTIONS ARE BUILT, GATE-GREEN, DEVICE-WALKED 2026-10-27 (core arc; splits/offline/1.3× not walked), same branch, committed.** The owner waived design pre-review ("no need of permission needed for design") and directed the build; decisions D12–D16 are recorded in the plan's 7C addendum: publish-all lives in the hub options sheet, the Results row appears from `under_verification` onward, corrections address one component result via `marks.studentEntries`, report cards render natively from the guarded snapshot (print/share deferred — no `expo-print` in the dev client), and final results is one lean `/exams/final` surface (the endpoint returns only `{studentId, promotionStatus}` — gap 28). Built: class results screen (readiness strip + stale banner, ranked list with Failed/Needs attention/Absent filters, compute + ranks, publish-class confirm with the server's three refusals inline, publication card with window open/close and the real `reIssued` count), result detail (term totals, subject rows, entries sheet, the ledger-first correction sheet with client-side range check for server gap 21), class card set + native card view with version history and change summaries, publish-all with per-class failure names, and the pure layer `lib/exam-results.ts` (filters, snapshot guard, version diff, correction validation — 14 tests). **Walk (2026-10-27, against the REMOTE Neon dev DB — the environment moved):** the full publish/correct arc verified on-device — compute, ranks ("Ranks updated for 15 students."), both publish refusals verbatim inline, publish success with the exam flipping to Published, the publication card, the auto-window-of-one correction (totals 128.5→133.5, rank 9→5, card v2→v3), the card view with the four-version history and real change diffs, and the correction window open → close with the class recomputed and state `re_issued`. **Walk fixes:** `formatTimestampDate` (timestamps rendered as em dashes) and a 120 s mutation deadline (`with-timeout.ts`) — compute measured ~45–75 s server-side against Neon and the 15 s deadline reported "Couldn't reach the server" after real success (hit twice). **Walk findings, not fixed:** gap 29 (the compute's per-student loop needs server-side batching — the client leash is a bandage) and gap 30 (post-publish readiness shows "0 verified" and the stale banner on an already-published class — the readiness read needs post-publish semantics). **Gates:** mobile tsc clean, jest 32 suites / 481 tests, lint 0 errors; `pnpm check-types` green for every package except the pre-existing untracked `apps/api/scripts/tmp-seed-fees-demo.ts`. **Not walked:** the VP split (correct without publish), read-only teacher, offline act failure, 1.3× text, TalkBack, iOS. Fixture left in the dev DB (UT3 published, Aditi's card at v4; only walk-fixture rows touched). **Next: the short walk remainder (VP/teacher splits, offline, 1.3×) shared with 7D's walk, then 7E/7F addenda.**

**Step 7D — EXAM LIFECYCLE + BLUEPRINT IS BUILT, GATE-GREEN, NOT YET DEVICE-WALKED (2026-10-27), same branch, committed after 7C.** Design pre-review waived by the owner; decisions D17–D21 in the plan's 7D addendum: one setup screen per exam (not a wizard), "Add class" generating papers from the class's mapped counted exam-mode subjects with the web's prefilled defaults (09:30 · 180 min · Sunday-skipping sequential dates) and the CBSE default part so scheduling never trips the empty-paper refusal by surprise, eligibility from marks entry onward with "Allow all" as a per-student override loop, and the edit form rendering frozen controls disabled with the reason once marks exist (term/type are always facts). Built: exam form (create + edit; mock/test shown forced out of the term aggregate; supplementary/improvement demands the linked exam), papers setup (grouped by class, per-paper sheet for date/time/duration/venue/pass-override, explicit per-class removal behind a confirm, one batch save, unsaved-changes guard, the blueprint freeze rendered as a read-only screen from entry onward), components editor (running weight sum toward exactly 100 shown before the save, pass ≤ max client-side, locked/marks papers read-only with the reason), eligibility screen (recompute with honest counts, below-bar/allowed groups, recorded-reason override + allow-all), hub options entries stage-gated to what the server would accept, and the list's New exam row. The pure layer `lib/exam-setup.ts` carries 10 tests (paper generation, weight checks, frozen fields, payload building). **Gates:** mobile tsc clean, jest 33 suites / 491 tests, lint 0 errors; `pnpm check-types` green except the pre-existing untracked `apps/api/scripts/tmp-seed-fees-demo.ts`. **Not walked (owed, like 7C's remainder):** create → add class → edit paper → parts → schedule the exam with every refusal verbatim; the freeze at marks entry; eligibility recompute/override on-device. Backend gaps 31–32 recorded. **Next: the joint walk remainder for 7C+7D, then 7E (term grades) / 7F (grading setup) addenda.**

**Step 7E — TERM GRADES IS BUILT, GATE-GREEN, ANDROID-DEVICE-WALKED (2026-10-28), same branch, uncommitted.** Design addendum: plan §7E (gaps 33–38, walk record). Entry is the Exams-list shortcut (term-wide, so no hub row), and it renders in the empty state too. Built: a context stack term → class → section → subject (chips hide when there is one choice; section is NEVER preselected when >1 because a grade written to the wrong section is silent corruption), and the entry screen — one grade field per row (10 chars, upper-cased), remarks in a per-student sheet, draft store `lib/term-grade-draft.ts` (15 tests) with one in-flight save per student, commit on Next/blur, the 7A queue/glyph/leave-guard (also on the context chips), `All/Missing/Graded` filters, `Graded N of M`, go-to-first-blank, read-only and not-assigned notices, failed-save alert (use saved / retry / keep editing) and retry-all footer. Saves echo back through the store; a refetch merges and flags `Changed on the server`. No backend change. **Gates:** mobile tsc clean, jest 34 suites / 506 tests, lint 0 errors; root `pnpm check-types` green except the pre-existing untracked `apps/api/scripts/tmp-seed-fees-demo.ts`. **Walked on emulator-5554 (1080×2400, admin, session 2026-27):** shortcut from the list and from the empty state (North Campus, no exams), section never preselected, IME next saves + focus moves + keyboard stays up, blur-commit, remark sheet (validation, save, "Remarks added"), API-stopped failed save → "Not saved · Tap to retry" → alert → Try again, context-chip leave guard preserving typed work, section B remounting onto its own roster, and the Class-7 / North no-subject empty states. Three findings fixed and re-walked: bare `A`/`B` section chips → `Section A`/`Section B`; the row's second line painted critical for every tone (a harmless "Remarks added" read as an error) → text+tone; the remark sheet leaving the keyboard up over the roster → both close paths dismiss it. **Not walked:** iOS entirely (the `InputAccessoryView` prev/next/done bar cannot be covered on Android), a two-writer conflict (server has no `expectedUpdatedAt` — gap 33), read-only/not-assigned notices (walk used an org admin), a 100+ roster. **Next:** 7F (grading setup).

**Step 7F — GRADING SETUP IS BUILT, GATE-GREEN, ANDROID-DEVICE-WALKED (2026-10-28), same branch, uncommitted.** Design addendum + build/walk record: plan §7F (gaps 39–46). Entry is one Exams-list row ("Grading setup", gated `exam:update || exam:create`); these rules are school-wide, so there is no exam-hub row, and the row renders in the empty state too. Built: the hub with three counted destinations; **subject types** (list + `FormSheet`; an in-use type locks its three behaviour controls and says why while name/order still save; the CBSE starter set sits behind a confirm that states it only adds what is missing); **grading scales** (rows stack name → chips → the band sentence; a pushed band editor with direct min/max entry, a live 0–100 coverage strip, "Add band" prefilling the largest uncovered interval, removing a band extending its neighbour, "Check a score" against the unsaved bands, make-default and retire with the server's refusal in the footer); **pass criteria** (school default + per-class overrides, the "In short" read-back above the controls, a scope picker offering only uncovered scopes, must-pass multi-select, grace/compartment caps required exactly when their switch is on). Band contiguity mirrors the server exactly: shared edges are valid, the higher band owns a boundary value, only gaps and overlaps are refused. Pure layer: `lib/grading-scale.ts` (37 tests), `lib/pass-criteria.ts` (27), `lib/subject-types.ts` (17) — no backend change. **Shared change:** `ScreenFrame` now pads for the IME on Android as well (`behavior="padding"` + `flex: 1` scroll); on edge-to-edge the sticky footer sat behind the keyboard on every form screen. Re-walked on the New exam form, the scale editor and the pass-rule editor. **Walked on emulator-5554 (1080×2400, admin, session 2026-27):** hub counts, subject types list + locked sheet, scales list, locked scale editor, the new-scale flow end-to-end (bands, coverage, score check, unsaved guard), make-default → footer notice → restore, retire; pass-criteria list, create (Class 6 override, min 5, compartment 2, must-pass Mathematics), the live summary card, the scope sheet listing only uncovered scopes, the single remaining scope auto-picked, the must-pass sheet, the edit flow's read-only scope, and the row meta naming the must-pass subject. **Walk fixes:** the pristine new-rule form painted a red caption before any press (now `submitted`-gated like the fee editors); the grace-total field had no error slot; the retire sheet repeated a sentence it could not need; action results moved from the top of the body to the sticky footer (a confirmation above a long form is off-screen exactly when it is needed); list rows now name must-pass subjects (max 3, then `+N`); band ranges dropped to regular weight so the labels scan. **Gates:** mobile tsc clean, jest 37 suites / 587 tests, lint 0 errors; root `pnpm check-types` green except the pre-existing untracked `apps/api/scripts/tmp-seed-fees-demo.ts`. **Not walked:** iOS entirely; the starter-set confirm on a school that already has one of the three types (idempotent, unit-covered only); a 10-band scale at 1.3× text; TalkBack. Fixture left in the dev DB: a Class 6 pass-criteria override (min 5 subjects, compartment 2, must-pass Mathematics). **Next:** the 7C/7D walk remainder (VP/teacher splits, offline, 1.3×), then the exams close-out.

**EXAMS UX ROUND 2 — SECTION-AWARE PAPERS SETUP + EXAM HUB REDESIGN, BUILT, GATE-GREEN, NOT DEVICE-WALKED (2026-10-31), `feat/mobile-exams-7a`, committed locally, not pushed.** UI-only; no server change. Papers & components: class chips (+ Add class chip), a section lens (All / A / B) where an inherited paper reads "Same as all" and a change splits that subject for that section only, a per-section paper sheet, parts carried across a split or merge, identical-in-every-section papers saved back as one class paper, and the client partition check now per class (it had refused valid saves). Exam hub: "Edit exam" + a vertical three-dots menu in the header, "Back to X" on the stage card, "Edit/View papers" on the Papers list, section chips, a date-tile paper card, and `ScreenFrame` `footerVariant="floating"` (for a lone primary button only; `bar` stays the default because footers like marks entry's carry save status). Record: plan addendum "Papers & components, round 2" and "Exam hub redesign". Mobile jest 38 suites / 655. **Still owed:** a device walk of both, iOS, TalkBack; the bulk "set one time for all of Section B's papers" edit.

**EXAMS UX REVISION — UI-ONLY PASS (three rounds), BUILT, GATE-GREEN, DEVICE-WALKED IN ITS MAIN PARTS (2026-10-29), same branch, committed with round 2.** The owner reviewed the finished 7A–7F flow and asked for UI-layer UX improvements only ("i dont want ground breaking changes"), then pushed for more depth ("i expected better… many places we can do"). Addendum in `.kilo/plans/2026-10-26-mobile-exams.md` §"UX revision". No backend/route/schema change; marks entry's typing rhythm untouched. **Round 1:** (1) the exams list leads with the exam cards — "New exam / Term grades / Final results / Grading setup" under a "More tools" label below, creation via a `+ New` header action and an empty-state "Create the first exam" button; (2) class results wears two shapes keyed to publication state — published classes lead with the publication card + Report cards row and drop the misleading post-publish readiness strip (gap 30 masked UI-side) and publish footer, while pre-publication keeps readiness plus ONE merged "Compute results & ranks" button (compute → term ranks, combined banner, ranks failure downgrades to caution) and an honest "can take a minute or two" notice; (3) result detail shows the publication state as a muted line; (4) final results keeps the last successful compute in an org+year-keyed module cache with a dated "Computed {date}" notice and a "Recompute" label (bandage over gap 28). **Round 2:** (5) the exam hub lists ONE Results row PER CLASS ("Results — Class 6 · Published 27/10/2026" / "Not published yet") from the publication read, so the publish-all follow-up no longer needs chip-switching; (6) a teacher's hub pays the same per-paper counts reviewers already pay, but only for papers the caller owns during entry — own PaperCards show "Entered N of M"/"All entered", and a pinned "Continue entering" row deep-links to the first own paper with gaps in schedule order; (7) the marks-entry component bar marks completed components with a ✓, and when the active component is complete a handoff chip offers "Next: {component} · N to enter" (multi-component papers otherwise cost a silent full roster pass each); (8) final results gains a verdict count line ("12 promoted · 2 compartment · 1 detained"); (9) the report-cards set gains a client-side name search (roster already in memory). **Walked (emulator-5554, admin, remote Neon dev DB):** the list order/header action, UT3 published class results shape, result detail's publication line, the hub's per-class Results row with its publication detail, the report-cards search end-to-end ("jai" → one row), and the login refusal copy (uniform). **Teacher walk completed the same day** (unblocked by reading the seed for the demo passwords and proving them against the API with curl — earlier on-device failures were adb input mangling; `subject-teacher@demo-trust.test` owns both UT1's Mathematics 6-A paper and the class-wide two-component Physics paper): the pinned Continue-entering row ("Mathematics · 6 entries left"), "Your paper" pills with live entry lines ("Entered 6 of 12" / "Entered 1 of 34", nothing on Not-your-paper), the full marks-entry rhythm (11 Theory marks typed for 6-A, focus auto-advance, queue drained to "All changes saved"), and the component ✓ + handoff chip ("Theory is complete. / Next: Practical · 12 to enter") with tap-to-switch. **Two walk-fixes, found live:** (1) the ✓/handoff blanks memo went stale under the React Compiler and painted ✓ on unfinished components while the non-memoized summary said Missing 11 — blanks are now recomputed per render (the file's own idiom) and gated on `draft.loaded && roster.length > 0`, because `studentsMatching` skips students without draft cells (an unloaded draft must read "unknown", never zero); (2) the hub's pull-to-refresh refetched `detail` only and kept pre-entry counts after a typing round — it now also invalidates `exam.marks.entry` (verified: Physics flipped to "Entered 12 of 34" on pull). **Final results is precisely diagnosed:** `computeFinal` failed three times on device (~2 min each, friendly banner; the error path walked thrice) and `student_final_results` has no rows since the Oct 27 walk (2 stale "promoted" leftovers) — a server-side fault in the gap 28/29 family; the verdict count line and cache round-trip stay blocked on it. **Still owed:** the pre-publication results shape (needs an exam at under_verification with complete entry — UT1's Physics Theory for 6-A is now complete but Mathematics is 6 of 12 and Personality untouched), the empty-state create button, iOS, TalkBack, 1.3×. **Gates:** mobile tsc clean, jest 37 suites / 587 tests, lint 0 errors; root `pnpm check-types` green except the pre-existing untracked `apps/api/scripts/tmp-seed-fees-demo.ts`. Gaps 28 (no final-results read) and 29 (compute needs server-side batching) are now user-visible pain, not just records. **Round 3 — the "find more" audit** (screens the earlier rounds had not re-read, plus fresh eyes on the revision's own code; record in the plan addendum): (10) class results flashed the pre-publication shape — readiness strip + publish CTA — while `publication.list` was still in flight, so a PUBLISHED class briefly showed a publish button; the shape now waits for the read (`publicationKnown` gates both branches and the footer) and the readiness read is not started for a possibly-published class, whose card also no longer prints "Couldn't load" while merely loading; (11) the final-results verdict count line mixed year-wide numbers into a class list — counts now intersect the verdicts with the active class's roster; (12) exam setup's unsaved-changes guard hung on a `touched` flag that never reset (add a class, remove it, and leaving was still blocked; any server pass override also false-positived) — `dirty` is now a real diff of the drafts against `exam.byId`'s schedules and the flag is gone; (13) the eligibility override sheet hid the server's refusal behind itself (the apply failure wrote to the screen-level Notice under the open sheet) — it now lands in the sheet's own problem slot. **Reverted with the reason on record:** a suspected review-mode sheet dead tap was a misdiagnosis — the review panel renders `scope.students`, the same partition the entry `roster` narrows to, so the lookup always matched; the on-device "no sheet" was fast-refresh residue after many hot reloads (a cold start opened it from the same tap), and the paper.tsx navigation change was backed out before it shipped. Round-3 gates unchanged: mobile tsc clean, jest 37/587, lint 0. **Round 4 — papers & components rework (2026-10-30, owner-directed "verify against our system, don't believe me blindly"):** every claim in the owner's audit was verified against the contracts/services first and ALL proved true at the UI layer, with the server already supporting every fix (record + walk in the plan addendum §"Papers & components rework"): `examScheduleInput` carries `sectionId` and ADR-052 made the compute honor per-section papers/parts/pass marks, but `newPaper` hardcoded `sectionId: null` — no section UI; the schedule save is an identity-keyed `(class, subject, section)` sync that deletes vanished rows (components first), but the UI only offered whole-class removal; per-paper parts sat behind a sheet hop. Shipped (mobile-only, existing endpoints): per-paper ✕ removal behind a confirm (a touched class's draft snapshot becomes the intended grid; a save omits removed rows and the server deletes them with their parts); a per-class "Add paper" chain (fetch-then-open so an all-mapped class banners instead of opening an empty sheet) offering only partition-valid shapes — a subject sheet filtered to addable subjects, then "All sections (one paper)" or the untaken sections; rows and the paper sheet carry "· Section {name}"; every saved row shows a live "N parts ›" chip that opens the parts editor in one hop; drafts keyed by the (subject, section) identity and the dirty diff extended to removal-by-omission. New pure helpers `paperKey`/`paperAddChoices`/`schedulePartitionViolations` mirror the server's partition rule (+9 tests). Two walk-fixes: the row layout starved the name block to zero width (RN flexShrink defaults to 0 — the long save-first chip consumed the row; fixed with a short "Parts after save" in-row note, the full sentence kept in the sheet), and the create form's Save sat below the fold on tall content (found via uiautomator bounds after three blind taps failed). **Walk:** draft exam "UX Setup Walk" created for the walk: Add class → generate → Save ("Papers saved.", D19 default parts); remove Physics → Save → DB shows only Mathematics (section null); Add paper → subject sheet offers Physics only (Mathematics correctly excluded) → Section A → Save → DB shows the mixed shape ADR-052 allows (`Physics, section = 5b708ecf` beside class-wide Mathematics); parts chip → editor in one hop; the walk exam deleted with its schedules/components afterwards. Round-4 gates: mobile tsc clean, jest 37 suites / 602 tests, lint 0.

**Staff fees slice — MERGED TO `main` (2026-10-26).** Branch `feat/mobile-fees-slice`. Plans: `.kilo/plans/2026-10-26-mobile-fees.md` (slice + gap list) and `.kilo/plans/2026-10-26-fees-simplification.md` (the owner-approved "understandable without losing flexibility" redesign, phases 1–2). **Read `docs/FEES-GOTCHAS.md` before touching fees.** ADRs: 049 (ledger cash effect, collectable opening balances), 050 (a period's price never depends on when the student joined), 051 (dues all at once or month by month). Migrations 0031 (`payment_cancelled`) and 0032 (`schools.fee_generation_mode`) are applied to the dev DB.
- **Mobile (Fees = 6th tab):** month-first Fees tab ("Due now / This month / Overdue", whole session one tap away), year-setup checklist, student page led by Due now with one-step "Bill this student", collect prefilled up to this month with "Pay ahead" (and "Add {month} dues" in monthly schools), server-labelled receipts, payments/refunds/ledger with cash-only totals, "Count late fees in Collected" per-device switch, "Bill all students in this class" on the fee chart, "When dues are created" (All at once / Monthly automatic / Monthly by hand + Generate dues), closed session read-only. Whole rupees print without ".00".
- **Backend:** `billClass`, `generateThrough`, `settings.get/setGenerationMode`, generator cut-off (`through`), `runMonthlySweep` + `apps/api/src/fees-worker.ts` (off unless `FEES_WORKER_DISABLED=false`), cancel offsets, refund/reversal fixes, matrix `lateFeePaidAmount`, mid-session joiner pricing fix.
- **Gates:** fees integration 70/70, services unit 99/99, mobile jest 402, check-types green.
- **Demo data:** `pnpm db:seed -- --current-session` seeds the session containing today (default stays 2025-26 for the authz smoke/e2e). Demo school is set to "Monthly, by hand".
- **Next (not done):** device-walk concession, waiver, second partial refund, setup edits, and cancel/bounce with a principal login; **server-side closed-session guard** (fee services never check `academic_years.status` — only the app hides writes); `installment.dues` student join; receipt PDF; late-fee preview; delete the temp scripts (`apps/api/scripts/tmp-*.ts`, `packages/db/*tmp*.mjs`, `check-photo.mjs`).

---

**MOBILE STEP 1 CHUNK B (BRANCH + SESSION MANAGEMENT, WITH THE DESIGN-QUALITY PASS) IS BUILT, GATE-GREEN, DEVICE-WALKED (2026-10-23); FOUR COMMITS ARE PREPARED, NOT YET COMMITTED.** Plan: `.kilo/plans/2026-10-23-mobile-step1b-management.md` (walk record in §12, commit list in §11). More is regrouped as Workspace / Manage / Account with identity role pills and shared `IconTile` rows; Branches is an active-only list with add/edit/close, and Sessions groups Running vs Other with Running / Upcoming / Not running / Past pills. Both forms are native pushed screens with shared `FormField`, `ChoicePills`, `DateField`, `SelectField`, `Notice` and the unsaved-changes guard. Session create starts from a free start-year preset that fills the name and 1 Apr–31 Mar (editable), and "Make this the running session" lives on the edit screen behind a confirm (ADR-047). Writes gate on `me.get` permission strings, not roles: admin creates/closes branches and manages sessions; principal edits her branch, adds/edits sessions and can promote; a teacher gets read-only lists, a running-session-only `/sessions` with the history notice, and denial screens on direct form links. Branch/session writes invalidate the list + `me`, and the session row on More follows a promotion.

Walk (emulator-5554, 411×914, plus 360×640 at 1.0× and 1.3×): created and closed "Walk Campus" (phone persisted across reopen), created `2026-27` for Main from the preset, edited its end date to 30 Mar 2027, promoted it and saw More show `2026-27`, then restored `2025-26`; Running/Other groups and the four status pills verified; unsaved guard (Keep editing / Discard) verified; principal and teacher permission splits verified, including `/branch-form` and `/session-form` denial screens; list + form errors recovered with Retry after blocking `10.0.2.2:4000`; an offline branch save kept every field and succeeded after unblocking. Findings fixed: reopening an edited row mounted the form from a stale `byId` cache (the pre-edit phone/dates reappeared) — both forms now use `gcTime: 0` so an edit always opens on the server's current row; and the session write-denial copy leaked `academic_year:update` — it now says "Adding or changing a session needs a session management permission." At 360×640 / 1.3× the floating tab bar covers the last visible Manage row until the list is scrolled, but bottom padding lets every row clear it at max scroll (observation, no code change).

Gates: `pnpm check-types` 9/9, `pnpm test` (mobile 18 suites / 181 tests) and `pnpm lint` (0 errors) green. Fixture after the walk: Main has `2025-26` running and `2026-27` added (not running); "Walk Campus" and "Offline Campus" are closed, so the fixture keeps inactive school rows. Next: owner review + the four commits in the plan, then **Step 2** — students + academic setup. Not pushed.

**MOBILE STEP 1 CHUNK A (BRANCH SWITCHER, PROFILE/ACCESS, VOLUNTARY PASSWORD) IS BUILT, GATE-GREEN AND DEVICE-WALKED (2026-10-23).** Plan: `.kilo/plans/2026-10-23-mobile-step1-context-profile.md`. More now renders the signed-in identity, the branch as a picker **only when the grant covers more than one** (shared `ChoiceSheet`, `branch-option-*`), the branch's current session as a fact (`academic.year.list`, one org-wide read filtered by `schoolId`), and a Profile and access destination. Profile shows organization, roles and scopes as pills plus an expandable, grouped permission list (`screens/profile/permissions.ts`, 7 unit tests) — the answer to "why can't I see fees?". Password change gained a voluntary mode (`returnTo=/profile`): back control, mismatch validation, success confirmation, then pops to the Profile already in the stack; the forced path is unchanged. Docs: **ADR-047** (no global year picker on mobile; changing a session is an admin write) and **ADR-048** (mobile imports shared packages as types only — supersedes ADR-043 §8); `MOBILE_PLAN.md` §6.1 ticks `me.get` and `academic.year.list`.

Walk (emulator-5554, 411×914 and 360×640 at 1.3×): admin Branch row → CHOOSE BRANCH sheet (`MAIN · Kolkata` / `NORTH · Kolkata`, checkmark on the current) → North → session re-resolves → back to Main; Profile 134 permissions grouped (Academic year, Attendance, Fee payment…), expanded and collapsed; voluntary password opens with a back row, mismatch error, and a same-password change that showed the confirmation before returning to Profile; `subject-teacher@demo-trust.test` shows a non-tappable Branch line, Section scope and 26 permissions; the attendance section sheet still works through the new shared `ChoiceSheet`. Findings fixed during the walk: pushed screens had no bottom safe-area inset (the last row sat under the gesture bar — `ScreenFrame` now owns it), long values and sheet options truncated (two lines now), and `FactRow`'s non-pressable variant dropped its testID.

Gates: `pnpm check-types`, `pnpm test` (mobile 16 suites / 150 tests) and `pnpm lint` green. Next: owner review + commit (three commits listed in the plan), then **chunk B** — branch and session management (`school.*`, `academic.year.*` writes) with the session change behind a confirm.

**ATTENDANCE UI REFINEMENT (SAVE-AS-PROGRESS, STATUS TILES, DAY MAP, COMPACT SUMMARY) IS BUILT, GATE-GREEN, PHONE-WALKED AT NORMAL AND 360×640 / 1.3×, AND E2E-GREEN (2026-10-23).** Plan: `.kilo/plans/2026-10-22-mobile-attendance-premium.md` (Revision 2). The save CTA is now the only progress indicator: ghost at 0, accent fill as rows are marked, and the visible `N of M marked` count is gone (the exact count remains in the button's accessibility label). The day pulse no longer prints a second progress count. Roster rows use a 48 dp full-height `P/A/½/L/OL` tile, the day sheet marks saved days with a green dot and past unmarked session days with a red dotted border while muting `OFF/HOL`, and Summary uses light tinted bucket cards without `STATUS SO FAR`, compact non-zero row keys (`2P 1A 1L 1H 1OL`), and a new session-bounded per-student month map. Student detail labels the breakdown `Status mix` so it does not repeat `Days marked`. Strict completion, `Save N changes` wording, recent history, sorting, and half-day semantics (ADR-046) are unchanged. Revision 2 adds no endpoint, migration, schema, or permission; the backend additions in this change set belong to Revision 1 (ADR-046). Gates: `pnpm check-types`, `pnpm test` (mobile 15 suites / 141 tests), `pnpm lint`, and `pnpm db:verify` all pass. A cookie-authenticated tRPC read against the running API/Postgres confirmed March `attendance.statusHistory` (six rows, all five statuses) and `attendance.summary` (`daysHalfDay: 1`, official rate 0.64%). **Phone walks complete; E2E green on the SDK emulator (2026-10-23).** Physical Samsung SM-F415F (`RZ8R40Z9VML`, Android 12 / SDK 31), dev client against Metro :8081 and API :4000 over USB; login as `teacher@demo-trust.test` succeeded after updating the ignored `.env.local` API URL and restarting Metro. Walked the normal-scale journey at Fri 6 Mar 2026 selected from the session-bounded day picker (no clock change): marked and blank Mark states, accessible `1 of 1 marked` count with no visible count, save-CTA fill, day-sheet marked dots / dotted past-unmarked / muted OFF-HOL / legend, Summary tinted buckets and `2P 1A 1L 1H 1OL`, student map with `Status mix`, and recent-history strip on 13 Mar. The phone's dark system mode exposed the community bottom sheet rendering dark with dark text; all seven attendance sheets now set `backgroundStyle` to the light surface and the grabber colour, and the day picker and student detail were rechecked. At 360×640 / 1.3×, the home class-card status now wraps instead of clipping; the day sheet uses compact 48 dp cells, a 4 dp gutter and 2 dp gaps, and a bounded scroll view so the full `Marked` / `Past, not marked` legend is reachable; Summary and the student detail scroll without clipping. The phone was restored to 1080×2340 @420 / `font_scale 0.8`. Captures in `apps/mobile/.expo/walk/rev2-phone-*.png` (gitignored). E2E then ran on the host SDK emulator (`emulator-5554`, API 34, WHPX) using the ignored `.env.local` API URL `http://10.0.2.2:4000`; `pnpm e2e:android` passed 3/3 flows and all four Postgres checks (Aditi absent on Fri 6 Mar; 7 Mar holiday; policy daily/20-minute late window; `Period 1`), artifact `apps/mobile/.expo/e2e/2026-10-23T06-58-23-828Z`. The run caught and fixed a real policy success-state race: the success bar lived in a body keyed by `updatedAt`, so the post-save invalidation remounted it and dropped `policy-saved`; that state now lives in `ManagePolicy` and survives the refetch. Flow 01 now asserts the full accessibility label (`Save attendance. 0 of 1 marked` / `1 of 1 marked`), and the runner allows 15 seconds for the dev-client onboarding before Maestro starts. The demo fixture was reset and reseeded after the run. Committed locally in the three prepared groups; owner review next. Not pushed.

**ATTENDANCE CHUNK 2 (YEARLY SUMMARIES + SECTION SWITCHER) AND CHUNK 3 (MANAGEMENT SURFACES) ARE BUILT, DEVICE-WALKED, GATES GREEN, AND COMMITTED LOCALLY (`2ed79e2`, `aeb9608`–`a15f0d5`; owner review next).** Chunk 2: walked 2026-10-19 (w171–w191); committed as feature + account-switch cache fix + the web gate fix (`2ed79e2`, `0b44384`, `68ec528`), with the record in `.kilo/plans/2026-10-18-mobile-attendance-summary.md`. Chunk 3: management hub + calendar/generate/day overrides + marking policy + periods, walked 2026-10-19/20 (w200–w349; captures in `apps/mobile/.expo/walk/`); committed as A–E (`aeb9608`–`a15f0d5`), plan in `.kilo/plans/2026-10-20-mobile-attendance-management.md`. iOS is parked by owner decision (2026-10-20). Two walk findings fixed app-wide (ADR-045): tRPC GETs are never HTTP-cached, and offline requests use `networkMode: "always"` so they fail into the Retry copy instead of pausing; a failed `me.get` no longer misreads staff as a family login.

Previously committed locally, unpushed: shell + teacher attendance chunks (`00ff1a3`, `093219b`, `8437d25`, `5305766`, `1057a7b`, `16924cc`) and the post-walk hardening chunk (`4c76521`, `1346efc`, `e44e5d5`, `212f5a7`; full record in `.kilo/plans/2026-10-18-mobile-shell-attendance.md`).

What chunk 2 adds: attendance is a Mark ⇄ Summary segment pair on `(staff)/attendance`; the section switcher sits on the shared title row and opens a native sheet (selection rides `router.setParams`). Summary reads `attendance.summary` (yearly, per-section): a year card (hero average, coverage bar of marked vs working days, mid-year footnote inside the card), per-student rows with day buckets tinted by status, em dash + empty bar for no data, caution line when someone has no rows. (Owner review 2026-10-19, pass 1: the old "Not marked" tile counted students without rows, not days; rows no longer show a `3/311 days` fraction. Pass 2, "basic and dull": tiles replaced by the year card + coverage bar, tinted bucket fragments, STUDENTS label.) Panels stay mounted (`display:none` + a11y hiding) and remount per section (`key={section.id}`); the open segment survives a section change. Read-only callers get the same reads without editing affordances.

Walk: switcher with both sections; switch with Summary open; empty vs populated section; error → Retry → recovery (API stop); home per-section cards; card tap opens that section; cold start → first section, Mark. The account-switch bug from the pre-chunk-2 walk is fixed in `apps/mobile/src/lib/auth.ts` (purge the plugin's cached `_session_data` after a successful sign-in; `logout()` reuses the same key sweep). Walk-environment corrections (eth0-down is not an offline cut on this AVD; clock-restore cookie expiry; QuickBoot stale state) and the demo data seeded for the switcher (section 6-B + Rohan Verma) are recorded in the plan's walk record.

Chunk 3 (built + walked 2026-10-20): gear on the Attendance header → Manage hub with live subtitles; Calendar (month stepper clamped to the session, day override sheet with five day types + reason, generate with gap-fill only and the server's count); Marking policy (Daily/Period-wise, conditional rule + threshold, late window, Add-periods caution); Periods (sequence-ordered list, pushed editor with native time pickers + homeroom). Walk findings: a class teacher sees the gear but her school-level day/policy saves are refused by scope (“You don't have permission…”), while her own section's periods are writable; a duplicate sequence surfaces the generic CONFLICT copy; periods have no delete endpoint in v1 (walk rows removed by SQL). Demo restored: policy daily/homeroom/NULL/15, walk periods deleted by id, 6 Mar working with reason null, 15 Jun weekend, clock un-pinned (`auto_time` 1). Committed locally (`aeb9608`–`a15f0d5`). Next: homework Step 4; admission-slice F1 decision (no front-office role) still pending; period delete + subject/teacher pickers when the timetable slice lands. iOS is parked by owner decision (2026-10-20).

**ATTENDANCE E2E (MAESTRO, ANDROID) — BUILT, GREEN TWICE, COMMITTED LOCALLY (`cdcbc8b`, `060f7fb`; owner review next).** Harness at `apps/mobile/e2e/` (`run-android.mjs`, three flows, README); run `pnpm e2e:android` from the repo root with the emulator + API :4000 + Metro :8081 up. It resets demo-trust, seeds, pins the clock to Fri 6 Mar 2026, clears/reconnects the dev client, runs (1) class-teacher mark→save→summary, (2) subject-teacher permission split, (3) admin calendar/policy/period writes, then checks Postgres via `@repo/db verify:e2e`; the clock and animations restore in a `finally`. Two consecutive full runs passed 2026-10-20 (artifacts under `apps/mobile/.expo/e2e/`). Plan + commit list: `.kilo/plans/2026-10-20-mobile-attendance-e2e.md`. Building it exposed and fixed real `reset:demo` gaps: the whole homework/assignment domain was missing from the wipe (plus the `student_assignments.current_evaluation_id` cycle, storage/photos/templates/public-site rows, and cross-org role/audit rows), and a failed wipe left the append-only ledger trigger dropped — the trigger now restores on the failure path too. The reset fix (`cdcbc8b`) and the harness (`060f7fb`) are separate commits.

**MOBILE DESIGN GATE PASSED (2026-10-18).** The production shell + teacher attendance slice landed in the commits above; iOS is parked (2026-10-20).

The Windows native-build blocker is solved (full record in
`.kilo/plans/1791972469955-mobile-step0-foundation.md`, section “Native build
resolution + device walk”): CMake `OBJECT_PATH_MAX=255` +
`CMAKE_SUPPRESS_REGENERATION=ON` are now injected in-repo by
`apps/mobile/plugins/with-cmake-path-limit.js` — **`expo prebuild --clean` is
safe again** (re-run 2026-10-17; regenerated android/ rebuilt green, 475
tasks, app booted — w25) — plus `.npmrc` `virtual-store-dir-max-length=12`,
and `EXPO_NO_METRO_WORKSPACE_ROOT=1` persisted in the committed
`apps/mobile/.env` (no shell variable needed; root `.gitignore` has an
exception for that file; entry.bundle 200 verified). Full local
`expo run:android` build + install green; dev client + LAN Metro + API walked
on emulator-5554; screenshots in `apps/mobile/.expo/walk/` (w01–w21 walk,
w22–w25 fix re-walk + post-prebuild boot; gitignored).

The walk's three findings are fixed and re-walked on device: **(1)** the
post-sign-in redirect race — root cause is `@better-auth/expo` only notifying
(not setting) the session atom after sign-in; login's guard now routes any
settled session (armed → `/change-password`) and sign-in settles the session
via `refetchSession()` (bounded 4 s) before navigating; **(2)** network error
copy — `looksTechnical` now covers native transport strings; **(3)** a 15 s
`withTimeout` (AbortController) wraps every better-auth call
(`lib/with-timeout.ts` + unit tests, mobile suite 21/21). Evidence: w22 armed
sign-in → change-password; w23c API-down → friendly copy within ~15 s (was
~2.5 min); w24 retry → staff home. Mobile lint now actually runs (`expo lint`
had half-configured itself; `eslint` + `eslint-config-expo` added,
`_layout.tsx` ref-during-render fixed). Demo admin at seed state
(`Password123!`, flag false, 0 sessions); temporary tooling deleted.

The Step-0 foundation is committed (3 commits: auth, repo tooling, mobile).
Design gate, in order: **(i)** the three-direction visual probe (register /
blackboard / assembly) was rendered and scan-clean, but the owner **rejected
themed directions for staff screens** (2026-10-17): "no flashy eye catching
theme for admin side screens". Record + rejected trail:
`docs/design/mobile/prototype/DIRECTION.md`. **(ii)** The first utility pass
("console in your pocket": `prototype/admin.html` accent frame + `prototype/
flows.html`, 8 flow frames) was **also rejected 2026-10-17**: "this is not
mobile app. this is simply web app ... single color that too brown". Reading
accepted: web tables in a phone frame — no cards, avatars, tiles, pills,
sheets or materials. Both passes kept as the rejected trail; the 8 flow
states/copy decisions survive. **(iii)** v3 native rebuild: the owner **approved** the direction 2026-10-18
("good, it has improved a lot. the design is good.") with the attendance
interaction re-cut on their feedback: tap a row toggles present / absent,
long-press opens the five-status sheet, "All present" / "All absent" bulk
pills + gesture hint. The set is now **6 frames** (`prototype/native.html` ->
`prototype/shots/native/`: home, mid-mark, sheet, saved, fee find, collect;
scan clean, three intended hue warns on the attendance frames). The new
"saved" frame (green "Attendance saved" bar + Edit, replacing the CTA) closes
the attendance journey. **Gate closed.** Build next: production shell (tokens,
primitives, role-aware tabs Home / Attendance / More via JS tabs, staff home)
then the attendance slice as real screens (emulator walk per slice) — plan:
`.kilo/plans/2026-10-18-mobile-shell-attendance.md`. Remaining flow states
(timeout, admission form/result) re-render when their slices reach design.
**(iv)** Journey briefs read; decision **F1** (front-office credential: VP
lacks `enrollment:create`, no front-office role exists) still needs the
owner's call — blocks the admission slice only. Offline stance: no objection
at the gate; attendance builds online-only with visible failure copy
(ADR-043). Half-day tile / day-picker pattern / subject-teacher home copy /
read-only hint are recorded build-time questions in the slice plan. **(b)** iOS
walk at a Mac/EAS gateway — deferred (verify `EXPO_NO_METRO_WORKSPACE_ROOT` on
the first EAS build — `eas.json` `env` is the lever if the worker needs it). tRPC link
timeout deliberately deferred (query-cancellation signals need combining;
AbortSignal.any support on Hermes 0.86 to verify — recorded in the plan).

**MOBILE PLAN + AGENT CONTRACT REVIEWED (2026-10-13) — ADR-043 + `docs/MOBILE_PLAN.md`, no app code.**
Audited the actual staff route tree and mapped every workflow to a mobile phase
or an explicit web-only public surface. Added root-agent rules against porting
web UI, requiring task-first wireflows and state design, owner review of three
native prototype journeys before shell work, and phone/device walkthroughs
before a slice is called complete. Added the Expo client boundary and
runtime-schema gate, SDK-pinned navigation, role-aware IA, and release QA
guidance. Re-audit corrected the Expo UI list guidance against current Expo
docs, made a development build the normal project baseline, replaced the
unsupported “Expo recommends no snapshots” claim with a project-specific
testing policy, and marked online-first behavior as an owner decision to
validate for attendance/photo capture. Owner explicitly deferred the public-site
editor/admin preview from mobile; keep it on web and do not block family work
on it. Step 0 is now bounded to Expo workspace/dev build, auth and route shell,
typed tRPC plumbing, `me.get`, and a session-persistence proof; no domain CRUD.
Next: execute `.kilo/plans/1791972469955-mobile-step0-foundation.md`. First
create the three phone-sized prototype journeys in `docs/design/mobile/` and
get owner review before locking the production shell; record the web-logic
reuse audit, resolve schema import graph/SDK setup, then build and walk through
staff login → persisted session → `me.get` on iOS and Android. This planning
chunk created the Kilo work order only; no app implementation or tests were
run.

**HOMEWORK / ASSIGNMENTS — BACKEND COMPLETE ON `feature/assignments` (2026-10-03, ADR-039). 6 commits, backend-only per owner instruction. The whole 26-table domain (06+07 reference SQL) is served: slice A (settings, rubrics, lifecycle, submissions, evaluations, comments, acknowledgements, family door) and slice B (question bank, snapshot, attempts, AUTO-GRADING with reveal policies, teacher manual grading).**

Namespacing: the tRPC namespace is `homework.*` / `portalHomework.*` — `assignment.*` was already the teaching-assignment layer (a different domain). Authz: two new actions, `homework:grade` (subject-gated like marks:create) and `homework:comment` (NOT gated — conversation, not subject content); settings + rubrics ride `school_settings:read/update`. **Existing orgs need `pnpm db:seed` (the A-025 permission backfill) + a Redis auth-cache invalidation before the new routes answer for non-org_admin roles.** Migration 0026 (26 tables) — drizzle-kit emits uncast text[] defaults for enum arrays; 0026 carries the `::assignment_submission_type[]` casts, keep them if regenerated.

Proofs: 22 integration tests in `packages/trpc/src/integration/homework*.integration.test.ts` (15 slice A + 7 slice B): settings merge semantics, publish resolution + per-day/weekend caps, tenancy, versioned submissions with late/refusal logic, parent-vs-student author roles, append-only evaluations + denormalisation, revision snapshots, comment-thread privacy, bank validation, snapshot locking on first attempt, the ANSWER-KEY boundary (student views carry no is_correct/correct_answer/explanation), auto-grader correctness per question type, reveal policies, manual-grading finalization. Gates at commit: check-types 8/8, lint 0 errors, unit green, check:builders, check:openapi (40 homework routes of 230).

**Fixture warning for the next agent:** the authz world's 6-A roster is pinned EXACTLY by three authz tests — the homework fixture deliberately adds NO students/enrollments, only run-scoped portal-access rows against the world's owned student. Keep it that way. Also: the integration suites mutate `assignment_settings` rows on class6; the homework suite re-arms and resets them, but a crash mid-suite can leave the per-day cap armed (publish refusals in later runs) — rerun the homework suite to reset.

**HOMEWORK SWEEPER COMPLETE (2026-10-03, ADR-040).** The time-driven half of the domain: scheduled publishing (reuses publishAssignment; per-tick batch cap; refusals retried without poisoning siblings) and the Missing sweep (only assigned/in_progress rows of PUBLISHED/CLOSED assignments past effective_close_at; cancelled + backfilled excluded; human decisions never overwritten; grantExtension revives a just-missed row). Idempotent set-based UPDATEs, DB clock, Redis-lease mutual exclusion (NOT advisory locks — this Postgres sits behind a transaction-pooling proxy where session state is not per-client; probe-proven), /health heartbeat, HOMEWORK_WORKER_DISABLED default-on for tests. 9 integration proofs in homework-worker.integration.test.ts. Next: summary aggregation (slice 2 of the worker), then the mobile app.

**SMOKE DONE + a real catch (2026-10-03, same day):** a 17-check homework section now runs in `pnpm smoke:authz` over real HTTP (settings permission matrix, principal-forbidden create, subject_teacher create/publish/grade on their own pair, foreign-section refusal, the family door end-to-end incl. attempt lifecycle, and the ANSWER-KEY boundary pinned at the transport layer). It caught a design flaw: row-addressed subject-gated mutations owner-resolved to the SCHOOL node, which a section-scoped teacher can never cover — they now gate at the SECTION node like exam marks.save (the service still owns row tenancy; foreign ids stay NOT_FOUND via new errors.ts mappings). Smoke: 230/241 — the 11 failures are PRE-EXISTING drift (student.list ×8 + the portal-revoke flow ×3), verified against a stashed baseline; not this feature's.

Deliberately deferred (recorded in ADR-039 §6, do not silently absorb): student_assignment_summary aggregation, the background worker (Missing sweep, scheduled publishing, due-soon reminders), recurring series, multi-section targeting at the router (table supports it), elective backfill (needs student_subject_enrollments), group projects, bank item editing (create/retire only), seed demo data, and ALL web/mobile UI — the owner said backend only. The natural next slice is the staff UI (assignments hub + grading grid) and the portal/mobile homework screens.
**GUARDIANS — PARENTS' CONTACT TRUTH (2026-10-02, ADR-037 follow-up).**
Committed on `feature/family-guardians`: contracts vocabulary, `guardian.service` (dedupe, primary rules, phone-correction link moves, toggle/detach revocation, shared-household safe) + 8/8 integration, `guardian.*` router (student:read/update, row-addressed `id` convention) with OpenAPI. Browser-proven on live dev: add → pending link + badges; the `id`-vs-`studentId` builder mismatch that broke the first UI attempt is fixed and covered.
**MIGRATION CUTOVER DONE (dev): 10 legacy slug users stripped to digits (0 merges, sessions revoked, passwords preserved); legacy `activate/reset/changePhone` stack + slug fallback + school picker deleted end-to-end (service/contracts/router/errors/web/seed/e2e/smoke rewritten to the claim lifecycle).** Verified: check-types 8/8, lint 0 errors, unit green, integration claim 10/guardian 8/staff 27, HTTP 8/8 over the wire, family e2e green phone-only. Smoke's portal block rewritten but full smoke is unrunnable — `reset:demo` is broken by the photo slice's FK (`student_photos`, owner's file, untouched) with consumed dues; enrollment FAILs predate this work.
Web UI (guardian card, admission phones, password-free dialog) done and browser-walked — uncommitted for your review, nothing merged. Plus uncommitted: stepped family login (phone → server-routed password/first-claim, claim auto-signs-in; e2e walks the password branch, account-status shapes verified live). Browser-tested 2026-10-02: setup branch end-to-end (wrong trio → uniform refusal, correct → Rohan's real report card, no forced gate), wrong password → generic error, residue locked + removed.

**ID CARDS — TWO-SIDED CARDS ON `main` (2026-10-01). `fae1321`, gates green, designer round-trip browser-verified.**

The template row gains nullable `backCanvas`/`backElements` (migration
0025; absent = single-sided, nothing breaks). The design doc's `back` has
the SAME shape as the front — data-driven backs (back QRs bind the
student). Designer: Front/Back switch, Add/Remove back side, per-side
backgrounds, element mutators route to the active side, stock properties
(size/orientation/radius) write to BOTH sides. Print: back pages on the
reverse of each front sheet with the duplex math — long-edge mirrors
COLUMNS (r,c)→(r,C-1-c), short-edge mirrors ROWS (r,c)→(R-1-r,c) — empty
slots keep grid positions as cut-guide cells; live preview shows back
sheets with a Long/Short flip selector; the copy DEMANDS a one-sheet
alignment test before a full batch (every printer feeds differently — a
wrong back pass is real money). Gallery publish/clone carry the back;
clone byte-copies back assets like the front's. **Verified: add → save →
reload (persists) → remove → save → front-only restored.** The user must
physically test duplex alignment on their printer before trusting a
full batch.

**ID CARDS — OFFICE-POLISH PASS ON `main` (2026-10-01). 2 commits, gates green.**

`a9edb72` + `562333d`: **Print class set** (one click: filtered roster →
default template → print sheet, via flushSync so the sheet renders the new
selection before the dialog), **persisted print gap** (localStorage,
clamped 0–20), **print-run session restore** (template + selection survive
navigations via sessionStorage — the designer's new **Save & close** lands
the operator back on their workbench), and **template soft-close**
(`idCard.template.close`, manage-gated: status inactive, refused with
wording for a school's default; `listTemplates` filters active — hard
rule 2, printed cards outlive the design). Also answered for the owner:
the single gap field is deliberate (both gaps are the same cutting
tolerance; split only if a school asks).

**BULK PHOTO UPLOAD — COMPLETE ON `feature/id-cards` (2026-09-29). 4 commits, gates green.**

`/students/photos` (nav "Photo upload", gated `student:update`): a workbench
that uploads a whole class's photos in one pass. Two modes over one review
grid — **SECTION**: order-based (drop the photographer's folder in; photos
sort by capture time or filename and map to the roster in roll order, no
renaming) and **REGISTER**: filenames are admission numbers, matched via the
new `student.byAdmissions` read (strict cover, school-clipped, active only —
proofs: in-org match, foreign-org admission invisible, empty in/out).
Nothing uploads until the operator confirms the matches; uploads run
SEQUENTIALLY through the ordinary `uploadPhoto` mutation (same 512KB cap,
same allowlist, same replace-cleanup) with per-photo results and
retry-failed-only. Zips unzip client-side via fflate (200MB cap, image
extensions only, nested folders flattened to basename). HEIC files are
detected at decode and flagged with the camera-setting fix, never silently
dropped. Storage note: everything lands in ADR-038's `storage_objects`
until the R2 driver lands; the owner confirmed pointer-not-URL (no table
rewrites on provider switch) and asked for NO bulk-audit row.

**NEXT:** print-entire-class one-click, template soft-delete, persist the
print gap, designer undo. The id-cards feature is owner-demoed and stable.

**ID CARDS — LIVE SESSION PASS COMPLETE ON `feature/id-cards` (2026-09-29). 4 commits, browser-verified. The branch is 24 commits, unpushed.**

The owner click-tested the feature live; this pass fixes what they hit and
rebuilds the print surface around their feedback:

1. **`349e5ab` — THE NAME BUG + QR + designer pass.** The binding catalog
   said `studentName`; the card payload's field is `name` — **every card
   printed an empty name line** (including all prebuilts). `resolveBinding`
   translates, and now exists ONCE (card-canvas had a private copy). The QR
   encodes `{origin}/students/{id}`. Designer: scale-to-fit on BOTH axes
   (a portrait card fits by height — width-only fit made the owner zoom to
   50%), the canvas column is STICKY (properties scroll, card doesn't), the
   selected element's editor jumps above Card settings, Card size (mm)
   inputs + corner-radius (card, mm) and per-element border radius (%).
2. **`9cde1d6`** — the contract fields for that rounding (jsonb, backward
   compatible).
3. **`b95f150` — the sectionless-student fix the owner's testing caught:**
   cardData inner-joined sections, so a student enrolled but not yet
   sectioned appeared in the roster yet produced NO card. Left join.
4. **`5c22f4f` — the print-run workbench.** The page is two tabs (Print run
   / Templates, a proper top switcher). Print run: students LEFT (real list:
   initials avatar, name, section · roll meta, selected-row highlight,
   65vh scroll), live FULL-A4 preview RIGHT with the same grid math and
   gap as the print sheet; Gap is operator-editable (0 = edge-to-edge) and
   the columns/rows math uses the exact gap. Pickers show names, not
   uuids (Base UI SelectValue needs a label resolver — three times now).
   Templates tab: own templates render preview thumbnails like the
   starters/gallery. Dark mode no longer prints a dark PDF (print media
   forces white stock at the root).
5. **Gates:** check-types 8/8, lint 0 errors, idcard integration 11/11
   (full suite was 220/220 pre-pass; nothing since touches other domains).

**NEXT (owner-agreed priorities):** bulk photo upload (zip → match by
admission number → review grid → batch through the existing
`student.uploadPhoto` — the #1 adoption blocker), print-entire-class
one-click, template soft-delete, persist the print gap, designer undo.
Storage note for bulk photos: ADR-038's DB-backed driver holds everything
in `storage_objects` (bytea) until the owner's R2 account lands; the
upload path is the same seam.

**ID CARDS — SLICE 2B (DESIGNER) COMPLETE ON `feature/id-cards` (2026-09-29). 2 commits, all gates green. The feature is functionally whole.**

**Owner-feedback usability pass (same day, `4562252` + `457c06a`):** the
canvas is now SCALE-TO-FIT (ResizeObserver, capped 2.5× — the fixed 4×
overflowed every viewport and the owner had to zoom to 50%), the stage has a
checkerboard + ring/shadow so a white card is visible in light mode, the
designer renders CardBackground (the background printed but was invisible
while editing), the canvas schema gained optional `widthMm`/`heightMm` (absent
= CR80; jsonb, no migration), the settings panel has Card size inputs, and
uploading a background FITS the card to the image's aspect (long side 86mm;
`setBackground` preserves dims, orientation swaps them, the print grid derives
its columns/rows from the template's real size). Browser-verified in light
mode with a seeded gradient background; size save round-trip proven in the DB.

1. **The designer** — `/students/id-cards/[templateId]/design`: scaled canvas
   sharing `card-canvas.tsx` with the print page (design ≡ print, one
   renderer), pointer-drag move + resize + arrow-key nudges, per-element
   property panel (data binding, literal text, font, alignment, visibility),
   field palette, canvas settings with background/logo upload through the
   ADR-038 seam (`idCard.template.uploadAsset`, manage-gated). Dirty-bar
   saves through `template.update`; `use-template-designer.ts` owns the
   interaction state.
2. **The community gallery** — `gallery.list` is the domain's ONE deliberate
   platform-level read (published designs only: name/orientation/canvas/
   elements — no org ids, no student data; unparseable rows skipped);
   `gallery.clone` copies a published design into the caller's school as a
   PRIVATE row and **byte-copies every referenced asset into the cloner's
   org, rewriting all refs** — so the serving route's per-org membership
   rule never opens. Publish/Unpublish on own templates; Gallery tab in the
   picker with clone; build-from-blank flow (orientation choice → empty
   canvas → designer). Integration proofs +2 tests: gallery visibility,
   clone ownership + asset-rewrite guarantees. **220/220 integration,
   check-types 8/8, lint 0 errors, builders + openapi clean** (REST:
   `GET /id-cards/gallery`, `POST /id-cards/gallery/clone`).
3. **Ops note (hit in live testing):** a NEW permission is invisible to an
   org seeded before it existed — run `pnpm db:seed` (A-025 backfill) AND
   invalidate the org's Redis auth cache (5-min TTL) or wait it out. The
   seed's backfill reported `+6 permissions` for demo-trust when id_card
   landed.

**ID CARDS — SLICE 2A COMPLETE ON `feature/id-cards` (2026-09-29, ADR-038). 10 commits, all gates green.**

The backend + print surface for per-school customizable student ID cards. What landed, bottom-up:

1. **ADR-038 + storage seam** — `packages/services/storage.service.ts` with a
   driver interface (`put/get/delete`); driver A is `postgres` (bytes in
   `storage_objects.data` bytea), driver B (`r2`) is declared-not-built and
   fails loudly until the owner's Cloudflare account exists. **Object URLs are
   stable app routes** (`GET /api/storage/:id`, session-authenticated,
   membership-checked via `getForUser`) — the R2 swap is copy-bytes + env
   flip, never URL churn. Uploads ride tRPC as base64 (2MB cap, image
   allowlist); the web client is the only place bytes are resized
   (~300×400 JPEG).
2. **Schema 0024** — `storage_objects` (org-owned), `student_photos` (one per
   student; replace upserts the pointer and deletes the replaced bytes),
   `id_card_templates` (school-scoped, `orientation` + canvas/elements jsonb,
   one-default partial unique index, `isPublished` flag awaiting 2b's gallery).
3. **Templates as data** — a template is canvas (orientation, optional
   background asset) + positioned elements (text with a card-data binding,
   photo, QR of the studentId, logo), percent-geometry so any arrangement is
   representable. Four prebuilt starters ship as web constants; "adopt"
   clones one into an owned row (per-school name unique).
4. **Procedures** — `idCard.template.*` (reads `id_card:print`, writes
   `id_card:manage`), `idCard.cardData` (tenancy-filtered, no-widening),
   `student.photo/uploadPhoto/removePhoto` (riding `student:read` /
   `student:update`). Web: `/students/id-cards` (pickers, multi-select,
   template gallery, preview, A4 print CSS with cut guides, client QR) +
   photo card on the student detail page. Nav entry gated `id_card:print`.
5. **Proofs** — new `idcard.integration` 9/9 (tenancy incl. sibling-branch
   invisibility, one-default invariant, adopt-clone, cardData no-widening,
   storage round-trip, serving-route membership); **fixed en route: the
   portal-claim suite now builds a PRIVATE RUN-KEYED WORLD** (the exam
   suite's pattern) — it previously left ACTIVE students in the shared authz
   world, so its claims raced the authz suite's exact registry pin whenever
   vitest ran files concurrently. `world.ts` exports the find-or-create
   helpers for exactly this.
6. **Gates:** check-types 8/8 (incl. the re-run the login-overhaul entry
   asks for), lint 0 errors, unit green, integration 218/218 (the one
   registry failure was the race above), check:builders + check:openapi
   clean. The owner-local ngrok/CORS files remain uncommitted as always.

**NEXT — SLICE 2B (the designer):** edit an adopted template in-browser
(drag elements, property panel, field palette), publish-to-gallery +
clone-across-schools, build-from-blank, template picker management UI. The
render model (`features/id-cards/template.ts` `parseTemplateData`) and the
`idCard.template.update` procedure are the seam 2b builds on — no backend
work expected.

**LOGIN OVERHAUL — GLOBAL PHONE IDENTITY, COMMITTED 7x (2026-09-29, ADR-037).**
Owner-approved plan, on `feature/id-cards` for review (unpushed):

1. **Identity + schema** — ADR-037 (global 10-digit `user.username`, claim-not-handoff, pending links, rate-limit only, no OTP/blocklist/fee-step-up; future `name+digits` shares the column, no prefix) + claim/verify/ensure/revoke/status contracts.
2. **Services + authz** — `ensureLink` (staff links phone, pending, guardian-gated via `canAccessPortal`), `claim` (first-claim sets password + activates trio matches; forgot re-sets + revokes, uniform refusal), `verifyLink` (nth-kid, no password touch), `revokeLink` (flag + `role_revoked` audit until a dedicated action migrates), `linkStatus`; staff `createLogin` refuses email-less records; new error wordings. No authz change needed (ownership already spans orgs; pending hidden by `isActive`).
3. **API surface** — public `POST /api/portal/claim` (Express, own hourly limiter, uniform 400s; lives outside tRPC so routers/ stays gated per check-builders) + `portalAccess.ensureLink/status/verifyLink/revokeLink` with OpenAPI meta.
4. **Web** — staff login card states the sign-in email + email-less guard text; family login tries phone-first, legacy `slug-phone` second; school box optional. Family dialog reworked: Links tab (live status with pending/active + credential badges, link-a-phone, revoke behind consequence confirm); legacy password tabs retained for pre-migration slug rows.
5. **Proofs deferred, deliberately:** seed/smoke/e2e fixtures untouched (existing slug-login suites keep passing); migration runbook in ADR-037 (normalize → merge → backfill `guardianId` → one claim-reset) is a follow-up with staging dry-run. Dedicated `portal_access:revoke` permission/action + guardian-contact CRUD + app claim screens also follow-ups, recorded not silent.
Gates run: `check-types` 8/8 green at commit time, `lint` 0 errors, `check:builders` + `check:openapi` clean (4 new routes listed), unit green.
Proofs: new `portal-claim.integration` 10/10 (uniform refusal incl. byte-identical oracle, sibling pending, cross-org merge, forgot kills sessions + audits, revoke + tenancy, guardian gate, idempotent re-link); `staff.integration` 27/27 (fixtures moved to email-carrying records + new email-less refusal pin); `authz.integration` 93/93, `fees.integration` 53/53, exam files green in the full run (192 passed, only the staff file failed pre-fix); family e2e green live (caught + fixed a real race: ungated submit beat the slug resolver — submit now awaits it, spec pins slug-visible first).
⚠️ Tree went red mid-session under an unrelated concurrent edit (ID-card slice: untracked `trpc/id_card.router.ts`, `api/storage.ts`, dirty `authz/permissions.ts|defaultPermissions.ts`, `trpc/student.router.ts` photo hunks — `check-types` fails only there). None of this commit's files carry errors; re-run the gate once that slice compiles.

**STUDENT FEE STATUS MATRIX UI (2026-09-24) — web/navigation pass.**
- Added `/fees/matrix` with a simple Status-only matrix as the default, an optional detailed amount view, shared filters/sort, a compact sticky student identity column, a dedicated opening-balance column, responsive student cards, accessible month detail Sheet, and truthful payment/timing states.
- Registered Status matrix immediately after Overview in both fee navigation surfaces; matrix data reads use `fee_report:read` and all fee money/setup refresh sets invalidate matrix list and cell reads without optimistic updates.
- Verification: web `check-types` passed; web unit tests 93/93 passed; web lint 0 errors with 25 pre-existing warnings. Playwright walked the authenticated desktop matrix, server search, monthly fee-head Sheet, and 390px mobile matrix/Sheet with zero console errors.

**MERGED TO MAIN (2026-09-16) — exams + staff review fixes, 6 commits, full green on a clean DB.**

A full-branch review found 4 blockers + 13 majors across `feature/phase5-exams`
(37 commits) and `feature/staff-management` (stacked, +19). Fixed in 6
one-concern commits on top, then collapsed staff → phase5 → main (all
fast-forwards, HEAD `4e68c81`):

1. `68b2aef` results integrity: pass-mark snapshot, published-recompute guard,
   atomic `applyRevision` (+2 integration proofs).
2. `43d18f8` results maths: weighted term grade points, upper-wins boundaries,
   multi-exam card flags (+property tests + second-exam flow).
3. `b5cfa1a` security: term-grade binding, SENSITIVE gaps, LIKE escaping,
   passCriteria/cards resolvers.
4. `6c42213` lifecycle: mapping-end guard, exam-edit freeze, `marks.unverify`
   (option A), error wording.
5. `d0b4977` infra: honest publish counts, hundredth-exact averages, turbo env
   passthrough, e2e admission self-cleanup.
6. `4e68c81` staff batch (on `fix/staff-batch`, merged): reactivate, login
   adoption, editor wipe guard, holders tenancy (+26 staff proofs).

Clean-DB proof on `main` after `reset:demo` + `db:seed`: check-types 8/8,
lint 0 errors, integration 187/187, **smoke 220/220**, **e2e 15/15**.

Known deferred (not silent): eligibility N+1 (demo-scale fine); employment
audit trail (deactivate/reactivate unaudited — needs enum migration); e2e
counting journey dropped (term budget is single-use; integration covers it);
fresh-migrate `ADD VALUE` needs psql outside a txn (noted in `0020` header);
the 7 dirty ngrok/CORS/rate-limit files stay local-only, never commit them.
The rate-limit hatch they contain is dead under `pnpm dev` (turbo strips the
var) — `turbo.json` now passes it through for when the hatch itself lands.
Full issue list: `review-staff-exams.md` (temp dir, not in repo).

**THE ROLES AREA — its own screens (2026-09-14, on `feature/staff-management`). The permission editor moved out of the staff detail page.**

The owner called the IA: the matrix is an ORG-level configuration object and
was buried at the bottom of every staff page — unreachable for a role with
no holders. Now: **`/roles`** lists all eight roles ALWAYS (name, holder
names, permission count, Modified badge, the org_admin bootstrap lock) and
**`/roles/[roleType]`** is the role's home — the editor (same dialog
component) plus **`role.holders`**, the new who-has-this-power read
(contract → service → router, smoke-pinned both ways). The staff detail
page keeps only the person's own assignments (each now links to its role
page) and the login card; `RoleMatrixCard` is deleted. Nav entry "Roles"
gated `role_permission:read`, in the Administration group. Verified in the
browser (list, accountant detail, org_admin locked) — screenshots reviewed,
zero console errors. Gates: check-types 8/8, lint 0 errors, smoke 220/220
(+holders rows), e2e 15/15 (2 re-verified after the seed re-arm — the
family-login one-shot).

**⚠️ THE COMMAND PALETTE — the owner's WIP, partially swept into c348f85,
file set completed in its own commit after it.** My roles-area commit
staged the whole `app-shell.tsx`, which contained the owner's in-progress
palette wiring (Cmd+K + CommandDialog + the NAV_GROUPS restructure);
`cmdk`, `command.tsx`, and the five `?create=1` deep-link hubs were still
uncommitted — HEAD briefly referenced a component not in the repo. They
now land as one labelled wip commit so the branch typechecks standalone.
**The owner should review/reword/split that commit in their pass** — it is
their feature, unfinished by their hand. The seven ngrok/CORS files remain
untouched and unstaged, as always.

**PERMISSION EDITOR COMPLETE (2026-09-14) — on `feature/staff-management`, 3 more commits on top of the staff slice. ADR-036.**

The matrix is editable now, with two hard locks: **never the `org_admin`
role** (the bootstrap role — an org that can strip it can brick itself) and
**never a role you personally hold** (the owner's own rule — no
self-lockout; resolved from the caller's auth cache in the router,
expiry-filtered). Editing is BATCHED: `role.permissionUpdate` takes
`{ roleType, add[], remove[] }` — the UI collects checkbox toggles behind a
dirty bar and saves once, behind one blast-radius confirm. Every changed
permission writes its own audit row; a no-op save writes nothing; the
change ends with `invalidateOrgAuthCache` (per-user is not enough — every
holder is affected). `role.permissionReset` restores one role to the
defaults by DIFF only; `role.permissionDefaults` serves the grouped catalog
(resource → actions, by category) + shipped defaults as DATA — the web
never imports @repo/authz runtime code. UI: the matrix card gains Edit per
role (org_admin renders locked with the reason), "Modified" badges vs the
shipped defaults, a searchable grouped checkbox dialog with a dirty bar,
and Reset with its own confirm. Verified end-to-end in the browser (grant →
confirm → DB + audit row → reset → defaults restored, screenshots
reviewed). Gates: check-types 8/8, lint 0 errors, integration 175/175 (5
new editor proofs), smoke 218/218 (all editor rows + locks over HTTP), e2e
15/15.

One latent smoke bug found and fixed en route: the revocation experiment's
restore un-revoked EVERY historical grant of the principal, resurrecting
grants from earlier runs (a librarian grant left revoked came back alive
and made the next run's duplicate check CONFLICT). It now restores exactly
the row ids it revoked.

Known deferred (do not silently absorb): the self-role lock's UI is the
server's worded refusal (the client does not know the caller's roles —
exposing roleTypes on the active context would fix that if ever wanted);
permission history has no read UI (the audit table is the record).

**STAFF & ROLE MANAGEMENT COMPLETE (2026-09-14) — on `feature/staff-management`, stacked on `feature/phase5-exams` (exams still UNMERGED; at merge time: staff → exams → main, the nested fees precedent). The platform gap is closed: ADR-035.**

The slice shipped in 8 commits (b5636e8..a3d8c45):

1. **ADR-035** — staff logins are provisioned by the org: employment record
   and login are SEPARATE acts; provisioning = initial password +
   `must_change_password` (the portal's ADR-007 rider machinery, reused);
   `role_permission:update` and `staff:export` deliberately DEFERRED — the
   matrix is read-only, orgs run on the seeded defaults.
2. **Contracts + db** — `staff.contract.ts` (CRUD + login inputs),
   `role.contract.ts` (assign/revoke/matrix views); migration 0023 adds
   `staff_login_created`/`staff_password_reset` to the audit enum. NOTE: the
   hand-written 0021/0022 migrations had NO snapshot files, so drizzle
   re-emitted their content into 0023 — the missing snapshots were
   RECONSTRUCTED and 0023 reduced to the enum-only diff. If migrations are
   regenerated again, the chain is now sound.
3. **Services** — `staff.service.ts` (register CRUD, `getStaffOwnerId` B6
   adapter, createLogin/resetLogin through the `@repo/auth/credentials`
   seam, audit rows), `role.service.ts` (assign validates the grant's own
   facts — node in org, type match, staff-backed target, no duplicate live
   grant; revoke is a soft delete carrying the reason; EVERY act writes
   `authz_audit_log` and calls `invalidateUserAuthCache(target)` — the
   Phase 1 "audit table has no writer" debt is CLOSED).
4. **Routers** — `staff.*` (list/byId/create/update/deactivate/login/
   login-reset; logins gated `staff:update`, not their own permission) and
   `role.*` (assignments/assign/revoke/permissions). **`role.assign` is
   authorized against the TARGET node via `addressedBy: "id"`** — the
   caller must cover the node they grant AT. `role_assignment:assign/
   revoke` are SENSITIVE (fresh gate reads). principal + vice_principal
   gained `role_permission:read` (the matrix is part of the role-management
   job).
5. **UI** — `/staff` register (searchable, permission-gated, show-former-
   staff toggle) + detail page (profile card, Console login card with
   hand-off copy, Roles card with assign/revoke dialogs, the org's
   read-only permission matrix with the person's roles marked). Nav entry
   gated `["staff:read", "role_assignment:read"]`.
6. **Proofs** — seed gains the DEMO-00x staff world (DEMO-007 is the
   LOGIN-LESS provisioning demo; re-seed will NOT reset a login created for
   her — first smoke run provisions it, later runs skip); smoke 212/212
   (register read pinned per role ×8, grant→duplicate→revoke→audit over
   HTTP); integration 169/169 (staff suite: register tenancy, provisioning
   + audit, grant/duplicate/revoke/audit); e2e 15/15; check-types 8/8;
   lint 0 errors; browser-walked (screenshots reviewed, no console errors).
7. **Two fixtures worth knowing:** better-auth user ids are TEXT —
   `z.uuid()` on userId rejected every real id (fixed to `z.string().min(1)`);
   staff `dateOfBirth`/`dateOfJoining` are OPTIONAL (drizzle-zod makes
   `date()` columns required by default — a school hires first, fills in
   later).
8. **`/teacher-directory`** (the staffing picker on the academic router)
   still exists beside `staff.list` — different jobs: picker vs register.
   Left untouched deliberately.

Known deferred (ADR-035, do not silently absorb): role_permission:update
(editing the matrix), staff:export, invite-by-email, deprovisioning
automation on staff deactivation (the UI warns; revoke is explicit),
class/section-level scope picker in the assign dialog (data model supports
it; HR grants at org/branch only in v1).

**SCOPE DECISION — ADR-034 (2026-09-12): the student/parent surface is MOBILE-ONLY; the web app is staff-only.**
The web `(portal)` route group (login, results, print) is a stopgap —
keep it until the mobile app exists, then delete. Portal attendance/
fees slices and portal IA/notifications move to the MOBILE backlog
(their web stubs are placeholders). Backend portal layer is unchanged
and frontend-agnostic; `apps/mobile` consumes the same tRPC surface
when built. Staff-side Portal Access management stays on web.

**THE EXAM/RESULT FIVE — COMPLETE (2026-09-12) — UNCOMMITTED, awaiting owner review (they said don't commit).**
All five recorded leftovers landed in one pass, on top of the uncommitted
Phase 6b R2 fixes (class removal, inline papers editor, class-scoped
subject picker — see the entry below):
1. **Grade-only / term-assessment entry UI** — the term_grade pipeline got
   its screen: `/exams/grades` (nav "Term grades"), class → section →
   term pickers, the class's term_grade subjects as chips, the roster in
   roll order, grade + remarks saving on blur through the SAME subject
   gate as the marks grid (`exam.termGrades.save`,
   `staffProcedure("marks:create", { subjectGate: true })`; the input
   carries sectionId + subjectId for the fact check). Backend endpoints
   are NEW (`exam.termGrades.list/save` — the service existed unwired);
   the contract's `saveTermAssessmentInput` grew the gate pair. The seed
   gains a Personality (term_grade) subject + type mapped to Class 6 so
   the screen is demonstrable; the papers prefill and "Add subject" now
   filter to EXAM-mode subjects only (a term-grade subject must never be
   scheduled).
2. **Exam edit** — "More actions → Edit exam" (name, weight/count,
   negative-marking master switch; weight/count freeze is the service's
   worded refusal). Conformance pins it.
3. **Mapping end (ADR-033)** — supersedes the "no DELETE, ever" stance:
   `subject_mapping:delete` (principal), `assignment.subjectMapping.end`,
   guarded — a mapping with term-grade entries REFUSES (worded). Class
   curriculum rows gain Remove with a consequence-stating confirm.
   `reset-demo`'s wipe order fixed (mappings before subject_types) — the
   seed's first demo subject_types row exposed it.
4. **Per-component overrides** — the ComponentsDialog gains a grading
   scale picker ("this component gets its own independent grade", the
   reference SQL's ICSE case) and per-part negative marking (visible only
   when the exam's master switch allows it; create/edit dialogs expose
   the switch). Compute stamps the override grade onto
   `student_component_results.gradeObtained` (the column the schema names
   for exactly this) — integration pins A's 75/100 → "Star" with the
   subject grade untouched.
5. **Results typography pass** — "Class results" section heading, numeric
   columns right-aligned tabular-nums, muted empty/absent/exempt cells,
   grade centered, stats as label:value definitions with a class-average
   hero card.
Verified: check-types 8/8, lint 0 errors, units (86+80+35+89),
integration **154/154** (conformance 8/8 with the new pins), smoke
**189/189**, **full e2e 15/15** (the routes walk covers the new
/exams/grades page for every role), builders + openapi clean. Three
fixtures moved with the work, all deliberate: the smoke's Class 6
mapping counts 2 → 3 (the Personality mapping), the seed gives every
paper-sitting mapping a "Main" exam type (null-type mappings are
invisible to the papers prefill and the coverage gate — the journey
caught the prefill creating a Personality PAPER before the filter
existed), and `reset-demo` wipes mappings before subject_types. The
sign-in rate limiter was disabled locally for the smoke/e2e runs and
RESTORED — server.ts is back to the owner's exact working-tree state.

**PHASE 6b R2 — OWNER FEEDBACK FIXES (2026-09-12) — UNCOMMITTED, awaiting owner review (they said don't commit).**
Three catches from the owner's own click-through of the redesign, plus
what the re-test surfaced:
1. **Remove class never worked** — `schedules.save` replaces per class
   PRESENT in the payload, so an empty batch was a silent no-op. The
   contract gains `removeClassIds` (exam.contract), the service deletes
   those classes' rows under the same frozen/marks guards, and the
   conformance suite pins both the removal and the
   remove+save-in-one-pass refusal (worded in trpc/errors.ts).
2. **Editing a paper wiped its components** — found by the rewritten
   journey: the save was delete-all/insert-all, so ANY paper edit
   silently destroyed the parts (the prefill's Theory, a school's
   custom split, the lock). The save is now IDENTITY-KEYED
   (class+subject+section): surviving rows UPDATE in place — parts,
   lock, and ids persist; only vanished identities are deleted.
   Conformance pins "date-sheet edit keeps the 2 parts".
3. **The papers editor is now ON THE PAGE** (no popup) — ScheduleDialog
   deleted; draft/scheduled rows are inline inputs with a dirty bar
   (Save changes/Discard), per-class drafts survive chip hops, and
   "Add subject" offers only the class's MAPPED subjects without a
   paper (never the whole-school catalogue — the owner's third catch).
Also fixed en route: the add-classes component-chaining re-ran over
ALL exam rows (would have reset other classes' customized parts) — now
filtered to the classes just added; and check:builders false-positived
on `evaluateSubjectGate({ permission: "marks:create" })` (ADR-029a's
read-side check) — the scan now matches builder calls only.
Verified: check-types 8/8, lint 0 errors, units (86+80+35+89),
integration 151 (conformance 5/5 with the new pins), journey green,
builders + openapi clean, flows green — with two e2e-side finds that
were NOT exam bugs: the marking-flow spec's wheel diverter asserted the
diverted-to label wrongly (asserted `successor` where the taps land on
CYCLE[taps]; it bites on the fifth consecutive run) — fixed; and the
family-login spec is ONE-SHOT per seed (passing it changes the demo
family's password and clears must_change_password) — `pnpm db:seed`
re-arms it, re-run it after any seed. Working tree holds all of this
UNCOMMITTED for the owner's review (their instruction), on top of their
own ngrok/CORS files.

**PHASE 6b — EXAM DETAIL REDESIGN COMPLETE ON `feature/phase5-exams` (2026-09-12) — web-only, one commit.**
The owner walked the flow and redesigned it; this implements their brief
plus a UX pass (plan: `.kilo/plans/1789200000000-exam-detail-redesign.md`):
the exam detail page is now stage-aware — draft/scheduled lead with class
CHIPS and one papers table (no more stacked per-class cards); "Add
classes" replaces hand-adding every paper (each class's curriculum
mappings become prefilled rows — working-day dates, 09:30, 180 min — plus
one full-mark Theory part per paper, all editable through the ordinary
batch saves; `schedules.save` returning the created rows is what lets the
UI chain the default components). The readiness panel became "Results &
publication", exists ONLY from marks entry onward, and its checklist now
lives inside the publish confirm's consequence; the mislabeled "Compute
results" button (it was eligibility recompute) is now honest. One solid
next-action button per stage; back-moves/lock live in a "More actions"
overflow; ScheduleDialog rewritten from stacked fieldsets to a date-sheet
table; copy pass ("Papers", "Below pass mark", "Allow to sit"); client-side
date-overlap lint on papers (advisory). Two e2e-caught bugs en route: the
transition copy lost its from-state context ("Open marks entry" rendered
as the back-move label from `ongoing`) and silent raw mutations in the
prefill path (now the shared toasting hooks). Verified: check-types 8/8,
lint 0 errors, units green, FULL e2e 15/15 (journey rewritten: Add classes
→ prefilled papers → split Math parts → lifecycle → publish), screenshots
reviewed for draft/entry states. Still open from the exams list: grade-only
entry UI, exam edit dialog, mapping delete/end, section-scoped papers UI,
results typography.

**ADR-029 AMENDED (2026-09-11) — subject gate: permission + scope decide; only the teaching role is assignment-constrained.**
The owner found the original gate's collateral (an admin with
`marks:create` was frozen out of marks entry entirely, refused with a
misleading "record closed or moved" message) and superseded the design:
**ADR-029a** in `docs/DECISIONS.md`. New rule: any role other than
`subject_teacher` holding a gated permission passes under scope alone;
dual hats union (highest grant wins); the teaching role stays
assignment-checked with an HONEST refusal ("You are not the assigned
teacher for this paper"). The marks grid now carries a server-computed
`canEnter`/`canEnterReason` — read-only with a real explanation instead
of editable cells that refuse on typing. Principal + VP defaults gain
`marks:create`. Building it also fixed BUG-11 (the section picker losing
its options on every keyed grid refetch — grid.data blinked, the
picker's query blinked with it, Base UI reset the pick). Verified:
unit 35, trpc integration 151 (truth table re-pinned), conformance 5/5
(router-level truth table), smoke 189/189, journey green. One commit on
`feature/phase5-exams`.

**PHASE 6a (BUG HUNT) COMPLETE ON `feature/phase5-exams` (2026-09-08) — 3 commits, ready for owner review.**
The owner found core-flow bugs by clicking ("can't even create an exam")
that every gate was green through. Root cause: no suite sent UI-shaped
payloads through the real router (integration called services directly;
smoke tested authorization only; e2e walked mounts, not dialogs).
Phase 6a closed that hole — plan:
`.kilo/plans/1788702000000-phase6a-exam-bughunt.md`, full inventory:
`.kilo/plans/phase6a-bug-inventory.md`.

- **9772cde** — the conformance detector (every exam procedure through
  tRPC createCaller with UI-shaped payloads, real Postgres) + BUG-1..5
  (weightage contract, row-key omissions, the save-returns-empty tx
  race, ~25 worded refusals that 500'd, the subjectTypeId picker).
- **ea6f9d6** — the browser journey (`exam-lifecycle.spec.ts`: principal
  creates in the dialog → both papers → components → transitions →
  subject-teacher context enters BOTH papers' marks (wire-verified) →
  verification → publish; green twice) + BUG-6..10 (fresh-exam dead
  end, dialog row-wipe on refetch, a self-caught hooks crash, the
  roster/gate section conflation, the componentless-paper gate
  disagreement).
- **0e73d46** — the UI pass with BOTH skills loaded: the lifecycle
  track (the seven-state walk made visible) + status badge color map.

Ten real bugs found and fixed this phase (on top of the owner's own five
hardening commits 64afe9a..4af8f5e). Gates at each commit: check-types
8/8, unit 287, lint 0 errors, builders + openapi, conformance 5/5,
journey green. The sign-in rate limiter's local-only testing edit was
reverted — server.ts is byte-identical to HEAD before the merge.

**Next (recorded, not silently dropped):** grade-only entry UI (backend
exists), mapping delete/end (backend), exam edit dialog, section-scoped
papers + per-component overrides UI, hub/results typography follow-ups,
staff + role management (platform gap), exports, portal attendance/fees
slices.

---

**PHASE 5 COMPLETE ON `feature/phase5-exams` (2026-09-06) — ready for owner review & merge.**
Plan: `.kilo/plans/1788637674191-phase5-exams.md` — backbone-first (full
tested domain core before any UI; view endpoints designed only with their
screens). All chunks done: **D1** (ADR-032) → **B1–B7** (schema 0013–0019,
contracts, maths + property proofs, services, tRPC routers + portal door,
integration proofs, audit trail) → **S1** config screens → **S2** exams
hub + detail (batch editors, lifecycle, readiness) → **S3** marks grid +
verification (+ seed exam world, smoke 177/177, ADR-029 HTTP proof) →
**S4** results/publication/correction windows/card history → **S5** portal
cards, print pass, class set, attendance reports. Final gates: check-types
8/8, unit, lint 0 errors, check:builders, check:openapi, exams integration
8/8, smoke:authz 177/177, e2e 12/12, seed idempotent.

**✓ RIDER CLOSED — ADR-007 phone-credential provisioning (2026-09-06).**
The portal login stack landed: better-auth's username plugin (the stored
username is `{org_slug}-{phone}`; the user table gains `username`,
`display_username`, `must_change_password`, and `email` is now nullable —
migration 0020), a `@repo/auth/credentials` seam that is the ONLY code
outside better-auth touching passwords/usernames/sessions (better-auth's
own internal adapter does the work — hard rule 9), and the
`portalAccess.*` staff flows — activate (initial password +
must_change_password), resetPassword (flag + full session revocation),
changePhone (the credential change: audit row `portal_phone_changed` with
the reason, old username dead, every live session revoked). Each action is
its own permission (`portal_access:activate|reset_password|change_phone`,
principal by default). Smoke proves the takeover path closed over HTTP.

**✓ PORTAL UX COMPLETE (2026-09-06) — the family door exists.** The login
page signs a family in by phone (Family tab: school picker over the public
org resolver, remembered locally); `must_change_password` is enforced by
the (portal) layout redirecting to the forced change screen (better-auth's
/change-password clears the flag via the account-update hook); the
(portal) route group has its own shell with the owned children from
`me.get` (which now returns portal identity + the must-change flag), and a
family login that reaches the staff console is routed home instead of a
dead end. Staff administer the credential from the student register
(PortalAccessDialog: activate / reset / change-phone, consequences stated,
reason required). e2e walks the whole journey: phone sign-in → forced
change → published results. The portal's attendance and fees views are
honest "coming next" stubs — their slices are next. S2's recorded
stragglers also landed: terms UI on /sessions and the class curriculum
(subject mappings + teaching assignments + teacher directory) on the class
page.

**Known deferred (recorded, do not silently absorb):** best-of-N /
elective aggregation, supplementary flow, elective machinery
(student_subject_enrollments), CSV marks import, student_exam_results,
system_subject_catalog, custom card layouts, server-side PDF,
notifications/gamification, portal IA as its own route group with a child
switcher. See the plan's deferrals section for the extension points.

**FEES MERGED INTO MAIN (2026-09-05) — 172/172 smoke on main post-merge.**
The two piles were joined with a NESTED merge, not the previously
documented rebase: `feature/fees-ui` merged into `feature/phase4-fees`
(merge commit `42e306e`), then that into `main` (`bd10829`). The rebase
step was deliberately skipped — owner's call after review: the merged
main tree is byte-identical to the fees-ui tip that passed every gate,
the nested path preserves all 34 commit hashes, and it avoids rebase
conflict risk. Pre-merge hygiene the same day: the fees-ui history was
rewritten to strip the two vendored agent skills (ui-ux-pro-max +
vercel-react-best-practices, each duplicated under `.agents/skills/` and
`.zcode/skills/` — 296 files, 154,924 lines, deletions only vs
`backup/fees-ui-pre-strip`, which holds the pre-strip branch). `.gitignore` now excludes both skill dirs (uncommitted).
Fresh gates 2026-09-05, all green on BOTH branches: check-types 8/8;
unit 4/4 packages; integration 135/135; db:verify; check:openapi;
check:builders; fees-ui additionally lint 0 errors, smoke:authz 172/172
(after `reset:demo -- --yes` → `db:seed`), E2E 12 passed. Two known
transients, not code: `reset:demo` refuses without `--yes`; back-to-back
sign-in-heavy runs (smoke + E2E) can exhaust the Express limiter
(20/15min) and 429 — wait out the window and re-run. Payment-detail
instalment descriptions still need the server join (documented, UUID
fallback kept).

**THE FEES UI SLICE IS COMPLETE — `feature/fees-ui`, 11 commits, stacked
on `feature/phase4-fees` (which itself is the 20-commit Phase 4 backend,
also unmerged). The owner reviews BOTH piles via their Reviewer's-guide
entries: the backend's in
`.kilo/plans/1788307200000-phase4-fees.md` + the hardening plan; the
UI's in `.kilo/plans/1788440000000-fees-ui.md`, with the full
what-actually-happened record in
`.kilo/plans/1788440000000-fees-ui-report.md`. MERGED 2026-09-05 via a
nested merge (fees-ui → phase4-fees → main) — the rebase-onto-main step
described here originally was skipped deliberately; see the resume-here
at the top.**

- **What ships (UI0–UI10):** the Fees area — five permission-gated tabs
  (Setup / Dues / Counter / Payments / Ledger, the attendance-tabs
  pattern; `/fees` redirects to the first permitted tab; one nav entry
  via the new any-of NavItem permission); Setup (fee heads CRUD +
  retire, structures + lines + late-fee rules with the contract's money
  regex as field errors); the student fee profile card (assign →
  generate → concession → recompute, optional-fee subscriptions,
  opening balances); the DUES arrears view (grouped by student,
  per-student + grand totals, per-row Waive with the never-paid rule
  mirrored); THE COUNTER (student search → clamped allocation builder
  → derived read-only total → mode-conditional fields → receipt with
  the frozen late fee; idempotency key per attempt); Payments (list +
  the state machine detail: pending → clear/cancel/bounce, cleared →
  bounce/reverse/refund, terminal → records-kept note; reasons
  required; approve-tier hidden from the accountant — duties);
  Ledger (read-only, In/Out/Net) — plus `lib/money.ts` (the app's
  first money module: BigInt paise, en-IN ₹ formatting, 41 tests)
  and `copy.fees` (the area's whole vocabulary).
- **The money-UI rules that held throughout (the plan's three):**
  forms ARE the contracts (RHF+zodResolver on the exact @repo/contracts
  schemas — the wire regex enforces itself client-side); the UI never
  computes what the server owns (totals derived from allocations,
  late fees only ever displayed from the server's receipt, concession
  amounts toasted back, no optimistic updates on any money path); the
  state machine is encoded in the UI (illegal transitions do not
  render — corrected once when the E2E caught bounce-from-pending
  missing against the service's own preconditions).
- **The durable armor:** `e2e/fees-counter.spec.ts` (3 tests: cash →
  receipt; cheque → pending; admin bounce → dues re-open) + the
  accountant auth state in global-setup. **It caught two real UI bugs
  before landing** — the counter's premature "Nothing to collect"
  flash (query-race; now gates on isSuccess) and the missing
  bounce-from-pending (the classic bounced-cheque case) — both fixed
  in the same commit that added the spec.
- **Walks, all DB-verified (never the toast):** every chunk was
  walked in a real browser per role — heads created/retired,
  structure lines + late-fee rules, assignment + ₹1,320 concession +
  windowed recompute (three suspicion rounds cleared the backend
  completely — the "failure" was walk-tooling: native value setters
  for RHF dates), subscription + cancel, dues waived (waiver ledger
  row), cash ₹1,400+₹100-late-fee receipt, cheque pending, cleared
  cheque, reversal re-opening balances, ₹500 refund, opening balance
  + its paired ledger row, ledger In 5,601 / Out 2,500 / Net 3,101.
- **Verification surface (final full gate, all green):** check-types
  8/8; unit 256 (86 authz + 49 services + 32 trpc + 89 web — money lib
  added 41); integration 135 (93 authz + 42 fees); db:verify 119;
  builders + openapi green (100 endpoints, 36 fee — unchanged; the UI
  touches no backend); lint 0 errors (web warnings 18 → 15, BELOW the
  pre-slice baseline); test:e2e 12 passed (4 specs + fees-counter);
  smoke:authz 172/172 after `reset:demo → seed` (the UI's testing
  consumed the demo dues — the documented fixture path; the FINAL
  E2E run after the last reset re-drifts it again — run
  `reset:demo → seed → smoke` for a clean gate whenever needed).
- **Deliberately deferred (recorded in the plan's deferrals, not
  silently dropped):** late-fee rule edit/deactivate (no endpoint;
  sunset via effectiveTo), concession list endpoint, refund list
  endpoint (ledger is the read path), opening-balance payment path,
  duesListSchema.sectionId (unpicked), late-fee preview endpoint,
  surplus/advance, the student PORTAL fee view, E2E beyond the
  counter (walks cover the rest), receipt print CSS polish.

**Next:** Phase 5 exams per the roadmap (ADR-031's mapping rules are
binding), or the fees-deferral mop-up, or the housekeeping debt
(`/me` organization exposure) — owner's call. The webhook seam needs
only live keys + a signed caller for a real gateway.

**Phase 3 remains complete** — see its section below; the Phase 2
deferrals and the students slice's deferrals stand unchanged.

- **What ships (7 commits, U0–U6):** the students register (searchable,
  permission-gated), the admit dialog from the real contract schema, the
  student detail page with edit / SENSITIVE-gated deactivate / enrollment /
  first-section assignment; the attendance area under one nav entry with
  three tabs — Calendar (month grid, generate, day-type overrides), Mark
  (roster marking, pre-filled from the authoritative layer, the calendar
  gate rendered as states, the ADR-030 correction reason on past-date
  edits), Policy (the one-per-school form). Teachers finally have a landing
  surface: nav items are permission-aware, and a caller without
  `attendance:create` sees the read-only day view.
- **The frontend conventions that made it fast, now proven:** row types from
  `inferRouterOutputs`, forms from `@repo/contracts`, addressing per the
  use-branches rules (lists clip, creates name parents, row mutations
  address the row), per-permission degradation (a librarian's register
  renders with the Class column empty, not a failed screen).
- **Two bugs the browser walks caught, both fixed at the component level:**
  dialogs closed over refused submissions (hooks now return `mutateAsync`
  promises; pages close on success only), and `FormDialog` never called
  `preventDefault` — every non-RHF dialog silently reloaded the page on
  submit. Anything that mounts a plain-handler form must go through
  FormDialog's guard.
- **Verification surface:** `pnpm check-types` 8/8; `pnpm test` = 86 authz +
  44 web (the month-grid helper) + 32 trpc unit tests; `pnpm
  test:integration` = 93; `pnpm smoke:authz` = 158; `pnpm db:verify` = 72.
  Every screen was walked in a real browser (agent-browser) over HTTP with
  the seed logins; the read-only marking view is pinned server-side by the
  smoke matrix but not browser-walked.
- **Walk-tooling notes for the next agent:** native date inputs need
  JS-set values through CDP; agent-browser does not auto-scroll (a
  below-fold submit button silently eats clicks); toasts expire in ~4s —
  verify mutations in the DATABASE, not the toast.
- **Deliberately deferred, recorded so nobody assumes they shipped:**
  period MANAGEMENT screens (creating/editing periods — the marking screen
  already supports period-wise mode), attendance summary/report screens
  (the API and the generated percentage exist; reports land with the
  report-card phase), the student portal UI, guardians, E2E coverage for
  the new screens (the 4 existing browser walks stand).

**Phase 3 remains complete** — see its section below; the Phase 2
deferrals and the students slice's deferrals stand unchanged.

**2026-09-03, small schema decision (ADR-031):** `countsTowardResult` /
`isGradedOnly` moved from `subjects` to `class_subject_mappings` (migration 0009
copies existing values). The exam chain must read the mapping — it gets no
schedule-level override — and its phase obligations (snapshot at compute,
`isGradedOnly` flip guard once component results exist, pass-skip for graded-only)
are recorded in the ADR. When building Phase 5, `exam_subject_schedules` is
created WITHOUT the two override columns the reference SQL shows there.

**Phase 4 fees — backend shipped on `feature/phase4-fees` (20 commits),
the UI slice on `feature/fees-ui` (11 commits, stacked on it)** — see the
resume-here at the top for what shipped, the verification surface, and
what is deferred. Both piles merged into main on 2026-09-05 (nested
merge; see the resume-here at the top).

---

**Security review + test ecosystem (2026-08-26) is COMPLETE** — eight chunks, each a
separate commit. What changed and what it means for the next agent:

- **Verification surface (supersedes the counts below):** `pnpm check-types` 8/8;
  `pnpm test` = 86 authz + 38 web + 24 trpc unit tests; `pnpm test:integration` = 27
  real-Postgres tests over a tenancy-isolated fixture pair (`packages/trpc/src/integration/`);
  `pnpm smoke:authz`; `pnpm test:e2e`; `check:builders` (now ALSO fails on
  `gate:"overlap"` mutations — writes stay strict cover); `check:openapi`. CI runs the
  hermetic subset on every push/PR (`.github/workflows/ci.yml`); integration/smoke/e2e
  stay local until someone wires a Neon branch into CI.
- **Fixed:** corrupt Redis entries self-heal (evict + rebuild, shape-checked revives —
  `cache.ts`); infra failures on `/me`'s and the student track degrade to generic wording
  (`translateErrors` on all four builders; ADR-026 amended); rate limiting + helmet +
  trust proxy + explicit body limit in `apps/api/src/server.ts`.
- **Known trap, documented where you'd hit it:** Express 4 silently skips
  `app.use(/regex/, middleware)` mounts — the sign-in limiter's first version never ran.
  Predicate middleware only.
- **Accepted exposures (owner decision, revisit before portal launch):** `/me`
  memberships embed the FULL organization row (`panNumber`, registration number, address)
  for every staff member — prune `membershipSchema.organization` when convenient. No RLS:
  tenancy is application-level by design.

The authz API-shape refactor (ADR-027/028, chunks A1–A6 + B1–B7 + C) is COMPLETE.
Its plan and every decision record live in
`.kilo/plans/1787570451000-authz-api-shape-refactor.md`; the two new ADRs and the B1 amendment
are in `docs/DECISIONS.md`. New gated endpoints follow the five recipes in
`docs/CONVENTIONS.md` → "Staff procedure configuration" — that section is the lookup, not this
file.

(The "next up" framing has moved to the top of this file — Phase 2's order is
governed by the subjects-terms-enrollments plan, whose ledger and checkboxes are
authoritative.)

**Phase 1 authorization spine is in. Finish Phase 1 leftovers, then start Phase 2.**

`pnpm check-types` is green across all 8 packages. What exists now: the 9 foundation
tables + the 4 authz tables, `@repo/authz` in full, and `staffProcedure` /
`studentProcedure` wired into `packages/trpc`. `school.router.ts` is the worked example
of the whole vertical slice — copy its shape.

Verification surface as of the refactor: `pnpm test` = 56 authz + 38 web unit tests;
`pnpm smoke:authz` = 59 HTTP checks incl. the roles × procedures matrix;
`pnpm test:e2e` = 4 browser role walks; plus `check:openapi` / `check:builders`.

**The schema is now live on Neon.** `drizzle/0000_rich_tenebrous.sql` — 17 tables, 33
indexes, 26 FKs, 10 enums — has been generated, reviewed, and applied. `pnpm db:check`
confirms connectivity on both endpoints; `pnpm db:verify` confirms the schema behaves.

Two things were fixed on the way in, both worth knowing about:

- **better-auth's four tables used `timestamp` without a time zone**, inherited from the
  todo-app template and in breach of hard rule 11. postgres.js writes a `Date` as UTC but
  reads a naive column back as *local* time, so `session.expires_at` was off by the
  host's offset (5h30m here) — sessions expiring early, or outliving their expiry. All of
  `user` / `session` / `account` / `verification` are now `timestamptz`. Re-running
  better-auth's generator reverts this; the file says so at the top.
- **Two CHECK constraints now enforce what `@repo/authz` had only assumed** (ADR-019):
  org-scoped grants must have `scope_id = organization_id`, and a `scope_nodes` row must
  carry the ancestry its `type` implies. `pnpm db:verify` proves each one rejects the row
  it targets and still accepts the legitimate row that most resembles it. Re-run it after
  any change to `0000_*.sql`, since drizzle-kit does not model these and will drop them
  if the migration is ever regenerated.

**The authorization spine is now proven end to end against the live database.** The seed
and the smoke test both exist and both pass:

```bash
pnpm dev            # in another terminal
pnpm db:seed        # idempotent — find-or-create, re-running changes nothing
pnpm smoke:authz    # 15 checks, all passing
```

`apps/api/scripts/seed.ts` creates one org (`demo-trust`), **two** schools (`MAIN`,
`NORTH`), and three logins: an org-scoped `org_admin`, a `principal` scoped to school A
only, and a class-scoped `class_teacher` (the one default role that holds
`academic_year:read` without `read_history`). It also seeds school A's current **and**
closed academic years, school B's current year, and one class in school A — the structure
the academic assertions below address. Two schools, not one — with a single school a
broken tenancy filter and a correct one return the same row, so the second school is the
negative control.

`apps/api/scripts/smoke-authz.ts` signs in over HTTP and asserts, mostly negatively:
org_admin sees both schools; the principal sees only school A even when addressing the org
node; the principal cannot read school B (`FORBIDDEN`); the principal cannot `school.create`
at org scope, which is `staffProcedure`'s strict check versus the permissive
`staffListProcedure` from ADR-017; and a revoked grant is refused immediately rather than
at the end of the 5-minute TTL. It restores what it changed, so it is re-runnable. It now
also proves the academic-year tenancy filter and the `read_history` gate — see Phase 2
slice 1 below.

That closes what the 54 unit tests structurally could not: `buildUserAuthCache` resolving
grants, the Redis JSON round-trip, `scopeWhere`'s SQL against real rows, and `resolveNode`.

Two things this shook out, worth knowing:

- **The seed lives in `apps/api`, not `packages/db`** (ADR-020). It needs `@repo/auth` to
  hash passwords (hard rule 9), `@repo/services` for the school + `scope_nodes`
  transaction (hard rule 12), and `@repo/authz` for the permission matrix. All three
  already depend on `@repo/db`, so seeding from inside it would invert the type chain.
- **better-auth rejects a request with no `Origin` header** (`MISSING_OR_NULL_ORIGIN`, a
  403 indistinguishable from bad credentials). Node's `fetch` omits it where a browser
  would not, so any script talking to `/api/auth/*` must set it to match `CORS_ORIGIN`.

**The school router is now dual-transport.** All five procedures carry
`.meta({ openapi })` + `.output()`, so they serve tRPC *and* REST, and appear in `/docs`:

```bash
pnpm check:openapi   # 6 endpoints, no server needed
```

`GET|POST /schools`, `GET|PATCH /schools/{id}`, `POST /schools/{id}/deactivate`, plus
`/health`. Deactivate is a POST to a sub-resource, not `DELETE /schools/{id}` — the row
survives (hard rule 2) and DELETE would imply otherwise to a REST client.

Three things worth knowing about the OpenAPI layer:

- **`.output()` is mandatory, not decoration.** `generateOpenApiDocument` throws without
  it. It is also a promised response shape: a column added to `schools` later cannot leak
  into a REST response until someone widens the schema in the router.
- **`check-types` cannot see any of this.** The generator fails at *runtime* — missing
  `.output()`, a duplicate path+method pair, a zod schema with no JSON Schema equivalent.
  A green `tsc --noEmit` says nothing about whether `/docs` loads, which is why
  `apps/api/scripts/check-openapi.ts` exists and why it exits non-zero on an empty spec.
- **`protect: true` documents, it does not enforce.** The gate is still
  `staffProcedure` / `staffListProcedure`, which run identically on both transports.

**`GET /me` now exists, and it unblocks the entire web app.** Every staff procedure
requires `organizationId` in its input, but a better-auth session carries only the user —
no org, no role, no scope. There was no legitimate way for the browser to learn which org
to name, so no staff endpoint was reachable from the UI at all. `me.router.ts` is that
missing first call: `contracts/me.contract.ts` → `identity.service.ts` → `me.router.ts`.

Three things worth knowing about it:

- **It is `protectedProcedure`, not `staffProcedure`** — deliberately. The staff builders
  require an `organizationId` and resolve a scope node from it, but this is the endpoint
  that *tells* the client which orgs it may name; gating it behind one would be circular.
  It is safe because the response derives entirely from the caller's own assignments:
  there is no input to tamper with, and a user with no roles gets `[]` rather than
  somebody else's org.
- **`identityService.getMemberships` takes an already-loaded `UserAuthCache`, not a
  userId.** The router has loaded it anyway, so re-reading would double the Redis
  round-trips on the request that runs on every page load. It is the one service that
  takes no `DataScope`, and that is not an exemption from hard rule 1 — here the scope
  *is* the return value, and the schools inside each org still come from
  `listSchools()` with scopes derived from those same assignments.
- **`permissions` is a UI hint, never a gate.** It is the union across non-expired
  assignments in that org, for deciding what to *render*. Authorization stays in `can()`.

Verified against the live API with both seeded logins, which is the part that matters:

```
org_admin  → 1 org, scopeTypes [org],    115 permissions, 2 schools (MAIN, NORTH)
principal  → 1 org, scopeTypes [school],  82 permissions, 1 school  (MAIN)
no session → 401
```

The principal seeing one school and the admin seeing two is the scope clipping from
ADR-017 working through a second, independent call path.

**Database failures now reach the user in words** (ADR-026). A middleware on both staff
builders maps known constraint names to `CONFLICT` and known service `Error`s to
`BAD_REQUEST`; the map is `packages/trpc/src/errors.ts`. Anything unmapped becomes a
generic 500 and is logged rather than leaked. Services still let Postgres refuse instead of
pre-checking (ADR-022) — this changes only how the refusal is worded.

**The web console is delivered** for the Phase 1-2 surface. An `org_admin` or `principal` can
sign in and stand up a school's academic skeleton — branches, sessions, classes, sections —
from a phone or a desktop. Built chunk by chunk against
`.kilo/plans/1787116995782-school-admin-console-frontend.md`, which records every decision and
every correction found while building; read it before changing `apps/web`.

What it covers:

- **Shell** — sidebar ≥1024px, bottom tabs below, switched in CSS. Org, branch and session
  switchers, each rendered only when the caller actually has a choice. Profile is a page, not a
  dropdown.
- **Screens** — Home (a three-step setup checklist before setup is complete, a summary after),
  Branches, Sessions, Classes, Sections under `/classes/[classId]`, Profile.
- **Foundations** — `lib/copy.ts` holds every user-facing string and the India-facing
  vocabulary (Branch, Session, Close-not-delete); `lib/format.ts` converts ISO ⇄ DD/MM/YYYY
  without ever constructing a `Date` for a calendar date; `lib/errors.ts` turns a
  `TRPCClientError` into something a teacher can act on and refuses to pass through anything
  that reads technical.
- **Two things worth knowing before extending it.** Row types come from
  `inferRouterOutputs<AppRouter>`, not `@repo/contracts` — see `docs/CONVENTIONS.md`. And a
  *disabled* TanStack query reports `isPending: true` forever, so list loading gates use
  `isLoading`.

Deliberately not built, because no backend exists: students, enrollments, subjects, terms,
attendance, fees, exams, staff management, role assignment, the student portal, and org
creation (there is no `platformProcedure`).

Do this next:

1. **The authz API-shape refactor + safety nets** — the active workstream. Plan:
   `.kilo/plans/1787570451000-authz-api-shape-refactor.md`. Start with chunk **A2**, the
   route × role net, which is what would have caught the class-detail permission bug found
   by clicking one link. Its ADRs (027 and 028) gate every transport change and need
   acceptance before that code moves. Chunk **B6** has a hard ordering constraint against
   item 2 below: the owning-node resolution layer must land before `student_enrollments`,
   because a student is the first entity whose authorizing node is a join away.
2. **Phase 2, the rest** — subjects, terms, enrollments. `school.router.ts` and
   `academic.router.ts`, plus the seed and smoke test, are the pattern to copy for every
   domain that follows: contract → service → thin router → OpenAPI meta → a negative
   assertion that proves the tenancy filter actually bites. Each one then needs a screen; the
   four verticals in `apps/web/src/features/` are the template, and they are deliberately
   similar to each other.
3. **`pnpm lint` runs and passes** — see Tooling below. With real UI surface it has
   already caught two stale-memo bugs; keep it green alongside `check-types`.


**ADR-007's better-auth extensions are deliberately deferred** — they were the obvious
next task and were investigated, then dropped as premature. Nothing depends on them:
Phase 2's tables hang off `schools` and `organizations` and none reference `user`, so
making `email` nullable is exactly as cheap later. There is no student portal, no student
login page, and no `student_portal_access` rows, so the two conflicts found while reading
the plugin source would be resolved against an imagined feature with nothing to test them
against. ADR-007's own note says "before the portal ships", not "before Phase 2". Both
conflicts are recorded there for whoever picks it up:

- better-auth 1.6.23's default username validator is `/^[a-zA-Z0-9_.]+$/` — it **rejects
  hyphens**, so the literal `{org_slug}-{phone}` would fail on every student signup. The
  plugin accepts a custom `usernameValidator`; it also adds *two* columns, `username` and
  `displayUsername`, not one.
- `RESOURCE_ACTIONS` already has `portal_access: [read, grant, revoke]`, which covers what
  ADR-007 calls `student_portal:activate`. Adding a second resource would mean two names
  for one concept.

### Web app — known problems

Found while surveying `apps/web`, listed worst-first. All are now fixed — three of them
were already fixed when this list still claimed otherwise, and the last four surfaced only
once the console was built on top:

- [x] **`/register` was open self-registration** — fixed, and it was worse than the page
      (ADR-021). Deleting the UI leaves `POST /api/auth/sign-up/email` reachable by curl,
      so the block is a middleware in `apps/api/src/server.ts` ahead of the better-auth
      handler. **Not** `emailAndPassword.disableSignUp`: better-auth checks that flag
      inside the sign-up handler, which `auth.api.signUpEmail()` also runs, so it would
      have broken `pnpm db:seed` and the future staff-invite flow along with it.
      `useAuth.register` and the login page's Register link are gone too.
- [x] **`login-from.tsx` imported from `node_modules/@repo/contracts/src/contracts/...`** —
      fixed: now `@repo/contracts`, and the file is renamed `login-form.tsx`.
- [x] **Three hardcoded `http://localhost:4000`** — fixed. `auth-client.ts`,
      `trpc/client.ts`, and `(dashboard)/layout.tsx` all read `env.NEXT_PUBLIC_API_URL`;
      the `console.log` in `env.ts` is gone.
- [x] **`spinner4.tsx` and `app/pagee.tsx` no longer exist**, and the root `layout.tsx`
      metadata reads "mskool" — `loading.tsx` imports the real `Spinner` from
      `components/ui/spinner.tsx`. These three lines described a state the repo had already
      left; corrected rather than deleted so the next survey trusts the list less.
- [x] **`components.json` already points at `src/app/globals.css`.** The survey line was
      wrong, not the file; the shadcn CLI resolves correctly.
- [x] **`Navbar` was mounted in the root layout**, so `/login` rendered an app navigation
      bar and a profile menu for a visitor who is not signed in. It now lives in
      `(dashboard)/layout.tsx`, with the rest of the authenticated shell.
- [x] **`login-form.tsx` called `router.push` during render** when a session already
      existed — a side effect in the render body, which React may run twice or discard, and
      which flashed the form before navigating. `/login` now decides it on the server and
      shares one session read with the dashboard gate via `lib/auth-server.ts`.
- [x] **`apps/web/src/env.ts` threw in the browser, breaking sign-in.** `createEnv` validated
      `process.env` as a whole object, and a bundler cannot inline a whole-object read — Next
      replaces only literal `process.env.NEXT_PUBLIC_FOO` member expressions. So the browser
      validated an object with no `NEXT_PUBLIC_*` keys, threw at module evaluation, and took
      down every client module importing it: `auth-client.ts` and `trpc/client.ts`, i.e. the
      login form itself. Identical code passed on the server, which is why it survived this
      long. `createEnv` now takes an optional `runtimeEnv` and `apps/web` passes the values as
      literals. **Any future client-reachable `env.ts` must do the same.**
- [x] **The dashboard session gate crashed for signed-out visitors.** better-auth answers "no
      session" with `200` and a JSON `null` body — not `401`, not `{}` — so reading `.session`
      off it threw a TypeError and the gate hit an error boundary instead of redirecting the
      one visitor it exists to redirect. Now `session?.session`, in `lib/auth-server.ts`.
- [x] **A form dialog could be filled in but not submitted.** The desktop `Dialog` had no
      scroll handling, so an eleven-field form grew past a 768px-tall viewport and pushed its
      own submit button below the bottom edge with nothing to scroll. Only the field area
      scrolls now; the title and buttons stay put.
- [x] **A failing list looked like a hang for 17 seconds.** TanStack retries three times with
      exponential backoff by default, so the loading skeleton outlived the user's patience
      before any error appeared. List queries now retry once, and not at all for a permission
      or not-found answer, which re-asking cannot change.
- [x] **A disabled query reports `isPending: true` forever**, so gating a screen on it shows a
      skeleton that never resolves. Home did exactly that whenever a branch had no session —
      the first-run case it exists to serve. Loading gates use `isLoading`
      (`isPending && isFetching`).
- [x] **`Button render={<Link/>}` strips button semantics** and Base UI logs an error about it.
      For navigation the correct element is an `<a>` styled with `buttonVariants()`.

### Tooling — known problems

- [x] **The shared Next tsconfig had no DOM lib.** `base.json` sets `lib: ["ES2022"]`, correct
      for a Node package and wrong for a browser app, and `nextjs.json` did not widen it — so
      `window`, `document`, `HTMLElement` and `RequestInit.cache` did not exist for `tsc`.
      Nothing noticed until a generated component used `window`. `nextjs.json` now sets
      `["DOM", "DOM.Iterable", "ES2022"]`, the same three Next's own generated tsconfig uses.
- [x] **`pnpm lint` wired and green (2026-09-03).** `eslint` is now a devDependency of
      `@repo/web` and `@repo/api`; the shared config gained `eslint-plugin-react-hooks`
      (`rules-of-hooks` + `exhaustive-deps` as errors on `**/*.tsx`) and ignores its own
      `eslint.config.js` files. First run found 2 real stale-`useMemo` bugs in web (both
      fixed); remaining findings are warnings only — 49 `no-explicit-any` in the api and
      ~14 unused vars/imports across web — which do not fail the gate. Burning those down
      is optional housekeeping, one rule at a time.





### Authorization review — fixed, and still open

A review of `@repo/authz` found four defects. Three are fixed (ADR-017): `getDataScope`
deleted in favour of the addressed node's own scope, `getDataScopes` now clips grants to
the requested subtree, and `scopeWhere` takes explicit `ScopeColumns` plus an array of
scopes and **throws** rather than silently widening. `staffProcedure` (strict) and
`staffListProcedure` (permissive) are now separate builders.

The scope maths is now tested: **54 tests** across `packages/authz/src/scope.test.ts` and
`can.test.ts`, run with `pnpm test`. They are pure — plain objects in, booleans or
compiled SQL out, no database and no mocks. `scopeWhere` assertions compare against SQL
compiled through `PgDialect({ casing: "snake_case" })` rather than snapshotting Drizzle's
internals, so they check the parameters that would actually reach Postgres.

Verified non-vacuous by mutation: reverting the `schools` special case in `scopeCovers`
fails two tests in two files. Copy that habit — a scope test that cannot fail is worse
than none, because it looks like coverage.

Still open, in rough priority order:
- [x] **Subject-level access is not enforced** — closed (2026-08-30, ADR-029 + Phase 2
      slice S4). A subject-content write is authorized by TWO facts composed at the
      builder: the role grant (`can()`, unchanged) and `assignmentService.
      hasSubjectAssignment` — an OPEN `subject_teacher` assignment on the
      (section, subject) pair, checked by `staffProcedure(permission,
      { subjectGate: true })`. A fact miss is NOT_FOUND with the generic wording, so
      an unassigned pair is indistinguishable from a nonexistent one.
      `SUBJECT_GATED_WRITES` (marks + homework writes) is enforced statically by
      `check:builders` — a router naming a gated permission without the option fails.
      Pinned live in integration (63): her own pair resolves; own-section/
      adjacent-subject and the homeroom teacher (role fact missing) are NOT_FOUND;
      the adjacent section is FORBIDDEN at the node gate first. One deferred leg,
      recorded in the plan: the HTTP smoke proof rides with the first consumer
      endpoint (marks entry, Phase 5) — no endpoint composes the gate yet.
- [x] **CHECK constraints on `role_assignments` and `scope_nodes`** — done (ADR-019).
      Org-scoped grants must have `scope_id = organization_id`, and a scope node must
      carry the ancestry its `type` implies, so a class node can no longer yield a
      `DataScope` that spans the whole org. Hand-written per ADR-013; `pnpm db:verify`
      proves both actually reject the rows they target.
- [ ] **No `platformProcedure`.** `createOrganization` runs above tenancy and has no gate.
      Deliberately deferred: no router exposes it today, so there is nothing to attack.
      **This gate is a precondition on the first org-creation endpoint** — the service
      takes no `DataScope`, so there is no tenancy filter to fall back on.

- [ ] **`authz_audit_log` has no writer.** The table exists; nothing writes to it. Every
      grant and revoke should append a row.
- [ ] `buildUserAuthCache` is N+1 — one query per assignment, then one per org. Batch
      with `inArray`.
- [ ] `insertScopeNode` types `tx` structurally rather than as Drizzle's transaction type,
      to avoid a circular import between `@repo/authz` and `@repo/db`. Correct at the call
      site but weakly typed; revisit if a second caller needs it.
- [ ] `invalidateOrgAuthCache` re-reads assignments to find affected users. Fine at current
      scale, wasteful at 10k staff.
- [ ] Staff `organizationId` arrives in the request body. It *is* verified against the
      caller's assignments, so it is not exploitable, but subdomain or session would be a
      better source.


`SMS_PROJECT_CONTEXT.md` at the repo root is superseded by `docs/` but kept deliberately;
the owner will remove it.




---

## Phase 0 — Docs + detox

- [x] `AGENTS.md`
- [x] `docs/DECISIONS.md` — ADR-001 … ADR-014
- [x] `docs/ARCHITECTURE.md` — package boundaries, type chain, request lifecycle, env, authz
- [x] `docs/CONVENTIONS.md` — naming, Drizzle patterns, the 12 hard rules with rationale
- [x] `docs/DOMAIN.md` — the 63 tables by domain, the recurring patterns, critical flows
- [x] `docs/PRD.md` — personas, scope, deliberate non-goals
- [x] Agent pointer files: `.clinerules`, `.cursor/rules/`, `CLAUDE.md` → all point at `AGENTS.md`
- [x] Move reference material → `docs/reference/sql/` + `docs/reference/authz-prototype/`
- [x] **Detox:**
  - deleted the `todos` slice end-to-end: schema, contract, service, router, and the
    barrel exports in all three packages
  - deleted the commented-out leftovers `exam.router.ts` and `require-permission.ts`;
    replaced `seed.ts` with a Phase 1 stub
  - fixed `packages/trpc/src/router.ts` (it imported `examRouter`, which did not exist —
    this was the typecheck failure)
  - renamed the root package `exam-platform` → `mskool`; `DATABASE_URL` default now
    `…/mskool`; navbar and dashboard page de-todo'd
  - rewrote `README.md`; kept `REDIS_URL` in `.env.example`
- [x] Gate: `pnpm check-types` green (7/7 packages)

`pnpm dev` was not verified — it needs a real `.env` and a running Postgres, neither of
which exists in the repo. `SMS_PROJECT_CONTEXT.md` is kept at the owner's request.


---

## Phase 1 — Foundation + authorization

The two must land together: authz needs `organizations`/`schools` to exist, and every
later table needs `staffProcedure` to exist.

**Tables (9)** — all written, none migrated yet:

- [x] `organizations`, `schools` — `schema/organization.ts` (ADR-001)
- [x] `staff`, `guardians`, `students`, `student_guardians`, `student_relationships`,
      `previous_school_records`, `student_portal_access` — `schema/people.ts` (ADR-008)
- [ ] better-auth extensions: nullable email, username plugin, `must_change_password`
      (ADR-007)

**`@repo/authz` (4 tables)** — ported from `docs/reference/authz-prototype/` and
rewritten for better-auth sessions (not JWT) and tRPC middleware (not Express):

- [x] `scope_nodes`, `org_role_permissions`, `role_assignments`, `authz_audit_log`
- [x] `permissions.ts` — `RESOURCE_ACTIONS` as the source of truth; the `Permission`
      union is derived from it, so an invalid `resource:action` will not compile
- [x] `roles.ts` — fixed role types, scope hierarchy (ADR-011)
- [x] `can.ts` — `can()` / `getDataScopes()`, pure and synchronous (ADR-017)
- [x] `scope.ts` — `scopeCovers()`, `intersectScopes()`, `scopeWhere()` (the hard-rule-1
      query filter)
- [x] `cache.ts` — Redis auth cache, 5-min TTL, `SENSITIVE_PERMISSIONS` bypass it
- [x] `defaultPermissions.ts` — the matrix copied into a new org

**Also in this phase:**

- [x] `staffProcedure` / `staffListProcedure` / `studentProcedure` in
      `packages/trpc/src/trpc.ts` (ADR-005, ADR-017). `staffProcedure` is strict and puts
      the addressed node's `scope` on ctx; `staffListProcedure` is permissive and puts
      clipped `scopes` on ctx. `studentProcedure` has no permission gate — ownership only.
- [x] `insertScopeNode` as a transactional invariant in `createSchool` — hard rule 12
- [x] Redis auth cache with invalidation on role change
- [x] Worked vertical slice: `contracts/src/contracts/organization.contract.ts` →
      `organization.service.ts` → `school.router.ts`

- [ ] `system` context verification for webhooks (ADR-009) — deferred to Phase 4, where
      the payment webhook that needs it lands
- [ ] `authz_audit_log` is created but nothing writes to it yet; wire it up with the
      role-assignment service
- [x] First migration generated, reviewed, and applied to Neon (17 tables, 10 enums),
      plus `pnpm db:verify` asserting the ADR-019 constraints hold
- [x] Seed — `apps/api/scripts/seed.ts`, idempotent, 1 org + 2 schools + 2 grants (ADR-020)
- [x] End-to-end authz proof — `apps/api/scripts/smoke-authz.ts`, 7 checks over HTTP
      against live Postgres + Redis, covering the seams the pure tests cannot reach


---

## Phase 2 — Academic structure (15 tables)


`academic_year_templates`, `academic_years`, `terms`, `academic_calendar`, `classes`,
`sections`, `section_teacher_assignments` (ADR-012), `system_subject_catalog`, `subjects`,
`subject_name_history`, `subject_groups`, `class_subject_mappings`, `student_enrollments`,
`section_transfer_log`, `student_subject_enrollments`.

Includes the `EXCLUDE USING gist` constraints on `academic_years` as hand-written
migration SQL (ADR-013).

### Slice 1 — the spine: `academic_years`, `classes`, `sections` — DB layer done

- [x] `schema/academic.ts` + barrel export; `drizzle/0001_flippant_dragon_lord.sql`
      generated and applied to Neon.
- [x] Both `EXCLUDE` constraints hand-written into 0001 (ADR-013): no overlapping years
      per school, at most one `is_current` year per school. `CREATE EXTENSION btree_gist`
      precedes them — a gist index over `uuid` / `boolean` does not work without it.
- [x] `pnpm db:verify` extended to 22 assertions, all green. Each constraint is proven to
      reject the row it targets **and** accept the legitimate row that most resembles it
      (same dates in a different school; a second non-current year). The boundary case is
      asserted explicitly: `daterange(..., '[]')` makes a shared start/end date a
      conflict, so a rewrite to `'[)'` fails the run.
- [x] `academic_years_end_after_start` (`end_date >= start_date`) added — as a Drizzle
      `check()` in the schema, not hand-written SQL. Unlike the EXCLUDE constraints
      drizzle-kit can see this one, so it survives a migration regeneration; it landed
      as `0002_ancient_nico_minoru.sql`. The inverted-range case is asserted **by name**,
      which matters: `daterange()` inside the EXCLUDE would have refused the same row,
      so a generic "was it rejected?" assertion could have passed while our rule was
      absent. `start_date = end_date` (a single-day year) is accepted — the bound is
      `>=`, deliberately not `>`.

Two things worth knowing for whoever picks this up:

- **drizzle-kit cannot see `EXCLUDE` constraints at all.** It will not drop them on a
  diff, but a regenerated 0001 will not contain them either — the block is marked in the
  SQL and must be re-pasted. `db:verify` queries `pg_constraint` for `contype = 'x'`
  directly, so their absence fails loudly rather than silently.
- **`db:verify`'s cleanup assertion keys on the `verify-trust` slug**, not on
  `count(*) = 0`. `pnpm db:seed` legitimately leaves an org behind; asserting an empty
  table fails on any seeded database for a reason that has nothing to do with the schema.

### Slice 1 — remaining

- [x] `academic.contract.ts` — Zod schemas via drizzle-zod for all three entities.
      Written *before* the service's own input types were removed, which was the right
      order caught the wrong way round in review: the service had been exporting
      `Create*Input` derived from `$inferInsert`, a second definition of the same shape
      that would have drifted from the schema the router validates against. Contracts
      owns the vocabulary — `db → contracts → services` — and the service now imports
      from it. Notable choices: `originalEndDate` and `isCurrent` are omitted from the
      create schema (the service freezes one and `setCurrent` owns the other);
      `academicYearId` / `classId` are omitted from the section update schema, because
      moving a section between years or classes would relocate everything hanging off it
      and leave its scope node's ancestry stale; `numericOrder` allows negatives so
      Nursery/LKG/UKG sit below Class 1 instead of displacing it.

- [x] `academic.service.ts` — written, `check-types` green (8/8). CRUD for all three
      entities, every method taking a `DataScope` (hard rule 1); `createClass` and
      `createSection` insert their `scope_nodes` row in the same transaction (hard rule
      12); deactivation instead of DELETE (hard rule 2). Academic years get no scope node
      — the tree is org → school → class → section and nobody is scoped to "2025-26".

- [x] **Year visibility — now a permission (ADR-024, supersedes ADR-023).** Reading a
      closed session is gated by `academic_year:read_history`, seeded to principal,
      vice-principal, and accountant. The service no longer knows how the answer is
      reached: `YearAccess` / `yearAccessFor` are gone, and each year-scoped read takes a
      plain `includeHistory: boolean` the router computes. ADR-023's original mechanism
      keyed on "holds an org-scoped assignment", which locked the principal and accountant
      out of the history their jobs require and put an authz decision where `can()` could
      not see it — see ADR-024 for the full reversal. The `is_current` join on `sections`
      is unchanged and still load-bearing: it is what stops an `includeHistory:false`
      caller reaching a closed year's sections (and its students) with a stale id.

Three judgment calls still worth your eye, all recorded in ADR-023:

  - **`atSchoolLevel` / `atClassLevel` widen a scope before `scopeWhere`.** ADR-017 makes
    `scopeWhere` *throw* when a scope restricts a level the table cannot express, which is
    right for owned rows but breaks a class-scoped teacher merely asking which academic
    years their school runs — `academic_years` has no `class_id`, so the call throws and
    they get a 500 on a school-level reference table. The widening is justified by a
    property of the entity, not caller convenience: a year has no class dimension, so "my
    class's years" and "my school's years" are the same set. **This reasoning does not
    transfer to students, attendance, marks, or fees** — all of which have a real class
    dimension, where widening hands a class teacher the whole school.
  - **`createSection` re-reads both parents through the caller's scope.** The FKs to
    `classes` and `academic_years` never mention `school_id`, so Postgres permits a
    section in school A pointing at a class in school B — a cross-tenant link no later
    query has reason to doubt. The real fix is a composite FK (`UNIQUE (id, school_id)`
    on the parents, then `FOREIGN KEY (class_id, school_id)`), which makes it
    unrepresentable rather than merely checked; worth doing once the remaining Phase 2
    tables repeat the shape a third time.
  - **`setCurrentAcademicYear` clears before it sets, in one transaction.**
    `academic_years_one_current_excl` is not deferrable, so it is checked per statement:
    setting first collides with the outgoing year and aborts. It also verifies the target
    is in scope *before* clearing — otherwise naming another school's year would clear
    this school's flag and then fail, leaving the school with no current year.

- [x] Thin routers with OpenAPI `meta`/`output`, following `school.router.ts` —
      `academic.router.ts`, namespaced `academic.year.*` / `academic.class.*` /
      `academic.section.*`, registered in `router.ts`. 23 REST endpoints total in
      `pnpm check:openapi`, `check-types` green (8/8), 54 authz tests still pass. The
      `read_history` answer is computed **in the router** and passed to the service as
      `includeHistory` (ADR-024): `ctx.can()` for single-resource reads (strict) and
      `ctx.canWithin()` for lists (permissive) — the ADR-017 split, because a principal
      holds `read_history` at their branch, not at the org node they address to list
      years. Both helpers are bound to the resolved node on the staff ctx in `trpc.ts`.
- [x] Extended `smoke-authz.ts` with the **negative** academic assertions — 15 checks
      total, up from 9. A school-A principal lists only school A's years (never school B's)
      and gets NOT_FOUND for school B's year id **even when addressing their own school
      node** — the row-level filter biting a layer below the node gate that already 403s a
      direct school-B address. A `class_teacher` — the seed's third login, and the only
      default role holding `academic_year:read` without `read_history` — gets NOT_FOUND for
      a closed year by valid id and sees only the current year in its list, while the
      principal reads that same closed year: the non-vacuity control, proving it is the
      permission that gates and not a row nobody can read. The seed now creates the years
      this needs (school A current + closed, school B current) plus one class to scope the
      teacher to.

      Running it live surfaced a latent fixture bug and its fix: `demo-trust` predated these
      permissions, and because `createOrganization` snapshots the defaults once and never
      refreshes an existing org (ADR-011), the principal held no `read_history` and the class
      teacher no `academic_year:read` — so the gate checks failed against a stale matrix, not
      broken code. The seed now backfills the fixture's `org_role_permissions` to match
      `DEFAULT_ROLE_PERMISSIONS` on every run (insert-only; real tenants are never seeded).
      See ADR-025.


---

## Phase 3 — Attendance — ✅ COMPLETE (2026-08-31)

Shipped: `academic_calendar` (pulled in from the Phase 2 deferrals — the
marking gate), `attendance_policies` (minus `can_mark_roles` /
`can_correct_roles` — ADR-012), `periods`, `attendance_records`,
`daily_attendance_status`, `attendance_summary`. **`attendance_corrections`
was DROPPED (ADR-030)** — records edit in place with a nullable
`correctionReason`; the table never existed in this codebase.

Key invariant, now enforced by design: only `daily_attendance_status` is read
downstream (hard rule 5); the summary is its recomputed read-model. What
shipped, the deviations, and the verification numbers live in the resume-here
at the top and in `.kilo/plans/1788134400000-phase3-attendance.md`.

---

## Phase 4 — Fees (14 tables)

`fee_heads` → `fee_structures` → `fee_structure_lines` → `student_fee_assignments` →
`fee_concessions`, `student_optional_fee_subscriptions`, `late_fee_rules`,
`fee_installments`, `opening_balances`, `fee_payments`, `payment_allocations`,
`fee_refunds`, `financial_transactions`, `receipt_number_sequences`.

Append-only ledger (hard rule 3), `SELECT … FOR UPDATE` on the receipt sequence, and the
webhook `system` context (ADR-009).

---

## Phase 5 — Exams & results (17 tables) — IN PROGRESS on `feature/phase5-exams`

Design: **ADR-032** (binding; supersedes ADR-031's storage location). Plan:
`.kilo/plans/1788637674191-phase5-exams.md` — backbone-first, one chunk per
commit, detailed commit messages.

Layers: policy config (`subject_types`, `grading_scales`, `grading_scale_bands`,
`pass_criteria`) → blueprint (`exams`, `exam_subject_schedules`,
`exam_components`) → entry (`exam_eligibility`, `student_component_results`,
`student_component_result_revisions`, `term_assessments`) → computed chain
(`student_subject_results`, `student_term_results`, `student_final_results`) →
publication (`report_card_templates`, `published_report_cards`,
`exam_class_publication`).

Chunks: D1 docs ✅ · B1 db schema + ADR-013 triggers + `db:verify` · B2 contracts
(+ versioned snapshot Zod) · B3 `exams-maths` + property tests · B4a/b/c services
· B5 routers (+ ADR-029 subject gate; `check:builders`) · B6 integration / smoke /
seed · B7 hardening · S1–S5 UI slices (each begins with the
frontend-product-ux skill and a screen spec).

Hard rules: marks-≤-max + grading-scale-lock triggers (ADR-013); student-visible
results read `published_report_cards` **only** (hard rule 8); post-publish edits
flow through revision windows (hard rule 7); attendance eligibility is
advisory-only (never blocks); `Percentile_Rank` scales rejected in v1.

---

## Phase 6 — Public sites (the org website engine) — FIRST SLICE DONE on `main`

Design: **ADR-041**. Content inventory + parity checklist:
`docs/reference/ujjwal-content-inventory.md` (first tenant: Ujjwal Kids World).

Done: `org_public_sites` table + `staff.is_public_profile` flag (migration 0027) ·
public_site contract (section library schemas, one generic card shape) ·
`PublicSiteService` (draft/publish split, anonymous published-snapshot read) ·
`publicSite.*` router (`bySlug` ungated via the new `publicProcedure` builder;
staff editor routes gated `public_site:read/edit/publish`) · web `(public)` route
group + `proxy.ts` tenant-host rewrite (`{slug}.mskool.in`, dev `?org=slug`) ·
section renderers + ujjwal-kids preset (theme tokens, fonts Baloo 2/Nunito) ·
seed `pnpm db:seed:site` (Ujjwal org + full ported content, published) · public
images as static assets `apps/web/public/sites/ujjwal/` (ADR-041 §6) · visual QA
done desktop+mobile. Gates green (check-types, lint, test).

The editor, templates, enquiry form, extra pages and subdomain routing were rebuilt in ADR-101
(2026-12-24). Left: the school's own domain name.

---

## Later

- **Mobile photos named with admission numbers, on Android** — parked by the owner on
  2026-11-09. The start screen's "Photos named with admission numbers" row matches files
  like `2026-0142.jpg` to students across the school (`student.byAdmissions`). On Android
  it cannot work: the system photo picker (`expo-image-picker`) hides real file names and
  hands back media ids (`1000000573.jpg`), so nothing matches. The screen says so
  (`photoFlow.hiddenNames*` copy); iOS passes real names and works. Fix: add
  `expo-document-picker` (the Files-style picker keeps names, and could take a `.zip` with
  `fflate` like the web) and use it for this row on Android. It is a native module, so it
  needs a new dev-client and store build. Worth it only if schools get named files from
  photographers; the web page already handles named files and zips. Related, same
  rebuild: `expo-camera` would let photo day show the student's name over the viewfinder
  and drop the system camera's own ✓ step. Code: `apps/mobile/src/screens/students/
  photo-workbench.tsx`, `photo-day.tsx`, `photo-matching.ts`.
- **Homework** — `homework`, `homework_submissions` (ADR-014)
- **Phone-number-change flow** — permission + audit + session revocation. Must land
  before the student portal ships (ADR-007)
- **Promotion system and year rollover** — deferred by the owner on 2026-11-01. Needs its own
  mobile design and owner review before any screens. Scope:
  - Closing a session: its `studying` rows become `completed` with `promotionStatus = pending`
  - Promotion screen: the annual result (`student_final_results`) is a suggestion and the school
    decides. Writes `promotionStatus` on the old row and inserts the next session's row (hard rule 6)
  - A graduate option on that screen sets `graduated`, which is how a student finishes the school.
    The final class is settled in this design
  - Detained students, and students who don't return (`withdrawn`, reason "did not return")
  - Students awaiting a decision: a Students tab filter, added with this work
  - Compartment: the rule is undecided; `promotionPending` exists for it
  - Unpaid dues carried into `opening_balances`, tagged with the origin year
  - Remapping `scope_nodes` and `role_assignments` across academic years
- **Electives & subject enrollment** — `subject_groups` + `student_subject_enrollments`
  (the resolved layer, reference table 23) land via the Phase 5 resolver seam
  (ADR-032 §12); v1 = every student takes every counted mapping of the class
- Notifications / WhatsApp, timetabling, admissions workflow, library, transport

---

## Site editor — working state + known bugs (next session backlog)

The on-screen editor at `/site` works end-to-end: outline + fields + live
preview (real renderer in an iframe), canvas click-to-select, inline
contentEditable editing on text leaves, image upload, draft → publish.
Tested by the user; known issues accepted for now:

- Hover is text-leaf-only; inspect-mode hover (card containers, section
  frames) pending.
- Starter-content generator: new orgs open an empty site; preset should
  generate a skeleton from the org row (~half day).

COMPLETE 2026-10-08 (uncommitted, gates: check-types 8/8, lint 0 errors, web
unit 93/93, check:openapi clean incl. new POST /public-site/ensure;
check:builders fails identically on clean HEAD — stale publicProcedure rule,
pre-existing, untouched):
- Tree was type-broken (page passed string focusPath, fields-editor expects
  {path,n}); fixed with a real nonce, threaded through EVERY recursion level
  (object/array children previously dropped it, so deep paths never rang).
- Save → Publish disabled-after-save: Publish now keys off live-outdated
  (effective content vs published snapshot), publishes the server draft
  directly when there are no local edits, saves silently inside publish (one
  toast, not two). Discard button added.
- Section delete + duplicate in the outline (delete behind a confirm, live
  site untouched until publish; selection re-seated).
- Theme editor: new "Design" outline row editing content.theme (hex + font
  names); canvas has no theme affordance, fields only.
- Unpublish button (live badge only) + publish reactivates isActive, so
  publish-after-unpublish goes live again (service fix).
- Starter generator: empty state (NOT_FOUND or empty draft) offers "Create
  starter site" (org name prefilled from memberships, editable) → idempotent
  ensure + save of a factual-minimal valid skeleton; new publicSite.ensure
  route (edit-gated) + ensureForOrg accepts initial draft content.
- Canvas coverage: SectionHeader h2/subtitle stamped (data-edit-rich so the
  accent spans stay one leaf); card/member/FAQ containers stamped so blank
  clicks ring the card sheet (FieldsEditor FocusWrap); chrome/nav/footer all
  stamped with data-region (footer wordmark resolves to chrome); about/CTA
  banner CTA labels, hero/about/banner images, contact phones stamped.
  Draft-edit applies to chrome/nav/footer via a shared path walker.
- Gallery skeleton was save-invalid (images min 1): now ships a labeled local
  placeholder photo.
- Preview height: iframe reports scrollHeight, frame fits the whole page and
  scrolls (was clipping at fixed 900px). Shift+Enter inserts newlines inline;
  plain Enter still commits.

FOLLOW-UP 2026-10-09 (uncommitted): the empty state now shows the template
catalog (`PRESETS` in presets.ts — today one entry, display name "Playful
Kindergarten"; the row id stays ujjwal-kids since renaming it needs a data
migration), then the school name. Create provisions with the chosen preset
id + themed starter. A second template is one PRESETS entry, zero editor
changes. The picker shows a live miniature — the real SiteRenderer fed the
starter content, scaled, non-interactive, rebuilt as the name is typed —
not just swatches — plus a "Preview full page" dialog (whole starter page,
unscaled, scrollable), so templates are test-drivable without creating
anything. Creating is non-destructive anyway: nothing is public until
Publish, and with several templates each card gets its own miniature.

TEMPLATE REALIZED 2026-10-11 (uncommitted; check-types 8/8, lint 0 errors,
web unit 93/93, check:openapi clean, migration 0029 applied to dev DB): the
preset is now theme + its own 15-section sample page. `template-starter.ts`
builds the full skeleton (same keys/anchors/nav/footer as the design,
generic SAMPLE content, neutral SVG dummies under
`public/sites/placeholders/`, school name stamped) — written fresh, never
reads any org's row; the 4-section `starter.ts` is deleted and the dead
`UJJWAL_KIDS_SECTION_ORDER` list is gone. Rows carry `preset_version`
(stamped at creation via `ensure`, readable on `draft`) for the future
opt-in update flow. Builder output proven VALID against the contract
(15 sections). Ujjwal's live site untouched. Next: the opt-in "template has
updates" offer UI; browser-walk the Demo-org create flow.
