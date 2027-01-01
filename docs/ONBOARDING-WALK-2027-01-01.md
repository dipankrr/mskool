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
      "Paid for later months too?" beside + Add February. **That line is not seen in the browser yet.**
- [x] **5. Schools that run January to December are treated as unusual.** The choices are only 2026-27 and
      2027-28 (April starts). With own dates typed, neither is selected. Proposal: add 2027 (Jan to Dec).
- [x] **6. Hints don't follow the chosen dates.** "Many schools take admission and annual fees in March" and
      "this session's before 1 Jan" are wrong when the session itself starts on 1 Jan.
- [x] **7. Fees already collected is asked for nothing when joining partway.** Their sheet always shows, so the
      question now shows only when the first day is the session's first day.
- [x] **8. Dates and questions showed before a session was picked**, based on a guess. They wait for the choice now.
- [ ] **12. The old dues question mixes two things** (owner). Its hint counts this session's unpaid months, which are
      already on the fee sheet, so a clerk could enter January twice. Proposal: "Do any families still owe money
      from last session?", hint "Only what's left from before the session started. This session's unpaid fees
      come later, on the fee sheet."
- [ ] **13. Yes and Not sure yet do the same thing** (owner asked what each changes). Proposal: only Yes and No, with
      "Not sure? Choose Yes."

## Fees already paid (`/fees/old`)

- [ ] **14. "Bring in fees from when?" is asked even when a school joins in the session's first month.** Proposal: skip it
      and use the session start.
- [ ] **15. Its two choices don't say which to pick.** Proposal: mark the session start "Best for most schools", with a
      small example under each.
- [ ] **16. The old due box says "Still unpaid from last year"**, wrong for a school that brings fees in from its joining
      day. Proposal: "Still unpaid from before 10 June" for them.

## Sign-in (`/login`)

- [x] **9. Continue could be pressed before 10 digits** (owner). Now it stays grey, the field counts
      the digits left, and a tick shows at 10.
- [x] **10. Looked plain** (owner). Each step has its own icon and colour; "New here?" stands apart with a key.
- [x] **11. The page jumped down when the joining code step opened**, leaving a blank strip. An old fault.
