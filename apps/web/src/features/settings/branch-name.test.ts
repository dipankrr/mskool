import { branchNamed, branchPlace, branchTitle, registeredNameFor } from "@repo/contracts/branch-name";
import { describe, expect, it } from "vitest";

const at = (id: string, name: string, code: string, city: string | null = null) => ({ id, name, legalName: `${name} Trust`, code, city });

describe("branches that share a name", () => {
  const rks = [at("a", "Ramkrishna School", "RKS", "Salt Lake"), at("b", "ramkrishna  school ", "RKS-2", "Barasat"), at("c", "Vivekananda School", "VS", "Barasat")];

  it("say their city, and a name of its own says nothing", () => {
    expect(rks.map((b) => branchPlace(rks, b.id))).toEqual(["Salt Lake", "Barasat", null]);
    expect(branchTitle(rks, "a")).toBe("Ramkrishna School, Salt Lake");
    expect(branchTitle(rks, "c")).toBe("Vivekananda School");
    expect([branchTitle(rks, null), branchPlace(rks, "gone")]).toEqual(["", null]);
  });

  it("say their code when the city is missing or the same", () => {
    const same = [at("a", "RKS", "R1", "Kolkata"), at("b", "RKS", "R2", " kolkata"), at("c", "RKS", "R3")];
    expect(same.map((b) => branchPlace(same, b.id))).toEqual(["R1", "R2", "R3"]);
    const one = [at("a", "RKS", "R1", "Kolkata"), at("b", "RKS", "R2", "")];
    expect(one.map((b) => branchPlace(one, b.id))).toEqual(["Kolkata", "R2"]);
  });

  it("the form notices a repeated name, but not the branch's own", () => {
    expect(branchNamed(rks, "RAMKRISHNA SCHOOL")?.id).toBe("a");
    expect(branchNamed([rks[0]!], "Ramkrishna School", "a")).toBeNull();
    expect(branchNamed(rks, "  ")).toBeNull();
  });

  it("an area added to the name stays out of the registered name", () => {
    expect(registeredNameFor(rks, "Ramkrishna School, Salt Lake")).toBe("Ramkrishna School Trust");
    expect(registeredNameFor(rks, "Ramkrishna Schooling")).toBe("Ramkrishna Schooling");
    expect(registeredNameFor(rks, "New School")).toBe("New School");
  });
});
