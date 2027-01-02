# Staff attendance, leave and payroll: rules (draft)

**Status: draft for the owner's review, 2026-12-13. Nothing is built or agreed.**
Mockups: `web/prototype/staff-pay.html` and `mobile/prototype/staff-pay.html`.
Rules marked **(choice)** are a suggestion the owner has not confirmed.

## 1. The staff calendar

The school makes its academic calendar first, then the staff one. The staff calendar starts the same
as the school one, and the office changes the days that differ. Keeping it right is the office's job.

| # | Case | What happens |
|---|---|---|
| C1 | Making the staff calendar | It opens after the academic calendar is made. It starts the same; the office ticks the holidays staff work, or changes nothing. A holiday added to the school calendar later, like Diwali, reaches staff too. |
| C2 | A sudden holiday (rain, strike) | The save asks who is off: everyone, teaching staff, or students only. |
| C3 | Students are off but staff work (vacation, training day) | The office changes that day on the staff calendar, at any time. The staff calendar shows which days differ. |
| C4 | Saturday is different for staff | Staff have their own working week, per group. |
| C5 | Teaching and office staff differ | Two groups **(choice)**. Each person is in one; it starts from "Teaches classes" and can be changed. |
| C6 | One person differs (a guard who works Sundays and is off Wednesdays) | That person gets their own working week. Holidays still apply. |
| C7 | A date outside any session, or before the school calendar is set up | Staff days come from the staff working week, so no date is ever blank. |
| C8 | A holiday is added after that day was marked | Marks stay but stop counting; leave taken that day is given back. Shown before saving. |
| C9 | A holiday is removed after the day has passed | The day becomes "not marked" and must be marked. Nobody turns absent by themselves. |
| C10 | A holiday changes in a finalised month | That month does not change. The difference is offered as a line in the next month, on both months' pages (P7). |
| C11 | Several things say different about one day | The first that applies decides: a staff change for that date, then a holiday in the school calendar, then the person's own week, then their group's week. Opening a day shows which one decided. |
| C12 | An exam day, or a half day for students | Staff work a full day unless a staff change says otherwise **(choice)**. |
| C13 | What passes between the two calendars | Only holidays, and only from the school calendar to staff. Students' weekly days off are not copied, and nothing on the staff calendar changes student attendance. |
| C14 | The office forgets to change a day | It stays a day off for staff. It can still be changed later, until that month's pay is finalised; people then show as "not marked" (C9), or are marked "worked on a day off" (A7). |

## 2. Marking

| # | Case | What happens |
|---|---|---|
| A1 | Normal day | Everyone starts as present, except people on leave (A3); change the exceptions; Save. Nothing counts until Save. |
| A2 | Nobody marked the day | It stays "not marked". Never counted as absent. It shows on the next day's screen and before payroll. |
| A3 | Someone has approved leave today | They start as on leave, not present. |
| A4 | Someone on leave turns up | Mark them present; that day of leave is given back. |
| A5 | Half day | First or second half. The other half is leave (which type) or unpaid. |
| A6 | Late | Minutes are optional. Late is counted and shown but does not cut pay **(choice)**. |
| A7 | Someone works on a day off | "Worked on a day off": give a day off back, pay an extra day, or just note it. |
| A8 | A future date | Only leave can be entered. |
| A9 | A past date | Can be corrected until its month is finalised. The old mark, who changed it and when are kept. |
| A10 | Two people mark at once | The second save shows what the other saved and asks before replacing it. |
| A11 | No network | The marks stay on the phone with "Not saved yet" until Save works. |
| A12 | Joined or left mid-month | Days before joining and after leaving are blank, never absent. |
| A13 | No joining date on file | Already here before mskool: they count from the first day, with full pay. The form never fills in today by itself; the office types a date only for someone new. |
| A14 | Suspended | Not on the marking list. Payroll asks: full, half or no pay for those days. |
| A14a | Suspended for part of a month | The first day and the day it was lifted are typed (default today). Only those days are cut; the rest is paid in full. It still counts in that month's pay after it is lifted, or after they leave. |
| A15 | Moved branch mid-month | Each branch marks its own days. The branch they are in on the last day pays the whole month. If that branch has no payroll for the month, the old one still pays it, and any amount already waiting for them. |
| A16 | The marker marks themselves | Allowed, and the history shows it. |
| A17 | The school starts mid-year | Staff attendance counts from a start date. Earlier months are typed as totals. |
| A18 | Working off-site (exam duty, a trip) | "On duty" counts as present. |

## 3. Checking in on their own phone

One switch for the school, off at the start. When it is on, the school picks one of two ways:
**counts by itself**, or **the office checks it first**.

| # | Case | What happens |
|---|---|---|
| K1 | The switch is off | Staff see no check-in button. The office marks everyone, as in section 2. |
| K2 | On, "counts by itself" | Tapping "I'm here" inside the school area saves Present, or Late, at once. The office only handles what is left. |
| K3 | On, "the office checks it first" | The tap waits. It counts only when the office approves it: one by one, or everyone who looks right together. |
| K4 | Something looks wrong (K5 to K8) | It always waits for the office, in both ways, with the reason shown. |
| K5 | Outside the school area | The phone says how far. They can still send it with a note ("at the sports ground"), and the office decides **(choice)**. |
| K6 | A different phone | Each person has one phone. The first check-in from another one waits; approving it makes that the new phone. |
| K7 | A fake-location app | If the phone reports one, the check-in waits with that reason. Some apps will not be caught. |
| K8 | No network | The tap is kept and sent later, marked "sent later", and waits for the office. |
| K9 | Location is off or unclear | Nothing is sent. The phone says how to turn it on, or to ask the office. |
| K10 | Late | Each person is due at a time (K21), with a few spare minutes. After that the check-in is Late, with the minutes from when they were due. |
| K11 | Nobody checked in and nobody marked them | "Not marked", never absent by itself (A2). The office finishes the list. |
| K12 | The office has already marked them | The office's mark stays. The check-in time shows beside it. |
| K13 | On leave, or a day off, but they check in | It waits. Approving gives the leave day back (A4), or records "worked on a day off" (A7). |
| K14 | The office says no to a check-in | A reason is typed and the person sees it. They go back to "not marked". |
| K15 | No smartphone, or a dead battery | The office marks them. It is never a person's fault in the app. |
| K16 | Check-ins still waiting when payroll is finalised | They are "not marked", so they sit under "Needs fixing" (P3). |
| K17 | Changing the way, or turning it off | Counts from that moment. Marks already saved stay; waiting ones still need an answer. |
| K18 | The person who approves checks in | They can approve their own, and the history shows it, as in A16 **(choice)**. |
| K19 | What the school sees | The time, the distance and the phone. Location is read only at the tap, never in the background. |
| K20 | Going home | Only arriving is recorded. Checking out comes later **(choice)**. |
| K21 | When someone is due | Their own time for that weekday; else, for teachers, the start of the shift they teach in that day, from the published timetable; else their group's time for that weekday (ADR-137). |
| K22 | Morning and day on one day | One check-in, counted from the morning. |
| K23 | The timetable or a time changes later | Check-ins already made keep the time they were measured against. |

## 4. Leave

| # | Case | What happens |
|---|---|---|
| L1 | Types | The school sets them: name, days a year, paid or not, half days allowed, carried forward or not. |
| L2 | Leave longer than the balance | The paid days are used first, the rest is unpaid. Shown before saving. |
| L3 | A holiday or Sunday inside the leave | Not counted as leave **(choice)**. A setting can count them, as some schools do ("sandwich leave"). |
| L4 | Leave across two months | Each month takes its own days. |
| L5 | Leave across two leave years | Each year takes its own days. |
| L6 | Joined mid-year | Days a year are reduced by months left, rounded to a half day. Can be overridden. |
| L7 | Came back early, or stays longer | Change the end date; days go back or are added. Past days taken out of the leave become "not marked". |
| L8 | Overlapping leave | Refused, with a link to the leave already there. |
| L9 | Long leave (maternity) | Its own type. Counts every calendar day; the person stays on the list as on leave. |
| L10 | The day was already marked absent | Recording leave later turns absent into leave, if the month is open. |
| L11 | Balance from before mskool | Opening balance per person, typed once. |
| L12 | Year ends | Carry forward up to the type's limit; the rest lapses. Shown before it happens. |
| L13 | Staff ask for leave in the app | Later **(choice)**. Until then the office records it, and staff see their own balance. |

## 5. Salary

| # | Case | What happens |
|---|---|---|
| S1 | A raise | Has a start date. Old months keep the old salary. |
| S2 | A raise mid-month | Each part of the month uses its own salary. A day rate, or a change between monthly, by the day and not paid, starts on the 1st. |
| S3 | A raise dated in a finalised month | The difference is offered as "Arrears" in the next month, by the day too. For someone on hold, that month is worked out again when the hold goes; once the next month is final, the difference becomes arrears. |
| S4 | Paid by the day (helper, guard) | Rate × days worked. Days off and leave are not paid **(choice)**. |
| S5 | No salary set | They show under "Needs fixing". Set it, or put them on hold (P4). |
| S6 | PF, ESI, professional tax, TDS | Amounts typed per person **(choice)**. mskool does not calculate or file them. |
| S7 | A one-time amount (bonus, uniform) | A line on that month only. |
| S8 | Cash advance | Given once, taken back monthly. The office can skip or change a month. |
| S9 | Deductions are more than the pay | Advance recovery shrinks so the pay never goes below zero; the rest waits. Other deductions stop the finalise. |
| S10 | Someone leaves | Their last month shows days worked and takes back the whole advance. Everything still owed is on one page, the final settlement (D7). |
| S11 | Unused leave when someone leaves | Not paid, unless the school turns it on **(choice)**. When on: casual leave earned up to the leaving date (days a year × months worked ÷ 12, to a half day), less the days taken, × one day's pay. |
| S12 | An advance paid back in cash | Recorded on the advance with a date. Less, or nothing, is then taken from pay. |

## 6. The monthly run

| # | Case | What happens |
|---|---|---|
| P1 | One day's pay | Days in the month, a fixed 30, or a fixed 26. School setting **(choice)**. This sets what an unpaid day costs; unpaid days can never cost more than the month's salary. Someone who joins or leaves mid-month is always paid by calendar days (days employed ÷ days in that month), whatever the setting. |
| P2 | While it is a draft | It follows attendance, leave and salary changes by itself. |
| P3 | Days not marked | Listed under "Needs fixing" and counted as worked for now. Finalising needs them marked, or a clear "count as worked". |
| P4 | One person has a problem | Hold that person and finalise the rest. |
| P5 | Finalised | Slips and that month's attendance are locked. |
| P6 | A mistake found, nobody paid | Reopen with a reason. |
| P7 | A mistake found after paying | The month stays. The correction is a line in the next month, with the reason. Someone who has left still gets it, as a slip with only that line. |
| P7a | A last day, joining date or holiday was typed after the month was final | The page says who it changed, what the pay was and what it comes to now. Still working: a line in the next month. Left and not paid: the slip is worked out again to the last day. Left and already paid, or an advance in it was closed since: the office settles it with them. Three final months back. |
| P7c | Someone is entered after a month they worked in was final | The page lists each month that never paid them, with a button that opens it (last three final months). |
| P7d | An amount is waiting for next month, but next month only tracks payments | It is added to that month's pay. A cut bigger than the pay takes it to zero, and the rest goes to the month after. |
| P7b | Save is pressed again after the reply was lost | Recorded once. If a figure was changed in between, it says what is already saved. |
| P8 | Paying | mskool records it; it does not send money. Date, method and reference per person, or many at once. |
| P9 | Paid in parts | Each payment is recorded; "₹10,000 still to pay" stays on the list. |
| P10 | A payment marked by mistake | Cancelled with a reason. The record stays. |
| P11 | The same month twice | Not possible: one slip per person per month. |
| P12 | A school that doesn't mark attendance | Type each person's unpaid days. Everything else works. A school that doesn't cut for absence can just track payments (T1). |
| P13 | Rounding | Every amount is rounded to the rupee, so the slip always adds up. |
| P15 | Two sums differ | Every pay is worked out twice, two separate ways. If they differ, that person shows "Pay needs checking" with both amounts and is left out. Hold them, finalise the rest, and contact mskool. |
| P16 | A save would leave the books not adding up | Nothing from that save is kept. |
| P14 | Fees | Salaries never enter the fee ledger or fee reports. |

## 7. Salary due and the year

Salary due is pay the school still owes from earlier months. It is kept apart from advances,
which staff owe the school.

| # | Case | What happens |
|---|---|---|
| D1 | A month is not fully paid | The rest stays against its own month and moves to Salary due when the next month's payroll opens. It is never added to the next slip, or it would look earned twice. |
| D2 | Someone was on hold | They are in Salary due, marked on hold. Remove the hold, then pay. |
| D3 | Salary owed from before mskool | One amount per person with a note. It can be paid in parts, and is never counted as pay earned this year. |
| D4 | Paying several months together | Each month gets its own payment entry, oldest first. |
| D5 | Paying more than is due | Refused. Extra money is recorded as an advance. |
| D6 | Someone is owed salary and also owes an advance | Both are shown. They are never set against each other by themselves, except when the person leaves. |
| D7 | Final settlement | One page for someone who left: last pay, unpaid earlier months, leave paid out, less the advance. Pay fixed before their days changed is named under the total, not counted in it. It can be printed and signed. |
| D8 | Someone who left owes more than their last pay | The last pay is zero and the rest stays as an open advance, shown as owed to the school. Record it when they pay, or close it with a reason. |
| D9 | An old amount was typed wrong | It can be changed until something is paid from it. After that, it is closed with a reason and typed again. |
| D10 | The year view | April to March, every person by month. Months before mskool are blank, not zero. People who left stay on it. |
| D11 | What the year totals count | Finalised months only. The open draft and people on hold are shown but not added. |

## 8. Just tracking payments

For a school that only wants to know who is paid and who is not. It is a setting, "How you run
payroll", and the other choice is full payroll.

| # | Case | What happens |
|---|---|---|
| T1 | A new month | On the 1st, last month's salary is added as due for everyone, by itself. Nothing to prepare or finalise. The day can be changed **(choice)**. |
| T2 | How much | Their salary, less the PF, tax and advance typed for them. Absent days never change it. |
| T3 | Someone gets less or more this month | Change that month's amount and type a reason. Next month goes back to normal. |
| T4 | Paying | One person, part of it, or "Mark all paid". Each payment has a date and a method, as in P8 and P9. |
| T5 | Joined or left mid-month | Paid for the days they were employed (P1). The office types the last working day; it need not be the day it is entered. |
| T6 | Paid by the day | They wait at the top until the days worked are typed. |
| T7 | No salary typed | They wait at the top too. The month still goes out for everyone else. |
| T8 | Changing an amount after paying | Not below what is already paid. A cut after that goes into the next month. |
| T9 | Not paid by the next month | It moves to Salary due against its own month (D1). |
| T10 | Slips | Each person still gets a slip. It just has fewer lines. |
| T5a | Left, then came back | The first day back is typed (default today). The days between are not paid and not marked. "They never left" undoes a leaving typed by mistake, and cuts nothing. |
| T11 | Switching to full payroll, or back | From a month that has not started yet. Older months, payments and the ledger stay as they are. |
| T12 | Staff attendance | Can be on or off. It never changes pay in this mode. |

## 9. The payroll ledger

One list of everything that changed what the school owes its staff, for the whole school or one person.
It works the same in both ways of running payroll.

| # | Case | What happens |
|---|---|---|
| B1 | What goes in | Salary owed from before mskool, each finalised month's net pay, each payment, each advance given, taken back or paid back in cash. |
| B2 | The balance | Owed at the start + pay added − paid = salary due. It always equals the Salary due page plus anything unpaid from this month. |
| B3 | Advances | Their own column and their own balance. Never mixed into salary due (D6). |
| B4 | A draft month | Not in the ledger. It enters when it is finalised. |
| B5 | Someone on hold in an older month | The month is in, marked on hold, because the school still owes it. |
| B6 | A payment cancelled | Nothing is erased. A second line puts the amount back, with the reason. |
| B7 | A month reopened (P6) | A line takes the old figure out, and the new one is added when it is finalised again. |
| B8 | A correction | It is in the month it was paid with, never added into an old line. |
| B9 | Deductions (PF, tax) | Shown inside the month's line as earned and deducted. Paying them to the government is not tracked **(choice)**. |
| B10 | One person's ledger | A running balance, line by line. It can be printed and given to them. |
| B11 | Someone who left | Their ledger stays. It should end at zero after the final settlement. |
| B12 | Who can open it | Whoever can see salaries (W2). Nobody can edit a line here. |
| B13 | Fees | Kept apart from the fee ledger (P14). |

## 10. Who sees what

| # | Case | What happens |
|---|---|---|
| W1 | Attendance and leave | Own permission, for the office. |
| W2 | Salaries | Own permission. Org admin has it; they give it to others **(choice)**. Without it, Payroll is not in the menu at all. |
| W3 | Finalise and pay | A second permission, so one person can prepare and another can approve. |
| W4 | Own salary | Whoever runs payroll cannot change their own salary unless they are the org admin. |
| W5 | Every staff member | Sees their own attendance, leave balance and finalised slips, and their own check-in if the school uses it. Never anyone else's. |
| W6 | Someone who left | Sign-in stops. The office can still print or send old slips. |
| W7 | Sharing a slip | A warning if the WhatsApp number is not the one on their record. |
| W8 | A part-paid month | The staff member's own slip shows what was paid and what is still to come **(choice)**. Being on hold shows as "Not ready yet", without the reason. |
| W9 | Setup, for someone without the salary permission | They see only whether payroll is set up, never the figures. |

## 11. Setting it up

Two groups inside the existing school setup guide, not a second guide. The same steps show on
the first visit to Staff attendance or Payroll, with the same progress.

| # | Case | What happens |
|---|---|---|
| G1 | The school doesn't want payroll | "Not now" folds the group away and it stops counting towards setup. It can be opened later from Payroll. |
| G2 | What is already filled in | Leave types, one day's pay and who can mark come with a suggestion, marked "Using the default". They don't count as work to do. |
| G3 | What must be answered | The staff calendar (usually one tap, "same as the school"), leave already taken, how payroll is run, and each salary. |
| G4 | Many people | One grid for everyone, with paste from Excel. On the phone it is one person at a time. |
| G5 | The school joins in the middle of the leave year | Type the days each person has taken since April. Left empty means none taken. |
| G6 | Money from before mskool | Two columns in the salary grid: advance they still owe, and salary owed to them. |
| G7 | Attendance started after the 1st | Started in the first week: that month can be the first payroll, and the days before count as worked. Started later: the next month is suggested **(choice)**. |
| G8 | Checking before the first payday | Each person's usual pay beside what the school paid last month. Every difference needs a fix or a reason before payroll starts. |
| G9 | No figure for last month | "New, nothing to compare" is a reason too. People paid by the day are compared by their day rate. |
| G10 | Attendance set up, payroll not | Works on its own. Payroll without attendance works too (P12). |
| G11 | Setup stops half way | What was typed is kept. The guide opens at the next step. |
| G12 | A second branch | Leave types and pay settings can be copied from the first branch. Salaries are never copied. |
| G13 | The academic calendar isn't made yet | The staff calendar step waits for it, with a link. Attendance can still start on the normal working week (C7). |
| G14 | Only tracking payments | The setup is shorter: choose it, type the salaries, pick the first month. No check against last month. |

## Left out of the first version

Biometric machines, checking out, a QR code at the gate, bank transfer files, PF/ESI/TDS calculation and filing,
shifts and overtime by the hour, pay per period taught, leave requests with approval.

## Sample month used in both mockups

Demo Public School. Today is Thu 3 Dec 2026. Payroll is November 2026 (30 days, so one day is
salary ÷ 30). Teaching staff had 18 working days, office staff 21. Students were on Diwali
break 9–14 Nov; office staff came back on 12 Nov. Tue 24 Nov was a holiday for all. Sat 28 Nov
was teacher training: teachers in, students off.

| Person | Group, job | Salary | What happened | Cut / added | Deductions (PF, PT, advance) | To pay |
|---|---|---|---|---|---|---|
| Ritika Roy | T, English | 32,000 | 18 present | | 1,800 + 150 | 30,050 |
| Arjun Sen | T, Maths | 36,000 | Absent 17, 18 Nov; late 3 times | −2,400 | 1,800 + 150 | 31,650 |
| Farah Khan | T, Science | 34,500 | Sick 23, 25, 26 Nov: 2 paid, 1 unpaid | −1,150 | 1,800 + 150 | 31,400 |
| Kavita Nair | T, Computer | 30,000 → 33,000 from 16 Nov = 31,500 | Half day unpaid 19 Nov | −550 | 1,800 + 150 | 29,000 |
| Sourav Ganguly | T, Social science | 30,000 | Casual leave 27 Nov | | 1,800 + 150 | 28,050 |
| Mou Saha | T, Nursery | 21,000 | 18 present | | 1,260 + 130 | 19,610 |
| Sunita Das | T, Hindi | 27,000 | Left 20 Nov, 10 days after leaving | −9,000 | 1,620 + 150 + 3,000 | 13,230 |
| Imran Sheikh | T, PE | 24,000 | Joined 16 Nov, 15 days before joining | −12,000 | 1,440 + 130 | 10,430 |
| Neha Gupta | T, Art | Not set | 18 present | | | Needs a salary |
| Priya Bose | O, Principal | 58,000 | Casual leave 30 Nov | | 1,800 + 200 | 56,000 |
| Tapan Ghosh | O, Accountant | 28,500 | Late 3 Nov; 20 Nov not marked | | 1,710 + 150 | 26,640 |
| Mina Pal | O, Office assistant | 18,000 | Half casual leave 18 Nov; 20 Nov not marked | | 1,080 + 130 | 16,790 |
| Bimal Mondal | O, Guard | 12,000 | Worked 9 and 15 Nov (days off); 20 Nov not marked | +800 | 0 + 110 + 1,000 | 11,690 |
| Ramesh Das | O, Bus helper | ₹450 a day | Absent 5, 6 Nov; 19 days worked | | | 8,550 |

13 people with a salary: earned ₹3,36,750, deductions ₹23,660, **to pay ₹3,13,090**.

Salary due from earlier months, **₹39,240**, not part of the November figure:

| Person | For | Pay | Paid | Still due |
|---|---|---|---|---|
| Tapan Ghosh | Before mskool, part of March 2026 | 8,500 | 0 | 8,500 |
| Sunita Das | October 2026, paid in parts | 22,230 | 15,000 | 7,230 |
| Mou Saha | October 2026, on hold (new bank account) | 19,610 | 0 | 19,610 |
| Ramesh Das | October 2026, paid in parts | 9,900 | 6,000 | 3,900 |

Sunita Das's final settlement: last pay ₹13,230 (₹16,230 less the ₹3,000 advance) + October
₹7,230 = **₹20,460**. Payroll began in August 2026.

Ledger up to today, with November still a draft: owed at the start ₹8,500 + pay added ₹9,48,619 −
paid ₹9,17,879 = **₹39,240**. Pay added is August to October with Mou Saha's held month
(₹9,29,009 + ₹19,610).

Phone check-in today, when it is on (start 9:00, 10 spare minutes, area 150 m): eight are fine,
Bimal Mondal among them but 20 minutes late. Imran Sheikh is 640 m away at the sports ground and
Neha Gupta is on a new phone, so both wait. Ramesh Das has no smartphone, Arjun Sen has not
checked in, Farah Khan is on leave.

Just tracking payments, November: the amounts follow salaries and dates only, so Arjun Sen gets
₹34,050 and Farah Khan ₹32,550.

Today (Thu 3 Dec), 13 current staff: Farah Khan on unpaid leave until 4 Dec, Arjun Sen absent,
Kavita Nair half day (second half off, casual), Bimal Mondal 20 minutes late, the other 9 present.
