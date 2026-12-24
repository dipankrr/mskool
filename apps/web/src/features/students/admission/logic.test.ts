import { describe, expect, it } from "vitest";

import { emptyAdmissionForm, fromEnquiry } from "./logic";

const classes = [{ id: "n", name: "Nursery" }, { id: "1", name: "Class 1" }];
const enquiry = { parentName: "Rina Das", phone: "9800011111", childName: "Asha Rani Das", className: "nursery " };

describe("fromEnquiry", () => {
  it("fills the child, class and parent", () => {
    const f = fromEnquiry(emptyAdmissionForm("2026-12-24"), enquiry, classes);
    expect([f.firstName, f.middleName, f.lastName, f.classId]).toEqual(["Asha", "Rani", "Das", "n"]);
    expect(f.parent).toMatchObject({ name: "Rina Das", phone: "9800011111" });
  });
  it("leaves blank what wasn't said, and keeps what was typed", () => {
    const start = { ...emptyAdmissionForm("2026-12-24"), firstName: "Mita", classId: "1" };
    const f = fromEnquiry(start, { ...enquiry, className: null }, classes);
    expect([f.firstName, f.lastName, f.classId]).toEqual(["Mita", "", "1"]);
    expect(fromEnquiry(emptyAdmissionForm("2026-12-24"), { ...enquiry, childName: "Asha", className: "Class 9" }, classes)).toMatchObject({ firstName: "Asha", lastName: "", classId: null });
  });
});
