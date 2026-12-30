import type { Metadata } from "next";

import { admissionCopy } from "@/features/students/admission/copy";
import { AdmissionRoute } from "@/features/students/admission/admission-route";

export const metadata: Metadata = { title: admissionCopy.title };

export default function NewStudentPage() {
  return <AdmissionRoute />;
}
