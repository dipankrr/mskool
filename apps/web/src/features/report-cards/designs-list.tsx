"use client";

import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { renderReportCards } from "@repo/contracts/report-card-render";
import { REPORT_CARD_STARTERS } from "@repo/contracts/report-card-starters";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

import { RC } from "./copy";
import { MM_PX } from "./design-state";
import { sampleInput } from "./sample";
import { useRemoveDesign, useReportCardDesigns } from "./use-report-cards";

/** A small picture of a design, drawn by the print renderer with the made-up student. */
function Thumb({ design, images = {} }: { design: (typeof REPORT_CARD_STARTERS)[number]["design"]; images?: Record<string, string> }) {
  const html = useMemo(() => renderReportCards({ ...design, pages: [design.pages[0]!] }, [sampleInput("final")], { images }).html, [design, images]);
  const scale = 0.22;
  return (
    <div className="relative shrink-0 overflow-hidden rounded border bg-white" style={{ width: 210 * MM_PX * scale, height: 297 * MM_PX * scale }}>
      <iframe title="" srcDoc={html} className="pointer-events-none absolute top-0 left-0 origin-top-left border-0" style={{ width: 210 * MM_PX, height: 297 * MM_PX, transform: `scale(${scale})` }} tabIndex={-1} />
    </div>
  );
}

export function ReportCardDesignsList() {
  const { has, schoolId } = useActiveContext();
  const designs = useReportCardDesigns();
  const remove = useRemoveDesign();
  const [picking, setPicking] = useState(false);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const canEdit = has("exam:update");

  return (
    <>
      <PageHeader
        title={RC.title}
        description={RC.subtitle}
        actions={
          canEdit && schoolId ? (
            <Button onClick={() => setPicking(true)}>
              <PlusIcon data-icon="inline-start" />
              {RC.newDesign}
            </Button>
          ) : null
        }
      />
      {designs.isLoading ? (
        <Spinner className="mt-8" />
      ) : designs.error ? (
        <p className="text-destructive text-sm">{errorMessage(designs.error)}</p>
      ) : (designs.data ?? []).length === 0 ? (
        <EmptyState
          title={RC.noDesigns}
          description={RC.noDesignsBody}
          action={canEdit && schoolId ? <Button onClick={() => setPicking(true)}>{RC.newDesign}</Button> : undefined}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {designs.data!.map((d) => (
            <Card key={d.id}>
              <CardContent className="flex gap-4">
                <Thumb design={d.design} images={d.images} />
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <h3 className="truncate font-semibold">{d.name}</h3>
                    {d.isDefault ? <Badge variant="secondary">{RC.defaultBadge}</Badge> : null}
                  </div>
                  <p className="text-muted-foreground text-sm">
                    {RC.forClasses(d.applicableClassIds.length)} · {RC.forKinds(d.resultKinds)}
                    {d.design.pages.length > 1 ? " · 2 sides" : ""}
                  </p>
                  <div className="mt-auto flex gap-2">
                    <Link href={`/exams/report-cards/${d.id}`} className={cn(buttonVariants({ size: "sm" }))}>
                      {RC.edit}
                    </Link>
                    {canEdit ? (
                      <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setRemoving({ id: d.id, name: d.name })}>
                        {RC.removeDesign}
                      </Button>
                    ) : null}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={picking} onOpenChange={setPicking}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{RC.pickStarter}</DialogTitle>
            <DialogDescription>{RC.pickStarterHint}</DialogDescription>
          </DialogHeader>
          <div className="grid max-h-[70vh] gap-3 overflow-auto sm:grid-cols-2">
            {REPORT_CARD_STARTERS.map((s) => (
              <Link key={s.key} href={`/exams/report-cards/new?starter=${s.key}`} className="hover:bg-muted flex gap-3 rounded-lg border p-3 text-left">
                <Thumb design={s.design} />
                <span className="flex flex-col gap-1">
                  <span className="font-medium">{s.name}</span>
                  <span className="text-muted-foreground text-xs">{s.description}</span>
                </span>
              </Link>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(o) => {
          if (!o) setRemoving(null);
        }}
        title={RC.removeDesign}
        consequence={removing ? RC.removeConfirm(removing.name) : ""}
        confirmLabel={RC.removeDesign}
        destructive
        pending={remove.pending}
        onConfirm={() => {
          if (removing) remove.submit(removing.id);
          setRemoving(null);
        }}
      />
    </>
  );
}
