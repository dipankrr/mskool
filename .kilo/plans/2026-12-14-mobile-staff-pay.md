# Phone: staff attendance, check-in, payroll

Decisions: ADR-088, ADR-089, ADR-090. Rules: `docs/design/staff-pay-rules.md`.
Mockup: `docs/design/mobile/prototype/staff-pay.html`. Web side: the two other plans dated 2026-12-14.

## Who and what for

- **Office**: finish today's staff list in under a minute, answer odd check-ins, record leave.
- **Any staff member**: tap once on arriving, see their own days, leave and salary slips.
- **Payroll person**: see who is still to be paid this month, write down payments, send a slip.

## Screens and what they call

| Screen | Route | Calls (`staffAttendance.*` unless said) |
|---|---|---|
| Card on Home | Home | `my.today`, `my.checkIn` |
| My attendance | `/my-attendance` | `my.month` |
| Staff today | `/staff-days` | `info`, `start`, `day`, `saveDay`, `fillDays`, `checkIns.approve`, `checkIns.refuse` |
| By month, one person | `/staff-days/month`, `/person` | `register`, `cell`, `saveDay` |
| Leave, form, already taken | `/staff-days/leave`, `/leave-form`, `/taken` | `leave.*` |
| Staff calendar | `/staff-days/calendar` | `calendar.*` |
| Settings, leave type, phone check-in | `/staff-days/settings`, `/leave-type`, `/check-in` | `settings.*` |
| Payroll month, pay several, slip | `/payroll`, `/pay`, `/slip` | `payroll.*` |
| Due, old amount, ledger, one person's ledger | `/payroll/due`, `/old-due`, `/ledger`, `/person-ledger` | `payroll.*` |
| Salaries, person, form, advances, year, settings | `/payroll/...` | `payroll.*` |
| My salary slips | `/my-salary` | `payroll.my.*` |

More has a Payroll area (only with `payroll:read`), and Staff starts with today's attendance.

## When things go wrong

- **No internet at check-in**: the tap is kept on the phone with its time, the card says "Kept at", and
  it is sent by itself later. The office looks at it. Sent within two minutes it counts as a normal tap.
- **No internet when the office marks**: the marks are kept on the phone and can be saved later.
- **Two people save one day**: named, then keep theirs or save over it.
- **Too far, location off, location refused, phone unsure**: each has its own sheet with what to do.
- **Refused check-in**: the reason is on the card with "Check in again".
- **No permission**: one line on who to ask. Payroll is not in the menu at all.
- A saved sheet waits for the new figures before it closes, so nobody pays twice from an old screen.

## Accessibility

Every mark, button and row has a spoken label with the person's name. Colour is never the only sign:
marks have words, the month grid is read out as totals.

## Outside references

`expo-location ~57.0.24` (Expo SDK 57): https://docs.expo.dev/versions/v57.0.0/sdk/location/ . Foreground
only. It is a native module, so a new app build is needed before this works on a phone.

## Walked on the Android emulator on 2026-12-14 (Android, 1080 x 2400)

Office: mark a day, mark sheet, by month, share the register, one person's month, leave recorded and
cancelled, staff calendar change, weeks, new leave type, leave already taken, first start.
Check-in: too far with a note, approve, refuse, check in again, office-checks-first, no internet.
Payroll: first set-up, month, change an amount, part payment, hold, cancel a payment, share a slip, pay
several, salary raise, advance given and paid back in cash, ledgers, year, settings. A teacher sees only
their own record and slips.

Not walked: a real phone and iOS, large text, location switched off or refused, a fake-location app and a
second phone (covered by tests), two people saving at once on the phone, adding an old amount, printing.

## Next

1. Full payroll: unpaid days cut pay by themselves.
2. Staff asking for leave from the phone.
3. A "Phones in use" list. Today, approving a check-in from a new phone makes it theirs.
