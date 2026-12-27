# Family Homework in the new look (ADR-114)

Mockup: `docs/design/mobile/prototype/student-homework-v5.html`.

**Journey.** The tab opens on the next day with homework and says how much is left. The child opens one,
does what it asks (tick, photos or typed answer, quiz, bring to class) and goes on to the next.

**States.** List: left, all done, late, sent back, missed, no homework, holiday, none yet. One homework:
to do, late, sent, done, sent back, checked (mark, grade, remark), incomplete, absent, missed, with teacher.
Sending: uploading, failed, full, camera not allowed, send failed. Quiz: start, carry on, hand in with gaps,
score, waiting for marks, score held. Loading, no connection with and without saved data.

**Slices.** 1 week rules with tests. 2 list. 3 one homework, with sending on the page. 4 quiz and
questions. 5 walk and screenshots. No server change was needed.

**Differs from the mockup.** A quiz opens its own page, not a sheet over the list, so the teacher's
words and Questions are reachable. News from teachers on other days has its own short list.

**Sample screens.** `mskool://family-homework-preview?case=list` in a dev build; the cases are in
`src/family/screens/homework/preview.tsx`.
