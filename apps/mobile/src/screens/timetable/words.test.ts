import { cutName, dueLines, shortSection } from "./words";

it("names a section the way people say it", () => {
  expect(shortSection("Class 8", "A")).toBe("8 A");
  expect(shortSection("Class 8", "8A")).toBe("8A");
  expect(shortSection("Nursery", "Blue")).toBe("Nursery Blue");
  expect(shortSection("Class 8", "")).toBe("8");
});

it("cuts a long subject without dots at the end", () => {
  expect(["Hindi", "Mathematics", "Social Science", "Computer"].map(cutName)).toEqual(["Hindi", "Math", "S. Sci", "Computer"]);
});

it("says whose start time a new timetable changes", () => {
  const days = (weekdays: number[], before: string, after: string) => weekdays.map((weekday) => ({ weekday, before, after }));
  const one = (name: string, d = days([0, 1, 2, 3, 4, 5], "09:00", "06:30")) => ({ staffId: name, name, days: d });
  expect(dueLines([one("Mita Roy")])).toEqual(["Mita Roy: Mon to Sat 6:30 am, was 9:00 am"]);
  expect(dueLines([one("Anil Das", [...days([1, 2], "09:00", "10:30"), ...days([5], "09:00", "07:30")])])).toEqual(["Anil Das: Tue and Wed 10:30 am, was 9:00 am; Sat 7:30 am, was 9:00 am"]);
  const many = dueLines(Array.from({ length: 12 }, (_, i) => one(`T${i}`)));
  expect([many.length, many.at(-1)]).toEqual([6, "And 7 more."]);
});
