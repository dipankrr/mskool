# Web Students module — checklist (2026-12-07)

The phone app is NOT the reference for screens, layout or placement. It is only a
list of capabilities the server already has (e.g. new vs returning admission) so
none get missed. Each web screen is designed for what an office desk needs. Look:
v1 desk (docs/design/web/prototype/web-desk.html). Old web pages: don't let their
UI/UX shape the new ones; pages that work and fit the new look can stay.

Decided 2026-12-07: ID cards don't belong on the student list (that was a phone
placement); Add many is later. All printing lives on one Print screen; the
list's bulk "Print" opens that screen with the ticked students (later, not now).

## 1. List — built (f3c2b06), gaps
- [x] Views with counts, class → section pickers, Filters + chips, Class/Sec/Roll columns, side panel, J/K/X/Esc, bulk bar
- [ ] Views to match phone: Not placed (have), Left (have), **Alumni**, All
- [ ] Sort: Class and roll / Name / Newest admission
- [ ] Filters: **Missing → no section / no parent / no photo**; admission year
- [ ] Attention chips: "N need a section", "N have no parent", "N have no photo"
- [ ] Columns menu offers every stored field: DOB/age, gender, admission date, blood group, religion, category, mother tongue, phone, email, address/city, Aadhaar (masked), medical (needs roster contract + service change)
- [ ] Row status pills: left status (graduated green, others red), Inactive, No section
- [ ] Header actions: Print ID cards, Add many, Add student
- [ ] Export (real file), bulk actions that work (print ID cards for ticked, move section, family logins)
- [ ] Student name is a real link (open in new tab) as well as row → panel

## 2. Profile page `/students/[id]` — rebuild
- [ ] Band: photo (change), name, Adm no · age · gender · blood group, placement capsule Class / Section / Roll with "Add section" / "Add roll" / "Enrol", today's attendance chip; left students: slate band + status/date/reason banner
- [ ] Actions: Call, Message, Add parent, Place in section, Collect fees, ID card; left: Collect, Rejoin
- [ ] "To finish" card (enrol, section, parent, fee plan; "N for others")
- [ ] "Heads up" card: medical + emergency call, fees overdue, absences, missed homework, failed/dropped results
- [ ] Tiles: attendance (% + strip), fees (due, months paid, strip / No plan), results (%/grade, best/weakest, change), homework
- [ ] Family card: guardians with tags + call, add/edit/detach, family app login row
- [ ] Details: grouped School record / Contact & address / Health / Background (Aadhaar masked), "Still empty" note
- [ ] More menu: photo, change roll, move class/section, family login, admission slip, fee statement, student is leaving
- [ ] Tabs or sections for full fees, attendance, results history

## 3. Admission — full form, rebuild on `student.admit`
- [ ] Student: photo, first/middle/last, DOB, gender, admission number (auto from school setting via nextAdmissionNumber, "Use X" suggestion, clash refused), admitted on
- [ ] Class: class, section with strength / decide later, **New admission vs Already studying here** (isNewAdmission)
- [ ] Family: father, mother, more guardians, who to call first; phone = family sign-in; shared phone links siblings
- [ ] More details (optional): contact, background, address, health
- [ ] Duplicate check via possibleDuplicates (Admit anyway / Open them)
- [ ] Check step, one save, lost-reply safety
- [ ] Done: admission slip (due today → collect / print), what was saved, admit another, open record
- [ ] On the web: one full page (not a dialog), sections side by side, keyboard friendly

## 4. Edit
- [ ] All fields incl. contact, background, address, health; admission number change (changeAdmissionNumber, audited); deactivate

## 5. Status
- [ ] Student is leaving (transferred out / withdrawn / expelled, last day, reason) → enrollment.leave
- [ ] Rejoin → student.rejoin
- [ ] Place in section / change roll / move class or section → enrollment.update / move (class locked once fees or marks)

## 6. Family login
- [ ] Status per guardian, open a link (portalAccess.ensureLink), revoke

## 7. Add many (bulk) — new on the web
- [ ] Board per class/section; start (already here? section/whole class; Excel / empty sheet / paper via chatbot)
- [ ] Sheet with all columns, fix list, save in batches; edit saved students in bulk
- [ ] Web is the natural home for this (big screen, Excel)

## 8. Photos — rebuild on roster
- [ ] Coverage per section, upload a class by roll order or by file name = admission number (works on web: file names visible), match grid, swap, skip, retry

## 9. Print
- [ ] ID cards from list filters / ticks / profile (idCard.print.*)
- [ ] Admission slips: single + list by date range/class (admissionSlip.*)
- [ ] Fee statement from profile

## 10. Settings
- [ ] Admission numbers: auto on/off, follows last / format (prefix, digits, start), preview

## Not on the phone either (decide later)
Promotion, TC document, documents upload, notes, class history, explicit sibling linking.

## Known inconsistencies to settle
- Admit Check says admission number is permanent; edit lets you change it.
- Guardian extra fields (email, occupation, income, qualification, address, Aadhaar) exist in the DB but no API reads/writes them.
- previous_school_records and student_relationships tables have no API.
