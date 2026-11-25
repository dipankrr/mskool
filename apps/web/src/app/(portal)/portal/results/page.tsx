"use client";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { copy } from "@/lib/copy";

/**
 * THE FAMILY'S RESULTS — not on the web yet. Published cards are one
 * student's own result plus the class sheet (ADR-080); the family read that
 * joins them (with only the child's own rank) is built with the family
 * results screen. Until then this page says so instead of drawing an old
 * card shape.
 */
export default function PortalResultsPage() {
  return (
    <>
      <PageHeader title={copy.exams.portal.title} description={copy.exams.portal.subtitle} />
      <EmptyState title={copy.exams.portal.comingTitle} description={copy.exams.portal.comingBody} />
    </>
  );
}
