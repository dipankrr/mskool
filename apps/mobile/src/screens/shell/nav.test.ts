import { buildNav, itemForPath, searchNav } from "./nav";

const withGrants = (...grants: string[]) => {
  const set = new Set(grants);
  return (permission: string) => set.has(permission);
};

const keys = (groups: ReturnType<typeof buildNav>) =>
  groups.flatMap((group) => group.items.map((item) => item.key));

describe("buildNav", () => {
  it("shows only Home to someone with no grants", () => {
    const groups = buildNav(withGrants());
    expect(keys(groups)).toEqual(["home", "notifications", "profile"]);
  });

  it("drops a group the caller holds nothing in", () => {
    const groups = buildNav(withGrants("student:read"));
    expect(groups.map((group) => group.key)).toEqual(["top", "daily"]);
    expect(keys(groups)).not.toContain("timetable");
  });

  it("filters sub-lines one by one", () => {
    const groups = buildNav(withGrants("student:read", "student:create"));
    const students = groups[1]!.items.find((item) => item.key === "students")!;
    expect(students.subs.map((sub) => sub.key)).toEqual(["students-all", "students-admit", "students-add-many"]);
  });

  it("never lets a sub-line rescue a parent the caller cannot open", () => {
    // Print is its own line: editing students is enough to print admission slips.
    const groups = buildNav(withGrants("student:create", "student:update"));
    expect(keys(groups)).toEqual(["home", "notifications", "profile", "print"]);
  });

  it("opens an item directly when one sub-line is all that is left", () => {
    const groups = buildNav(withGrants("attendance:read"));
    const attendance = groups[1]!.items.find((item) => item.key === "attendance")!;
    expect(attendance.subs).toEqual([]);
    expect(attendance.href).toBe("/attendance");
    expect(attendance.tab).toBe(true);
  });

  it("needs a write grant for Branches and Sessions, as More did", () => {
    expect(keys(buildNav(withGrants("school:read", "academic_year:read")))).toEqual(["home", "notifications", "profile"]);
    expect(keys(buildNav(withGrants("school:read", "school:update")))).toContain("branches");
  });

  it("shows a person's own attendance and salary only when they have them", () => {
    expect(keys(buildNav(withGrants(), { attendance: true, salary: true }))).toEqual(["home", "notifications", "my-attendance", "my-salary", "profile"]);
  });

  it("offers Write a notice only to those who may write", () => {
    const notices = (...grants: string[]) => buildNav(withGrants(...grants))[1]!.items.find((item) => item.key === "notices")!;
    expect(notices("announcement:read", "announcement:create").subs.map((sub) => sub.key)).toEqual(["notices-all", "notices-write"]);
    expect(notices("announcement:read").href).toBe("/notices");
  });

  it("opens Timetable for whoever may read it", () => {
    const groups = buildNav(withGrants("timetable:read"));
    const lines = (g: typeof groups) => g.find((group) => group.key === "daily")!.items.find((item) => item.key === "timetable")!.subs.map((sub) => sub.key);
    expect(lines(groups)).toEqual(["timetable-open", "timetable-now"]);
    expect(lines(buildNav(withGrants("timetable:read", "timetable:update")))).toEqual(["timetable-open", "timetable-now", "timetable-cover", "timetable-review"]);
    expect(keys(buildNav(withGrants("exam:read")))).not.toContain("timetable");
  });
});

describe("create lines", () => {
  it("offers a create line only with the create grant", () => {
    const read = buildNav(withGrants("class:read", "subject:read"));
    const classes = read.flatMap((group) => group.items).find((item) => item.key === "classes")!;
    expect(classes.subs.map((sub) => sub.key)).not.toContain("classes-create");

    const write = buildNav(withGrants("class:read", "class:create", "subject:read", "subject:create"));
    const items = write.flatMap((group) => group.items);
    const create = items.find((item) => item.key === "classes")!.subs.find((sub) => sub.key === "classes-create")!;
    expect(create.action).toBe(true);
    expect(create.href).toEqual({ pathname: "/class-section", params: { create: "1" } });
    expect(items.find((item) => item.key === "subjects")!.subs.map((sub) => sub.key)).toEqual([
      "subjects-all",
      "subjects-add",
    ]);
  });

  it("is found by searching for the verb", () => {
    const groups = buildNav(withGrants("class:read", "class:create", "fee_report:read", "fee_head:read", "fee_head:create"));
    expect(searchNav(groups, "create").map((match) => match.key)).toContain("classes-create");
    expect(searchNav(groups, "add").map((match) => match.key)).toContain("fees-add-head");
  });
});

describe("actions that need a choice first", () => {
  const groups = buildNav(
    withGrants(
      "class:read",
      "section:create",
      "teacher_assignment:read",
      "teacher_assignment:create",
      "exam:read",
      "exam:create",
      "marks:create",
    ),
  );
  const sub = (key: string) =>
    groups.flatMap((group) => group.items).flatMap((item) => item.subs).find((line) => line.key === key)!;

  it("sends Add a section to the class list", () => {
    expect(sub("classes-add-section")).toMatchObject({ href: "/class-section", action: true });
  });

  it("sends Assign a teacher to Teaching", () => {
    expect(sub("teaching-assign")).toMatchObject({ href: "/teaching", action: true });
  });

  it("sends Enter marks and the rule adds to their lists", () => {
    expect(sub("exams-enter-marks").href).toBe("/exams");
    expect(sub("exams-add-criteria").href).toBe("/exams/setup/pass-criteria");
    expect(sub("exams-add-rule").href).toBe("/exams/setup/annual-rules");
  });

  it("hides them without the write grant", () => {
    const readOnly = buildNav(withGrants("class:read", "teacher_assignment:read", "exam:read"));
    const keys = readOnly.flatMap((group) => group.items).flatMap((item) => item.subs.map((line) => line.key));
    expect(keys).not.toContain("classes-add-section");
    expect(keys).not.toContain("teaching-assign");
    expect(keys).not.toContain("exams-enter-marks");
  });
});

describe("searchNav", () => {
  const groups = buildNav(
    withGrants("student:read", "student:create", "student:update", "exam:read", "exam:create", "subject:read"),
  );

  it("returns nothing for an empty query", () => {
    expect(searchNav(groups, "  ")).toEqual([]);
  });

  it("finds a sub-line by its own name and names its item", () => {
    const [match] = searchNav(groups, "bulk");
    expect(match).toMatchObject({ key: "students-photos", parent: "Students" });
  });

  it("lists every sub-line of an item matched by name", () => {
    const found = searchNav(groups, "exam").map((match) => match.key);
    expect(found).toEqual(expect.arrayContaining(["exams-all", "exams-create", "exams-final"]));
  });

  it("finds an item that opens directly", () => {
    expect(searchNav(groups, "subj")[0]).toMatchObject({ key: "subjects", parent: null });
  });

  it("never offers a line the caller can't open", () => {
    expect(searchNav(groups, "timetable")).toEqual([]);
  });
});

describe("itemForPath", () => {
  const groups = buildNav(withGrants("student:read", "student:update", "exam:read"));

  it("matches a tab through its route groups", () => {
    expect(itemForPath(groups, "/students")).toBe("students");
  });

  it("matches a pushed screen to its item", () => {
    expect(itemForPath(groups, "/students/photos")).toBe("students");
  });

  it("is null for a screen the sidebar does not list", () => {
    expect(itemForPath(groups, "/staff-welcome")).toBeNull();
  });
});
