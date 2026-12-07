import type { Metadata } from "next";

import { admissionCopy } from "@/features/students/admission/copy";
import { AdmissionPage } from "@/features/students/admission/admission-page";

export const metadata: Metadata = { title: admissionCopy.title };

export default function NewStudentPage() {
  return <AdmissionPage />;
}
