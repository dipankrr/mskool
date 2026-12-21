# Notifications: inbox and Android push (plan of record)

Status: **agreed with the owner in conversation up to 2026-12-20; build started
2026-12-20 on `main`.** Replaces the 2026-11-09 draft.

Already done before this plan: ADR-092 (`396d9f5`) put `expo-notifications`
in the first store build, made the Firebase project `mskool` and uploaded its
FCM V1 key to EAS. Everything else here is new.

---

## 1. Decisions

1. **Android at launch, push included.** iPhone later with the same code.
2. **Parents and staff both get an inbox.** Parents on the app only; staff on
   the app and behind a bell in the web desk header (no browser pop-ups yet).
3. **Read style.** Parents: one inbox row per child, and a "seen up to" time
   per login; opening the inbox clears the bell. Staff: a read mark per item
   and "Mark all read".
4. **Kept for:** inbox 3 weeks; event queue 7 days (only for no-repeat keys);
   push deliveries 2 days. Nothing else grows.
5. **No rows for children with no active family login.**
6. **Expo push relay** (free, 600 per second, 100 per request). Sending
   directly to Firebase is the fallback; only the sender would change.
7. **No new infrastructure.** The queue is a Postgres table; the clock is a
   cron route like `/api/cron/fees`.
8. **No category switches at launch.** Each category is its own Android
   channel, so parents can mute one in phone settings.
9. **Quiet hours 22:00 to 07:00 (India time).** The inbox row appears at once;
   the push waits until 07:00.

## 2. How it works

```
event hook / reminder job / manual send
        -> notification_events (one row per thing that happened)
tick (every minute)
        -> fan-out: still valid? who? text -> notifications (inbox)
                                            -> push_deliveries (one per phone)
        -> sender: Expo in batches of 100 -> Firebase -> phone
        -> receipts: switch off phones whose app was removed
        -> cleanup: old rows in small batches
```

- **Hooks write inside the caller's transaction, under a savepoint**, so a
  failed notification never fails a fee payment or an attendance save, and a
  rolled-back save sends nothing.
- **A kind list in code** (`packages/services/src/notify/kinds.ts`) holds,
  per kind: category, audience, delay, grouping, "still valid" check, text and
  link. Adding a notification is one entry plus one `emit` call.
- **Grouping:** same kind, same child, same India day -> one inbox row whose
  count and text are updated ("3 new homework").
- **Access is checked twice:** at fan-out, and again just before a push is
  sent (a revoked parent gets nothing, even from a held push).
- **Phones** belong to the latest login that registered them and are removed
  at sign-out. They are not tied to the session, so a family whose session
  expired still gets pushes; tapping one opens sign-in.
- **Only the live server sends** (`PUSH_ENABLED=true`). Elsewhere deliveries
  are marked `skipped`.

## 3. Tables (`packages/db/src/schema/notification.ts`)

| Table | Holds |
|---|---|
| `notification_events` | kind, org, school, student or user, source id, details, send after, status, unique key |
| `notifications` | the inbox: family rows by child, staff rows by user; category, kind, text, link, count, read time (staff) |
| `notification_seen` | a family login's "seen up to" time |
| `push_devices` | Expo token, user, platform, last seen, switched off and why |
| `push_deliveries` | one per phone per inbox row: status, Expo ticket, error |

## 4. Launch events

| Kind | Who | Delay | Notes |
|---|---|---|---|
| `attendance.absent` | family | 15 min | today only; dropped if no longer absent |
| `attendance.corrected` | family | none | absent alert already sent, then marked present |
| `homework.given` | family | 2 min | grouped per day; Undo removes it from the inbox |
| `homework.checked`, `homework.redo` | family | 2 min | only children newly checked in that save |
| `fees.received` | family | none | cleared payments only (a cheque when it clears); none for payment dates over 2 days old |
| `results.published` | family | none | first publish only, not re-issues |
| `homework.question` | staff (the homework's teacher) | none | a parent asked or replied |
| `homework.handed_in` | staff (the homework's teacher) | 10 min | grouped per homework per day |

Push text never carries marks or amounts (lock screens are public).

## 4b. Second batch (2026-12-21)

Kinds in `packages/services/src/notify/kinds-more.ts`.

| Kind | Who | Delay | Notes |
|---|---|---|---|
| `attendance.late` | family | 15 min | today only; dropped if no longer late |
| `attendance.holiday` | family, whole school | 5 min | future holidays only; one per save |
| `homework.reply` | family | none | a teacher wrote on the homework (private thread or class board) |
| `homework.missing` | family | 2 min | not handed in by close, or marked "not done" (no longer sent as "checked") |
| `fees.bounced` | family | none | a cheque bounced |
| `fees.refunded` | family | none | a refund, or a cleared payment reversed |
| `fees.charge_added` | family | 2 min | one-off charge; not when paid on the spot |
| `fees.concession` | family | 2 min | a concession or a waived line |
| `exams.scheduled` | family | 2 min | exam moved to scheduled; children with a paper |
| `staff.checkin_waiting` | holders of `staff_attendance:mark` | none | grouped per day |
| `staff.checkin_result` | the staff member | none | approved or refused |
| `staff.leave_recorded` | the staff member | none | new leave only |
| `staff.slip_ready`, `staff.salary_paid` | the staff member | none | no amounts |
| `staff.teaching` | the teacher | none | new class teacher or subject |

Timed reminders (`notify/reminders.ts`), run by the tick once a day inside an
India-time window:

| Kind | From | Who |
|---|---|---|
| `student.birthday` | 08:00 | the child's family |
| `fees.due_soon` | 09:00 | fees due in 3 days, unpaid |
| `fees.overdue` | 09:00 | fees due 7 days ago, unpaid (once) |
| `attendance.not_marked` | 10:30 | class teacher of an unmarked section on a working day |
| `homework.due_tomorrow` | 18:00 | app homework due tomorrow, not handed in |

## 4c. A branch's own text (ADR-094, 2026-12-21)

Every kind's text is a template with fill-ins (`notify/text.ts`). On the web desk,
Settings → Notifications (`/notification-settings`, `school_settings:update`) lets a
branch reword any case, switch Bangla dates on for its own text, turn kinds off, and
copy all of that from another branch. Stored in `notification_templates` and two
`schools` columns; read at fan-out, cached a minute per process. Router
`notificationText.get / save / reset / setOn / setBanglaDates / copySources / copyFrom`.

## 4d. Reminders sent from the desk (2026-12-21)

| Button | Kind | Who | Limit |
|---|---|---|---|
| Attendance Today: Remind, Remind all, Remind the teacher | `attendance.remind` | class teacher, else the section's teachers | once per section per 30 min |
| Fees → Dues: Send reminder (ticked, owing) | `fees.reminder` | families with the app | once per child per day |
| Exam → Marks: Remind in the app (web and phone) | `exams.marks_pending` | teachers of written papers short of marks | once per teacher per exam per hour |

Attendance Today also shows, beside each absent or late child, whether the family
was told in the app (Told 10:15 / Telling 10:32 / No app / Not told). Router
`deskReminders.attendance / fees / marks / familyNotices`. Sign-out on the phone now
stops when the server didn't hear "stop pushes", so a signed-out phone never keeps
the old login's pushes.

## 5. Routes

- `portal.notifications.list / unseenCount / markSeen` (family, ownership).
- `notifications.list / unreadCount / markRead / markAllRead` (staff, by the
  caller's own user id).
- `notifications.registerDevice / unregisterDevice` (any signed-in user).
- `POST /api/cron/tick` with `Authorization: Bearer <CRON_SECRET>`: notification
  fan-out, sending, receipts and cleanup, plus the homework sweeper (scheduled
  homework has no other way to run on Hostinger).

## 6. Not at launch

iPhone, category switches, fee reminders and other timed reminders (the tick
is ready for them), school notices, "Please pay" button, browser pop-ups,
action buttons, pictures, countdowns, SMS or WhatsApp.

## 7. Owner steps

- Set `PUSH_ENABLED=true` and (optional) `EXPO_ACCESS_TOKEN` on the live API.
- Add a cron-job.org job: `POST https://api.mskool.in/api/cron/tick` every
  minute with the `CRON_SECRET` bearer.
- Walk on a real Android phone, including a Xiaomi, Oppo or Vivo.
