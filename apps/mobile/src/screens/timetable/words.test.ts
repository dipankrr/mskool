import { cutName, shortSection } from "./words";

it("names a section the way people say it", () => {
  expect(shortSection("Class 8", "A")).toBe("8 A");
  expect(shortSection("Class 8", "8A")).toBe("8A");
  expect(shortSection("Nursery", "Blue")).toBe("Nursery Blue");
  expect(shortSection("Class 8", "")).toBe("8");
});

it("cuts a long subject without dots at the end", () => {
  expect(["Hindi", "Mathematics", "Social Science", "Computer"].map(cutName)).toEqual(["Hindi", "Math", "S. Sci", "Computer"]);
});
