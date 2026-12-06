import { withRemembered } from "../screens/add-many/excel-columns";
import { excelRows } from "../screens/add-many/excel-rows";

jest.mock("@react-native-async-storage/async-storage", () => ({ getItem: jest.fn(), setItem: jest.fn() }));

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const sections = [
  { id: A, name: "A" },
  { id: B, name: "B" },
];

describe("Add many from Excel (ADR-084)", () => {
  it("puts each matched column in its field and skips the rest", () => {
    const { rows } = excelRows(
      [
        ["1", "Aarav Sharma", "12/04/2014", "M", "R2"],
        ["2", "", "", "", ""],
        ["3", "Diya Patel", "03-Jan-14", "F", "R5"],
      ],
      [null, "name", "dateOfBirth", "gender", null],
      { sectionId: B, sections, isNew: "No", lastPosition: 7 },
    );
    expect(rows.map((r) => r.values)).toEqual([
      { isNewAdmission: "No", name: "Aarav Sharma", dateOfBirth: "12/04/2014", gender: "M" },
      { isNewAdmission: "No", name: "Diya Patel", dateOfBirth: "03-Jan-14", gender: "F" },
    ]);
    expect(rows.map((r) => r.position)).toEqual([8, 9]);
    expect(rows.every((r) => r.sectionId === B)).toBe(true);
  });

  it("a whole-class file picks each row's section by name", () => {
    const { rows, unknownSection } = excelRows(
      [
        ["Kabir", "Sec. B", "Yes"],
        ["Mira", "6-a", ""],
        ["Ravi", "D", ""],
      ],
      ["name", "section", "isNewAdmission"],
      { sectionId: null, sections, isNew: "No", lastPosition: -1 },
    );
    expect(rows.map((r) => r.sectionId)).toEqual([B, A, A]);
    expect(unknownSection).toBe(1);
    // The file's own New admission wins over the start question.
    expect(rows[0]!.values.isNewAdmission).toBe("Yes");
    expect(rows[1]!.values.isNewAdmission).toBe("No");
  });

  it("what the school matched before wins over the guess, each of ours once", () => {
    expect(
      withRemembered(
        ["Student Name", "Pupil", "Doa", "Bus Route"],
        ["name", null, "admissionDate", null],
        { pupil: "name", "bus route": "skip", doa: "dateOfBirth" },
      ),
    ).toEqual([null, "name", "dateOfBirth", null]);
  });
});
