# Phone: monthly fee report (ADR-117)

**Actor.** The owner or accountant, on a phone, with `fee_report:read`, in one branch and session.

**Outcome.** Know what one month brought in and what parents still owed when it ended, then print it or send it.

**Journey.** Fees tab, ⋮, Monthly report (or the sidebar) → this month, on Received → Still owed → a class → call a parent.
Month arrows, or the month's name for all twelve. Share → Print or Share PDF.

**Design.** `docs/design/mobile/prototype/monthly-fee-report.html`. The sheet has no picture of the page: the app has no
web view, and the print dialog shows one.

| Screen or sheet | Procedure |
| --- | --- |
| `/fees/report` | `fees.dashboard.monthReport` |
| A day's receipts | `fees.dashboard.receipts`, needs `fee_payment:read`; without it the row doesn't open |
| A class's students | `fees.dashboard.monthReportClass` |
| Share or print | `fees.document.monthReport` |

| State | What shows |
| --- | --- |
| Loading | skeletons; changing month keeps the old one, faded and untouchable, until the new one lands |
| No money, no fees | a line saying so; the other tab still works |
| Error, offline | the error card with Try again, and pull to refresh |
| Denied, no session | the empty states the Fees tab uses |
| Past month | worded as of its last day; "Paid since" and no call button for a student who has paid since |
| Payments still being added (ADR-113) | said once above the class; no call buttons |

**Nothing is submitted here**, so there is no keyboard, resume or double-tap case. Back closes a sheet first.

**Accessibility.** The day chart is one adjustable control that reads the day, amount and receipts. Class rows read name,
percent and amount. Targets are at least 44.

**Reference.** Expo SDK 57, `react-native-svg` ring from the Fees tab, `@gorhom/bottom-sheet` through `bottom-sheet.tsx`,
`expo-print` and `expo-sharing` through `fees/print-sheet.tsx`.

**Proof.** `figures.test.ts`; types and lint; both tabs, all sheets, an empty month and the menu walked on the web build at
390 wide against the demo school, compared with the mockup, the web page and the Fees tab. Still to do on a device:
Android back, printing and sharing, the dialler, TalkBack, iOS.
