# Staff attendance (web)

Decision: ADR-089. Rules: `docs/design/staff-pay-rules.md`. Mockup: `docs/design/web/prototype/staff-pay.html`.

## What is where

- Tables: `packages/db/src/schema/staff-attendance.ts`, migration 0083.
- Rules: `packages/services/src/staff-attendance-maths.ts` (pure, tested). `staff-attendance-store.ts`
  loads the facts once (`openBook`) and is the only writer of marks. Services: `staff-attendance`,
  `staff-leave`, `staff-calendar`.
- API: `packages/trpc/src/routers/staff-attendance.router.ts`.
- Web: `apps/web/src/features/staff-attendance/desk/`. Pages: start, By day, Month register, Settings,
  Staff leave, Leave already taken, Staff calendar. All wording is in `copy.ts`.

## Walked in the browser on 2026-12-14 (demo school, 1440 and 1366 wide)

Start, mark a day with every status, leave without saving, catch up on missed days, work on a Sunday,
two people saving the same day, a day to come, a day before the start, the register with a correction and
its history, print page, CSV, record a leave part paid, a clash, change a leave, change a staff day and put
it back, own working week, view-only access.

Not walked: a real printer, saving "Leave already taken" and its paste, cancelling a leave, adding or
removing a leave type, a new group week. The server side of all of these but the paste and the printer is
covered by tests.

## Next

Phone check-in and the phone screens are done: `2026-12-14-mobile-staff-pay.md`. On the web, check-in is
in Settings, By day (To check, Not in yet, Marked) and the register's day box; walked the same day.

1. Staff asking for leave.
2. Full payroll: unpaid days cut pay by themselves.
3. Done 2026-12-14: a staff attendance group in the school setup hub.
4. Link "Add a holiday" back to the staff calendar after it is saved.
