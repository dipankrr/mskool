import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { factBn } from "./facts.bn";

/** Every status line the server can write, with its blanks filled in: read from the source, so a new one can't be missed. */
function serverFacts(): string[] {
  const src = readFileSync(new URL("../../../../../../packages/services/src/setup-steps.ts", import.meta.url), "utf8");
  const bases = src.slice(src.indexOf("export const SETUP_STEPS"), src.indexOf("export const SCHOOL_STEPS"));
  const found = new Set<string>();
  const quoted = String.raw`"[^"]*"`;
  for (const line of bases.split("\n")) {
    if (!/fact:|^\s*[?:]\s+["\x60]/.test(line)) continue;
    const text = line.replace(/^.*?(?=fact:|[?:]\s+["\x60])/, "");
    // `${n(x, "one", "many")}` in both numbers, then every other blank as 3.
    for (const count of [1, 2]) {
      const filled = text
        .replace(new RegExp(String.raw`\$\{n\([^,]+(?:\([^)]*\))?, (${quoted})(?:, (${quoted}))?\)\}`, "g"), (_, one: string, many?: string) =>
          count === 1 ? `1 ${one.slice(1, -1)}` : `2 ${many ? many.slice(1, -1) : `${one.slice(1, -1)}s`}`,
        )
        .replace(new RegExp(String.raw`\bn\([^,]+, (${quoted})(?:, (${quoted}))?\)`, "g"), (_, one: string, many?: string) =>
          count === 1 ? `"1 ${one.slice(1, -1)}"` : `"2 ${many ? many.slice(1, -1) : `${one.slice(1, -1)}s`}"`,
        );
      const variants = filled.includes("${how}") ? ["from the paper register", "from monthly totals"].map((h) => filled.replaceAll("${how}", h)) : [filled];
      for (const v of variants) {
        const templates = [...v.matchAll(/`([^`]*)`/g)].map((m) => m[1]!);
        const strings = [...v.replace(/`[^`]*`/g, "").matchAll(/"([^"]*)"/g)].map((m) => m[1]!);
        for (const s of [...strings, ...templates]) found.add(s);
      }
    }
  }
  return [...found]
    .filter((s) => !/^(done|todo|def|import|month|fixed_\d+|yes|never)$/.test(s) && !/Full payroll"/.test(s))
    .map((s) =>
      s
        .replace(/^\$\{f\.session\.name\}/, "2026-27")
        .replace(/\$\{f\.payroll\.full[^}]*\}/, "Full payroll")
        .replace(/\$\{day\([^}]*\}/g, "28 Dec")
        .replace(/\$\{monthName\([^}]*\}/g, "November 2026")
        .replace(/\$\{[^}]*\}/g, "3"),
    );
}

describe("setup status lines in Bangla", () => {
  it("covers every line the server writes", () => {
    const facts = serverFacts();
    expect(facts.length).toBeGreaterThan(80);
    // Said through a table or after "Looks right", so the reader above can't see them.
    facts.push("Each section's own teachers", "Whoever the timetable says", "Any teacher, any section", "The teachers you picked for each section", "You looked these over", "Teachers from the timetable, office staff by 8:30 am", "Teachers by 9:00 am, office staff by 8:30 am");
    expect(facts.filter((f) => !/[\u0980-\u09FF]/.test(factBn(f)))).toEqual([]);
  });

  it("keeps the numbers in the right places and names the months", () => {
    expect(factBn("1 of 3 classes done")).toBe("3 টির মধ্যে 1 টি ক্লাস হয়ে গেছে");
    expect(factBn("2026-27 · 1 Apr to 31 Mar")).toBe("2026-27 · 1 এপ্রিল থেকে 31 মার্চ");
    expect(factBn("Full payroll from November 2026")).toBe("নভেম্বর 2026 থেকে পুরো বেতনের হিসাব");
    expect(factBn("Something new")).toBe("Something new");
  });
});
