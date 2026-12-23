import { describe, expect, it } from "vitest";
import { renderFamilySlips, type FamilySlip } from "./render";

const child = (name: string) => ({ name, className: "Class 3", sectionName: "A", rollNumber: "7" });
const slip: FamilySlip = {
  parentName: "Neha <Sharma>",
  phone: "9832041177",
  code: "042917",
  children: [child("Riya Sharma")],
  hasPassword: false,
};
const base = { school: { name: "Green & Valley", logoDataUri: null }, until: "2027-02-21", appQrSvg: "<svg></svg>" };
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
    expect(count(out.html, 'class="slip"')).toBe(9);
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
});
