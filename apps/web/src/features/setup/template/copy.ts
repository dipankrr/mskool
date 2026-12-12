import type { Board, ExamPattern, ThirdLanguage } from "@repo/contracts/setup-template";

/**
 * Words for the school template steps of setup (ADR-087). Mockup:
 * docs/design/web/prototype/setup-v4.html, frames "school" and "draft".
 */

const BOARD_NAMES = { cbse: "CBSE", icse: "ICSE", state_wb: "West Bengal Board", other: "Other" } satisfies Record<Board, string>;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const templateCopy = {
  plural,

  boards: BOARD_NAMES,
  thirdLanguages: { sanskrit: "Sanskrit", bengali: "Bengali", none: "None" } satisfies Record<ThirdLanguage, string>,
  exams: { two_terms: "Two terms", three_terms: "Three terms", half_annual: "Half-yearly + annual" } satisfies Record<ExamPattern, string>,

  school: {
    after: "Nothing is saved until you press",
    afterButton: "Create all of it",
    afterEnd: "on step 3.",
    title: "What does your school look like?",
    lead: "We'll draw up classes, subjects, terms and grading from your answers. You check and change all of it on the next step.",
    board: "Board",
    classes: "Classes",
    classesHint: "Lowest to highest",
    classesFrom: "Lowest class",
    classesTo: "Highest class",
    to: "to",
    sections: "Sections in each class",
    sectionsHint: "Change single classes on the next step",
    fewerSections: "One section fewer",
    moreSections: "One section more",
    thirdLanguage: "Third language",
    thirdLanguageHint: "Classes 6 to 8",
    exams: "Exams in a year",
    classTeachers: "Class teachers",
    classTeachersHint: "One teacher in charge of each section",
    yes: "Yes",
    no: "No",
    back: "Back",
    startEmpty: "Start empty instead",
    next: "See the draft",
  },

  makes: {
    heading: "We'll draft",
    classes: (from: string, to: string) => (from === to ? `class, ${from}` : `classes, ${from} to ${to}`),
    sections: (n: number) => (n === 1 ? "section" : "sections"),
    subjects: (n: number) => (n === 1 ? "subject, set per class" : "subjects, set per class"),
    terms: (n: number, weights: string) => `${n === 1 ? "term" : "terms"}, weighted ${weights}`,
    grading: "grading scale, 9-point (A1 to E)",
    note: "Fee amounts are never guessed. Every school charges differently, so you fill those in yourself.",
  },

  draft: {
    after: "Click any box to add or remove a subject. Click a class, section or subject name to rename it. Change the sections of a single class with + and −.",
    title: "Check the draft",
    lead: (board: Board) =>
      board === "other"
        ? "This is a school as most of them run. Change anything that's different at yours, then create it in one go."
        : `This is ${/^[AEIOU]/.test(BOARD_NAMES[board]) ? "an" : "a"} ${BOARD_NAMES[board]} school as most of them run. Change anything that's different at yours, then create it in one go.`,
    merge: "Anything your school already has is kept as it is.",
    tabs: { grid: "Classes & subjects", terms: "Terms & grading" },
    class: "Class",
    sections: "Sections",
    thirdLang: "3rd lang.",
    addSection: (c: string) => `Add a section to ${c}`,
    removeSection: (c: string) => `Remove a section from ${c}`,
    toggle: (subject: string, c: string) => `${subject} in ${c}`,
    rename: (subject: string) => `Rename ${subject}`,
    removeSubject: (subject: string) => `Remove ${subject}`,
    removeClass: (c: string) => `Remove ${c}`,
    addSubject: "Subject",
    addSubjectPlaceholder: "Subject name",
    addClass: "Class",
    addClassPlaceholder: "Class name",
    duplicateSubject: (s: string) => `${s} is already in the draft.`,
    duplicateClass: (c: string) => `${c} is already in the draft.`,
    duplicateSection: (s: string, c: string) => `${c} already has a section ${s}.`,
    tooLong: "That name is too long.",
    renameClass: (c: string) => `Rename ${c}`,
    renameSection: (s: string, c: string) => `Rename section ${s} of ${c}`,
    tooManySubjects: "A draft can have up to 60 subjects.",
    tooManyClasses: "A draft can have up to 25 classes.",
    noClasses: "Add at least one class.",
    invalid: "Something in the draft isn't right yet. Check the names and dates.",
    creates: "Creates",
    oneGradingScale: "1 grading scale",

    terms: "Terms",
    termName: "Term",
    starts: "Starts",
    ends: "Ends",
    weightage: "Weightage",
    termNameLabel: (i: number) => `Name of term ${i + 1}`,
    finalResult: "Final result",
    weightSum: (sum: number) => `The weightages add up to ${sum}%. Final results need exactly 100.`,
    badDates: "A term ends before it starts. Check its dates.",
    emptyTermName: "Every term needs a name.",
    termOneNever: "Term 2 alone, as you chose to leave Term 1 marks out",
    termOneLater: "Term 1 happened before you joined. Bring its marks in before you publish final results.",
    grading: "Grading scale · 9-point (A1 to E)",
    gradingNote: "You can change the grading scale later, in Exams setup.",
    andBelow: (n: string, descriptor: string) => `${n} and below · ${descriptor.toLowerCase()}`,

    back: "Back",
    create: "Create all of it",
    creating: "Creating…",
    readOnly: "You can see the draft but not create it.",
  },

  created: {
    nothing: "Everything in the draft was already there. Nothing new was created.",
    lead: "Created",
    gradingScale: "a grading scale",
    passRule: "a pass rule",
  },
} as const;
