import { buildSetup, formOf, setupSentence } from "./result-setup-form";
import type { SavedSetup } from "./result-setup-form";

const names: Record<string, string> = { ut: "Unit Test", hy: "Half-yearly", t1: "Term 1", t2: "Term 2" };
const nameOf = (id: string) => names[id] ?? id;

describe("result setup form", () => {
  it("defaults to the last source alone", () => {
    const form = formOf(null, ["ut", "hy"]);
    expect(form.choice).toBe("one_only");
    expect(setupSentence(form, nameOf)).toBe("Half-yearly alone");
    expect(buildSetup(form, "term")).toMatchObject({ ok: true, value: { choice: "one_only", lines: [{ sources: [{ examId: "hy" }], weight: null }] } });
  });

  it("weighted needs weights that add up to 100", () => {
    const form = { ...formOf(null, []), choice: "weighted" as const, picked: ["ut", "hy"], weights: { ut: "20", hy: "70" } };
    expect(buildSetup(form, "term")).toEqual({ ok: false, problem: "The weights add up to 90, not 100." });
    form.weights.hy = "80";
    expect(setupSentence(form, nameOf)).toBe("Unit Test 20% + Half-yearly 80%");
    const built = buildSetup(form, "term");
    expect(built.ok && built.value.lines.map((l) => [l.sources, l.weight])).toEqual([
      [[{ examId: "ut" }], "20"],
      [[{ examId: "hy" }], "80"],
    ]);
  });

  it("the final is made from terms and carries its promotion settings", () => {
    const form = { ...formOf(null, ["t1", "t2"]), choice: "average" as const, picked: ["t1", "t2"], whenFailed: "compartment" as const, compartmentMax: "2", minAttendance: "75" };
    const built = buildSetup(form, "final");
    expect(built).toMatchObject({ ok: true, value: { lines: [{ sources: [{ termId: "t1" }] }, { sources: [{ termId: "t2" }] }], final: { whenFailed: "compartment", compartmentMaxSubjects: 2, minAttendancePercent: "75" } } });
    expect(buildSetup({ ...form, compartmentMax: "" }, "final").ok).toBe(false);
  });

  it("best of N picks more sources than N", () => {
    const form = { ...formOf(null, []), choice: "best_n" as const, picked: ["ut", "hy"], best: "2" };
    expect(buildSetup(form, "term").ok).toBe(false);
    expect(buildSetup({ ...form, best: "1" }, "term")).toMatchObject({ ok: true, value: { lines: [{ best: 1, sources: [{ examId: "ut" }, { examId: "hy" }] }] } });
  });

  it("custom lines take a part each: Annual Theory 70 + Annual Practical 30", () => {
    const form = {
      ...formOf(null, []),
      choice: "custom" as const,
      custom: [
        { key: "a", sourceId: "hy", part: "Theory", weight: "70", mustPass: true },
        { key: "b", sourceId: "hy", part: "Practical", weight: "30", mustPass: true },
      ],
    };
    expect(buildSetup(form, "term")).toMatchObject({ ok: true, value: { lines: [{ partNames: ["Theory"], weight: "70", mustPass: true }, { partNames: ["Practical"], weight: "30" }] } });
  });

  it("a final's lines can name an exam's part (Class 11) next to a term", () => {
    const form = {
      ...formOf(null, []),
      choice: "custom" as const,
      whenFailed: "compartment" as const,
      compartmentMax: "1",
      custom: [
        { key: "a", sourceId: "pt1", part: "Theory", weight: "35", mustPass: false },
        { key: "b", sourceId: "t2", part: "", weight: "65", mustPass: false },
      ],
    };
    expect(buildSetup(form, "final", new Set(["pt1"]))).toMatchObject({ ok: true, value: { lines: [{ sources: [{ examId: "pt1" }] }, { sources: [{ termId: "t2" }] }] } });
  });

  it("round-trips a saved weighted setup with its rule choice", () => {
    const saved: SavedSetup = {
      choice: "weighted",
      display: "percent",
      rankBy: "percent",
      rankTies: "dense",
      showRank: false,
      passRuleId: null,
      noPassFail: true,
      whenFailed: null,
      compartmentMaxSubjects: null,
      minAttendancePercent: null,
      lines: [
        { sources: [{ examId: "ut" }], best: null, partNames: null, weight: "20.00", mustPass: false },
        { sources: [{ examId: "hy" }], best: null, partNames: null, weight: "80.00", mustPass: false },
      ],
    };
    const form = formOf(saved, ["ut", "hy"]);
    expect([form.rule, form.weights, form.display, form.rankTies]).toEqual(["none", { ut: "20", hy: "80" }, "percent", "dense"]);
    expect(buildSetup(form, "term")).toMatchObject({ ok: true, value: { noPassFail: true, passRuleId: null, showRank: false } });
  });
});
