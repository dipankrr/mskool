import { firstSection, groupSections, namesText, whoText } from "./marker-words";
import type { MarkerSectionRow } from "./use-marker-sections";

const row = (id: string, more: Partial<MarkerSectionRow> = {}): MarkerSectionRow => ({
  sectionId: id,
  sectionName: "A",
  classId: "c",
  className: `Class ${id}`,
  canMark: false,
  canView: false,
  coverUntil: null,
  markers: { anyTeacher: false, usual: [], fallback: false, covers: [] },
  request: null,
  ...more,
});
const person = (name: string) => ({ staffId: name, name, joined: true });

describe("who marks: words and groups", () => {
  it("names up to two people, then counts", () => {
    expect(namesText([])).toBe("");
    expect(namesText(["Rita"])).toBe("Rita");
    expect(namesText(["Rita", "Sen"])).toBe("Rita and Sen");
    expect(namesText(["Rita", "Sen", "Tara", "Bina"])).toBe("Rita, Sen and 2 more");
  });

  it("someone else for the day is named before the usual teacher", () => {
    const markers = { anyTeacher: false, usual: [person("Rita")], fallback: false, covers: [person("Sen")] };
    expect(whoText({ markers })).toBe("Sen marks it");
    expect(whoText({ markers: { ...markers, covers: [] } })).toBe("Rita marks it");
    expect(whoText({ markers: { ...markers, covers: [], usual: [] } })).toBe("The office marks it");
  });

  it("opens on a class they can mark, their own first, and never on one they can't see", () => {
    const looks = row("1", { canView: true });
    const cover = row("2", { canMark: true });
    const own = row("3", { canMark: true, canView: true });
    expect(firstSection([looks, cover, own])?.sectionId).toBe("3");
    expect(firstSection([looks, cover])?.sectionId).toBe("2");
    expect(firstSection([row("9"), looks])?.sectionId).toBe("1");
    expect(firstSection([row("9")])).toBeUndefined();
    const g = groupSections([looks, cover, own, row("9")]);
    expect([g.mine, g.also, g.others].map((x) => x.map((r) => r.sectionId))).toEqual([["3"], ["2"], ["1", "9"]]);
  });
});
