"use client";

import { renderReportCards } from "@repo/contracts/report-card-render";
import { REPORT_CARD_STARTERS } from "@repo/contracts/report-card-starters";
import { PlusIcon, StarIcon } from "lucide-react";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { ConfirmDialog } from "@/features/academics/desk/classes/dialogs";
import { IdCardPreview } from "@/features/id-cards/id-card-preview";
import { PREBUILT_TEMPLATES } from "@/features/id-cards/prebuilt-templates";
import { SAMPLE_CARD, parseTemplateData } from "@/features/id-cards/template";

import {
  useAdoptTemplate,
  useCloneGalleryTemplate,
  useCloseTemplate,
  useCreateTemplate,
  useGalleryTemplates,
  useIdCardTemplates,
  usePublishTemplate,
  useSetDefaultTemplate,
} from "@/features/id-cards/use-id-cards";
import { RC } from "@/features/report-cards/copy";
import { MM_PX } from "@/features/report-cards/design-state";
import { sampleInput } from "@/features/report-cards/sample";
import { useRemoveDesign, useReportCardDesigns } from "@/features/report-cards/use-report-cards";
import { useActiveContext } from "@/features/session/active-context";
import { cn } from "@/lib/utils";
import { useCreateParam } from "@/lib/use-create-param";

import { printCopy } from "./copy";
import { Card, CardHead, DeskDialog, Field, NoAccess, PageHead, RowMenu, Skeleton, Tag, btn, inputClass } from "./ui";

const c = printCopy.designs;

/**
 * CARD DESIGNS — the school's ID card designs and report card designs side
 * by side with a picture of each. Each opens in its own designer, which
 * stays where it was built; this page adds, removes and picks the default.
 */
export function DesignsPage() {
  const { has } = useActiveContext();
  if (!has("id_card:manage") && !has("report_card:read")) return <NoAccess />;
  return (
    <div className="pb-16">
      <PageHead title={c.title} sub={c.sub} />
      <div className="grid gap-5">
        {has("id_card:print") ? <IdDesigns /> : null}
        {has("report_card:read") ? <ReportDesigns /> : null}
      </div>
    </div>
  );
}

function IdDesigns() {
  const router = useRouter();
  const { has } = useActiveContext();
  const templates = useIdCardTemplates();
  const setDefault = useSetDefaultTemplate();
  const close = useCloseTemplate();
  const publish = usePublishTemplate();
  const [adding, setAdding] = useState(false);
  const [closing, setClosing] = useState<{ id: string; name: string } | null>(null);
  const canManage = has("id_card:manage");
  const rows = (templates.data ?? []).filter((t) => t.status !== "inactive");

  return (
    <Card className="pb-4">
      <CardHead
        title={c.id}
        meta={templates.data ? String(rows.length) : undefined}
        right={
          canManage ? (
            <button type="button" className={btn.secSm} onClick={() => setAdding(true)}>
              <PlusIcon />
              {c.add}
            </button>
          ) : null
        }
      />
      <div className="grid gap-3 px-[18px] pt-3 sm:grid-cols-2 xl:grid-cols-3">
        {templates.isLoading ? (
          <Skeleton className="h-40 rounded-[12px]" />
        ) : rows.length === 0 ? (
          <p className="text-[13.5px] text-muted-foreground sm:col-span-2">{c.emptyId}</p>
        ) : (
          rows.map((t) => {
            const data = parseTemplateData(t);
            return (
              <div key={t.id} className="group flex flex-col gap-3 rounded-[12px] border p-3 hover:border-line-strong">
                <div className="grid h-[150px] place-items-center overflow-hidden rounded-[9px] bg-sunk">
                  {data ? <IdCardPreview template={data} card={SAMPLE_CARD} scale={t.orientation === "portrait" ? 0.55 : 0.6} /> : null}
                </div>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <b className="flex items-center gap-1.5 truncate text-[13.5px] font-semibold">
                      {t.name}
                      {t.isDefault ? <StarIcon className="size-3.5 fill-caution text-caution" aria-label={c.default} /> : null}
                    </b>
                    <span className="text-xs text-muted-foreground">
                      {[t.orientation === "portrait" ? "Portrait" : "Landscape", t.backElements ? c.twoSides : null].filter(Boolean).join(" · ")}
                    </span>
                  </div>
                  {t.isPublished ? <Tag tone="info">{c.shared}</Tag> : null}
                  {canManage ? (
                    <RowMenu
                      items={[
                        { label: c.edit, onClick: () => router.push(`/students/id-cards/${t.id}/design`) },
                        !t.isDefault ? { label: c.makeDefault, onClick: () => void setDefault.submit(t.id) } : null,
                        { label: t.isPublished ? c.unpublish : c.publish, onClick: () => void publish.submit(t.id, !t.isPublished) },
                        "sep",
                        { label: c.close, danger: true, onClick: () => setClosing({ id: t.id, name: t.name }) },
                      ]}
                    />
                  ) : null}
                </div>
                {canManage ? (
                  <Link href={`/students/id-cards/${t.id}/design`} className={cn(btn.secSm, "mt-auto")}>
                    {c.edit}
                  </Link>
                ) : null}
              </div>
            );
          })
        )}
      </div>
      {adding ? <AddIdDesign onClose={() => setAdding(false)} /> : null}
      {closing ? (
        <ConfirmDialog
          title={c.closeTitle(closing.name)}
          body={c.closeBody}
          confirm={c.close}
          danger
          onClose={() => setClosing(null)}
          onConfirm={() => close.submit(closing.id)}
        />
      ) : null}
    </Card>
  );
}

function AddIdDesign({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const adopt = useAdoptTemplate();
  const clone = useCloneGalleryTemplate();
  const create = useCreateTemplate();
  const gallery = useGalleryTemplates();
  const [blankName, setBlankName] = useState("");
  const [orientation, setOrientation] = useState<"landscape" | "portrait">("landscape");
  const busy = adopt.isPending || clone.isPending || create.isPending;

  return (
    <DeskDialog
      title={c.add}
      confirm={c.newBlank}
      pending={create.isPending}
      disabled={!blankName.trim()}
      wide
      onClose={onClose}
      onSubmit={async () => {
        const row = await create.submit(blankName.trim(), orientation).catch(() => null);
        if (row) router.push(`/students/id-cards/${row.id}/design`);
      }}
    >
      <div className="grid max-h-[56vh] gap-4 overflow-y-auto pr-1">
        <div className="grid gap-2">
          <b className="text-xs font-semibold tracking-wide text-faint uppercase">{c.starters}</b>
          <div className="grid grid-cols-2 gap-2">
            {PREBUILT_TEMPLATES.map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={busy}
                onClick={() => void adopt.submit(p.id, p.name, p.data).then(onClose).catch(() => undefined)}
                className="flex flex-col items-center gap-2 rounded-[11px] border p-2.5 text-left hover:border-primary hover:bg-primary-tint/40 disabled:opacity-50"
              >
                <span className="grid h-[110px] place-items-center">
                  <IdCardPreview template={p.data} card={SAMPLE_CARD} scale={0.45} />
                </span>
                <span className="w-full">
                  <b className="block text-[13px] font-semibold">{p.name}</b>
                  <span className="block text-[11.5px] text-muted-foreground">{p.description}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
        {(gallery.data ?? []).length ? (
          <div className="grid gap-2">
            <b className="text-xs font-semibold tracking-wide text-faint uppercase">{c.gallery}</b>
            <div className="grid grid-cols-2 gap-2">
              {gallery.data!.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  disabled={busy}
                  onClick={() => void clone.submit(g.id).then(onClose).catch(() => undefined)}
                  className="flex flex-col items-center gap-2 rounded-[11px] border p-2.5 text-left hover:border-primary hover:bg-primary-tint/40 disabled:opacity-50"
                >
                  <span className="grid h-[110px] place-items-center">
                    <IdCardPreview template={{ orientation: g.orientation, canvas: g.canvas, elements: g.elements, ...(g.back ? { back: g.back } : {}) }} card={SAMPLE_CARD} scale={0.45} />
                  </span>
                  <b className="w-full text-[13px] font-semibold">{g.name}</b>
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <div className="grid gap-2 border-t pt-3">
          <b className="text-xs font-semibold tracking-wide text-faint uppercase">{c.newBlank}</b>
          <div className="grid grid-cols-[1fr_160px] gap-2">
            <Field label={c.blankName}>
              <input className={inputClass} value={blankName} onChange={(e) => setBlankName(e.target.value)} maxLength={150} />
            </Field>
            <Field label={c.shape}>
              <select className={inputClass} value={orientation} onChange={(e) => setOrientation(e.target.value as "landscape" | "portrait")}>
                <option value="landscape">{c.landscape}</option>
                <option value="portrait">{c.portrait}</option>
              </select>
            </Field>
          </div>
        </div>
      </div>
    </DeskDialog>
  );
}

/** A small picture of a report card design, drawn with the made-up student. */
function ReportThumb({ design, images = {} }: { design: (typeof REPORT_CARD_STARTERS)[number]["design"]; images?: Record<string, string> }) {
  const html = useMemo(() => renderReportCards({ ...design, pages: [design.pages[0]!] }, [sampleInput("final")], { images }).html, [design, images]);
  const scale = 0.2;
  return (
    <div className="relative shrink-0 overflow-hidden rounded border bg-white" style={{ width: 210 * MM_PX * scale, height: 297 * MM_PX * scale }}>
      <iframe title="" srcDoc={html} className="pointer-events-none absolute top-0 left-0 origin-top-left border-0" style={{ width: 210 * MM_PX, height: 297 * MM_PX, transform: `scale(${scale})` }} tabIndex={-1} />
    </div>
  );
}

function ReportDesigns() {
  const { has, schoolId } = useActiveContext();
  const designs = useReportCardDesigns();
  const remove = useRemoveDesign();
  const [picking, setPicking] = useState(false);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const canEdit = has("exam:update") && Boolean(schoolId);
  const rows = designs.data ?? [];
  useCreateParam(canEdit, (what) => {
    if (what === "report") setPicking(true);
  });

  return (
    <Card className="pb-4" >
      <div id="report" className="scroll-mt-4" />
      <CardHead
        title={c.report}
        meta={designs.data ? String(rows.length) : undefined}
        right={
          canEdit ? (
            <button type="button" className={btn.secSm} onClick={() => setPicking(true)}>
              <PlusIcon />
              {c.add}
            </button>
          ) : null
        }
      />
      <div className="grid gap-3 px-[18px] pt-3 sm:grid-cols-2 xl:grid-cols-3">
        {designs.isLoading ? (
          <Skeleton className="h-40 rounded-[12px]" />
        ) : rows.length === 0 ? (
          <p className="text-[13.5px] text-muted-foreground sm:col-span-2">{c.emptyReport}</p>
        ) : (
          rows.map((d) => (
            <div key={d.id} className="flex gap-3 rounded-[12px] border p-3 hover:border-line-strong">
              <ReportThumb design={d.design} images={d.images} />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <b className="flex items-center gap-1.5 truncate text-[13.5px] font-semibold">
                  {d.name}
                  {d.isDefault ? <StarIcon className="size-3.5 fill-caution text-caution" aria-label={c.default} /> : null}
                </b>
                <span className="text-xs text-muted-foreground">
                  {c.forClasses(d.applicableClassIds.length)} · {RC.forKinds(d.resultKinds)}
                  {d.design.pages.length > 1 ? ` · ${c.twoSides}` : ""}
                </span>
                <div className="mt-auto flex gap-1.5">
                  <Link href={`/exams/report-cards/${d.id}`} className={btn.secSm}>
                    {c.edit}
                  </Link>
                  {canEdit ? (
                    <button type="button" className={cn(btn.ghostSm, "text-danger")} onClick={() => setRemoving({ id: d.id, name: d.name })}>
                      {c.close}
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
      {picking ? (
        <DeskDialog title={c.pickStarter} body={RC.pickStarterHint} confirm={printCopy.cancel} pending={false} wide onClose={() => setPicking(false)} onSubmit={() => setPicking(false)}>
          <div className="grid max-h-[60vh] gap-2 overflow-y-auto sm:grid-cols-2">
            {REPORT_CARD_STARTERS.map((s) => (
              <Link key={s.key} href={`/exams/report-cards/new?starter=${s.key}`} className="flex gap-3 rounded-[11px] border p-2.5 hover:border-primary hover:bg-primary-tint/40">
                <ReportThumb design={s.design} />
                <span>
                  <b className="block text-[13px] font-semibold">{s.name}</b>
                  <span className="text-[11.5px] text-muted-foreground">{s.description}</span>
                </span>
              </Link>
            ))}
          </div>
        </DeskDialog>
      ) : null}
      {removing ? (
        <ConfirmDialog
          title={c.closeTitle(removing.name)}
          body={c.closeBody}
          confirm={c.close}
          danger
          onClose={() => setRemoving(null)}
          onConfirm={async () => remove.submit(removing.id)}
        />
      ) : null}
    </Card>
  );
}
