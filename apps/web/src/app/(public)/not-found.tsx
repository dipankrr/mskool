import type { Metadata } from "next";

import { SchoolNotFound } from "@/components/sites/school-not-found";
import { SITE_BASE_DOMAIN } from "@/lib/sites/hosts";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

/**
 * Two dead ends (ADR-041, ADR-101). A wrong page on a school's own address
 * looks like the school and leads home. An unknown or unpublished school gets
 * our plain page, which never says whether the school exists.
 */
export default function PublicNotFound() {
  return <SchoolNotFound otherwise={<NoSchoolHere />} />;
}

function NoSchoolHere() {
  return (
    <main className="grid min-h-[100dvh] place-items-center bg-[#F6F7F9] px-6 text-center font-sans text-[#1D2939]">
      <div className="max-w-md">
        <h1 className="text-3xl font-bold">This school’s website isn’t here yet</h1>
        <p className="mt-3 leading-relaxed text-[#475467]">Check the address, or ask the school for the right link.</p>
        <a href={`https://${SITE_BASE_DOMAIN}`} className="mt-8 inline-block font-semibold underline underline-offset-4">About mskool</a>
      </div>
    </main>
  );
}
