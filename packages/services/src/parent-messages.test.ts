import { isLowAttendance,
  PARENT_LANGUAGES,
  PARENT_MESSAGE_KINDS,
  fillParentTemplate,
  parentDate,
  parentMessageDef,
  parentMessages,
  parentMoney,
  parentSample,
  parentTemplateProblem,
} from "@repo/contracts/parent-messages";
import { describe, expect, it } from "vitest";

const now = new Date("2026-12-24T06:00:00Z");
const en = parentMessages({ language: "en", own: [] }, now);
const bn = parentMessages({ language: "bn", own: [] }, now);
const who = { parent: "Rakesh", child: "Ananya", school: "Sunrise" };

describe("parent messages (ADR-102)", () => {
  it("every built-in text passes the editor's own check and fills completely", () => {
    for (const kind of PARENT_MESSAGE_KINDS)
      for (const language of PARENT_LANGUAGES) {
        const text = parentMessageDef(kind).text[language];
        expect(parentTemplateProblem(kind, text), `${kind} ${language}`).toBeNull();
        expect(fillParentTemplate(kind, text, parentSample(kind, language, "Sunrise", now))).not.toMatch(/[{}]/);
      }
  });

  it("leaves out a line with nothing to say, keeps it when there is something", () => {
    expect(en.dues({ ...who, amount: "6200.00", since: null })).not.toContain("Due since");
    expect(en.dues({ ...who, amount: "6200.00", since: "2026-11-10" })).toContain("fees of ₹6,200 are due.\nDue since 10 November.");
    expect(en.receipt({ ...who, amount: "500.00", receipt: "R1", date: "2026-12-24", balance: "0.00" })).not.toContain("Still due");
    expect(en.absent({ ...who, date: "2026-12-24", days: 1 })).not.toContain("in a row");
    expect(en.absent({ ...who, date: "2026-12-24", days: 3 })).toContain("Absent 3 days in a row.");
    expect(en.lowAttendance({ ...who, attended: 72, marked: 120 })).toContain("72 of 120 days so far this session (60%)");
    // 72 of 85 days is not low, whatever the desk's figure says about days nobody marked.
    expect(isLowAttendance({ attended: 72, marked: 85 })).toBe(false);
    expect(isLowAttendance({ attended: 0, marked: 0 })).toBe(false);
    expect(isLowAttendance({ attended: 60, marked: 100 })).toBe(true);
    const r = en.result({ ...who, exam: "Half Yearly", total: "412.00", fullMarks: "500.00", percent: "82.40", grade: null });
    expect(r).toContain("Marks: 412/500 (82.4%)");
    expect(r).not.toContain("Grade");
  });

  it("greets a parent with no name on record cleanly", () => {
    expect(en.hello({ ...who, parent: "" }).split("\n")[0]).toBe("Namaste,");
    expect(bn.hello({ ...who, parent: null }).split("\n")[0]).toBe("নমস্কার,");
  });

  it("uses the branch's words in its language only", () => {
    const own = [{ kind: "dues" as const, language: "bn" as const, body: "{child}: {amount}" }];
    expect(parentMessages({ language: "bn", own }, now).dues({ ...who, amount: "100.00" })).toBe("Ananya: ₹100");
    expect(parentMessages({ language: "en", own }, now).dues({ ...who, amount: "100.00" })).toContain("Namaste Rakesh");
    expect(bn.absent({ ...who, date: "2026-12-24" })).toContain("24 ডিসেম্বর");
  });

  it("puts a value in once: text that looks like a fill-in stays as typed", () => {
    expect(en.homework({ ...who, homework: "{child} $& {school}", subject: "Maths" })).toContain("homework: {child} $& {school}.");
  });

  it("writes money and dates the Indian way", () => {
    expect(["0.00", "999.00", "6200.00", "123456.50", "12345678.00"].map(parentMoney)).toEqual(["₹0", "₹999", "₹6,200", "₹1,23,456.50", "₹1,23,45,678"]);
    expect(parentDate("2025-03-01", "en", now)).toBe("1 March 2025");
    // 20:00 UTC on the 23rd is already the 24th in India.
    expect(parentDate("2026-12-23T20:00:00.000Z", "en", now)).toBe("24 December");
  });

  it("says what is wrong with a template", () => {
    expect(parentTemplateProblem("dues", "  ")).toEqual({ kind: "empty" });
    expect(parentTemplateProblem("dues", "{marks}")).toEqual({ kind: "unknown", name: "marks" });
    expect(parentTemplateProblem("dues", "{child")).toEqual({ kind: "braces" });
    expect(parentTemplateProblem("family_code", "Hi {parent}")).toEqual({ kind: "missing", name: "code" });
    expect(parentTemplateProblem("dues", "x".repeat(701))).toEqual({ kind: "long", max: 700 });
  });
});
