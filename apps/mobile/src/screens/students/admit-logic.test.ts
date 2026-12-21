import {
  admitPayload,
  admitSteps,
  duplicatesToWarn,
  emptyFamilyForm,
  emptyMember,
  familyPayloads,
  filledMoreGroups,
  findAdmissionClash,
  findOwnEarlierSave,
  findPossibleDuplicate,
  fullFormProblems,
  isAdmissionNumberRefusal,
  normaliseParentPhone,
  primarySlot,
  sectionStrength,
  studentFullName,
  suggestAdmissionNumber,
  validateFamilyStep,
  validateFullStudent,
  validateStudentStep,
  type FamilyForm,
  type RegisterRow,
} from "./admit-logic";
import { emptyStudentForm } from "./student-form";

const member = (name: string, phone: string) => ({ ...emptyMember(), name, phone });

function row(overrides: Partial<RegisterRow> = {}): RegisterRow {
  return {
    id: "s1",
    admissionNumber: "2026-014",
    firstName: "Aditi",
    lastName: "Sharma",
    dateOfBirth: "2014-06-12",
    createdAt: "2026-04-01T00:00:00.000Z",
    ...overrides,
  };
}

function family(overrides: Partial<FamilyForm> = {}): FamilyForm {
  return { ...emptyFamilyForm(), ...overrides };
}

const VALID_STUDENT = {
  ...emptyStudentForm(),
  admissionNumber: "2026-015",
  firstName: "Rohan",
  lastName: "Verma",
  dateOfBirth: "2015-01-09",
  gender: "male" as const,
};

describe("admitSteps", () => {
  it("offers the whole journey to a caller who can do all of it", () => {
    expect(admitSteps({ enroll: true, addFamily: true })).toEqual([
      "student",
      "class",
      "family",
      "review",
    ]);
  });

  it("drops a step whose write the account can't make", () => {
    expect(admitSteps({ enroll: false, addFamily: true })).toEqual([
      "student",
      "family",
      "review",
    ]);
    expect(admitSteps({ enroll: true, addFamily: false })).toEqual([
      "student",
      "class",
      "review",
    ]);
    expect(admitSteps({ enroll: false, addFamily: false })).toEqual(["student", "review"]);
  });
});

describe("suggestAdmissionNumber", () => {
  it("has nothing to offer on an empty register", () => {
    expect(suggestAdmissionNumber([])).toBeNull();
  });

  it("follows the newest admission and keeps the padding", () => {
    expect(
      suggestAdmissionNumber([
        row({ admissionNumber: "2026-099", createdAt: "2026-04-01T00:00:00.000Z" }),
        row({ admissionNumber: "2026-014", createdAt: "2026-05-01T00:00:00.000Z" }),
      ]),
    ).toBe("2026-015");
    expect(suggestAdmissionNumber([row({ admissionNumber: "ADM007" })])).toBe("ADM008");
    expect(suggestAdmissionNumber([row({ admissionNumber: "42" })])).toBe("43");
  });

  it("grows past the padding when the digits run out", () => {
    expect(suggestAdmissionNumber([row({ admissionNumber: "A-99" })])).toBe("A-100");
  });

  it("steps over numbers already used", () => {
    expect(
      suggestAdmissionNumber([
        row({ admissionNumber: "2026-014", createdAt: "2026-05-01T00:00:00.000Z" }),
        row({ admissionNumber: "2026-015", createdAt: "2026-04-01T00:00:00.000Z" }),
      ]),
    ).toBe("2026-016");
  });

  it("steps over a number the server refused", () => {
    expect(suggestAdmissionNumber([row({ admissionNumber: "A-1" })], "a-2")).toBe("A-3");
  });

  it("won't guess at a format with no trailing number", () => {
    expect(suggestAdmissionNumber([row({ admissionNumber: "2026-A" })])).toBeNull();
  });

  it("accepts Date as well as string timestamps", () => {
    expect(
      suggestAdmissionNumber([
        row({ admissionNumber: "A-1", createdAt: new Date("2026-01-01") }),
        row({ admissionNumber: "B-1", createdAt: new Date("2026-02-01") }),
      ]),
    ).toBe("B-2");
  });
});

describe("findAdmissionClash", () => {
  it("matches regardless of case and spacing", () => {
    expect(findAdmissionClash(" adm-1 ", [row({ admissionNumber: "ADM-1" })])?.id).toBe("s1");
  });

  it("finds nothing for a blank or unused number", () => {
    expect(findAdmissionClash("", [row()])).toBeNull();
    expect(findAdmissionClash("OTHER", [row()])).toBeNull();
  });
});

describe("findPossibleDuplicate", () => {
  it("needs the name and the birth date to match", () => {
    const form = { firstName: "aditi ", lastName: "SHARMA", dateOfBirth: "2014-06-12" };
    expect(findPossibleDuplicate(form, [row()])?.id).toBe("s1");
    expect(findPossibleDuplicate({ ...form, dateOfBirth: "2014-06-13" }, [row()])).toBeNull();
    expect(findPossibleDuplicate({ ...form, firstName: "Asha" }, [row()])).toBeNull();
  });

  it("stays quiet until the form has all three", () => {
    expect(
      findPossibleDuplicate({ firstName: "Aditi", lastName: "Sharma", dateOfBirth: null }, [row()]),
    ).toBeNull();
    expect(
      findPossibleDuplicate({ firstName: "Aditi", lastName: "", dateOfBirth: "2014-06-12" }, [row()]),
    ).toBeNull();
  });
});

describe("validateStudentStep", () => {
  it("passes a complete student", () => {
    expect(validateStudentStep(VALID_STUDENT, [row()])).toEqual({});
  });

  it("names each required field on a blank form", () => {
    expect(Object.keys(validateStudentStep(emptyStudentForm(), [])).sort()).toEqual([
      "admissionNumber",
      "dateOfBirth",
      "firstName",
      "gender",
      "lastName",
    ]);
  });

  it("refuses a used number and says whose it is", () => {
    const errors = validateStudentStep({ ...VALID_STUDENT, admissionNumber: "2026-014" }, [row()]);
    expect(errors.admissionNumber).toContain("Aditi Sharma");
  });
});

describe("isAdmissionNumberRefusal", () => {
  it("recognises the server's wording only", () => {
    expect(
      isAdmissionNumberRefusal("Admission number X is already used at this branch."),
    ).toBe(true);
    expect(isAdmissionNumberRefusal("Couldn't reach the server.")).toBe(false);
  });
});

describe("normaliseParentPhone", () => {
  it("keeps digits and removes a country prefix", () => {
    expect(normaliseParentPhone("98765 43210")).toBe("9876543210");
    expect(normaliseParentPhone("+91 98765 43210")).toBe("9876543210");
    expect(normaliseParentPhone("919876543210")).toBe("9876543210");
  });

  it("doesn't touch a 10-digit number that starts with 91", () => {
    expect(normaliseParentPhone("9198765432")).toBe("9198765432");
  });
});

describe("validateFamilyStep", () => {
  it("requires nobody", () => {
    expect(validateFamilyStep(emptyFamilyForm())).toEqual({});
  });

  it("needs a name and a phone together", () => {
    expect(
      Object.keys(validateFamilyStep(family({ father: member("Rakesh", "") }))),
    ).toEqual(["father.phone"]);
    expect(
      Object.keys(validateFamilyStep(family({ mother: member("", "9876543210") }))),
    ).toEqual(["mother.name"]);
  });

  it("refuses a phone that isn't 10 digits", () => {
    expect(
      validateFamilyStep(family({ father: member("Rakesh", "98765") }))["father.phone"],
    ).toBeDefined();
  });

  it("lets father and mother share one phone (ADR-037)", () => {
    const errors = validateFamilyStep(
      family({
        father: member("Rakesh", "9876543210"),
        mother: member("Sunita", "9876543210"),
      }),
    );
    expect(errors).toEqual({});
  });

  it("asks the other guardian's relation", () => {
    expect(
      validateFamilyStep(family({ other: member("Asha", "9876543210") })).otherRelation,
    ).toBeDefined();
    expect(
      validateFamilyStep(
        family({ other: member("Asha", "9876543210"), otherRelation: "aunt" }),
      ),
    ).toEqual({});
  });
});

describe("WhatsApp and email on a parent (ADR-096)", () => {
  it("sends no WhatsApp number while it is on the phone", () => {
    const [one] = familyPayloads(family({ father: member("Rakesh", "9876543210") }));
    expect(one?.payload.whatsappPhone).toBeNull();
    expect(one?.payload.email).toBeNull();
  });

  it("asks for the other WhatsApp number once ticked off", () => {
    const father = { ...member("Rakesh", "9876543210"), otherWhatsapp: true };
    expect(validateFamilyStep(family({ father }))["father.whatsapp"]).toBeDefined();
    const filled = { ...father, whatsapp: "9123456780", email: " r@x.in " };
    expect(validateFamilyStep(family({ father: filled }))).toEqual({});
    const [one] = familyPayloads(family({ father: filled }));
    expect(one?.payload.whatsappPhone).toBe("9123456780");
    expect(one?.payload.email).toBe("r@x.in");
  });

  it("refuses an email that isn't one", () => {
    const father = { ...member("Rakesh", "9876543210"), email: "rakesh" };
    expect(validateFamilyStep(family({ father }))["father.email"]).toBeDefined();
  });
});

describe("primarySlot", () => {
  const both = {
    father: member("Rakesh", "9876543210"),
    mother: member("Sunita", "9876543211"),
  };

  it("defaults to the first person recorded", () => {
    expect(primarySlot(family())).toBeNull();
    expect(primarySlot(family(both))).toBe("father");
    expect(primarySlot(family({ mother: both.mother }))).toBe("mother");
  });

  it("honours the choice, unless that person was cleared", () => {
    expect(primarySlot(family({ ...both, primary: "mother" }))).toBe("mother");
    expect(primarySlot(family({ father: both.father, primary: "mother" }))).toBe("father");
  });
});

describe("familyPayloads", () => {
  it("is empty when nobody is recorded", () => {
    expect(familyPayloads(emptyFamilyForm())).toEqual([]);
  });

  it("builds one body per person, with exactly one primary", () => {
    const payloads = familyPayloads(
      family({
        father: member(" Rakesh ", "9876543210"),
        other: member("Asha", "9876543211"),
        otherRelation: "aunt",
        primary: "other",
      }),
    );
    expect(payloads.map((entry) => entry.slot)).toEqual(["father", "other"]);
    expect(payloads[0]?.payload).toEqual({
      firstName: "Rakesh",
      lastName: null,
      relation: "father",
      phone: "9876543210",
      whatsappPhone: null,
      email: null,
      isPrimary: false,
      isEmergencyContact: false,
      canAccessPortal: true,
    });
    expect(payloads[1]?.payload.relation).toBe("aunt");
    expect(payloads[1]?.payload.isPrimary).toBe(true);
  });
});

describe("sectionStrength", () => {
  it("counts current students per section", () => {
    const counts = sectionStrength([
      { enrollment: { sectionId: "a", enrollmentStatus: "studying" } },
      { enrollment: { sectionId: "a", enrollmentStatus: "completed" } },
      { enrollment: { sectionId: "a", enrollmentStatus: "withdrawn" } },
      { enrollment: { sectionId: "b", enrollmentStatus: "transferred_out" } },
      { enrollment: { sectionId: null, enrollmentStatus: "admitted" } },
    ]);
    expect(counts.get("a")).toBe(2);
    expect(counts.has("b")).toBe(false);
  });
});

describe("studentFullName", () => {
  it("skips the blanks", () => {
    expect(studentFullName({ firstName: "Rohan", middleName: " ", lastName: "Verma" })).toBe(
      "Rohan Verma",
    );
    expect(studentFullName({ firstName: "Rohan", middleName: "Kumar", lastName: "Verma" })).toBe(
      "Rohan Kumar Verma",
    );
  });
});

describe("the full form", () => {
  const ready = {
    ...emptyStudentForm(),
    firstName: "Aditi",
    lastName: "Sharma",
    dateOfBirth: "2014-06-12",
    gender: "female" as const,
    admissionNumber: "2026-015",
  };

  it("checks the optional fields the steps leave alone", () => {
    const bad = { ...ready, pincode: "12", email: "not-an-email" };
    expect(validateStudentStep(bad, [])).toEqual({});
    expect(Object.keys(validateFullStudent(bad, []))).toEqual(
      expect.arrayContaining(["pincode", "email"]),
    );
  });

  it("still refuses a used number", () => {
    const used = row({ admissionNumber: "2026-015" });
    expect(validateFullStudent(ready, [used]).admissionNumber).toBeDefined();
  });

  it("names the parts holding an error, in the order they appear", () => {
    expect(
      fullFormProblems({ firstName: "x", pincode: "x", emergencyContactPhone: "x" }, { "father.phone": "x" }),
    ).toEqual(["student", "family", "address", "health"]);
    expect(fullFormProblems({}, {})).toEqual([]);
  });

  it("lists only the optional groups something was typed into", () => {
    expect(filledMoreGroups(ready)).toEqual([]);
    expect(filledMoreGroups({ ...ready, city: "Kolkata", bloodGroup: "b_positive" })).toEqual([
      "address",
      "health",
    ]);
    expect(filledMoreGroups({ ...ready, city: "   " })).toEqual([]);
  });
});

describe("findOwnEarlierSave", () => {
  const form = { admissionNumber: " 2026-014", firstName: "aditi", dateOfBirth: "2014-06-12" };

  it("finds the child this form already saved when the reply was lost", () => {
    expect(findOwnEarlierSave(form, [row()])?.id).toBe("s1");
  });

  it("is another child when the name or birth date differs", () => {
    expect(findOwnEarlierSave({ ...form, firstName: "Asha" }, [row()])).toBeNull();
    expect(findOwnEarlierSave({ ...form, dateOfBirth: "2014-06-13" }, [row()])).toBeNull();
    expect(findOwnEarlierSave({ ...form, admissionNumber: "2026-015" }, [row()])).toBeNull();
  });

  it("needs the number, name and birth date", () => {
    expect(findOwnEarlierSave({ ...form, dateOfBirth: null }, [row()])).toBeNull();
    expect(findOwnEarlierSave({ ...form, admissionNumber: " " }, [row()])).toBeNull();
  });
});

describe("admitPayload", () => {
  const student = {
    admissionNumber: "2026-015",
    firstName: "Aditi",
    lastName: "Sharma",
    dateOfBirth: "2014-06-12",
    gender: "female" as const,
  };

  it("sends the class and the family with the student, as one save", () => {
    const family: FamilyForm = {
      ...emptyFamilyForm(),
      father: member("Ravi", "9876543210"),
    };
    const body = admitPayload({
      student,
      academicYearId: "y1",
      classId: "c6",
      sectionId: "s6a",
      newAdmission: true,
      family,
    });
    expect([body.enrollment, body.guardians?.map((g) => [g.relation, g.isPrimary])]).toEqual([
      { academicYearId: "y1", classId: "c6", sectionId: "s6a", isNewAdmission: true },
      [["father", true]],
    ]);
  });

  it("leaves the class out when none was chosen, and the family when it can't be saved", () => {
    const body = admitPayload({
      student,
      academicYearId: "y1",
      classId: null,
      sectionId: null,
      newAdmission: null,
      family: null,
    });
    expect([body.enrollment, body.guardians]).toEqual([undefined, []]);
  });
});

describe("duplicatesToWarn", () => {
  it("skips this form's own earlier save, which holds the same number", () => {
    const matches = [
      { id: "a", admissionNumber: "2026-015" },
      { id: "b", admissionNumber: "2026-002" },
    ];
    expect(duplicatesToWarn({ admissionNumber: " 2026-015 " }, matches).map((m) => m.id)).toEqual([
      "b",
    ]);
  });
});
