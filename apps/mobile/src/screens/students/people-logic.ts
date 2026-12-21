import type {
  AddGuardianInput,
  CreateEnrollmentInput,
  GuardianView,
} from "@repo/contracts";

import { copy } from "../../lib/copy";

/**
 * The people flows' logic (Step 2 chunk C): enrollment creation, guardian
 * add/edit payloads, and the enrollment transition map mirrored from the
 * service. The server stays the authority (ADR-048); this prevents avoidable
 * round-trips and keeps the transitions sheet honest.
 */

export type EnrollmentStatus =
  | "admitted"
  | "studying"
  | "completed"
  | "graduated"
  | "transferred_out"
  | "withdrawn"
  | "expelled";

export type LeavingStatus = "transferred_out" | "withdrawn" | "expelled";

/** How a student can leave from where they stand (the service's map, ADR-057). */
export function leavingOptions(status: EnrollmentStatus): LeavingStatus[] {
  return hasLeft(status) ? [] : ["transferred_out", "withdrawn", "expelled"];
}

/** Their time at the school is over, one way or another. */
export function hasLeft(status: EnrollmentStatus): boolean {
  return (
    status === "graduated" ||
    status === "transferred_out" ||
    status === "withdrawn" ||
    status === "expelled"
  );
}

/** Whole years old on `today`, both ISO dates. Null without a usable birth date. */
export function ageInYears(dateOfBirth: string | null, today: string): number | null {
  if (!dateOfBirth) return null;
  const years = Number(today.slice(0, 4)) - Number(dateOfBirth.slice(0, 4));
  const hadBirthday = today.slice(5) >= dateOfBirth.slice(5);
  const age = hadBirthday ? years : years - 1;
  return Number.isFinite(age) && age >= 0 ? age : null;
}

/** Aadhaar stays masked on a screen that gets read at a busy counter. */
export function maskAadhaar(aadhaar: string): string {
  return `XXXX XXXX ${aadhaar.slice(-4)}`;
}

/** The stored address as one block: street lines, then "City, State 700001". */
export function addressBlock(student: {
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
}): string | null {
  const place = [student.city, student.state].filter(Boolean).join(", ");
  const lastLine = [place, student.pincode].filter(Boolean).join(" ");
  const lines = [student.addressLine1, student.addressLine2, lastLine].filter(Boolean);
  return lines.length > 0 ? lines.join("\n") : null;
}

export type EnrollmentForm = {
  classId: string | null;
  sectionId: string | null;
  rollNumber: string;
};

export function emptyEnrollmentForm(): EnrollmentForm {
  return { classId: null, sectionId: null, rollNumber: "" };
}

export function validateEnrollmentForm(
  form: EnrollmentForm,
  mode: "create" | "assign" | "labels",
): Partial<Record<keyof EnrollmentForm, string>> {
  const errors: Partial<Record<keyof EnrollmentForm, string>> = {};
  if (mode === "create" && !form.classId) {
    errors.classId = copy.people.enrollment.errors.class;
  }
  // Assign mode names a section; create makes it optional (admitted without
  // one). Label edits touch nothing structural.
  if (mode === "assign" && !form.sectionId) {
    errors.sectionId = copy.people.enrollment.errors.section;
  }
  const roll = form.rollNumber.trim();
  if (roll.length > 20) {
    errors.rollNumber = copy.people.enrollment.errors.roll;
  }
  return errors;
}

export function enrollmentCreatePayload(
  form: EnrollmentForm,
  ctx: { studentId: string; academicYearId: string },
): CreateEnrollmentInput {
  const roll = form.rollNumber.trim();
  return {
    studentId: ctx.studentId,
    academicYearId: ctx.academicYearId,
    classId: form.classId ?? "",
    ...(form.sectionId ? { sectionId: form.sectionId } : {}),
    ...(roll ? { rollNumber: roll } : {}),
  };
}

/** Label-only edit: the contract omits everything else. */
export function enrollmentLabelsPayload(form: EnrollmentForm): {
  rollNumber?: string;
} {
  const roll = form.rollNumber.trim();
  return roll ? { rollNumber: roll } : {};
}

// ---------------------------------------------------------------- guardians

export type GuardianForm = {
  firstName: string;
  lastName: string;
  relation: GuardianView["relation"] | null;
  phone: string;
  /** "WhatsApp on this number" (ADR-096); off means `whatsapp` holds another. */
  sameWhatsapp: boolean;
  whatsapp: string;
  email: string;
  isPrimary: boolean;
  isEmergencyContact: boolean;
  canAccessPortal: boolean;
};

export function emptyGuardianForm(): GuardianForm {
  return {
    firstName: "",
    lastName: "",
    relation: null,
    phone: "",
    sameWhatsapp: true,
    whatsapp: "",
    email: "",
    isPrimary: false,
    isEmergencyContact: false,
    canAccessPortal: true,
  };
}

export function guardianFormFrom(row: GuardianView): GuardianForm {
  return {
    firstName: row.firstName,
    lastName: row.lastName ?? "",
    relation: row.relation,
    phone: row.phone,
    sameWhatsapp: !row.whatsappPhone,
    whatsapp: row.whatsappPhone ?? "",
    email: row.email ?? "",
    isPrimary: row.isPrimary,
    isEmergencyContact: row.isEmergencyContact,
    canAccessPortal: row.canAccessPortal,
  };
}

export const GUARDIAN_RELATIONS = [
  "father",
  "mother",
  "grandfather",
  "grandmother",
  "uncle",
  "aunt",
  "brother",
  "sister",
  "legal_guardian",
  "other",
] as const;

const PHONE_10 = /^\d{10}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateGuardianForm(
  form: GuardianForm,
): Partial<Record<keyof GuardianForm, string>> {
  const errors: Partial<Record<keyof GuardianForm, string>> = {};
  const first = form.firstName.trim();
  if (first.length < 1 || first.length > 100) {
    errors.firstName = copy.people.guardians.errors.firstName;
  }
  if (!form.relation) errors.relation = copy.people.guardians.errors.relation;
  if (!PHONE_10.test(form.phone.trim())) {
    errors.phone = copy.people.guardians.errors.phone;
  }
  if (!form.sameWhatsapp && !PHONE_10.test(form.whatsapp.trim())) {
    errors.whatsapp = copy.people.guardians.errors.phone;
  }
  const email = form.email.trim();
  if (email && !EMAIL.test(email)) errors.email = copy.people.guardians.errors.email;
  return errors;
}

export function guardianPayload(form: GuardianForm): AddGuardianInput {
  return {
    firstName: form.firstName.trim(),
    lastName: form.lastName.trim() || null,
    relation: form.relation ?? "other",
    phone: form.phone.trim(),
    whatsappPhone: form.sameWhatsapp ? null : form.whatsapp.trim(),
    email: form.email.trim() || null,
    isPrimary: form.isPrimary,
    isEmergencyContact: form.isEmergencyContact,
    canAccessPortal: form.canAccessPortal,
  };
}

// ---------------------------------------------------------------- portal

const RELATION_LABEL_KEYS = copy.students.relations;

export function guardianRelationLabel(relation: GuardianView["relation"]): string {
  return RELATION_LABEL_KEYS[relation];
}
