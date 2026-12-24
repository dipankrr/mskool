import type { Metadata } from "next";

import { admissionCopy } from "@/features/students/admission/copy";
import { AdmissionPage } from "@/features/students/admission/admission-page";

export const metadata: Metadata = { title: admissionCopy.title };

/** `?enquiry=` starts the form from a website enquiry (ADR-101). */
export default async function NewStudentPage({ searchParams }: { searchParams: Promise<{ enquiry?: string | string[] }> }) {
  const { enquiry } = await searchParams;
  return <AdmissionPage enquiryId={typeof enquiry === "string" ? enquiry : undefined} />;
}
