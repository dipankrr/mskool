import { describe, expect, it } from "vitest";
import type { FamilySlipLook } from "@repo/contracts";
import { renderFamilySlips, type FamilySlip } from "./render";

const child = (name: string) => ({ name, className: "Class 3", sectionName: "A", rollNumber: "7" });
const slip: FamilySlip = {
  parentName: "Neha <Sharma>",
  phone: "9832041177",
  code: "042917",
  children: [child("Riya Sharma")],
  hasPassword: false,
};
const look: FamilySlipLook = { language: "en", perSheet: 8, colour: false, features: false, list: false };
const base = { look, today: "2026-12-23", school: { name: "Green & Valley", logoDataUri: null }, until: "2027-02-21", appQrSvg: "<svg></svg>" };
const count = (html: string, needle: string) => html.split(needle).length - 1;

describe("renderFamilySlips", () => {
  it("prints the phone, the code with its leading zero and the last day, escaped", () => {
    const { html } = renderFamilySlips({ ...base, slips: [slip] });
    expect(html).toContain("98320 41177");
    expect(html).toContain("042 917");
    expect(html).toContain("21 Feb 2027");
    expect(html).toContain("Class 3-A · Roll 7");
    expect(html).toContain("Neha &lt;Sharma&gt;");
    expect(html).toContain("Green &amp; Valley");
  });

  it("puts eight on a sheet", () => {
    const out = renderFamilySlips({ ...base, slips: Array.from({ length: 9 }, () => slip) });
    expect(out).toMatchObject({ slips: 9, sheets: 2 });
    expect(count(out.html, 'class="slip')).toBe(9);
    expect(count(out.html, 'class="page break"')).toBe(1);
  });

  it("names three children, then says how many more", () => {
    const { html } = renderFamilySlips({ ...base, slips: [{ ...slip, children: ["A", "B", "C", "D", "E"].map(child) }] });
    expect(count(html, 'class="kid"')).toBe(3);
    expect(html).toContain("and 2 more");
  });

  it("tells a parent who already signs in to add the child", () => {
    const { html } = renderFamilySlips({ ...base, slips: [{ ...slip, hasPassword: true }] });
    expect(html).toContain("Add another child");
    expect(html).not.toContain("Choose a password");
  });

  it("fits each size on its own number of sheets", () => {
    const slips = Array.from({ length: 13 }, () => slip);
    const sheets = ([4, 6, 8, 10, 12] as const).map((perSheet) => renderFamilySlips({ ...base, slips, look: { ...look, perSheet } }).sheets);
    expect(sheets).toEqual([4, 3, 2, 2, 2]);
  });

  it("prints in Bangla, with the app's own button names as they are", () => {
    const { html } = renderFamilySlips({ ...base, slips: [slip], look: { ...look, language: "bn", features: true } });
    expect(html).toContain("21 ফেব্রুয়ারি 2027");
    expect(html).toContain("রেজাল্ট");
    expect(html).toContain("Student / Parent");
    expect(html).not.toContain("Works once");
  });

  it("the list to sign has every parent and no code", () => {
    const slips = Array.from({ length: 31 }, () => slip);
    const only = renderFamilySlips({ ...base, slips, look: { ...look, list: true } });
    expect(only.sheets).toBe(4 + 2);
    const list = only.html.slice(only.html.indexOf('class="list"'));
    expect(count(list, "98320 41177")).toBe(31);
    expect(list).not.toMatch(/042 ?917/);
  });

  it("a preview prints dots for the code", () => {
    const { html } = renderFamilySlips({ ...base, slips: [{ ...slip, code: null }] });
    expect(html).toContain("••• •••");
  });

  it.each([["thermal_58", 164], ["thermal_80", 227]] as const)("prints one family a strip on %s, without the A4 list", (paper, width) => {
    const out = renderFamilySlips({ ...base, slips: [slip, { ...slip, hasPassword: true }], look: { ...look, paper, colour: true, list: true } });
    expect(out).toMatchObject({ width, slips: 2, sheets: 2 });
    expect(out.html).toContain(`size:${width}pt ${out.height}pt`);
    expect(count(out.html, 'class="page"')).toBe(2);
    expect(out.html).toContain("042 917");
    expect(out.html).toContain("Neha &lt;Sharma&gt;");
    // The joined parent's app is on their phone already.
    expect(count(out.html, 'class="qr"')).toBe(1);
  });
});
