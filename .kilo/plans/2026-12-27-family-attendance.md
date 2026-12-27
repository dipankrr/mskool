# Family Attendance in the new look (ADR-114)

Mockup: `docs/design/mobile/prototype/student-attendance-v5.html`.

**Journey.** A parent opens the tab and reads today in one word. They look over the month, tap a day
to see what happened, then change month, or look at the term or the year. Lower down: the class, then badges.

**States.** Today: present, late, half day, absent, leave, no school, not marked yet. A past month.
Term and Year. No terms. No rank yet, with the reason. Names hidden by the school. Loading, no
connection with nothing saved, no connection with old data.

**Slices.** 1 server: `portalAttendance.session`, photos. 2 theme, art and shared parts. 3 the screen.
4 walk and screenshots.

**Left out.** Arrival time, reason for an absence, asking for leave (no teacher side).

**Sample screens.** `mskool://family-attendance-preview` in a dev build, with `?day=absent|holiday|unmarked`,
`?period=term|year`, `?month=2026-11`, `?names=hidden`.
