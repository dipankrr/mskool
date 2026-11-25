import type { RenderInput, RenderResult } from "@repo/contracts/report-card-render";

/**
 * A made-up student for the editor before a class is picked (and for a
 * school with nothing published yet). Never sent anywhere, never real data.
 * Two terms of two exams each, a final that weighs them 40/60, Science with
 * Theory and Practical, and two graded co-scholastic areas.
 */

const SUBJECTS = [
  { id: "en", name: "English", t1: [17, 66], t2: [18, 70] },
  { id: "hi", name: "Hindi", t1: [15, 58], t2: [16, 61] },
  { id: "ma", name: "Mathematics", t1: [19, 72], t2: [18, 75] },
  { id: "sc", name: "Science", t1: [16, 63], t2: [17, 68] },
  { id: "ss", name: "Social Science", t1: [14, 55], t2: [15, 60] },
] as const;
const GRADED = [
  { id: "art", name: "Art Education", grades: ["A", "A"] },
  { id: "dis", name: "Discipline", grades: ["B", "A"] },
] as const;

const BANDS = [
  ["A1", 91, 100, 10],
  ["A2", 81, 90, 9],
  ["B1", 71, 80, 8],
  ["B2", 61, 70, 7],
  ["C1", 51, 60, 6],
  ["C2", 41, 50, 5],
  ["D", 33, 40, 4],
  ["E", 0, 32, 0],
] as const;
const gradeOf = (pct: number) => BANDS.find(([, min]) => pct >= min) ?? BANDS[BANDS.length - 1]!;
const s2 = (n: number) => n.toFixed(2);

function term(position: 1 | 2): RenderResult {
  const [a, b] = position === 1 ? ["PT 1", "Half-yearly"] : ["PT 2", "Annual"];
  const subjects = SUBJECTS.map((x) => {
    const [pt, ex] = position === 1 ? x.t1 : x.t2;
    const total = pt + ex;
    const g = gradeOf(total);
    const theory = x.id === "sc" ? Math.round(ex * 0.75) : null;
    return {
      subjectId: x.id,
      marks: s2(total),
      fullMarks: "100.00",
      percent: s2(total),
      grade: g[0],
      gradePoint: s2(g[3]),
      passed: total >= 33,
      absent: false,
      counts: true,
      parts: theory === null ? [] : [{ partId: "theory", marks: s2(theory), fullMarks: "60.00" }, { partId: "practical", marks: s2(ex - theory), fullMarks: "20.00" }],
      cells: [
        { column: "0:exam:a", marks: s2(pt), fullMarks: "20.00", percent: s2(pt * 5), grade: null, absent: false, used: true },
        { column: "1:exam:b", marks: s2(ex), fullMarks: "80.00", percent: s2(ex / 0.8), grade: null, absent: false, used: true },
      ],
    };
  });
  const graded = GRADED.map((x) => ({
    subjectId: x.id,
    marks: null,
    fullMarks: null,
    percent: null,
    grade: x.grades[position - 1]!,
    gradePoint: null,
    passed: true,
    absent: false,
    counts: false,
    parts: [],
    cells: [],
  }));
  const total = subjects.reduce((n, x) => n + Number(x.marks), 0);
  const pct = total / subjects.length;
  return {
    card: {
      total: s2(total),
      fullMarks: s2(subjects.length * 100),
      percent: s2(pct),
      grade: gradeOf(pct)[0],
      gradePoint: s2(subjects.reduce((n, x) => n + Number(x.gradePoint), 0) / subjects.length),
      passed: true,
      outcome: null,
      attendance: position === 1 ? { attended: 96, working: 104, percent: "92.31" } : { attended: 101, working: 110, percent: "91.82" },
      remark: position === 1 ? "Attentive in class; reading aloud has improved a lot." : "A steady term. Keep practising Hindi writing.",
      subjects: [...subjects, ...graded],
    },
    sheet: sheet(`Term ${position}`, "term", [
      { key: "0:exam:a", label: a, parts: null },
      { key: "1:exam:b", label: b, parts: null },
    ]),
  };
}

function sheet(label: string, kind: "exam" | "term" | "final", columns: RenderResult["sheet"]["columns"]): RenderResult["sheet"] {
  return {
    result: { kind, label },
    columns,
    subjects: [
      ...SUBJECTS.map((x) => ({
        subjectId: x.id,
        name: x.name,
        counts: true,
        marks: "number" as const,
        partOf: null,
        parts: x.id === "sc" ? [{ partId: "theory", name: "Theory" }, { partId: "practical", name: "Practical" }] : [],
      })),
      ...GRADED.map((x) => ({ subjectId: x.id, name: x.name, counts: false, marks: "grade" as const, partOf: null, parts: [] })),
    ],
    gradeKey: {
      defaultScaleId: "sample",
      scales: { sample: { name: "Eight-point scale", bands: BANDS.map(([label, min, max, gp]) => ({ label, min: s2(min), max: s2(max), gradePoint: s2(gp) })) } },
    },
    stats: { subjects: SUBJECTS.map((x, i) => ({ subjectId: x.id, class: { highest: s2(96 - i * 2), average: s2(68 - i) } })) },
    ranks: { sample: { class: 4, section: 2, stream: null } },
  };
}

export function sampleInput(kind: "exam" | "term" | "final"): RenderInput {
  const t1 = term(1);
  const t2 = term(2);
  const final: RenderResult = {
    card: {
      ...t2.card,
      outcome: "promoted",
      remark: "A good year. Promoted to Class 7.",
      attendance: { attended: 197, working: 214, percent: "92.06" },
      subjects: t2.card.subjects.map((x) => {
        const one = t1.card.subjects.find((y) => y.subjectId === x.subjectId)!;
        const cells = [
          { column: "0:term:t1", marks: one.marks, fullMarks: one.fullMarks, percent: one.percent, grade: one.grade, absent: false, used: true },
          { column: "1:term:t2", marks: x.marks, fullMarks: x.fullMarks, percent: x.percent, grade: x.grade, absent: false, used: true },
        ];
        if (x.marks === null) return { ...x, cells };
        const pct = Number(one.marks) * 0.4 + Number(x.marks) * 0.6;
        const g = gradeOf(pct);
        return { ...x, marks: s2(pct), percent: s2(pct), grade: g[0], gradePoint: s2(g[3]), cells };
      }),
    },
    sheet: sheet("Final result", "final", [
      { key: "0:term:t1", label: "Term 1", parts: null },
      { key: "1:term:t2", label: "Term 2", parts: null },
    ]),
  };
  const main = kind === "final" ? final : t1;
  return {
    school: { name: "Sunrise Public School", address: "12 Station Road, Siliguri, West Bengal 734001", affiliation: "2430187", logoUrl: null },
    student: {
      studentId: "sample",
      name: "Aarav Sharma",
      admissionNumber: "ADM-2026-014",
      rollNumber: "12",
      className: "Class 6",
      sectionName: "A",
      dateOfBirth: "2014-04-12",
      fatherName: "Rakesh Sharma",
      motherName: "Priya Sharma",
      photoUrl: null,
    },
    session: "2026-27",
    issuedAt: new Date().toISOString(),
    main,
    terms: [t1, t2],
    final: kind === "final" ? final : null,
  };
}
