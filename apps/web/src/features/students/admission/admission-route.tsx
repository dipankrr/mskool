"use client";

import { useSearchParams } from "next/navigation";

import { AdmissionPage } from "./admission-page";

/** `?enquiry=` starts the form from a website enquiry (ADR-101). Read here, in the browser: the page is a static file. */
export function AdmissionRoute() {
  return <AdmissionPage enquiryId={useSearchParams().get("enquiry") ?? undefined} />;
}
