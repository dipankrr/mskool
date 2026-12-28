/**
 * A small school that has lived through its year, for walking the family app on
 * real data instead of samples. Everything goes through the same services the
 * staff screens use, with the clock moved to the day it would have happened.
 * Its own organisation; nothing else in the database is touched.
 *
 *   tsx scripts/walk-school.ts <step>     one step; its ids are kept in .walk-school.json
 *   tsx scripts/walk-school.ts all        every step not done yet
 *
 * The parent signs in by joining: phone 9000077701, the code `code` prints, and
 * a password typed then (hillview-walk-26 on the school made on 2026-12-28).
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { DEFAULT_ROLE_PERMISSIONS, ROLE_TYPES } from "@repo/authz";
import { DEFAULT_TEMPLATE_ANSWERS, buildTemplateDraft } from "@repo/contracts/setup-template";
import { weekdayOf } from "@repo/contracts/timetable";
import { db } from "@repo/db";
import { assignments, notificationEvents, notifications, publishedReportCards,
  publishedResultSheets, staff as staffTable, academicYears, classSubjectMappings, classes, examComponents, examSubjectSchedules, feeInstallments, feeStructures, guardians, orgRolePermissions, roleAssignments, sections, studentAssignments, studentGuardians, subjects, terms, user } from "@repo/db/schema";
import { attendanceService, examConfigService, feesBillingService, feesCollectionService, homeworkService, notificationService, marksBatchService, organizationService, resultsPublishService, resultsV2Service, setupFeesService, setupTemplateService } from "@repo/services";
import { appRouter } from "@repo/trpc";
import { and, eq, sql } from "drizzle-orm";

if (process.env.NODE_ENV === "production") throw new Error("Not on a production run.");

// ---- the clock ----
const RealDate = Date;
let shift = 0;
globalThis.Date = class extends RealDate {
  constructor(...a: unknown[]) {
    if (a.length === 0) super(RealDate.now() + shift);
    else super(...(a as [number]));
  }
  static now() {
    return RealDate.now() + shift;
  }
} as DateConstructor;
const on = (date: string, time = "10:00") => void (shift = new RealDate(`${date}T${time}:00+05:30`).getTime() - RealDate.now());
const today = () => void (shift = 0);

// ---- what is remembered between runs ----
type State = { done: string[]; org: string; school: string; year: string; admin: string; cls: Record<string, string>; sec: Record<string, string>; sub: Record<string, string>; staff: Record<string, string>; kid: Record<string, { id: string; enrollment: string; section: string }>; exam: Record<string, string>; hw: Record<string, string> };
const FILE = `${__dirname}/../.walk-school.json`;
const s: State = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : { done: [], cls: {}, sec: {}, sub: {}, staff: {}, kid: {}, exam: {}, hw: {} };
// Steps can run side by side in their own processes, so what the others wrote stays.
const keep = () => {
  const now: Partial<State> = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : {};
  s.done = [...new Set([...(now.done ?? []), ...s.done])];
  s.exam = { ...now.exam, ...s.exam };
  s.hw = { ...now.hw, ...s.hw };
  writeFileSync(FILE, JSON.stringify(s, null, 1));
};
const as = <T>(v: unknown) => v as T;
const scope = () => ({ organizationId: s.org, schoolId: s.school, classId: null, sectionId: null });
const at = () => ({ organizationId: s.org, schoolId: s.school });
// The router takes the inputs the screens send; the shapes are checked there.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const admin = () => appRouter.createCaller({ db, session: { user: { id: s.admin } }, req: { headers: {} }, res: {} } as never) as any;

const TEACHERS = { "Anita Roy": ["English"], "Suman Das": ["Mathematics"], "Farah Khan": ["Science", "EVS"], "Joy Paul": ["Social Science", "General Knowledge"], "Mita Ghosh": ["Bengali", "Art"], "Rahul Sen": ["Computer", "Physical Education"] };
const teacherOf = (subject: string) => Object.entries(TEACHERS).find(([, list]) => list.includes(subject))![0];
const SEVEN = ["Aditi Bose", "Arjun Nair", "Bipasha Dey", "Danish Ali", "Esha Mitra", "Farhan Shaikh", "Gourab Pal", "Ishita Saha", "Kabir Singh", "Nandini Chakraborty"];
const THREE = ["Rohan Bose", "Ayan Das", "Diya Sarkar", "Mehul Jain", "Sara Khatun", "Tuhin Roy"];
const FEES = { "7A": 1800, "3A": 1200 } as Record<string, number>;
const day = (date: string, n: number) => new RealDate(new RealDate(`${date}T00:00:00Z`).getTime() + n * 864e5).toISOString().slice(0, 10);
/** The same "random" number for the same words on every run. */
const roll = (...parts: (string | number)[]) => {
  let h = 2166136261;
  for (const c of parts.join("|")) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) % 1000) / 1000;
};

const steps: Record<string, () => Promise<void>> = {
  async school() {
    on("2026-03-28");
    const org = await organizationService.createOrganization({ name: "Hillview Trust (test)", legalName: "Hillview Trust (test)", slug: `walk-${randomUUID().slice(0, 6)}` });
    s.org = org.id;
    await db.insert(orgRolePermissions).values(ROLE_TYPES.flatMap((roleType) => DEFAULT_ROLE_PERMISSIONS[roleType].map((permission) => ({ organizationId: org.id, roleType, permission })))).onConflictDoNothing();
    const school = await organizationService.createSchool(org.id, as({ name: "Hillview Public School (test)", legalName: "Hillview Public School", code: "HVT", board: "cbse", phone: "03324567890", addressLine1: "14 Lake Road", city: "Kolkata", state: "West Bengal", pincode: "700029" }));
    s.school = school.id;
    s.admin = `walk-admin-${org.id.slice(0, 8)}`;
    await db.insert(user).values({ id: s.admin, name: "Test Office", email: `${s.admin}@walk.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() });
    await db.insert(roleAssignments).values({ userId: s.admin, organizationId: org.id, roleType: "org_admin", scopeType: "org", scopeId: org.id });
    const [year] = await db.insert(academicYears).values({ ...at(), name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31", originalEndDate: "2027-03-31", isCurrent: true, status: "active" }).returning();
    s.year = year!.id;
  },

  async setup() {
    on("2026-03-29");
    const session = { startDate: "2026-04-01", endDate: "2027-03-31" };
    const draft = buildTemplateDraft({ ...DEFAULT_TEMPLATE_ANSWERS, from: 3, to: 8, sectionsPerClass: 1, secondLanguage: "Bengali" }, session);
    const holiday = (from: string, to: string, name: string) => ({ from, to, dayType: "holiday" as const, name });
    draft.calendar.days.push(holiday("2026-05-18", "2026-06-07", "Summer holidays"), holiday("2026-10-17", "2026-10-25", "Durga Puja"), holiday("2026-11-08", "2026-11-09", "Kali Puja"), holiday("2026-12-25", "2026-12-25", "Christmas"), holiday("2027-01-01", "2027-01-01", "New Year"));
    draft.fees = as({
      ...draft.fees,
      on: true,
      dueDay: 10,
      lateFee: { gracePeriodDays: 5, calculationType: "flat", value: 50, maxLateFee: null, applyPer: "month" },
      types: [
        { name: "Tuition Fee", category: "regular", frequency: "monthly", whoPays: "everyone" },
        { name: "Annual Fee", category: "regular", frequency: "once", whoPays: "everyone" },
        { name: "Exam Fee", category: "regular", frequency: "half_yearly", whoPays: "everyone" },
      ],
      plans: draft.classes.filter((c) => ["Class 3", "Class 7"].includes(c.name)).map((c) => ({
        className: c.name,
        name: `${c.name} fees`,
        sections: [],
        lines: [
          { type: "Tuition Fee", frequency: "monthly", whoPays: "everyone", amount: c.name === "Class 7" ? FEES["7A"] : FEES["3A"], periods: null },
          { type: "Annual Fee", frequency: "once", whoPays: "everyone", amount: 3500, periods: null },
          { type: "Exam Fee", frequency: "half_yearly", whoPays: "everyone", amount: 400, periods: null },
        ],
      })),
    });
    console.log(await setupTemplateService.applyTemplate(scope(), s.admin, draft));
    console.log(await setupFeesService.applyFees(scope(), s.admin, draft));
    for (const [key, name] of [["3A", "Class 3"], ["7A", "Class 7"]] as const) {
      const [c] = await db.select().from(classes).where(and(eq(classes.schoolId, s.school), eq(classes.name, name)));
      const [sec] = await db.select().from(sections).where(and(eq(sections.classId, c!.id), eq(sections.academicYearId, s.year)));
      s.cls[key] = c!.id;
      s.sec[key] = sec!.id;
    }
    for (const row of await db.select().from(subjects).where(eq(subjects.schoolId, s.school))) s.sub[row.name] = row.id;
  },

  async teachers() {
    on("2026-03-30");
    const api = admin();
    for (const [i, name] of Object.keys(TEACHERS).entries()) {
      const [firstName, lastName] = name.split(" ");
      s.staff[name] ??= (await api.staff.create({ ...at(), data: { firstName, lastName, phone: `90000777${20 + i}`, teachesClasses: true } })).id;
      keep();
    }
    for (const key of ["3A", "7A"]) {
      const taught = await db.select({ name: subjects.name, id: subjects.id }).from(classSubjectMappings).innerJoin(subjects, eq(subjects.id, classSubjectMappings.subjectId)).where(eq(classSubjectMappings.classId, s.cls[key]!));
      for (const sub of taught) await api.assignment.teacherAssignment.create({ ...at(), sectionId: s.sec[key], subjectId: sub.id, academicYearId: s.year, staffId: s.staff[teacherOf(sub.name)], role: "subject_teacher" });
      await api.assignment.teacherAssignment.create({ ...at(), sectionId: s.sec[key], academicYearId: s.year, staffId: s.staff[key === "7A" ? "Anita Roy" : "Farah Khan"], role: "class_teacher" });
    }
  },

  async students() {
    on("2026-04-01");
    const api = admin();
    for (const [key, names] of [["7A", SEVEN], ["3A", THREE]] as const) {
      for (const [i, name] of names.entries()) {
        const first = name.split(" ")[0]!;
        if (s.kid[first]) continue;
        const own = first === "Aditi" || first === "Rohan";
        const out = await api.student.admit({
          ...at(),
          student: { firstName: first, lastName: name.split(" ")[1], gender: i % 2 ? "male" : "female", dateOfBirth: key === "7A" ? `2014-0${1 + (i % 9)}-1${i % 9}` : `2018-0${1 + i}-12`, admissionDate: "2025-04-02", ...(own ? { bloodGroup: "o_positive" } : {}) },
          enrollment: { academicYearId: s.year, classId: s.cls[key], sectionId: s.sec[key], rollNumber: String(i + 1), isNewAdmission: false },
          guardians: [{ firstName: own ? "Priya" : `${first}'s`, lastName: own ? "Bose" : "Parent", relation: "mother", phone: own ? "9000077701" : `9000078${key === "7A" ? 1 : 2}${String(i).padStart(2, "0")}`, isPrimary: true }],
        });
        s.kid[first] = { id: out.student.id, enrollment: out.enrollment.id, section: key };
        keep();
      }
    }
  },

  async timetable() {
    on("2026-04-01");
    const api = admin();
    const args = { ...at(), academicYearId: s.year };
    const timing = randomUUID();
    const P = { k: "P" as const, min: 40 };
    const full = { start: 480, rows: [P, P, P, { k: "B" as const, name: "Tiffin", min: 20 }, P, P, P] };
    const half = { start: 480, rows: [P, P, P] };
    const setup = { timings: [{ id: timing, name: "Day", days: [full, full, full, full, full, half, null] }], sectionTimings: { [s.sec["7A"]!]: timing, [s.sec["3A"]!]: timing }, exceptions: [], groups: [] };
    // One list per class, turned by a place each day; 3 A runs three periods behind so no teacher is in two rooms.
    const plan = { "7A": ["English", "Mathematics", "Science", "Social Science", "Bengali", "Computer"], "3A": ["EVS", "General Knowledge", "Art", "Physical Education", "English", "Mathematics"] } as const;
    const cells = (["7A", "3A"] as const).flatMap((key) =>
      [0, 1, 2, 3, 4, 5].flatMap((weekday) =>
        Array.from({ length: weekday === 5 ? 3 : 6 }, (_, period) => {
          const subject = plan[key][(period + weekday) % 6]!;
          return { ownerId: s.sec[key]!, weekday, period, lesson: { subjectId: s.sub[subject]!, label: null, staffId: s.staff[teacherOf(subject)]!, staff2Id: null, jointId: null } };
        }),
      ),
    );
    const saved = await api.timetable.save({ ...args, saveId: randomUUID(), baseRevision: Number(process.env.REVISION ?? 0), setup, cells });
    console.log(JSON.stringify(await api.timetable.publishCheck({ ...args, effectiveFrom: "2026-04-01" })).slice(0, 600));
    await api.timetable.publish({ ...args, revision: saved.revision, effectiveFrom: "2026-04-01", endAssignmentIds: [] });
  },
  /** Joy Paul is away today; Suman Das takes 7 A's fourth period. */
  async cover() {
    today();
    const date = new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10);
    await admin().timetable.setCovers({ ...at(), academicYearId: s.year, date, items: [{ ownerId: s.sec["7A"], period: 3, awayId: s.staff["Joy Paul"], staffId: s.staff["Suman Das"] }] });
  },

  async attendance() {
    today();
    const calendar = await admin().attendance.calendar.list({ ...at(), academicYearId: s.year, from: "2026-04-01", to: "2026-12-27" });
    const open: string[] = calendar.filter((d: { dayType: string }) => ["working", "half_day", "exam_day"].includes(d.dayType)).filter((d: { date: string }) => d.date < "2026-12-28").map((d: { date: string }) => d.date);
    // Aditi: a long run now, two absences long ago. Rohan: away twice this month and late once.
    const odd: Record<string, Record<string, string>> = { Aditi: { "2026-07-14": "absent", "2026-11-19": "late" }, Rohan: { "2026-08-04": "absent", "2026-12-08": "absent", "2026-12-09": "absent", "2026-12-17": "late" } };
    const count = { "7A": 0, "3A": 0 };
    for (const month of [...new Set(open.map((d) => d.slice(0, 7)))])
      for (const key of ["7A", "3A"] as const) {
        const days = open.filter((d) => d.startsWith(month));
        const rows = Object.entries(s.kid).filter(([, k]) => k.section === key).map(([name, k]) => ({
          studentId: k.id,
          marks: days.map((date) => ({ date, status: odd[name] ? (odd[name]![date] ?? "present") : roll(name, date) > 0.94 ? "absent" : roll(name, date, "l") > 0.97 ? "late" : "present" })),
        }));
        count[key] += (await attendanceService.importRegisterMonth(scope(), as({ sectionId: s.sec[key], month, replace: false, rows }), s.admin)).saved;
      }
    console.log(open.length, "school days", count);
    for (const key of ["7A", "3A"])
      await admin().attendance.mark({ ...at(), sectionId: s.sec[key], date: new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10), entries: Object.entries(s.kid).filter(([, k]) => k.section === key).map(([name, k]) => ({ studentId: k.id, status: name === "Rohan" ? "late" : name === "Farhan" ? "absent" : "present" })) });
  },

  async fees() {
    on("2026-04-01");
    for (const p of await db.select({ id: feeStructures.id }).from(feeStructures).where(eq(feeStructures.academicYearId, s.year))) await feesBillingService.startBilling(scope() as never, p.id, s.admin);
    const pay = async (name: string, mode: string, upTo: string, extra: Record<string, unknown> = {}) => {
      const dues = (await db.select().from(feeInstallments).where(eq(feeInstallments.studentId, s.kid[name]!.id))).filter((d) => d.dueDate <= upTo && ["unpaid", "partial"].includes(d.paymentStatus));
      if (dues.length === 0) return;
      await feesCollectionService.recordPayment(scope() as never, as({ studentId: s.kid[name]!.id, academicYearId: s.year, paymentDate: new Date().toISOString().slice(0, 10), paymentMode: mode, allocations: dues.map((d) => ({ installmentId: d.id, amount: (Number(d.netAmount) - Number(d.paidAmount)).toFixed(2) })), ...extra }), s.admin);
    };
    for (const m of ["04", "05", "06", "07", "08", "09", "10", "11", "12"]) {
      const end = new RealDate(RealDate.UTC(2026, Number(m), 0)).toISOString().slice(0, 10);
      on(`2026-${m}-02`);
      const made = await feesBillingService.generateThrough(scope() as never, as({ academicYearId: s.year, through: end }));
      if (made.failed.length) console.log(m, made.failed);
      on(`2026-${m}-${m === "08" ? "24" : "06"}`, "11:20");
      // Aditi: paid each month but August's was late, November by a cheque that bounced, December not paid. Rohan: all paid by UPI.
      if (m < "11") await pay("Aditi", m === "06" ? "upi" : "cash", end, m === "06" ? { transactionReference: "UPI60611" } : {});
      await pay("Rohan", "upi", end, { transactionReference: `UPI2026${m}` });
      for (const name of ["Arjun", "Esha", "Diya"]) if (m < "12") await pay(name, "cash", end);
    }
  },

  async exams() {
    const mk = async (name: string, term: string, examType: string, from: string, key: "7A" | "3A", max: number, topics: string | null) => {
      const list = key === "7A" ? ["English", "Mathematics", "Science", "Social Science", "Bengali", "Computer"] : ["English", "Mathematics", "EVS", "Bengali", "Computer", "General Knowledge"];
      const [t] = await db.select().from(terms).where(and(eq(terms.academicYearId, s.year), eq(terms.name, term)));
      s.exam[name] ??= (await admin().exam.exam.create({ ...at(), data: { academicYearId: s.year, termId: t!.id, name, examType } })).id;
      keep();
      let d = from;
      const schedules = list.map((subject) => {
        while (weekdayOf(d) === 6) d = day(d, 1);
        const row = { classId: s.cls[key], sectionId: null, subjectId: s.sub[subject], examDate: d, startTime: "09:00", durationMinutes: max > 40 ? 150 : 60, venue: "Hall 2", ...(topics ? { syllabusTopics: topics } : {}) };
        d = day(d, 1);
        return row;
      });
      await examConfigService.saveSchedules(scope() as never, as({ id: s.exam[name], schedules }));
      const papers = await db.select().from(examSubjectSchedules).where(and(eq(examSubjectSchedules.examId, s.exam[name]!), eq(examSubjectSchedules.classId, s.cls[key]!)));
      for (const p of papers)
        if ((await db.select().from(examComponents).where(eq(examComponents.scheduleId, p.id))).length === 0)
          await admin().exam.components.save({ ...at(), id: p.id, components: [{ name: "Written", maxMarks: max.toFixed(2), passMarks: (max * 0.33).toFixed(2), weightagePercentage: "100.00" }] });
      return papers;
    };
    const move = async (name: string, ...to: string[]) => {
      for (const target of to) await examConfigService.transition(scope() as never, as({ id: s.exam[name], target }));
    };
    const mark = async (name: string, key: string, max: number, papers: Awaited<ReturnType<typeof mk>>) => {
      for (const p of papers) {
        const [part] = await db.select().from(examComponents).where(eq(examComponents.scheduleId, p.id));
        const cells = Object.entries(s.kid).filter(([, k]) => k.section === key).map(([kid, k]) => {
          const base = kid === "Aditi" ? 0.86 : kid === "Rohan" ? 0.62 : 0.45 + roll(kid) * 0.5;
          const share = Math.min(1, Math.max(0.2, base + (roll(kid, p.subjectId, name) - 0.5) * 0.22));
          return kid === "Danish" && p === papers[2] ? { studentId: k.id, componentId: part!.id, isAbsent: true, isExempted: false, isMedical: false } : { studentId: k.id, componentId: part!.id, marks: String(Math.round(share * max * 2) / 2), isAbsent: false, isExempted: false, isMedical: false };
        });
        const out = await marksBatchService.saveBatch(scope() as never, s.admin, as({ examId: s.exam[name], scheduleId: p.id, sectionId: s.sec[key], subjectId: p.subjectId, cells }));
        if (out.failed.length) console.log(name, out.failed);
      }
    };
    const publish = async (name: string, key: string) => {
      const target = { kind: "exam" as const, examId: s.exam[name]! };
      const view = await resultsV2Service.classResult(scope() as never, { academicYearId: s.year, classId: s.cls[key]!, target });
      console.log(name, key, await resultsPublishService.publish(scope() as never, s.admin, { academicYearId: s.year, classId: s.cls[key]!, target, digest: view.digest, reason: null }));
    };
    const run = async (label: string, term: string, type: string, created: string, from: string, done: string, out: string | null, max: number) => {
      for (const key of ["7A", "3A"] as const) {
        const name = `${label}`;
        if (s.done.includes(`exam:${name}:${key}`)) continue;
        on(created);
        const papers = await mk(name, term, type, from, key, max, "Chapters 5 to 8");
        s.done.push(`exam:${name}:${key}`);
        keep();
        void papers;
      }
      if (s.done.includes(`exam:${label}`)) return;
      await move(label, "scheduled");
      if (done) {
        on(from);
        await move(label, "ongoing");
        on(done);
        await move(label, "marks_entry");
        for (const key of ["7A", "3A"]) await mark(label, key, max, await db.select().from(examSubjectSchedules).where(and(eq(examSubjectSchedules.examId, s.exam[label]!), eq(examSubjectSchedules.classId, s.cls[key]!))));
        if (out) {
          await move(label, "under_verification");
          on(out, "17:30");
          for (const key of ["7A", "3A"]) await publish(label, key);
        }
      }
      s.done.push(`exam:${label}`);
      keep();
    };
    const all = await db.select().from(terms).where(eq(terms.academicYearId, s.year));
    const [one, two] = all.sort((a, b) => a.startDate.localeCompare(b.startDate)).map((t) => t.name) as [string, string];
    console.log("terms", one, two);
    await run("Unit Test 1", one, "test", "2026-06-20", "2026-07-06", "2026-07-14", "2026-07-18", 40);
    await run("Half-yearly", one, "regular", "2026-08-25", "2026-09-14", "2026-09-22", "2026-10-03", 100);
    await run("Unit Test 2", two, "test", "2026-11-25", "2026-12-14", "2026-12-21", null, 40);
    await run("Unit Test 3", two, "test", "2026-12-22", "2027-01-04", "", null, 40);
  },

  async homework() {
    const give = async (id: string, key: "7A" | "3A", subject: string, given: string, due: string, more: Record<string, unknown>) => {
      if (s.hw[id]) return;
      on(given, "14:30");
      const hw = await homeworkService.create(scope() as never, s.admin, as({ kind: "homework", subjectId: s.sub[subject], sectionIds: [s.sec[key]], comesBack: "brought", gradingMode: "none", dueAt: `${due}T03:00:00.000Z`, give: more.kind !== "quiz", ...more }));
      s.hw[id] = hw.id;
      keep();
    };
    const own = async (id: string, name: string) => (await db.select().from(studentAssignments).where(and(eq(studentAssignments.assignmentId, s.hw[id]!), eq(studentAssignments.studentEnrollmentId, s.kid[name]!.enrollment))))[0]!;
    const pair = (key: string, subject: string) => ({ sectionId: s.sec[key]!, subjectId: s.sub[subject]! });
    await give("old-maths", "7A", "Mathematics", "2026-12-21", "2026-12-23", { title: "Exercise 6.2, questions 1 to 8", gradingMode: "marks", maxMarks: "10" });
    await give("old-eng", "7A", "English", "2026-12-22", "2026-12-24", { title: "Letter to a friend about the school picnic", comesBack: "sent", gradingMode: "remark", closeAt: "2026-12-31T03:00:00.000Z" });
    await give("maths", "7A", "Mathematics", "2026-12-26", "2026-12-29", { title: "Exercise 7.1, questions 1 to 6", details: "Show each step. Leave question 4 if it is not clear, we will do it in class.", estimatedMinutes: 25 });
    await give("read", "7A", "English", "2026-12-26", "2026-12-29", { kind: "reading", book: "Honeycomb", pages: "Chapter 8, pages 112 to 118", comesBack: "tick", gradingMode: undefined, title: undefined });
    await give("science", "7A", "Science", "2026-12-26", "2026-12-30", { title: "Draw and label the parts of a flower", comesBack: "sent", gradingMode: "grade", estimatedMinutes: 40 });
    await give("project", "7A", "Social Science", "2026-12-19", "2027-01-08", { kind: "project", title: "A model of a medieval fort", details: "Use cardboard or clay. Work in pairs if you like.", gradingMode: "marks", maxMarks: "20" });
    await give("r-evs", "3A", "EVS", "2026-12-26", "2026-12-29", { title: "Write five things made of wood at home", estimatedMinutes: 15 });
    await give("r-maths", "3A", "Mathematics", "2026-12-26", "2026-12-28", { title: "Tables of 6 and 7", kind: "practice", comesBack: "tick" });
    await give("quiz", "7A", "Science", "2026-12-26", "2026-12-31", { kind: "quiz", title: "Heat and temperature", comesBack: undefined, gradingMode: undefined });
    on("2026-12-26", "14:40");
    if (!s.done.includes("hw:quiz")) {
      const q = (position: number, body: string, right: string, ...wrong: string[]) => ({ position, questionType: "mcq_single", body, marks: "1", options: [...wrong.slice(0, 1), right, ...wrong.slice(1)].map((optionText, sortOrder) => ({ optionText, isCorrect: optionText === right, sortOrder })) });
      await admin().homework.questions.set({ ...at(), id: s.hw.quiz, ...pair("7A", "Science"), questions: [q(1, "Which of these is the best conductor of heat?", "Copper", "Wood", "Plastic", "Glass"), q(2, "Normal body temperature is about", "37 °C", "27 °C", "47 °C"), { position: 3, questionType: "true_false", body: "Heat moves from a hot body to a cold body.", correctAnswer: { value: true }, marks: "1" }, q(4, "The sea breeze blows during the", "Day", "Night", "Evening")] });
      await homeworkService.give(scope() as never, pair("7A", "Science"), s.hw.quiz!);
      s.done.push("hw:quiz");
      keep();
    }
    on("2026-12-24", "12:00");
    if (!s.done.includes("hw:checked")) {
      const rows = await db.select().from(studentAssignments).where(eq(studentAssignments.assignmentId, s.hw["old-maths"]!));
      await admin().homework.register.save({ ...at(), id: s.hw["old-maths"], ...pair("7A", "Mathematics"), results: rows.map((r, i) => ({ studentAssignmentId: r.id, checkStatus: "done", marks: String(6 + (i % 5)), ...(r.studentEnrollmentId === s.kid.Aditi!.enrollment ? { marks: "9", remark: "excellent" } : {}) })) });
      s.done.push("hw:checked");
      keep();
    }
    if (!s.done.includes("hw:back")) {
      const eng = await own("old-eng", "Aditi");
      on("2026-12-23", "19:10");
      await homeworkService.portalSend(s.admin, [s.kid.Aditi!.id], as({ studentId: s.kid.Aditi!.id, studentAssignmentId: eng.id, bodyText: "Dear Riya, last week our school went to the Botanical Garden for a picnic.", fileObjectIds: [] }));
      on("2026-12-26", "11:00");
      await admin().homework.students.sendBack({ ...at(), id: eng.id, ...pair("7A", "English"), note: "Add the address and the date at the top, then send it again." });
      s.done.push("hw:back");
      keep();
    }
  },

  /** What the database stamped with its own clock, put on the day it would have happened; teachers as the givers; the bell filled. */
  async dates() {
    today();
    const day0 = { "Unit Test 1": "2026-07-18", "Half-yearly": "2026-10-03" } as Record<string, string>;
    for (const [name, date] of Object.entries(day0)) {
      const publishedAt = new Date(`${date}T12:00:00Z`);
      await db.update(publishedResultSheets).set({ publishedAt }).where(eq(publishedResultSheets.examId, s.exam[name]!));
      await db.update(publishedReportCards).set({ publishedAt }).where(eq(publishedReportCards.examId, s.exam[name]!));
    }
    for (const [name, id] of Object.entries(s.staff)) {
      const userId = `walk-${id}`;
      await db.insert(user).values({ id: userId, name, email: `${userId}@walk.test`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() }).onConflictDoNothing();
      await db.update(staffTable).set({ userId }).where(eq(staffTable.id, id));
    }
    for (const hw of await db.select().from(assignments).where(eq(assignments.schoolId, s.school))) {
      const subject = Object.entries(s.sub).find(([, id]) => id === hw.subjectId)![0];
      const saturday = new Date("2026-12-26T09:00:00Z");
      const when = hw.publishedAt && hw.publishedAt < saturday ? hw.publishedAt : saturday;
      await db.update(assignments).set({ createdBy: `walk-${s.staff[teacherOf(subject)]}`, publishedAt: when, createdAt: when }).where(eq(assignments.id, hw.id));
    }
    const waiting = await db.select().from(notificationEvents).where(and(eq(notificationEvents.schoolId, s.school), eq(notificationEvents.status, "pending")));
    for (const e of waiting)
      await db.transaction(async (tx) => {
        const made = await notificationService.fanOut(tx, e);
        await tx.update(notificationEvents).set({ status: made > 0 ? "done" : "cancelled", processedAt: new Date() }).where(eq(notificationEvents.id, e.id));
        await tx.update(notifications).set({ createdAt: e.sendAfter < new Date() ? e.sendAfter : new Date(), updatedAt: e.sendAfter < new Date() ? e.sendAfter : new Date() }).where(and(eq(notifications.schoolId, s.school), sql`${notifications.createdAt} > now() - interval '5 seconds'`));
      });
    console.log(waiting.length, "events sent on");
  },

  async code() {
    today();
    const [g] = await db.select({ id: guardians.id }).from(guardians).innerJoin(studentGuardians, eq(studentGuardians.guardianId, guardians.id)).where(eq(studentGuardians.studentId, s.kid.Aditi!.id));
    const out = await admin().portalAccess.issueCode({ ...at(), id: s.kid.Aditi!.id, studentId: s.kid.Aditi!.id, guardianId: g!.id });
    console.log("phone", out.phone, "code", out.code, out.studentName);
  },
};


async function main() {
  const which = process.argv[2] ?? "all";
  for (const name of which === "all" ? Object.keys(steps).filter((n) => !s.done.includes(n)) : [which]) {
    const t = RealDate.now();
    await steps[name]!();
    if (name !== "code") s.done.push(name);
    keep();
    console.log(`${name}: ok, ${((RealDate.now() - t) / 1000).toFixed(1)} s`);
  }
}
main().then(() => process.exit(0), (e) => { keep(); console.error(e?.cause ?? e); console.error(String(e?.message).slice(0, 1500)); process.exit(1); });
