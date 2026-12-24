# Phone: WhatsApp to parents (ADR-102)

**Actor.** Office staff and class teachers, on a phone, with WhatsApp installed.

**Journey.** Do the job (take a payment, save attendance, check homework, publish a result), then tell
the family from the same screen: tap WhatsApp, read the filled-in text, press Send in WhatsApp, come back.

| Screen | What it gains | When it is hidden |
| --- | --- | --- |
| Receipt, new and old | WhatsApp receipt; the new one says what is left | bounced, reversed, cancelled, no number |
| Dues list | logo in place of the arrow on rows that owe | collect mode, nothing owed, no number |
| Saved attendance | WhatsApp absent families (a list) | nobody absent has a number |
| Student's attendance | WhatsApp the family; low attendance text under 75% of marked days, else hello | no number |
| Checked homework | WhatsApp families of not done and incomplete, after a save or on opening it again | unsaved marks, or nobody to follow up |
| Published result | families list, and one student's action | held, changed since, no card, no marks |
| Admission done | WhatsApp the family | no parent added |
| Settings, Notifications | Messages are in: English or Bangla | no `school_settings:update` |

**States.** Loading or offline: the button still opens the chat, with no text. No number: the list says
so on that row. Refused: buttons need `student:read` and don't draw without it. WhatsApp missing: an alert.

**Lists** use one sheet (`components/whatsapp-sheet.tsx`): families with a number come first. WhatsApp opens one chat at a time, and a tick
shows who was opened.

**Icon.** `AppIcon name="whatsapp"` draws WhatsApp's own logo on both platforms.
