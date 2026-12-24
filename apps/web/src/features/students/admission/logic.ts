import type { AddGuardianInput, AdmitStudentInput, GuardianRelation } from "@repo/contracts";

import { normaliseParentPhone } from "../admit-logic";
import { admissionCopy as t } from "./copy";

/**
 * THE ADMISSION PAGE'S FORM, pure. The server stays the authority (ADR-022):
 * these checks only move a refusal to the field that can fix it. Fields are
 * exactly what `student.admit` accepts.
 */

export type Gender = "male" | "female" | "other";
export type ParentWho = "father" | "mother";
export type Person = {
  name: string;
  phone: string;
  /** Ticked off "WhatsApp on this number": `whatsapp` holds the other one (ADR-096). */
  otherWhatsapp: boolean;
  whatsapp: string;
  email: string;
};

export const emptyPerson = (): Person => ({ name: "", phone: "", otherWhatsapp: false, whatsapp: "", email: "" });

export type AdmissionForm = {
  firstName: string;
  middleName: string;
  lastName: string;
  dateOfBirth: string;
  gender: Gender | null;
  classId: string | null;
  sectionId: string | null;
  isNewAdmission: boolean;
  admissionNumber: string;
  admissionDate: string;
  /** The parent in the top card. */
  parentWho: ParentWho;
  parent: Person;
  /** The other parent, in the Family section. */
  otherParent: Person;
  guardian: Person;
  guardianRelation: GuardianRelation | null;
  /** Who the school calls first. */
  primary: "parent" | "otherParent" | "guardian";
  phone: string;
  email: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  pincode: string;
  bloodGroup: string;
  medicalConditions: string;
  aadhaarNumber: string;
  nationality: string;
  religion: string;
  category: string;
  motherTongue: string;
};

export type FormField =
  | keyof AdmissionForm
  | `${"parent" | "otherParent" | "guardian"}.${"name" | "phone" | "whatsapp" | "email"}`;
export type FormErrors = Partial<Record<FormField, string>>;

export function emptyAdmissionForm(admissionDate: string): AdmissionForm {
  return {
    firstName: "",
    middleName: "",
    lastName: "",
    dateOfBirth: "",
    gender: null,
    classId: null,
    sectionId: null,
    isNewAdmission: true,
    admissionNumber: "",
    admissionDate,
    parentWho: "father",
    parent: emptyPerson(),
    otherParent: emptyPerson(),
    guardian: emptyPerson(),
    guardianRelation: null,
    primary: "parent",
    phone: "",
    email: "",
    emergencyContactName: "",
    emergencyContactPhone: "",
    addressLine1: "",
    addressLine2: "",
    city: "",
    state: "",
    pincode: "",
    bloodGroup: "",
    medicalConditions: "",
    aadhaarNumber: "",
    nationality: "",
    religion: "",
    category: "",
    motherTongue: "",
  };
}

/** What a website enquiry already told us. Never writes over something typed. */
export function fromEnquiry(
  form: AdmissionForm,
  enquiry: { parentName: string; phone: string; childName: string | null; className: string | null },
  classes: { id: string; name: string }[],
): AdmissionForm {
  const words = (enquiry.childName ?? "").trim().split(/\s+/).filter(Boolean);
  const named = Boolean(form.firstName || form.middleName || form.lastName);
  const wanted = enquiry.className?.trim().toLowerCase();
  return {
    ...form,
    ...(named
      ? {}
      : {
          firstName: words[0] ?? "",
          middleName: words.slice(1, -1).join(" "),
          lastName: words.length > 1 ? words[words.length - 1]! : "",
        }),
    classId: form.classId ?? classes.find((c) => c.name.trim().toLowerCase() === wanted)?.id ?? null,
    parent: blank(form.parent) ? { ...form.parent, name: enquiry.parentName, phone: enquiry.phone } : form.parent,
  };
}

const PHONE = /^\d{10}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const blank = (p: Person) => !p.name.trim() && !p.phone.trim() && !p.email.trim();

export { normaliseParentPhone };

type Slot = "parent" | "otherParent" | "guardian";
const SLOTS: Slot[] = ["parent", "otherParent", "guardian"];

/** Top card only: what a save cannot go without. */
export function validateTop(form: AdmissionForm, today: string, needsNumber = false, needsClass = false): FormErrors {
  const e: FormErrors = {};
  if (needsClass && !form.classId) e.classId = t.errors.required;
  if (needsNumber && !form.admissionNumber.trim()) e.admissionNumber = t.errors.required;
  if (!form.firstName.trim()) e.firstName = t.errors.required;
  if (!form.lastName.trim()) e.lastName = t.errors.required;
  if (!form.dateOfBirth) e.dateOfBirth = t.errors.required;
  else if (form.dateOfBirth > today) e.dateOfBirth = t.errors.dobFuture;
  if (!form.gender) e.gender = t.errors.required;
  if (!form.admissionDate) e.admissionDate = t.errors.required;
  return e;
}

/** The whole page: top card plus whatever optional section was started. */
export function validateAll(
  form: AdmissionForm,
  today: string,
  withFamily: boolean,
  needsNumber = false,
  needsClass = false,
): FormErrors {
  const e = validateTop(form, today, needsNumber, needsClass);
  if (withFamily) {
    const seen = new Set<string>();
    for (const slot of SLOTS) {
      const p = form[slot];
      if (blank(p)) continue;
      if (!p.name.trim()) e[`${slot}.name`] = t.errors.required;
      const phone = p.phone.trim();
      if (!PHONE.test(phone)) e[`${slot}.phone`] = t.errors.phone;
      else if (seen.has(phone)) e[`${slot}.phone`] = t.errors.phoneRepeated;
      else seen.add(phone);
      if (p.otherWhatsapp && !PHONE.test(p.whatsapp.trim())) e[`${slot}.whatsapp`] = t.errors.phone;
      if (p.email.trim() && !EMAIL.test(p.email.trim())) e[`${slot}.email`] = t.errors.email;
    }
    if (!blank(form.guardian) && !form.guardianRelation) e.guardianRelation = t.errors.relation;
  }
  if (form.phone.trim() && !PHONE.test(form.phone.trim())) e.phone = t.errors.phone;
  if (form.emergencyContactPhone.trim() && !PHONE.test(form.emergencyContactPhone.trim()))
    e.emergencyContactPhone = t.errors.phone;
  if (form.email.trim() && !EMAIL.test(form.email.trim())) e.email = t.errors.email;
  if (form.pincode.trim() && !/^\d{6}$/.test(form.pincode.trim())) e.pincode = t.errors.pincode;
  if (form.aadhaarNumber.trim() && !/^\d{12}$/.test(form.aadhaarNumber.trim()))
    e.aadhaarNumber = t.errors.aadhaar;
  return e;
}

/** Each recorded person as a `guardian.add` body, exactly one primary. */
export function guardianPayloads(form: AdmissionForm): AddGuardianInput[] {
  const filled = SLOTS.filter((slot) => !blank(form[slot]));
  const primary = filled.includes(form.primary) ? form.primary : filled[0];
  const relationOf = (slot: Slot): GuardianRelation =>
    slot === "parent"
      ? form.parentWho
      : slot === "otherParent"
        ? form.parentWho === "father"
          ? "mother"
          : "father"
        : (form.guardianRelation ?? "other");
  return filled.map((slot) => ({
    firstName: form[slot].name.trim(),
    lastName: null,
    relation: relationOf(slot),
    phone: form[slot].phone.trim(),
    whatsappPhone: form[slot].otherWhatsapp ? form[slot].whatsapp.trim() : null,
    email: opt(form[slot].email),
    isPrimary: slot === primary,
    isEmergencyContact: false,
    canAccessPortal: true,
  }));
}

const opt = (v: string) => (v.trim() ? v.trim() : null);

/** The one `student.admit` body. */
export function admitBody(
  form: AdmissionForm,
  args: { academicYearId: string | null; withFamily: boolean },
): AdmitStudentInput {
  const number = form.admissionNumber.trim();
  return {
    student: {
      firstName: form.firstName.trim(),
      middleName: opt(form.middleName),
      lastName: form.lastName.trim(),
      dateOfBirth: form.dateOfBirth,
      gender: form.gender ?? "other",
      admissionDate: form.admissionDate,
      ...(number ? { admissionNumber: number } : {}),
      phone: opt(form.phone),
      email: opt(form.email),
      emergencyContactName: opt(form.emergencyContactName),
      emergencyContactPhone: opt(form.emergencyContactPhone),
      addressLine1: opt(form.addressLine1),
      addressLine2: opt(form.addressLine2),
      city: opt(form.city),
      state: opt(form.state),
      pincode: opt(form.pincode),
      bloodGroup: (opt(form.bloodGroup) as AdmitStudentInput["student"]["bloodGroup"]) ?? null,
      medicalConditions: opt(form.medicalConditions),
      aadhaarNumber: opt(form.aadhaarNumber),
      nationality: opt(form.nationality),
      religion: opt(form.religion),
      category: opt(form.category),
      motherTongue: opt(form.motherTongue),
    },
    ...(form.classId && args.academicYearId
      ? {
          enrollment: {
            academicYearId: args.academicYearId,
            classId: form.classId,
            sectionId: form.sectionId,
            isNewAdmission: form.isNewAdmission,
          },
        }
      : {}),
    guardians: args.withFamily ? guardianPayloads(form) : [],
  };
}

export function fullName(form: Pick<AdmissionForm, "firstName" | "middleName" | "lastName">) {
  return [form.firstName, form.middleName, form.lastName]
    .map((p) => p.trim())
    .filter(Boolean)
    .join(" ");
}

/** The server's refusal for a used admission number. */
export function isNumberRefusal(message: string): boolean {
  return /admission number/i.test(message);
}

export const BLOOD_GROUPS = [
  ["a_positive", "A+"],
  ["a_negative", "A−"],
  ["b_positive", "B+"],
  ["b_negative", "B−"],
  ["ab_positive", "AB+"],
  ["ab_negative", "AB−"],
  ["o_positive", "O+"],
  ["o_negative", "O−"],
] as const;
