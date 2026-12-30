"use client";

import Link from "@/components/link";
import { useParams, useSearchParams } from "next/navigation";
import { useMemo } from "react";

import { REPORT_CARD_STARTERS } from "@repo/contracts/report-card-starters";

import { EmptyState } from "@/components/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { copy } from "@/lib/copy";
import { Spinner } from "@/components/ui/spinner";
import { RC } from "@/features/report-cards/copy";
import { ReportCardEditor, type Draft } from "@/features/report-cards/editor";
import { useReportCardDesigns } from "@/features/report-cards/use-report-cards";

/**
 * One report card design in the editor (ADR-080): `/exams/report-cards/new?starter=classic`
 * starts from a starter design; an id opens a saved one.
 */
export default function ReportCardDesignPage() {
  const params = useParams<{ designId: string }>();
  const search = useSearchParams();
  const designs = useReportCardDesigns();
  const id = params.designId;

  const initial = useMemo((): { draft: Draft; images: Record<string, string> } | null => {
    if (id === "new") {
      const starter = REPORT_CARD_STARTERS.find((s) => s.key === search.get("starter")) ?? REPORT_CARD_STARTERS[0]!;
      return {
        draft: { name: starter.key === "blank" ? "" : starter.name, applicableClassIds: [], resultKinds: [], isDefault: (designs.data ?? []).length === 0, design: structuredClone(starter.design) },
        images: {},
      };
    }
    const row = designs.data?.find((d) => d.id === id);
    if (!row) return null;
    return {
      draft: { id: row.id, name: row.name, applicableClassIds: row.applicableClassIds, resultKinds: row.resultKinds, isDefault: row.isDefault, design: row.design },
      images: row.images,
    };
  }, [id, search, designs.data]);

  if (designs.isLoading) return <Spinner className="mt-8" />;
  if (!initial) {
    return (
      <EmptyState
        title={copy.misc.designNotFoundTitle}
        description={copy.misc.designNotFoundBody}
        action={
          <Link href="/print/designs#report" className={buttonVariants({ variant: "outline" })}>
            {RC.back}
          </Link>
        }
      />
    );
  }
  return <ReportCardEditor key={initial.draft.id ?? "new"} initial={initial.draft} images={initial.images} />;
}
