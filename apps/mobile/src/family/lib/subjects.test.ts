import { shortSubject, subjectColorIndex, subjectLook } from "./subjects";

const kind = (name: string) => subjectLook(name).kind;

describe("subject looks", () => {
  it("knows the common subjects however they are typed", () => {
    expect(["Maths", "MATHEMATICS", "Mathematics (Standard)", "গণিত"].map(kind)).toEqual(["maths", "maths", "maths", "maths"]);
    expect(["Science", "General Science", "Physics", "Chemistry", "Biology", "Life Science"].map(kind)).toEqual(["science", "science", "physics", "chemistry", "biology", "biology"]);
    expect(["History", "Geography", "Civics", "Economics", "Accountancy", "Music", "Drawing", "EVS", "G.K."].map(kind)).toEqual([
      "history", "geography", "civics", "economics", "commerce", "music", "art", "evs", "gk",
    ]);
  });

  it("takes the longer meaning first", () => {
    expect(kind("Computer Science")).toBe("computer");
    expect(kind("Social Science")).toBe("social");
    expect(kind("Political Science")).toBe("civics");
    expect(kind("Environmental Science")).toBe("evs");
    expect(kind("Moral Science")).toBe("moral");
    expect(kind("Physical Education")).toBe("sport");
    expect(kind("Physical Science")).toBe("science");
    expect(kind("English Literature")).toBe("english");
    expect(kind("Business Studies")).toBe("commerce");
  });

  it("does not find a subject inside another word", () => {
    expect(kind("Martial Smarts")).toBeNull();
    expect(kind("Italian")).toBeNull();
    expect(kind("IT")).toBe("computer");
  });

  it("gives a language its own letter", () => {
    expect(subjectLook("Bengali")).toEqual({ kind: "language", letter: "অ" });
    expect(subjectLook("Hindi (2nd language)")).toEqual({ kind: "language", letter: "अ" });
    expect(subjectLook("Third Language")).toEqual({ kind: "language", letter: "T" });
  });

  it("falls back to the first letter and a steady colour", () => {
    expect(subjectLook(" weaving ")).toEqual({ kind: null, letter: "W" });
    expect(subjectLook("")).toEqual({ kind: null, letter: "" });
    expect(subjectColorIndex("Weaving", 6)).toBe(subjectColorIndex(" weaving", 6));
    expect(subjectColorIndex("Weaving", 6)).toBeLessThan(6);
  });

  it("shortens only the long everyday names", () => {
    expect(shortSubject("Mathematics")).toBe("Maths");
    expect(shortSubject("Physical Education")).toBe("PE");
    expect(shortSubject("Social Science")).toBe("Social Science");
  });
});
