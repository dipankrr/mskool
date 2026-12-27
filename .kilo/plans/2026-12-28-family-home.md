# Family Home in the new look (ADR-114, ADR-115)

Mockup: `docs/design/mobile/prototype/student-home-v6.html`.

**Journey.** Home answers "what does the next school day need": its classes, the homework still to do and
the things to bring. Before and during school it is about today, from the end of school about tomorrow.
Below that: attendance, the last result, fees, and news from teachers.

**States.** Today: before school, in school, attendance not marked, present, late, half day, absent, on
leave, exam. Ahead: things to do, all ready, no homework, exam, day off tomorrow (the tab names the day),
holidays, new session. On any day: a result just out, fees overdue, no timetable, long names, no internet,
several children, loading, failed, no child linked.

**Slices.** 1 rules with tests. 2 `portalTimetable.days` with tests. 3 the scene, Bookie and the bag.
4 the screen on live data, with a preview of every state. 5 walk and screenshots.

**Differs from the mockup.** The child menu does not count each child's homework, since that is one more
request per child. With one child the header opens Profile. The bar under the run of days heads for the best
run of the year, then for the next badge. An exam says "Exam" with the subject below, because long subject
names broke. A new session is called that, as the class is already in the header.

**Left out, no school side yet.** Things to bring that are not homework, school notices with a picture,
arrival time, telling the school why a child is absent, chapters to revise.

**Sample screens.** `mskool://family-home-preview?case=evening` in a dev build; the cases are in
`src/family/screens/home/preview.tsx`.
