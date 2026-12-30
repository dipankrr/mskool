import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";

import "../../i18n";
import { addDays } from "../../lib/home";
import type { ClassRow, Timetable } from "../../lib/home";
import { withReady } from "../../lib/homework";
import type { HomeworkItem } from "../../lib/homework";
import { FamilyThemeProvider } from "../../theme";
import { FTabBarView, useFamilyTabBarSpace } from "../../ui";
import type { Exam, Paper, Published } from "../exams/types";
import { feeSample } from "../fees/sample";
import { Offline } from "../homework/shared";
import { BellView } from "../notifications/bell";
import { PushPromptCard } from "../notifications/prompt";
import type { HomeChild } from "./head";
import type { HomeData } from "./model";
import { HomeView } from "./view";

/**
 * Dev-only: Home on the sample data of the design mockup
 * (`student-home-v6.html`), so a screenshot can be held against it.
 * `?case=` one of CASES; `&page=today` or `ahead` opens that page.
 */
export function FamilyHomePreview() {
  const params = useLocalSearchParams<{ case?: string; page?: string }>();
  return (
    <FamilyThemeProvider>
      <Preview key={JSON.stringify(params)} name={params.case ?? "evening"} page={params.page === "today" || params.page === "ahead" ? params.page : undefined} />
    </FamilyThemeProvider>
  );
}

const TODAY = "2026-12-17"; // Thursday
const noop = () => undefined;
const clock = (iso: string, hour: number, minute = 0) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)), hour, minute);
const stamp = (iso: string, hour = 7, minute = 50) => clock(iso, hour, minute).toISOString();

const FACE = "https://i.pravatar.cc/120?img=";
const face = (n: number) => ({ url: `${FACE}${n}`, thumbUrl: `${FACE}${n}` }) as NonNullable<Timetable["teachers"][number]["photo"]>;
const TEACHERS: Timetable["teachers"] = [
  { name: "Ms Roy", photo: face(5) },
  { name: "Mr Paul", photo: face(12) },
  { name: "Mr Das", photo: null },
  { name: "Ms Sen", photo: face(9) },
  { name: "Mr Khan", photo: null },
  { name: "Ms Bose", photo: face(20) },
];
const TEACHER_OF: Record<string, number> = { Mathematics: 0, English: 1, Science: 2, Bengali: 3, History: 4, Geography: 5, "Environmental Studies": 5, "Physical Education": 1 };

const lessons = (names: readonly string[]): ClassRow[] => {
  const rows: ClassRow[] = [];
  let at = 470;
  names.forEach((name, i) => {
    if (i === 4) {
      rows.push({ kind: "break", name: "Break", starts: at, ends: at + 20 });
      at += 20;
    }
    rows.push({ kind: "lesson", name, isSubject: true, starts: at, ends: at + 40, teachers: [TEACHER_OF[name] ?? 0] });
    at += 40;
  });
  return rows;
};
const classDay = (date: string, names: readonly string[]) => {
  const rows = lessons(names);
  return { date, rows, starts: rows[0]!.starts, ends: rows.at(-1)!.ends };
};
const WEEK = [
  ["Science", "Mathematics", "Bengali", "English", "Geography", "History", "Mathematics", "Science"],
  ["English", "Mathematics", "Science", "Bengali", "History", "Geography", "Mathematics", "English"],
];
const LONG = ["Environmental Studies", "Mathematics", "Physical Education", "Bengali", "Computer Applications", "English"];

type Over = Partial<HomeworkItem> & { title: string; subjectName: string; dueAt: string };
const item = (over: Over): HomeworkItem =>
  ({
    studentAssignmentId: over.title,
    kind: "homework",
    comesBack: "sent",
    gradingMode: "none",
    maxMarks: null,
    book: null,
    estimatedMinutes: null,
    givenAt: stamp("2026-12-14", 10),
    closeAt: over.dueAt,
    teacherName: TEACHERS[TEACHER_OF[over.subjectName] ?? 0]!.name,
    word: "to_do",
    checkStatus: null,
    marks: null,
    grade: null,
    remark: null,
    hasNote: false,
    canUntick: false,
    isNew: false,
    newReplies: 0,
    ...over,
  }) as HomeworkItem;

const F = "2026-12-18";
const TOMORROW: HomeworkItem[] = [
  item({ title: "Revise chapter 4", subjectName: "Science", dueAt: stamp(F), comesBack: "tick", kind: "practice", estimatedMinutes: 15 }),
  item({ title: "Lesson 6 quiz", subjectName: "Bengali", dueAt: stamp(F), comesBack: "questions", kind: "quiz", estimatedMinutes: 10 }),
  item({ title: "Exercise 4.2", subjectName: "Mathematics", dueAt: stamp(F), word: "sent" }),
  item({ title: "Atlas", subjectName: "Geography", dueAt: stamp(F), comesBack: "brought" }),
  item({ title: "Geometry box", subjectName: "Mathematics", dueAt: stamp(F), comesBack: "brought" }),
];
const GIVEN: HomeworkItem[] = [
  item({ title: "Lines on “My hero”", subjectName: "English", dueAt: stamp("2026-12-21"), givenAt: stamp(TODAY, 8), estimatedMinutes: 20 }),
  item({ title: "Indus valley map", subjectName: "History", dueAt: stamp("2026-12-22"), givenAt: stamp(TODAY, 11), estimatedMinutes: 30 }),
];
const CHECKED: HomeworkItem[] = [
  item({ title: "Exercise 4.1", subjectName: "Mathematics", dueAt: stamp("2026-12-16"), word: "checked", checkStatus: "done", gradingMode: "marks", marks: "9.00", maxMarks: "10.00", isNew: true }),
  item({ title: "Letter to a friend", subjectName: "English", dueAt: stamp("2026-12-15"), word: "sent", newReplies: 1 }),
  ...Array.from({ length: 16 }, (_, i) => item({ title: `Done ${i}`, subjectName: "Science", dueAt: stamp(addDays("2026-11-02", i)), word: "checked", checkStatus: "done" })),
  ...Array.from({ length: 2 }, (_, i) => item({ title: `Missed ${i}`, subjectName: "Science", dueAt: stamp(addDays("2026-11-22", i)), word: "missed" })),
];

type Session = NonNullable<HomeData["session"]>;
type SessionDay = Session["days"][number];

function session(today: string, over: Record<string, Partial<SessionDay>> = {}): Session {
  const days: SessionDay[] = [];
  for (let date = "2026-04-01"; date <= "2026-12-31"; date = addDays(date, 1)) {
    const sunday = clock(date, 12).getDay() === 0;
    const winter = date >= "2026-12-24";
    const status = sunday || winter || date >= today ? null : ["2026-06-10", "2026-07-22", "2026-08-12", "2026-09-10", "2026-10-07", "2026-11-04", "2026-12-03"].includes(date) || date < "2026-06-01" ? "absent" : "present";
    days.push({ date, dayType: sunday ? "weekend" : winter ? "holiday" : "working", label: winter ? "Winter holidays" : null, enrolled: true, status, ...over[date] });
  }
  const month = days.filter((d) => d.date.startsWith("2026-12") && d.date <= today && d.dayType === "working");
  return {
    academicYear: { id: "y", name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31", isCurrent: true },
    asOf: today,
    lateCountsAsPresent: true,
    days,
    months: [{ month: "2026-12", counts: { workingDays: month.length, daysAttended: month.filter((d) => d.status === "present").length } }],
    terms: [],
    year: null,
  } as unknown as Session;
}

const paper = (subjectName: string, examDate: string) => ({ subjectId: subjectName, subjectName, examDate, startTime: "10:00:00", durationMinutes: 90, venue: "Room 12" }) as unknown as Paper;
const exam = (firstDate: string, lastDate: string, name = "Half yearly") => ({ id: "exam", name, state: firstDate <= TODAY ? "ongoing" : "upcoming", firstDate, lastDate }) as unknown as Exam;
const PAPERS = [paper("Mathematics", F), paper("Science", "2026-12-19"), paper("English", "2026-12-21"), paper("Bengali", "2026-12-22"), paper("History", "2026-12-23")];

const RESULT = { id: "card", kind: "exam", examId: "ut2", label: "Unit test 2", state: "published", publishedAt: "2026-12-10T10:00:00Z", percent: "86.80", total: "217.00", fullMarks: "250.00", grade: "A", rank: { place: 4, of: 38 }, subjects: [] } as unknown as Published;

type Sample = Partial<HomeData> & { child?: Partial<HomeChild>; several?: boolean; offline?: boolean; prompt?: boolean };

const base: HomeData = {
  now: clock(TODAY, 18, 42),
  items: [...TOMORROW, ...GIVEN, ...CHECKED],
  session: session(TODAY, { [TODAY]: { status: "present" } }),
  nextMonth: Array.from({ length: 31 }, (_, i) => ({ date: addDays("2027-01-01", i), dayType: i === 0 ? "holiday" : "working", label: null, enrolled: true, status: null }) as SessionDay),
  timetable: { from: TODAY, teachers: TEACHERS, days: [classDay(TODAY, WEEK[1]!), classDay(F, WEEK[0]!), classDay("2026-12-19", WEEK[1]!), classDay("2026-12-21", WEEK[0]!)] },
  exams: [],
  papers: new Map(),
  results: [RESULT],
  seen: new Set(["card"]),
  fees: feeSample("clear").data,
};
const done = (items: readonly HomeworkItem[]) => items.map((i) => (i.comesBack === "brought" ? { ...i, ready: true as const } : i.word === "to_do" ? { ...i, word: "sent" as const } : i));

const CASES: Record<string, () => Sample> = {
  evening: () => ({}),
  ready: () => ({ items: [...done(TOMORROW), ...GIVEN, ...CHECKED] }),
  morning: () => ({ now: clock(F, 7, 5), session: session(F) }),
  school: () => ({ now: clock(TODAY, 11, 12) }),
  unmarked: () => ({ now: clock(TODAY, 7, 58), session: session(TODAY), items: [...TOMORROW, ...CHECKED] }),
  absent: () => ({ now: clock(TODAY, 8, 20), session: session(TODAY, { [TODAY]: { status: "absent" } }), items: [...TOMORROW, ...CHECKED] }),
  "absent-evening": () => ({ now: clock(TODAY, 17, 15), session: session(TODAY, { [TODAY]: { status: "absent" } }) }),
  exam: () => ({ exams: [exam(F, "2026-12-23")], papers: new Map([["exam", PAPERS]]) }),
  "exam-day": () => ({ now: clock(F, 8, 15), session: session(F), exams: [{ ...exam(F, "2026-12-23"), state: "ongoing" }], papers: new Map([["exam", PAPERS]]) }),
  test: () => ({ exams: [exam(F, F, "Class test")], papers: new Map([["exam", PAPERS.slice(0, 1)]]) }),
  result: () => ({ now: clock(TODAY, 16, 30), seen: new Set() }),
  sunday: () => ({ now: clock("2026-12-20", 10, 20), session: session("2026-12-20"), items: CHECKED }),
  holidays: () => ({ now: clock("2026-12-24", 11), session: session("2026-12-24"), items: [item({ title: "Model of the solar system", subjectName: "Science", dueAt: stamp("2027-01-02"), kind: "project" }), ...CHECKED] }),
  "holidays-free": () => ({ now: clock("2026-12-24", 11), session: session("2026-12-24"), items: CHECKED }),
  fresh: () => ({
    now: clock("2027-03-30", 9, 30),
    child: { className: "Class 8 A", badge: "8A" },
    items: [],
    session: { ...session(TODAY), academicYear: { ...base.session!.academicYear, startDate: "2027-04-05" }, days: [], months: [] } as Session,
    timetable: { ...base.timetable!, days: [classDay("2027-04-05", WEEK[1]!)] },
    results: [],
    fees: undefined,
  }),
  fees: () => ({ fees: feeSample("late").data }),
  "no-timetable": () => ({ timetable: { from: TODAY, teachers: [], days: [] } }),
  long: () => ({
    child: { name: "Aishwaryalakshmi Venkataraman", firstName: "Aishwaryalakshmi", className: "Class 7 Commerce B" },
    timetable: { ...base.timetable!, days: [classDay(F, LONG)] },
    items: [
      item({ title: "Collect five different kinds of leaves and paste them", subjectName: "Environmental Studies", dueAt: stamp(F), comesBack: "brought" }),
      item({ title: "Write a paragraph about the river closest to home", subjectName: "Environmental Studies", dueAt: stamp(F), estimatedMinutes: 45 }),
      ...TOMORROW,
    ],
  }),
  offline: () => ({ offline: true }),
  children: () => ({ several: true }),
  prompt: () => ({ prompt: true }),
};

const ADITI: HomeChild = { studentId: "aditi", name: "Aditi Sen", firstName: "Aditi", photo: `${FACE}45`, className: "Class 7 B", badge: "7B" };
const ROHAN: HomeChild = { studentId: "rohan", name: "Rohan Sen", firstName: "Rohan", photo: null, className: "Class 3 A", badge: "3A" };

function Preview({ name, page }: { name: string; page?: "today" | "ahead" }) {
  const sample = useMemo(() => CASES[name]?.(), [name]);
  const space = useFamilyTabBarSpace();
  const [ticks, setTicks] = useState<ReadonlySet<string>>(() => new Set((sample?.items ?? base.items).filter((i) => i.ready).map((i) => i.studentAssignmentId)));
  const [who, setWho] = useState("aditi");
  const data = useMemo<HomeData>(() => {
    const all = { ...base, ...sample };
    return { ...all, items: withReady(all.items.map(({ ready: _, ...i }) => i as HomeworkItem), ticks) };
  }, [sample, ticks]);
  if (!sample) return <Text>{Object.keys(CASES).join(", ")}</Text>;
  const aditi = { ...ADITI, ...sample.child };
  const child = who === "rohan" ? ROHAN : aditi;
  return (
    <View style={{ flex: 1 }}>
      <HomeView
        data={data}
        child={child}
        siblings={sample.several ? [aditi, ROHAN] : [aditi]}
        bell={<BellView count={2} onPress={noop} />}
        notice={sample.offline ? <Offline /> : null}
        prompt={sample.prompt ? <PushPromptCard onYes={noop} onLater={noop} /> : null}
        startPage={page}
        onChild={setWho}
        onProfile={noop}
        onHomework={noop}
        onExam={noop}
        onNotice={() => undefined}
        onGo={noop}
        onTick={(id) => setTicks((had) => new Set(had.has(id) ? [...had].filter((x) => x !== id) : [...had, id]))}
        onRefresh={noop}
        refreshing={false}
        bottomSpace={space}
      />
      <FTabBarView
        activeKey="home"
        onPress={noop}
        items={[
          { key: "home", label: "Home", icon: "home" },
          { key: "homework", label: "Homework", icon: "homework" },
          { key: "attendance", label: "Attendance", icon: "attendance" },
          { key: "exams", label: "Exams", icon: "exams" },
          { key: "fees", label: "Fees", icon: "fees" },
        ]}
      />
    </View>
  );
}

