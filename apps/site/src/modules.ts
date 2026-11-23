// Every module mSkool has or plans. Drives /modules and /modules/<slug>/.
// status "live" = in the app today; "soon" = planned, shown as Coming soon (no promises on dates).
// Keep claims to what the app really does; a planned feature goes under a "soon" module.

export type CatId = "students" | "attendance" | "academics" | "finance" | "apps";
export type Status = "live" | "soon";

export interface Category { id: CatId; name: string; blurb: string; color: string; bg: string }
export interface Module {
  slug: string;
  name: string;
  /** One line under the name on cards. */
  short: string;
  cat: CatId;
  icon: string; // Phosphor icon name, without the ph- prefix
  status: Status;
  /** Search phrase this page should rank for; used in the <title>. */
  keyword: string;
  /** Page headline. */
  headline: string;
  intro: string;
  features: [string, string][];
  steps: [string, string][];
  roles: string[];
  faqs: [string, string][];
  related: string[];
}

export const CATEGORIES: Category[] = [
  { id: "students", name: "Admissions and students", blurb: "From the first enquiry to the last certificate.", color: "#0E7490", bg: "#E3F5F8" },
  { id: "attendance", name: "Attendance and transport", blurb: "Who is in, who is out, who is on the bus.", color: "#0B6B3A", bg: "#E8F5EE" },
  { id: "academics", name: "Academics and exams", blurb: "Teaching, marks and results without the mark sheet.", color: "#C4520A", bg: "#FFF0E3" },
  { id: "finance", name: "Fees and operations", blurb: "Money, staff and branches, all in one place.", color: "#1D63C7", bg: "#E8F1FD" },
  { id: "apps", name: "Apps and communication", blurb: "One app for staff, one for families, the office on the web.", color: "#6941C6", bg: "#F1ECFD" },
];

export const MODULES: Module[] = [
  // ===== Admissions and students =====
  {
    slug: "admissions", name: "Admissions", short: "Admit a student in two minutes", cat: "students", icon: "user-plus", status: "live",
    keyword: "school admission management software",
    headline: "Admit a student before the parent finishes their tea.",
    intro: "Fill one short form on the phone or the office computer. mSkool gives the student an admission number, puts them in their class and section, and sets up their fees.",
    features: [
      ["One short form", "Name, class, parents and phone. Everything else can wait."],
      ["Admission numbers", "Numbered for you in your school's own format."],
      ["Fees set on day one", "The student's fee plan starts from the month they join."],
      ["Siblings linked", "Brothers and sisters share one family login."],
      ["Photo on the spot", "Take the photo with the phone camera while you admit."],
      ["Works on any phone", "No computer needed at the admission desk."],
    ],
    steps: [["Fill the form", "Student, parent and class details."], ["Check the fees", "mSkool shows the fee plan for that class."], ["Done", "The student appears in registers, fees and the family app."]],
    roles: ["Office staff", "Principal", "Owner"],
    faqs: [["Can we bring in our existing students?", "Yes. Send us your Excel sheet and we import every student, free."], ["Can teachers admit students?", "Only staff you give the admissions permission to."]],
    related: ["student-records", "academic-setup", "fees"],
  },
  {
    slug: "enquiries", name: "Enquiries and follow-ups", short: "Never lose an admission lead", cat: "students", icon: "phone-call", status: "soon",
    keyword: "school admission enquiry management",
    headline: "Every enquiry followed up, every season.",
    intro: "Log walk-ins and calls, set a follow-up date and see who still needs a call. When a parent says yes, the enquiry becomes an admission in one tap.",
    features: [["Walk-ins and calls", "Log an enquiry in seconds from the front desk."], ["Follow-up reminders", "See today's calls when you open the app."], ["One tap to admit", "Details carry over into the admission form."], ["Season report", "How many enquired, visited and joined."]],
    steps: [["Log the enquiry", "Parent, child, class wanted, source."], ["Follow up", "Calls and notes on one timeline."], ["Admit", "Turn a yes into an admission."]],
    roles: ["Front desk", "Office staff", "Owner"],
    faqs: [["Is this available now?", "Not yet. Tell us on WhatsApp if you want it and we'll put you on the early list."]],
    related: ["admissions", "student-records"],
  },
  {
    slug: "student-records", name: "Student records", short: "One profile per student, always up to date", cat: "students", icon: "identification-card", status: "live",
    keyword: "student information system for schools",
    headline: "Every student on one page, not in five registers.",
    intro: "Each student has one profile with their class, parents, photo, fees, attendance and results. Search by name or admission number and find anyone in seconds.",
    features: [["One profile", "Details, family, fees, attendance and results together."], ["Fast search", "By name, admission number or parent's phone."], ["Status that means something", "Active, left, passed out, each kept for the record."], ["Photos for the whole class", "Photo day mode shoots a class in minutes."], ["History kept", "Past sessions stay readable after promotion."], ["Export any time", "Download your students to Excel."]],
    steps: [["Search", "Type a name or number."], ["Open the profile", "Everything about the student, one scroll."], ["Act", "Collect fees, call a parent, print an ID card."]],
    roles: ["Office staff", "Class teacher", "Principal", "Owner"],
    faqs: [["Who can see a student's details?", "Only staff whose role allows it. Teachers see their own classes."], ["Can we store documents?", "Photos today. Document uploads are on the way."]],
    related: ["admissions", "id-cards", "family-app"],
  },
  {
    slug: "academic-setup", name: "Classes and sessions", short: "Classes, sections, subjects and sessions", cat: "students", icon: "list-checks", status: "live",
    keyword: "school class and section management",
    headline: "Set up the school year once. It runs itself.",
    intro: "Create your session, classes, sections and subjects, and assign class teachers. Switch between sessions to look back at last year without mixing it with this one.",
    features: [["Sessions", "2025-26 and 2026-27 kept apart, switch in one tap."], ["Classes and sections", "Nursery to XII, any naming you use."], ["Subjects", "Per class, with the teachers who take them."], ["Class teachers", "One per section, with their own view."]],
    steps: [["Create the session", "Dates and the current year."], ["Add classes", "Sections and subjects per class."], ["Assign teachers", "Class and subject teachers."]],
    roles: ["Principal", "Office staff", "Owner"],
    faqs: [["Can we set this up ourselves?", "Yes, or we do it with you on the setup call."]],
    related: ["timetable", "staff-management", "promotions"],
  },
  {
    slug: "id-cards", name: "ID cards", short: "Design, print and reprint student ID cards", cat: "students", icon: "identification-badge", status: "live",
    keyword: "school id card software",
    headline: "ID cards for the whole school in an afternoon.",
    intro: "Pick a design, add your logo and colours, and print a full class on A4 sheets, front and back. Photos come straight from student profiles.",
    features: [["Your design", "Logo, colours and the fields you want."], ["Photo day", "Shoot a whole class with one phone."], ["Print a class at once", "A4 sheets, front and back lined up."], ["Reprint one", "Lost card? Print just that student."]],
    steps: [["Take photos", "Photo day mode, class by class."], ["Choose the design", "Set it once for the school."], ["Print", "A class, a section or one student."]],
    roles: ["Office staff", "Principal"],
    faqs: [["Do we need a special printer?", "No. Any printer that prints A4 works, then cut or send to a laminator."]],
    related: ["student-records", "admit-cards"],
  },
  {
    slug: "promotions", name: "Promotions", short: "Move every class up at year end", cat: "students", icon: "arrow-fat-lines-up", status: "soon",
    keyword: "student promotion software school",
    headline: "Year end in minutes, not a week.",
    intro: "Promote whole classes to the next session in one go, hold back the few who repeat, and carry unpaid fees forward without retyping anything.",
    features: [["Whole class at once", "Class V becomes Class VI for everyone."], ["Exceptions", "Mark the students who repeat or leave."], ["Dues carried forward", "Unpaid fees follow the student."], ["Last year kept", "The old session stays readable."]],
    steps: [["Pick the class", "See results next to each student."], ["Mark exceptions", "Repeat, leave or promote."], ["Promote", "The new session is ready."]],
    roles: ["Principal", "Office staff"],
    faqs: [["Is this available now?", "It's being built. Until then we move your classes for you at session change."]],
    related: ["academic-setup", "report-cards", "fees"],
  },
  {
    slug: "certificates", name: "Certificates", short: "TC, bonafide and character certificates", cat: "students", icon: "certificate", status: "soon",
    keyword: "transfer certificate generator school",
    headline: "A transfer certificate without the typewriter.",
    intro: "Print transfer, bonafide and character certificates with the student's details filled in, numbered and logged.",
    features: [["Filled in for you", "Name, class, dates and parent details."], ["Numbered and logged", "Every certificate on record."], ["Your letterhead", "Your logo and signature lines."]],
    steps: [["Pick the student", "Search by name or number."], ["Choose the certificate", "TC, bonafide or character."], ["Print", "Signed and stamped at the office."]],
    roles: ["Office staff", "Principal"],
    faqs: [["Is this available now?", "Not yet. Tell us which certificates you print most."]],
    related: ["student-records", "admissions"],
  },

  // ===== Attendance and transport =====
  {
    slug: "student-attendance", name: "Student attendance", short: "Mark a class in under a minute", cat: "attendance", icon: "user-check", status: "live",
    keyword: "student attendance app for schools",
    headline: "Roll call done before the first bell stops ringing.",
    intro: "Teachers mark the class on their phone: everyone starts present, tap the few who are absent. The office sees the whole school's attendance the moment registers are saved.",
    features: [["Tap the absentees", "Everyone is present until you say otherwise."], ["Whole school at a glance", "Which registers are done and who is missing."], ["Monthly calendar", "Each student's month in one view."], ["Parents see it", "Attendance shows in the family app."], ["Holidays respected", "No marking on days the school is closed."], ["Works on slow networks", "Light screens made for cheap phones."]],
    steps: [["Open the class", "Today's register opens ready."], ["Tap the absentees", "Late and leave too."], ["Save", "The office and parents see it."]],
    roles: ["Class teacher", "Principal", "Office staff", "Parents"],
    faqs: [["Can a subject teacher mark attendance?", "Yes, if the principal allows it for that class."], ["Can we fix a mistake later?", "Yes, with a record of who changed it."]],
    related: ["staff-attendance", "family-app", "biometric-attendance"],
  },
  {
    slug: "staff-attendance", name: "Staff attendance", short: "Who's in today, at a glance", cat: "attendance", icon: "users-three", status: "live",
    keyword: "staff attendance app for schools",
    headline: "Know which teachers are in before assembly.",
    intro: "Mark staff attendance from the office phone in one screen, with leave and half days. Monthly totals are ready when it's time to pay salaries.",
    features: [["One screen", "All staff, present by default."], ["Leave and half days", "Marked the way your school counts them."], ["Monthly totals", "Ready for salary day."], ["History", "Any day, any month."]],
    steps: [["Open today", "All staff listed."], ["Mark the exceptions", "Absent, leave, half day."], ["Save", "Totals update for the month."]],
    roles: ["Office staff", "Principal", "Owner"],
    faqs: [["Can it connect to a biometric machine?", "That's coming. See Biometric attendance."]],
    related: ["student-attendance", "staff-management", "payroll"],
  },
  {
    slug: "biometric-attendance", name: "Biometric attendance", short: "Fingerprint and face devices", cat: "attendance", icon: "fingerprint", status: "soon",
    keyword: "biometric attendance for schools",
    headline: "Punch in at the gate, show up in mSkool.",
    intro: "Connect your fingerprint or face attendance device so punches flow into mSkool by themselves, for staff and students.",
    features: [["Your existing device", "Common devices supported."], ["No double entry", "Punches become attendance."], ["Late arrivals flagged", "Against your school timings."]],
    steps: [["Connect the device", "We set it up with you."], ["Punch in", "Staff and students at the gate."], ["See it in mSkool", "Attendance marked by itself."]],
    roles: ["Office staff", "Owner"],
    faqs: [["Which devices will work?", "Tell us your device model on WhatsApp and we'll check."]],
    related: ["staff-attendance", "student-attendance"],
  },
  {
    slug: "transport", name: "Transport", short: "Routes, stops and the bus on a map", cat: "attendance", icon: "bus", status: "soon",
    keyword: "school bus tracking app",
    headline: "Parents stop calling to ask where the bus is.",
    intro: "Set up routes and stops, assign students, collect transport fees and let parents see the bus on a live map.",
    features: [["Routes and stops", "Each student on their stop."], ["Transport fees", "Added to the student's fee plan."], ["Live bus location", "On the parent's phone."], ["Boarding record", "Who got on, who didn't."]],
    steps: [["Add routes", "Stops and timings."], ["Assign students", "And their transport fee."], ["Track", "The driver's phone shares the location."]],
    roles: ["Transport in-charge", "Office staff", "Parents"],
    faqs: [["Do we need GPS devices on the buses?", "No. The driver's or conductor's phone is enough."]],
    related: ["fees", "family-app"],
  },

  // ===== Academics and exams =====
  {
    slug: "exams", name: "Exams and marks", short: "Exams, papers, marks and results", cat: "academics", icon: "exam", status: "live",
    keyword: "school exam management software",
    headline: "Marks in from every teacher, results out the same week.",
    intro: "Set up the exam and its papers once. Each teacher enters marks for their own paper on their phone, and mSkool works out totals, grades and results by your school's rules.",
    features: [["Papers per subject", "Theory, practical, full marks and pass marks."], ["Teachers enter their own marks", "On the phone, only for their papers."], ["See who's done", "Which papers are still waiting for marks."], ["Absent and exempt", "Handled properly in totals."], ["Grace marks by rule", "Given only where your rules allow."], ["Results by your rules", "Grades, ranks and pass or fail."]],
    steps: [["Create the exam", "Papers, dates and marks."], ["Teachers enter marks", "Each on their own paper."], ["Publish results", "Report cards and the family app."]],
    roles: ["Subject teacher", "Class teacher", "Principal", "Parents"],
    faqs: [["Can each school use its own grading?", "Yes. You set the grades, pass marks and grace rules."], ["Do parents see marks?", "When you publish the results, they appear in the family app."]],
    related: ["report-cards", "admit-cards", "holistic-progress-card"],
  },
  {
    slug: "report-cards", name: "Report cards", short: "Printed report cards in your format", cat: "academics", icon: "file-text", status: "live",
    keyword: "report card generator for schools",
    headline: "Report cards printed, not copied by hand.",
    intro: "Once marks are in, report cards are ready for the whole class, with totals, grades and remarks, printed in your school's layout.",
    features: [["Whole class at once", "One click, one print."], ["Your layout", "Logo, colours and the columns you use."], ["Remarks", "Class teacher's remarks on each card."], ["On the parent's phone", "The same result in the family app."]],
    steps: [["Marks are in", "From the exam module."], ["Check the class", "Totals and grades worked out."], ["Print or share", "Paper and the family app."]],
    roles: ["Class teacher", "Principal", "Office staff"],
    faqs: [["Can we keep our current report card design?", "Send us a photo of it and we match it."]],
    related: ["exams", "holistic-progress-card"],
  },
  {
    slug: "admit-cards", name: "Admit cards", short: "Admit cards with dues checked at print", cat: "academics", icon: "ticket", status: "live",
    keyword: "admit card generator school",
    headline: "Admit cards for the whole school, dues already checked.",
    intro: "Print admit cards with exam dates and the student's photo for a class at a time. Choose at print time whether students with unpaid fees get theirs.",
    features: [["Exam timetable printed", "Each paper's date on the card."], ["Photo and details", "From the student's profile."], ["Fee dues checked", "You decide who gets a card."], ["A class per print", "Lined up on A4 sheets."]],
    steps: [["Pick the exam", "And the class."], ["Choose about dues", "Hold back or let through."], ["Print", "Hand them out in class."]],
    roles: ["Office staff", "Principal"],
    faqs: [["Can we print admit cards for one student?", "Yes, after their dues are cleared."]],
    related: ["exams", "fees", "id-cards"],
  },
  {
    slug: "homework", name: "Homework and quizzes", short: "Set homework, check it, see who did it", cat: "academics", icon: "paint-brush", status: "live",
    keyword: "homework app for schools",
    headline: "The homework diary, without the diary.",
    intro: "Teachers set homework and short quizzes from their phone. Students see what's due in the family app, mark it done, and quizzes check themselves.",
    features: [["Set in seconds", "Class, subject, due date and a note."], ["Quizzes that mark themselves", "Multiple choice and true or false."], ["See who's done", "Per student, per class."], ["Streaks for students", "A little nudge to keep going."]],
    steps: [["Teacher sets it", "Homework or a quiz."], ["Student sees it", "In the family app at home."], ["Teacher checks", "Who's done, who's late."]],
    roles: ["Subject teacher", "Class teacher", "Students", "Parents"],
    faqs: [["Do students need their own phone?", "No. They use a parent's phone with the family login."]],
    related: ["family-app", "timetable"],
  },
  {
    slug: "timetable", name: "Timetable", short: "Class timetables with clash checks", cat: "academics", icon: "calendar-dots", status: "soon",
    keyword: "school timetable software",
    headline: "A timetable with no teacher in two places at once.",
    intro: "Fill the timetable grid class by class and mSkool warns you the moment a teacher is booked twice. Teachers see their own day on their phone.",
    features: [["Fill the grid", "Period by period, class by class."], ["Clash warnings", "A teacher can't be in two rooms."], ["Teacher load", "Periods per teacher per week."], ["On every phone", "Teachers and students see their day."]],
    steps: [["Set the periods", "Your bell timings."], ["Fill the classes", "Subject and teacher."], ["Publish", "To teachers and families."]],
    roles: ["Principal", "Timetable in-charge", "Teachers"],
    faqs: [["Is this available now?", "It's designed and coming next."]],
    related: ["academic-setup", "homework"],
  },
  {
    slug: "holistic-progress-card", name: "Holistic progress card", short: "NEP-style scholastic and co-scholastic", cat: "academics", icon: "star", status: "soon",
    keyword: "holistic progress card NEP software",
    headline: "The NEP progress card, without the extra paperwork.",
    intro: "Record co-scholastic areas, skills and teacher observations alongside marks, and print a holistic progress card that follows the NEP 2020 approach.",
    features: [["Co-scholastic areas", "Arts, sports, values and more."], ["Teacher observations", "Short notes during the term."], ["One card", "Marks and growth side by side."]],
    steps: [["Set your areas", "What your school assesses."], ["Record through the term", "On the teacher's phone."], ["Print", "With the report card."]],
    roles: ["Class teacher", "Principal"],
    faqs: [["Is this available now?", "Not yet. Tell us your board and format and we'll build it to fit."]],
    related: ["report-cards", "exams"],
  },
  {
    slug: "library", name: "Library", short: "Books in, books out, books overdue", cat: "academics", icon: "books", status: "soon",
    keyword: "school library management software",
    headline: "Know where every library book is.",
    intro: "Catalogue your books, issue and return them in a tap, and see what's overdue.",
    features: [["Catalogue", "Title, author and copies."], ["Issue and return", "Search the student, tap the book."], ["Overdue list", "Who has what, and for how long."]],
    steps: [["Add your books", "Or import from Excel."], ["Issue", "To a student or teacher."], ["Return", "Overdue list updates."]],
    roles: ["Librarian", "Students"],
    faqs: [["Is this available now?", "Not yet. It's on our list."]],
    related: ["student-records"],
  },

  // ===== Fees and operations =====
  {
    slug: "fees", name: "Fee management", short: "Collect fees, print receipts, chase dues", cat: "finance", icon: "currency-inr", status: "live",
    keyword: "school fee management software",
    headline: "Fees collected, receipts printed, dues on one list.",
    intro: "Set fee plans once per class. Collect cash, UPI or cheque at the counter or on a phone, print or share the receipt, and see exactly who still owes what.",
    features: [["Fee plans per class", "Monthly, quarterly or yearly heads."], ["Collect in seconds", "Cash, UPI or cheque."], ["Receipts", "PDF to print or send on WhatsApp."], ["Dues list", "Who owes, how much, since when."], ["UPI QR on notices", "Parents scan and pay."], ["Concessions and fines", "Per student, with a reason."]],
    steps: [["Find the student", "By name or number."], ["Pick the months", "mSkool adds it up."], ["Collect and print", "Receipt in hand or on WhatsApp."]],
    roles: ["Accountant", "Office staff", "Owner", "Parents"],
    faqs: [["Can parents pay online?", "Parents can pay by scanning the UPI QR today. Online payment inside the app is coming."], ["Can we bring old fee records?", "Yes. We import paid and due amounts from Excel."]],
    related: ["online-fee-payments", "admit-cards", "family-app"],
  },
  {
    slug: "online-fee-payments", name: "Online fee payments", short: "Parents pay in the app, receipts by themselves", cat: "finance", icon: "credit-card", status: "soon",
    keyword: "online school fee payment app",
    headline: "Parents pay from the sofa. The receipt makes itself.",
    intro: "Parents pay by UPI, card or net banking inside the family app. The payment lands in your account and the fee is marked paid without anyone at the counter.",
    features: [["Pay in the family app", "UPI, cards and net banking."], ["Marked paid by itself", "No matching bank statements."], ["Receipt sent", "On the parent's phone at once."]],
    steps: [["Parent opens the app", "Sees what's due."], ["Pays", "Their usual UPI app."], ["Done", "Paid, receipted, on your dues list."]],
    roles: ["Parents", "Accountant", "Owner"],
    faqs: [["Is this available now?", "It's coming. Today parents can pay by UPI QR and the office records it."]],
    related: ["fees", "family-app"],
  },
  {
    slug: "staff-management", name: "Staff and roles", short: "Staff records and who can do what", cat: "finance", icon: "user-gear", status: "live",
    keyword: "school staff management software",
    headline: "Every staff member sees exactly what they should.",
    intro: "Keep staff records and give each person a role: owner, principal, office, accountant, teacher. Each role sees and does only its own part of the school.",
    features: [["Staff records", "Details, subjects and classes."], ["Ready-made roles", "Owner, principal, office, accountant, teacher."], ["Fine-tune permissions", "Turn individual actions on or off."], ["Suspend in one tap", "Access stops at once."], ["Unlimited logins", "Every teacher has their own."]],
    steps: [["Add staff", "Name and phone."], ["Give a role", "And any extra permissions."], ["They sign in", "And see their part of the school."]],
    roles: ["Owner", "Principal"],
    faqs: [["Can a teacher see fees?", "Only if you give them that permission."]],
    related: ["staff-attendance", "multi-branch", "payroll"],
  },
  {
    slug: "multi-branch", name: "Multiple branches", short: "Many branches, one login", cat: "finance", icon: "buildings", status: "live",
    keyword: "multi branch school management software",
    headline: "Every branch in your pocket, each in its own lane.",
    intro: "Run several branches under one account. Owners switch between branches or see them all together; staff only ever see their own branch.",
    features: [["One login for the owner", "Switch branches in one tap."], ["Kept apart", "Staff see only their branch's students and fees."], ["All branches together", "Owner's home screen sums them up."], ["Shared setup", "Use one fee plan across branches if you like."]],
    steps: [["Add branches", "Name and address."], ["Assign staff", "Each to their branch."], ["Owner sees all", "Or one at a time."]],
    roles: ["Owner", "Trust", "Principal"],
    faqs: [["Which plan includes this?", "The Group plan."]],
    related: ["staff-management", "fees"],
  },
  {
    slug: "payroll", name: "Payroll", short: "Salaries from attendance, slips in a tap", cat: "finance", icon: "wallet", status: "soon",
    keyword: "school payroll software india",
    headline: "Salary day without the calculator.",
    intro: "Work out salaries from staff attendance and leave, add allowances and deductions, and share salary slips on WhatsApp.",
    features: [["From attendance", "Leave and half days counted."], ["Allowances and deductions", "PF, advances and more."], ["Salary slips", "PDF on WhatsApp."]],
    steps: [["Month closes", "Attendance totals ready."], ["Check salaries", "Adjust where needed."], ["Pay and share slips", "Recorded for the year."]],
    roles: ["Accountant", "Owner"],
    faqs: [["Is this available now?", "Not yet. Staff attendance totals are ready to use today."]],
    related: ["staff-attendance", "staff-management"],
  },
  {
    slug: "inventory", name: "Inventory", short: "Books, uniforms and school stock", cat: "finance", icon: "package", status: "soon",
    keyword: "school inventory management",
    headline: "Know what's in the store room.",
    intro: "Track books, uniforms and supplies, sell them to students against their fee account, and see what's running low.",
    features: [["Stock list", "Items, sizes and counts."], ["Sell to students", "Added to their fee account."], ["Low stock alert", "Before the new session rush."]],
    steps: [["Add items", "Or import from Excel."], ["Sell or issue", "To a student or class."], ["Restock", "From the low stock list."]],
    roles: ["Store in-charge", "Accountant"],
    faqs: [["Is this available now?", "Not yet. It's on our list."]],
    related: ["fees"],
  },

  // ===== Apps and communication =====
  {
    slug: "family-app", name: "Family app", short: "One app for parents and students", cat: "apps", icon: "house-line", status: "live",
    keyword: "school app for parents",
    headline: "The school, on the parent's phone, in their language.",
    intro: "Parents and students share one family app: today's attendance, homework, fees due, results and notices, for every child in the family under one login.",
    features: [["Every child, one login", "Switch between siblings."], ["Today at a glance", "Present, homework, fees, results."], ["Homework and quizzes", "Students mark work done."], ["Fees due", "And past receipts."], ["Results", "When the school publishes them."], ["English, Hindi and Bengali", "Headings in the family's language."]],
    steps: [["School adds the student", "Parent's phone number is the login."], ["Parent signs in", "With a one-time code."], ["Done", "Everything about their children."]],
    roles: ["Parents", "Students"],
    faqs: [["Do parents pay for the app?", "Never. It's free for families on the School and Group plans."], ["Android and iPhone?", "Both."]],
    related: ["homework", "fees", "student-attendance"],
  },
  {
    slug: "staff-app", name: "Staff app", short: "The whole school on a teacher's phone", cat: "apps", icon: "device-mobile", status: "live",
    keyword: "school management app for teachers",
    headline: "Built for the phone in the teacher's pocket.",
    intro: "Teachers, office staff, principals and owners all use one app, and each sees their own part of the school: registers, marks, homework, fees or the whole picture.",
    features: [["One app, many roles", "Each person sees their own work."], ["Made for cheap phones", "Light, fast, works on slow networks."], ["Home that knows your day", "What needs doing right now."], ["Android and iPhone", "Same app, same features."]],
    steps: [["Install", "From Play Store or App Store."], ["Sign in", "With your phone number."], ["Start", "Your classes and tasks are there."]],
    roles: ["Teachers", "Office staff", "Principal", "Owner"],
    faqs: [["Does it need the internet?", "Yes, but it's built to work on weak 4G."]],
    related: ["office-web-app", "student-attendance", "exams"],
  },
  {
    slug: "office-web-app", name: "Office web app", short: "The office on any computer", cat: "apps", icon: "desktop", status: "live",
    keyword: "school management software web",
    headline: "A big screen for the busy office.",
    intro: "The office works in any browser with the same data as the phones: fee counter, admissions, printing ID cards and admit cards, and the full student list.",
    features: [["Any browser", "Nothing to install."], ["Fee counter", "Fast collection with a keyboard."], ["Printing", "ID cards, admit cards and receipts."], ["Same data as the phones", "Updated live."]],
    steps: [["Open the site", "On any computer."], ["Sign in", "With your phone number."], ["Work", "Fees, admissions, printing."]],
    roles: ["Office staff", "Accountant", "Principal"],
    faqs: [["Do we need a new computer?", "No. Any computer with Chrome or Edge works."]],
    related: ["staff-app", "fees", "id-cards"],
  },
  {
    slug: "notices", name: "Notices and WhatsApp", short: "Notices parents actually read", cat: "apps", icon: "megaphone", status: "live",
    keyword: "school notice app whatsapp",
    headline: "Notices that reach the parent, not the bottom of a bag.",
    intro: "Write a notice once and share it to families: in the family app and as a PDF on WhatsApp, with fee details and a UPI QR when it's about money.",
    features: [["Write once", "Class, section or whole school."], ["PDF on WhatsApp", "One per student, ready to send."], ["UPI QR included", "On fee reminders."], ["In the family app", "Kept with the student's other updates."]],
    steps: [["Write the notice", "Pick who it's for."], ["Make the PDFs", "One per student."], ["Share", "On WhatsApp and in the app."]],
    roles: ["Principal", "Office staff", "Class teacher", "Parents"],
    faqs: [["Does mSkool send WhatsApp messages for us?", "You share from your own WhatsApp today. Automatic WhatsApp alerts are coming."]],
    related: ["whatsapp-alerts", "family-app", "fees"],
  },
  {
    slug: "whatsapp-alerts", name: "WhatsApp alerts", short: "Automatic absence and fee alerts", cat: "apps", icon: "whatsapp-logo", status: "soon",
    keyword: "whatsapp alerts for schools",
    headline: "Parents hear about it before they ask.",
    intro: "Automatic WhatsApp messages from your school's number: absence alerts, fee reminders, results and notices, without anyone pressing send.",
    features: [["Absence alerts", "Right after the register is saved."], ["Fee reminders", "On the dates you choose."], ["Results and notices", "As soon as they're published."]],
    steps: [["Connect your number", "We help you set it up."], ["Choose the alerts", "Which ones and when."], ["They go out", "By themselves."]],
    roles: ["Parents", "Office staff"],
    faqs: [["Is this available now?", "Not yet. WhatsApp sharing of notices and receipts works today."]],
    related: ["notices", "push-notifications"],
  },
  {
    slug: "push-notifications", name: "App notifications", short: "Reminders on the phone's lock screen", cat: "apps", icon: "bell-ringing", status: "soon",
    keyword: "school app notifications",
    headline: "A gentle buzz when something needs doing.",
    intro: "Phone notifications for families and staff: homework due, fees due, results out, registers not yet marked.",
    features: [["For families", "Homework, fees and results."], ["For staff", "Registers and marks still waiting."], ["Quiet hours", "Nothing late at night."]],
    steps: [["Allow notifications", "Once, on the phone."], ["Something happens", "Homework set, fee due."], ["The phone buzzes", "Tap to open it."]],
    roles: ["Parents", "Students", "Teachers"],
    faqs: [["Is this available now?", "It's being built."]],
    related: ["family-app", "staff-app", "whatsapp-alerts"],
  },
];

export const bySlug = (slug: string) => MODULES.find((m) => m.slug === slug);
export const inCat = (id: CatId) => MODULES.filter((m) => m.cat === id);
export const catOf = (id: CatId) => CATEGORIES.find((c) => c.id === id)!;
