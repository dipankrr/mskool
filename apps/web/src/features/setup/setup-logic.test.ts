import { DEFAULT_TEMPLATE_ANSWERS, buildTemplateDraft } from "@repo/contracts/setup-template";
import { describe, expect, it } from "vitest";

import { isUntouched, nextAfter } from "./guide/logic";
import { STEPS } from "./hub/copy";
import type { SetupStepRow } from "./hub/use-setup-status";
import { sessionName, yearFrom } from "./start/logic";
import {
  addGrade,
  addTerm,
  draftProblem,
  gradeRange,
  removeGrade,
  removeTerm,
  removeType,
  renameClass,
  renameSection,
  renameSubject,
  renameType,
  setSubjectType,
  setTypeKind,
  termProblems,
  typeOfSubject,
  updateGrade,
  updateTerm,
} from "./template/logic";

const step = (key: string, module: string, state: SetupStepRow["state"], later = false) =>
  ({ key, module, state, later }) as unknown as SetupStepRow;

describe("the setup guide's next step", () => {
  it("stays in the same group, then goes where setup is up to", () => {
    const steps = [
      step("school.details", "school", "next"),
      step("exams.subjectTypes", "exams", "done"),
      step("exams.marks", "exams", "todo", true),
      step("exams.grading", "exams", "todo"),
    ];
    expect(nextAfter(steps, "exams.subjectTypes")?.key).toBe("exams.grading");
    expect(nextAfter(steps, "exams.grading")?.key).toBe("school.details");
  });

  it("is nothing once every step is settled", () => {
    expect(nextAfter([step("a", "x", "done"), step("b", "x", "skip"), step("c", "x", "def")], "a")).toBeNull();
  });
});

describe("a branch nobody has started on", () => {
  const session = { id: "s" } as never;
  const fresh = { answered: false, hidden: false, session: null, steps: [step("session.classes", "session", "todo")] };

  it("opens on the first questions, with or without a session", () => {
    expect(isUntouched(fresh, 0)).toBe(true);
    expect(isUntouched({ ...fresh, session }, 1)).toBe(true);
  });

  it("leaves everyone else on the hub", () => {
    expect(isUntouched({ ...fresh, answered: true }, 0)).toBe(false);
    expect(isUntouched({ ...fresh, hidden: true }, 0)).toBe(false);
    expect(isUntouched({ ...fresh, session, steps: [step("session.classes", "session", "done")] }, 1)).toBe(false);
    expect(isUntouched(fresh, 2)).toBe(false);
  });
});

describe("the hub's buttons", () => {
  it("only the overview links may open a page without naming the action", () => {
    const bare = Object.entries(STEPS).filter(([, s]) => s.act({ warn: false }) === "/exams/setup" || s.act({ warn: false }) === "/fees/setup");
    expect(bare).toEqual([]);
  });
});

describe("a new school's session", () => {
  it("names and ends the year from its first day", () => {
    expect(yearFrom("2026-04-01")).toBe("2027-03-31");
    expect(yearFrom("2027-01-01")).toBe("2027-12-31");
    expect(sessionName("2026-04-01", "2027-03-31")).toBe("2026-27");
    expect(sessionName("2027-01-01", "2027-12-31")).toBe("2027");
  });
});

describe("the template draft", () => {
  const draft = buildTemplateDraft(
    { ...DEFAULT_TEMPLATE_ANSWERS, from: 1, to: 2, sectionsPerClass: 2 },
    { startDate: "2026-04-01", endDate: "2027-03-31" },
  );
  const ok = (e: ReturnType<typeof renameClass>) => {
    if ("error" in e) throw new Error(e.error);
    return e.draft;
  };

  it("renames a class, a section and a subject everywhere it's used", () => {
    const one = draft.classes[0]!;
    expect(ok(renameClass(draft, one.name, " I ")).classes[0]!.name).toBe("I");
    expect(ok(renameSection(draft, one.name, "A", "Rose")).classes[0]!.sections).toEqual(["Rose", "B"]);
    const from = one.subjects[0]!;
    const out = ok(renameSubject(draft, from, "Eng"));
    expect(out.subjects).toContain("Eng");
    expect(out.classes.some((c) => c.subjects.includes(from))).toBe(false);
  });

  it("refuses a name already taken, whatever its capitals", () => {
    const [a, b] = draft.classes;
    expect(renameClass(draft, a!.name, b!.name.toUpperCase())).toHaveProperty("error");
    expect(renameSection(draft, a!.name, "A", "b")).toHaveProperty("error");
    expect(renameSubject(draft, draft.subjects[0]!, draft.subjects[1]!.toLowerCase())).toHaveProperty("error");
  });

  it("adds and drops terms without gaps, sharing the weights out again", () => {
    const three = addTerm(draft);
    expect(three.terms.map((x) => x.name)).toEqual(["Term 1", "Term 2", "Term 3"]);
    expect(termProblems(three)).toMatchObject({ weightOff: false, overlap: false, badDates: false });
    expect(three.terms[2]!.endDate).toBe("2027-03-31");
    const back = removeTerm(three, 0);
    expect(back.terms[0]!.startDate).toBe("2026-04-01");
    expect(termProblems(back).sum).toBe(100);
    expect(removeTerm(removeTerm(back, 0), 0).terms).toHaveLength(1);
    // One that overlapped its neighbour leaves the neighbour's dates alone.
    const clash = { ...draft, terms: [...draft.terms, { name: "Extra", startDate: "2026-10-28", endDate: "2026-11-12", weightage: 0 }] };
    expect(removeTerm(clash, 2).terms.map((x) => x.endDate)).toEqual(["2026-09-30", "2027-03-31"]);
  });

  it("edits the grading scale and says what's wrong with it, and where", () => {
    const none = { terms: false, weights: false, grading: false };
    expect(gradeRange(draft, 0)).toBe("91–100");
    expect(gradeRange(draft, 7)).toBe("0–32");
    expect(gradeRange(updateGrade(draft, 0, { minMarks: 90 }), 1)).toBe("81–89");
    const added = addGrade(draft);
    expect(added.grading.bands).toHaveLength(9);
    expect(draftProblem(added, none)?.tab).toBe("grading"); // it has no name yet
    expect(draftProblem(added, { ...none, grading: true })).toBeNull();
    expect(removeGrade(draft, 7).grading.bands.at(-1)).toMatchObject({ gradeLabel: "D", minMarks: 0 });
    expect(draftProblem(updateGrade(draft, 1, { minMarks: 95 }), none)?.tab).toBe("grading");
  });

  it("keeps subjects on their type through renames, kind changes and removals", () => {
    expect(typeOfSubject(draft, "Art")).toBe("Co-curricular");
    const moved = setSubjectType(draft, "Computer", "Co-curricular");
    const named = ok(renameType(moved, "Co-curricular", "Activities"));
    expect(typeOfSubject(named, "Computer")).toBe("Activities");
    expect(typeOfSubject(setTypeKind(named, "Main Subjects", "extra"), "English")).toBe("Main Subjects");
    expect(typeOfSubject(removeType(named, "Activities"), "Art")).toBe("Main Subjects");
    expect(typeOfSubject(ok(renameSubject(moved, "Computer", "IT")), "IT")).toBe("Co-curricular");
    expect(renameType(named, "Activities", "main subjects")).toHaveProperty("error");
  });

  it("flags weights that don't add up to 100", () => {
    expect(termProblems(draft).weightOff).toBe(false);
    expect(termProblems(updateTerm(draft, 0, { weightage: 50 }))).toMatchObject({ weightOff: true, sum: 110 });
  });
});
