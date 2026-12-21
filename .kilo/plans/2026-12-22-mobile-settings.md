# Mobile slice: Settings (ADR-098)

Mockup: `docs/design/mobile/prototype/settings.html` (List home, approved 2026-12-21).
Web twin: `apps/web/src/features/settings/hub` (72933c9). Same server calls, same
permissions; nothing new on the server.

## Journey

An admin wants to change one setting (late after, due day, a switch) without
remembering which area it lives in.

1. Opens Settings from the drawer (a "Settings" line at the foot) or from the
   Settings chip at the end of More's chip row (after School).
2. Settings home: dark green band (back, "Settings", school + branch pill,
   Search field), then "N things need a look" (amber card), "Me" card,
   "School" list of ten sections with icon tiles.
3. Taps a section → section screen: band with back + title, grouped white cards.
4. Row kinds:
   - switch: changes at once, shows a spinner while it saves, falls back on error;
   - sheet: opens a bottom sheet with title, a short line, the control, a "say"
     sentence and Save (choice sheets save on pick);
   - area pill ("Fees ↗"): pushes that area's own phone screen;
   - "On web" pill: not editable on the phone, tapping says so;
   - fixed: value only.
5. Search screen: field focused, "Try" chips, results with section tile and path;
   tapping a result opens its section and flashes the row.

## Screens and states

| Screen | Loading | Empty | Error | Offline | No permission |
|---|---|---|---|---|---|
| Home | rows show, values fill in; need card waits for reads | no needs → card hidden | reads fail quietly (values blank) | same as error | sections the caller can't read are hidden |
| Section | per-row value blank until read | payroll not started → one row "Not started" | value blank; a save error shows a Notice and the switch goes back | save fails → Notice | rows without write show no chevron, sheets don't open |
| Search | — | "Nothing called …" | — | — | rows filtered by the same permissions |
| Sheets | Save shows a spinner | — | error line inside the sheet, sheet stays | same | not opened |

## Parity ledger (web → phone)

| Web row | Phone |
|---|---|
| School: details, receipt logo, branches, setup | details → /branches; logo → fee PrintingSheet; branches → /branches; setup "On web" |
| Sessions, terms | /sessions; terms pill → /terms |
| Students: admission no., class teachers, classes, subjects, teaching, family codes | /students/admission-numbers; switch; /class-section; /subject-mapping; /teaching; Students tab |
| Attendance: mode, late, late present, more rules, calendar, family rank | choice sheet; stepper sheet; switch; /attendance/manage/policy; /attendance/manage/calendar; switch |
| Fees: structures, months, taken, due day, late fee, bills, receipts, modes | /fees/setup/structures; Fee setup's MonthsSheet; /fees/setup/previous-dues; day sheet; new late fee sheet (mockup); choice sheet; PrintingSheet; fixed |
| Exams: grades and rules, check marks | /exams/setup; switch |
| Print designs | "On web" |
| Staff: roles, codes, leave types, sandwich, staff days, check-in, place, start times | /roles; /staff-list; /staff-days/settings; switch; /staff-days/settings; /staff-days/check-in (x3) |
| Payroll: due day, basis, unpaid from, salaries | day sheet; choice; choice; /payroll/salaries; not started → /payroll/settings |
| Notifications: what goes out, Bangla dates, wording, website | "On web" (no phone screen); switch; "On web"; "On web" |
| Me: profile, password, language | /profile; /profile; language is English-only on the phone → fixed |

Left out, as on web (no backend): school logo outside receipts, own name and
phone, which branch the app opens on, "recently changed", tiles home.

## Chunks

1. `screens/settings/{look,parts,sheets,sections,home,search}.tsx`, routes
   `app/(staff)/settings/{index,[section],search}.tsx`.
2. Entry points: drawer foot line (nav.ts), More chip (area-bar).
3. Walk in the phone web build (owner: web build is enough for testing).

## Checks

`pnpm --filter mobile check-types`, lint, the More/nav unit tests, a walk of
home, every section, one save per sheet kind, search, both entry points.
