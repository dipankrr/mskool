import { describe, expect, it } from "vitest";

import { KINDS, renderKind, type KindDef } from "./kinds";
import { FMT, fillTemplate, templateProblems, type SchoolText } from "./text";
import { DEFAULT_NIGHT } from "./time";

/**
 * Notification text as templates (ADR-094): the built-in text, a school's own
 * words, the fill-in checks and Bangla dates. Pure: no database.
 */

const kinds = Object.entries(KINDS as Record<string, KindDef>);

const school = (custom: Record<string, { title: string; body: string }>, lang: "en" | "bn" = "en"): SchoolText => ({
  lang,
  custom: new Map(Object.entries(custom)),
  off: new Set(), night: DEFAULT_NIGHT,
});

describe("built-in text", () => {
  it.each(kinds)("%s only uses its own fill-ins, in every case", (_kind, def) => {
    const allowed = Object.keys(def.text.fills);
    for (const c of Object.values(def.text.cases)) {
      expect(templateProblems(c.title, allowed)).toEqual([]);
      expect(templateProblems(c.body, allowed)).toEqual([]);
    }
  });

  it.each(kinds)("%s gives every fill-in a value, English and Bangla", (_kind, def) => {
    for (const f of [FMT.en, FMT.bn]) {
      const v = def.text.values(def.text.sample, f);
      for (const name of Object.keys(def.text.fills)) expect(typeof v[name], name).toBe("string");
    }
  });

  it.each(kinds)("%s leaves no { } in what it sends", (kind, def) => {
    const out = renderKind(kind, def, def.text.sample);
    expect(`${out.title} ${out.body}`).not.toMatch(/[{}]/);
  });

  it("reads the same as before for the common ones", () => {
    const absent = renderKind("attendance.absent", KINDS["attendance.absent"], { name: "Riya", count: 1, labels: [], params: { date: "2026-12-21" } });
    expect(absent.title).toBe("Riya was marked absent today");
    expect(absent.body).toMatch(/^Marked absent on Mon,? 21 Dec\. Contact the school if this is wrong\.$/);
    const many = renderKind("homework.given", KINDS["homework.given"], { name: "Riya", count: 5, labels: ["A", "B", "C", "D", "E"], params: {} });
    expect(many).toEqual({ title: "5 new homework for Riya", body: "A, B, C and 2 more" });
  });

  it("picks the case from the event", () => {
    const def = KINDS["fees.refunded"];
    expect(renderKind("fees.refunded", def, { name: "Riya", count: 1, labels: [], params: { mode: "reversed" } }).title).toBe("A payment for Riya was reversed");
    expect(renderKind("fees.refunded", def, { name: "Riya", count: 1, labels: [], params: { mode: "refund" } }).title).toBe("Refund made for Riya");
    const holiday = KINDS["attendance.holiday"];
    expect(renderKind("attendance.holiday", holiday, { name: "", count: 1, labels: [], params: { dates: ["2026-12-25", "2026-12-26"] } }).title).toMatch(/^School closed Fri,? 25 Dec to Sat,? 26 Dec$/);
  });
});

describe("a school's own text", () => {
  const input = { name: "Riya", count: 1, labels: [], params: { date: "2026-12-25" } };

  it("is used in place of the default, for that case only", () => {
    const own = school({ "attendance.absent:one": { title: "{child} আজ অনুপস্থিত", body: "{date} তারিখে অনুপস্থিত।" } });
    expect(renderKind("attendance.absent", KINDS["attendance.absent"], input, own).title).toBe("Riya আজ অনুপস্থিত");
    expect(renderKind("attendance.late", KINDS["attendance.late"], input, own).title).toBe("Riya came late today");
  });

  it("writes dates and counts in Bangla when the school asks, and only in its own text", () => {
    const own = school({ "attendance.absent:one": { title: "{child} অনুপস্থিত", body: "{date}" } }, "bn");
    const out = renderKind("attendance.absent", KINDS["attendance.absent"], input, own);
    expect(out.body).toMatch(/২৫/);
    expect(out.body).toMatch(/ডিসেম্বর/);
    // The built-in English stays English even with Bangla dates on.
    expect(renderKind("attendance.late", KINDS["attendance.late"], input, own).body).toMatch(/25 Dec/);

    const hw = school({ "homework.given:many": { title: "{child}-এর {count}টি নতুন হোমওয়ার্ক", body: "{list}" } }, "bn");
    const many = renderKind("homework.given", KINDS["homework.given"], { name: "Riya", count: 5, labels: ["A", "B", "C", "D", "E"], params: {} }, hw);
    expect(many).toEqual({ title: "Riya-এর ৫টি নতুন হোমওয়ার্ক", body: "A, B, C ও আরও ২টি" });
  });

  it("falls back to the default when its title comes out empty", () => {
    const own = school({ "attendance.absent:one": { title: "{nope}", body: "x" } });
    expect(renderKind("attendance.absent", KINDS["attendance.absent"], input, own).title).toBe("Riya was marked absent today");
  });

  it("never fills a value twice: a title holding {child} prints as typed", () => {
    expect(fillTemplate("{homework} for {child}", { homework: "Write {child}", child: "Riya" })).toBe("Write {child} for Riya");
  });
});

describe("templateProblems", () => {
  const allowed = ["child", "date"];

  it("accepts known fill-ins and plain text", () => {
    expect(templateProblems("{child} was absent on {date}", allowed)).toEqual([]);
    expect(templateProblems("আজ স্কুল বন্ধ", allowed)).toEqual([]);
  });

  it("refuses unknown fill-ins and broken braces", () => {
    expect(templateProblems("{child} paid {amount}", allowed)[0]).toMatch(/\{amount\}/);
    expect(templateProblems("{child was absent", allowed)).toHaveLength(1);
    expect(templateProblems("{Child} was absent", allowed)).toHaveLength(1);
    expect(templateProblems("{} absent", allowed)).toHaveLength(1);
  });
});

describe("Bangla dates", () => {
  it("writes the day, digits and the 'more' list in Bangla", () => {
    expect(FMT.bn.day("2026-12-25")).toMatch(/^শুক্র.*২৫ ডিসেম্বর$/);
    expect(FMT.bn.num(12)).toBe("১২");
    expect(FMT.bn.day("bad")).toBe("সেদিন");
  });
});
