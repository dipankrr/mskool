import { useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";

import "../../i18n";
import { examEntries, firstEntry, hundredths } from "../../lib/exams";
import { FamilyThemeProvider } from "../../theme";
import { FTabBarView, useFamilyTabBarSpace } from "../../ui";
import { ExamsView } from "./view";
import type { Child, Exam, Paper, Published, Result, Subject, Tab } from "./types";

/**
 * Dev-only: Exams on the sample data of the design mockup
 * (`student-exams-v5.html`), so a screenshot can be held against it.
 * `?case=` one of CASES; `&open=paper|menu` and `&tab=dates` open that part.
 */
export function FamilyExamsPreview() {
  const params = useLocalSearchParams<Params>();
  return (
    <FamilyThemeProvider>
      <Preview key={JSON.stringify(params)} params={params} />
    </FamilyThemeProvider>
  );
}

type Params = { case?: string; open?: "paper" | "menu"; tab?: Tab };
type Case = { pick?: string; today?: string; fresh?: boolean; exams?: Exam[]; results?: Result[]; papers?: Paper[]; open?: "paper" | "menu"; child?: Partial<Child> };

const TODAY = "2026-12-17";
const TERM = { id: "t2", name: "Term 2" };

const exam = (id: string, name: string, firstDate: string | null, lastDate: string | null, state: Exam["state"], paperCount = 5): Exam => ({
  id,
  name,
  examType: id.startsWith("ut") ? "test" : "regular",
  term: TERM,
  firstDate,
  lastDate,
  paperCount,
  state,
});

const EXAMS: Exam[] = [
  exam("ut3", "Unit test 3", "2027-01-18", "2027-01-22", "upcoming", 6),
  exam("practical", "Science practical", "2026-12-15", "2026-12-16", "marks_being_checked", 2),
  exam("ut2", "Unit test 2", "2026-12-07", "2026-12-11", "results_out"),
  exam("half", "Half-yearly", "2026-09-14", "2026-09-22", "results_out"),
  exam("ut1", "Unit test 1", "2026-07-27", "2026-07-31", "results_out"),
];

const two = (value: number) => value.toFixed(2);
const gradeOf = (percent: number) => (percent >= 90 ? "A+" : percent >= 80 ? "A" : percent >= 70 ? "B+" : percent >= 40 ? "B" : "D");
const GRADE_KEY: Published["gradeKey"] = [
  { label: "A+", min: "90.00", max: "100.00" },
  { label: "A", min: "80.00", max: "89.99" },
  { label: "B+", min: "70.00", max: "79.99" },
  { label: "B", min: "40.00", max: "69.99" },
  { label: "D", min: "0.00", max: "39.99" },
];

/** [name, marks, class average, class highest] */
type Row = readonly [string, number, number, number];

function subject([name, marks, average, highest]: Row, full: number): Subject {
  const second = full / 5;
  const got = Math.min(second, Math.round(marks * 0.2 + 1));
  const percent = (marks / full) * 100;
  return {
    subjectId: name,
    name,
    marks: two(marks),
    fullMarks: two(full),
    percent: two(percent),
    grade: gradeOf(percent),
    absent: false,
    passed: percent >= 33,
    counts: true,
    classHighest: two(highest),
    classAverage: two(average),
    parts: [
      { name: "Written", marks: two(Math.max(0, marks - got)), fullMarks: two(full - second), grade: null, absent: false },
      { name: name === "Science" ? "Practical" : name === "History" ? "Project" : "Oral", marks: two(got), fullMarks: two(second), grade: null, absent: false },
    ],
  };
}

const graded = (name: string, grade: string): Subject => ({
  subjectId: name,
  name,
  marks: null,
  fullMarks: null,
  percent: null,
  grade,
  absent: false,
  passed: null,
  counts: false,
  classHighest: null,
  classAverage: null,
  parts: [],
});
const GRADED = [graded("Drawing", "A"), graded("Music", "B+"), graded("Physical education", "A+")];

function published(id: string, label: string, publishedAt: string, subjects: Subject[], over: Partial<Published> = {}): Published {
  const counted = subjects.filter((s) => s.counts && s.fullMarks !== null);
  const add = (of: (s: Subject) => string | null) => counted.reduce((sum, s) => sum + hundredths(of(s) ?? "0"), 0) / 100;
  const total = add((s) => s.marks);
  const full = add((s) => s.fullMarks);
  const percent = (total / full) * 100;
  return {
    id: `card-${id}`,
    kind: "exam",
    examId: id,
    termId: null,
    label,
    state: "published",
    publishedAt: `${publishedAt}T08:00:00.000Z`,
    version: 1,
    total: two(total),
    fullMarks: two(full),
    percent: two(percent),
    grade: gradeOf(percent),
    passed: counted.every((s) => s.passed !== false),
    outcome: null,
    remark: null,
    attendance: null,
    rank: null,
    classHighest: two(Math.round(full * 0.92)),
    classAverage: two(add((s) => s.classAverage)),
    subjects,
    madeOf: [],
    gradeKey: GRADE_KEY,
    ...over,
  };
}

const rows = (list: readonly Row[], full: number) => [...list.map((row) => subject(row, full)), ...GRADED];
const UT2: readonly Row[] = [["Maths", 48, 34, 48], ["Science", 45, 33, 47], ["English", 44, 36, 46], ["Bengali", 42, 37, 47], ["History", 38, 40, 47]];

const ut2 = (over: Partial<Published> = {}, subjects = rows(UT2, 50)) =>
  published("ut2", "Unit test 2", "2026-12-16", subjects, {
    rank: { place: 3, of: 38 },
    remark: "Very good in Maths. Give History a little more time.",
    attendance: { attended: 71, working: 77, since: null },
    ...over,
  });
const EARLIER: Result[] = [
  published("half", "Half-yearly", "2026-10-01", rows([["Maths", 90, 68, 96], ["Science", 84, 65, 93], ["English", 80, 70, 91], ["Bengali", 82, 72, 94], ["History", 74, 73, 92]], 100), {
    rank: { place: 7, of: 38 },
    remark: "Steady improvement in every subject.",
    attendance: { attended: 124, working: 131, since: null },
  }),
  published("ut1", "Unit test 1", "2026-08-10", rows([["Maths", 42, 33, 47], ["Science", 38, 32, 46], ["English", 40, 35, 46], ["Bengali", 40, 36, 47], ["History", 35, 36, 45]], 50), {
    rank: { place: 11, of: 38 },
    remark: "A good start. Practise diagrams in Science.",
    attendance: { attended: 78, working: 83, since: null },
  }),
  published("term1", "Term 1 result", "2026-10-05", rows([["Maths", 89, 68, 95], ["Science", 82, 65, 92], ["English", 80, 70, 90], ["Bengali", 82, 72, 94], ["History", 73, 73, 91]], 100), {
    kind: "term",
    examId: null,
    termId: "t1",
    rank: { place: 8, of: 38 },
    madeOf: ["Unit test 1", "Half-yearly"],
    remark: "A steady first term. Keep reading aloud every day.",
    attendance: { attended: 101, working: 106, since: null },
  }),
];

const paper = (subjectName: string, examDate: string, startTime = "10:00", durationMinutes = 90, maxMarks = "50.00", parts: Paper["parts"] = [{ name: "Written", maxMarks: "40.00" }, { name: "Oral", maxMarks: "10.00" }]): Paper => ({
  subjectName,
  subjectCode: null,
  examDate,
  startTime,
  durationMinutes,
  venue: "12",
  parts,
  maxMarks,
});
const PAPERS: Record<string, Paper[]> = {
  ut3: [
    paper("Maths", "2027-01-18"),
    paper("English", "2027-01-19"),
    paper("Science", "2027-01-20"),
    paper("Bengali", "2027-01-21"),
    paper("History", "2027-01-22"),
    paper("Drawing", "2027-01-22", "12:30", 60, "20.00", []),
  ],
  practical: [paper("Science", "2026-12-15", "11:00", 60, "20.00", []), paper("Science", "2026-12-16", "11:00", 60, "20.00", [])],
  ut2: ["Maths", "English", "Science", "Bengali", "History"].map((name, i) => paper(name, `2026-12-${String(7 + i).padStart(2, "0")}`)),
};
PAPERS.half = [14, 16, 18, 21, 22].map((day, i) => paper(PAPERS.ut2![i]!.subjectName, `2026-09-${day}`, "10:00", 150, "100.00"));
PAPERS.ut1 = [27, 28, 29, 30, 31].map((day, i) => paper(PAPERS.ut2![i]!.subjectName, `2026-07-${day}`));

const LONG = "Environmental and Social Studies";
const MANY: readonly Row[] = [
  ...UT2,
  ["Physics", 41, 33, 47],
  ["Chemistry", 39, 34, 46],
  ["Biology", 44, 35, 48],
  ["Geography", 40, 36, 45],
  ["Computer science", 47, 38, 49],
  ["Hindi", 36, 35, 46],
  ["Weaving", 43, 37, 47],
];

const CASES: Record<string, Case> = {
  results: { pick: "ut2" },
  dates: { pick: "ut3" },
  menu: { pick: "ut2", open: "menu" },
  new: { pick: "ut2", fresh: true },
  report: { pick: "ut2" },
  admit: { pick: "ut3" },
  during: { pick: "ut3", today: "2027-01-19", exams: EXAMS.map((e) => (e.id === "ut3" ? { ...e, state: "ongoing" } : e)) },
  nodates: { pick: "annual", exams: [exam("annual", "Annual exam", null, null, "upcoming", 0), ...EXAMS] },
  paper: { pick: "ut3", open: "paper" },
  checking: { pick: "practical" },
  withheld: { pick: "ut2", results: [{ id: "card-ut2", kind: "exam", examId: "ut2", termId: null, label: "Unit test 2", state: "withheld" }, ...EARLIER] },
  manysubjects: { pick: "ut2", results: [ut2({}, rows(MANY, 50)), ...EARLIER] },
  failed: {
    pick: "ut2",
    results: [
      ut2({ rank: { place: 31, of: 38 }, remark: "Needs more practice at home. Come and ask me anything.", passed: false }, [
        subject(["Maths", 14, 34, 48], 50),
        subject(["Science", 25, 33, 47], 50),
        { ...subject(["English", 0, 36, 46], 50), marks: null, percent: null, grade: null, absent: true, passed: false, parts: [] },
        subject(["Bengali", 31, 37, 47], 50),
        subject(["History", 62, 58, 88], 100),
        ...GRADED,
      ]),
      ...EARLIER,
    ],
  },
  norank: { pick: "ut2", results: [ut2({ rank: null }), ...EARLIER] },
  grades: { pick: "ut2", results: [ut2({ rank: null, percent: null, total: null, fullMarks: null, grade: "A" }, [graded("English", "A"), graded("Maths", "A+"), ...GRADED]), ...EARLIER] },
  term: { pick: "card-term1" },
  longnames: {
    pick: "ut2",
    exams: EXAMS.map((e) => (e.id === "ut2" ? { ...e, name: "Second summative evaluation 2026-27" } : e)),
    results: [ut2({ label: "Second summative evaluation 2026-27", rank: { place: 128, of: 214 } }, rows([...UT2.slice(0, 3), [LONG, 38, 36, 47], ["Bengali (first language)", 42, 37, 47]], 50)), ...EARLIER],
    papers: [paper(LONG, "2026-12-07"), paper("Bengali (first language)", "2026-12-08")],
    child: { name: "Aditi Venkataraman Subramanian", schoolName: "Sunrise Public Higher Secondary School for Girls, Barasat", className: "Class 11 Science B" },
  },
};

const CHILD: Child = {
  name: "Aditi Sen",
  photo: null,
  className: "Class 7 B",
  rollNumber: "4",
  admissionNumber: "1042",
  schoolName: "Sunrise Public School",
  schoolLogo: null,
  session: "2026-27",
};
const idle = { busy: false, failed: false, onPress: () => undefined };

function Preview({ params }: { params: Params }) {
  const shown = CASES[params.case ?? "results"] ?? CASES.results!;
  const today = shown.today ?? TODAY;
  const entries = examEntries(shown.exams ?? EXAMS, shown.results ?? [ut2(), ...EARLIER]);
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set(shown.fresh ? [] : ["card-ut2"]));
  const [key, setKey] = useState(shown.pick);
  const [tab, setTab] = useState<Tab>(params.tab ?? "results");
  const space = useFamilyTabBarSpace();
  const entry = entries.find((e) => e.key === key) ?? firstEntry(entries, seen, today)!;
  return (
    <View style={{ flex: 1 }}>
      <ExamsView
        entries={entries}
        entry={entry}
        onPick={(next) => {
          setKey(next);
          setTab("results");
        }}
        tab={tab}
        onTab={setTab}
        papers={(entry.key === shown.pick ? shown.papers : undefined) ?? PAPERS[entry.key]}
        seen={seen}
        onOpenResult={(id) => setSeen(new Set([...seen, id]))}
        now={{ today, clock: "15:00" }}
        child={{ ...CHILD, ...shown.child }}
        label={null}
        reportDownload={idle}
        admitDownload={idle}
        bottomSpace={space}
        open={params.open ?? shown.open}
      />
      <View style={{ position: "absolute", left: 16, right: 16, bottom: 24 }}>
        <FTabBarView
          activeKey="exams"
          onPress={() => undefined}
          items={[
            { key: "home", label: "Home", icon: "home" },
            { key: "homework", label: "Homework", icon: "homework" },
            { key: "attendance", label: "Attendance", icon: "attendance" },
            { key: "exams", label: "Exams", icon: "exams" },
            { key: "fees", label: "Fees", icon: "fees" },
          ]}
        />
      </View>
    </View>
  );
}
