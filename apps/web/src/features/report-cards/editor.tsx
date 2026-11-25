"use client";

import { ArrowDownIcon, ArrowLeftIcon, ArrowUpIcon, Columns2Icon, ImageIcon, MinusIcon, PlusIcon, Redo2Icon, SettingsIcon, SquareIcon, TypeIcon, Undo2Icon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import type { ReportCardBlock, ReportCardDesign, ReportCardElement, SaveReportCardTemplateInput } from "@repo/contracts";
import { paperSize, renderReportCards, type RenderInput } from "@repo/contracts/report-card-render";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useClasses } from "@/features/classes/use-classes";
import { useExams, useTerms } from "@/features/exams/use-exam-workflow";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { RC } from "./copy";
import { DesignCanvas } from "./design-canvas";
import {
  BLOCK_TYPES,
  addBackPage,
  addBeside,
  addBlock,
  addElement,
  findBlock,
  findElement,
  moveBlock,
  newBlock,
  newElement,
  removeBackPage,
  removeBlock,
  removeElement,
  updateBlock,
  updateElement,
  updatePage,
  type LeafType,
  type Selection,
  type Zone,
} from "./design-state";
import { BlockProperties, ElementProperties, PageProperties, StyleProperties } from "./properties";
import { sampleInput } from "./sample";
import { useSaveDesign, useUploadDesignImage } from "./use-report-cards";

export type Draft = Omit<SaveReportCardTemplateInput, "design" | "applicableClassIds" | "resultKinds" | "isDefault"> & {
  design: ReportCardDesign;
  applicableClassIds: string[];
  resultKinds: ("exam" | "term" | "final")[];
  isDefault: boolean;
};

type Target = { kind: "exam"; examId: string } | { kind: "term"; termId: string } | { kind: "final" };
const targetValue = (t: Target) => (t.kind === "exam" ? `exam:${t.examId}` : t.kind === "term" ? `term:${t.termId}` : "final");
const targetFrom = (v: string): Target => (v.startsWith("exam:") ? { kind: "exam", examId: v.slice(5) } : v.startsWith("term:") ? { kind: "term", termId: v.slice(5) } : { kind: "final" });

const ELEMENT_ICONS = { text: TypeIcon, image: ImageIcon, line: MinusIcon, box: SquareIcon } as const;

/**
 * THE REPORT CARD EDITOR (ADR-080) — web only. Left: what to preview with and
 * the page's outline (header and footer elements, body blocks). Middle: the
 * page as it prints. Right: the selected thing's settings. Every change goes
 * on an undo stack; Save writes the whole design.
 */
export function ReportCardEditor({ initial, images: initialImages }: { initial: Draft; images: Record<string, string> }) {
  const router = useRouter();
  const { scopeArgs, academicYearId, has } = useActiveContext();
  const canEdit = has("exam:update");
  const [draft, setDraft] = useState<Draft>(initial);
  const [past, setPast] = useState<ReportCardDesign[]>([]);
  const [future, setFuture] = useState<ReportCardDesign[]>([]);
  const [dirty, setDirty] = useState(!initial.id);
  const [page, setPage] = useState(0);
  const [selection, setSelection] = useState<Selection>({ kind: "style" });
  const [images, setImages] = useState(initialImages);
  const [settingsOpen, setSettingsOpen] = useState(!initial.id);
  const save = useSaveDesign();
  const upload = useUploadDesignImage();
  const design = draft.design;

  // ---- Edits with undo
  const begin = useCallback(() => {
    setPast((p) => [...p.slice(-80), draft.design]);
    setFuture([]);
  }, [draft.design]);
  const setDesign = useCallback((next: ReportCardDesign, withUndo = true) => {
    if (withUndo) {
      setPast((p) => [...p.slice(-80), draft.design]);
      setFuture([]);
    }
    setDraft((d) => ({ ...d, design: next }));
    setDirty(true);
  }, [draft.design]);
  const undo = () => {
    const prev = past[past.length - 1];
    if (!prev) return;
    setFuture((f) => [draft.design, ...f]);
    setPast((p) => p.slice(0, -1));
    setDraft((d) => ({ ...d, design: prev }));
    setDirty(true);
  };
  const redo = () => {
    const next = future[0];
    if (!next) return;
    setPast((p) => [...p, draft.design]);
    setFuture((f) => f.slice(1));
    setDraft((d) => ({ ...d, design: next }));
    setDirty(true);
  };

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // ---- Preview data
  const classes = useClasses();
  const terms = useTerms(academicYearId);
  const exams = useExams(academicYearId);
  const [classId, setClassId] = useState<string>("");
  const [target, setTarget] = useState<Target>({ kind: "final" });
  const [studentId, setStudentId] = useState<string>("");
  const preview = trpc.exam.reportCards.preview.useQuery(
    { ...scopeArgs(), academicYearId: academicYearId ?? "", classId, target },
    { enabled: Boolean(classId && academicYearId), staleTime: 60_000, retry: false },
  );
  const inputs = useMemo(() => (classId ? ((preview.data?.inputs ?? []) as RenderInput[]) : []), [classId, preview.data]);
  const sample = useMemo(() => sampleInput(target.kind), [target.kind]);
  const input = inputs.find((i) => i.student.studentId === studentId) ?? inputs[0] ?? (classId ? null : sample);
  const classExams = useMemo(
    () => (exams.data ?? []).filter((e) => !classId || ((e as { scheduledClassIds?: string[] }).scheduledClassIds ?? []).includes(classId)),
    [exams.data, classId],
  );

  // The fit check over every card of the class (or the sample), at the design's own sizes.
  const fit = useMemo(() => {
    const all = inputs.length ? inputs : input ? [input] : [];
    if (all.length === 0) return null;
    const out = renderReportCards(design, all, { images });
    return { out, count: all.length };
  }, [design, inputs, input, images]);
  const worst = () => {
    const most = [...inputs].sort((a, b) => b.main.card.subjects.length - a.main.card.subjects.length)[0];
    if (most) setStudentId(most.student.studentId);
  };

  // ---- Selection helpers
  const { widthMm } = paperSize(design);
  const zoneWidth = widthMm - design.paper.margins.left - design.paper.margins.right;
  const p = design.pages[page] ?? design.pages[0]!;
  const selElement = selection?.kind === "element" ? findElement(design, selection) : null;
  const selBlock = selection?.kind === "block" ? findBlock(design, selection) : null;

  const addEl = (zone: Zone, type: ReportCardElement["type"]) => {
    const el = newElement(type, zoneWidth);
    setDesign(addElement(design, page, zone, el));
    setSelection({ kind: "element", page, zone, id: el.id });
  };
  const addBl = (type: LeafType) => {
    const b = newBlock(type);
    setDesign(addBlock(design, page, b, selection?.kind === "block" ? selection.id : undefined));
    setSelection({ kind: "block", page, id: b.id });
  };
  const addSide = (rowOf: string, type: LeafType) => {
    const b = newBlock(type);
    setDesign(addBeside(design, page, rowOf, b));
    const after = addBeside(design, page, rowOf, b).pages[page]!.body.find((x) => x.type === "row" && x.children.some((c) => c.id === b.id));
    if (after) setSelection({ kind: "block", page, id: after.id, childId: b.id });
  };

  const onSave = async () => {
    const out = await save.submit({ ...draft });
    if (!out) return;
    setDirty(false);
    toast.success(RC.saved);
    if (!draft.id) {
      setDraft((d) => ({ ...d, id: out.id }));
      router.replace(`/exams/report-cards/${out.id}`);
    }
  };

  const overflowText = (() => {
    if (!fit) return null;
    const bad = fit.out.overflow;
    if (bad.length === 0) return { ok: true, text: RC.fitsAll(fit.count) };
    const firstId = bad[0]!.studentId;
    const who = (inputs.find((i) => i.student.studentId === firstId) ?? input)?.student.name ?? "";
    const n = new Set(bad.map((b) => b.studentId)).size;
    return { ok: false, text: RC.overflow(n, fit.count, who, bad[0]!.neededMm, bad[0]!.availableMm) };
  })();

  return (
    <div className="flex flex-col gap-3">
      {/* Top bar */}
      <div className="flex flex-wrap items-center gap-2">
        <Link href="/exams/report-cards" className={cn(buttonVariants({ variant: "ghost", size: "sm" }))}>
          <ArrowLeftIcon data-icon="inline-start" />
          {RC.back}
        </Link>
        <h1 className="min-w-0 truncate text-lg font-semibold">{draft.name || RC.untitled}</h1>
        {draft.isDefault ? <Badge variant="secondary">{RC.defaultBadge}</Badge> : null}
        {dirty ? <span className="text-muted-foreground text-xs">{RC.unsaved}</span> : null}
        <div className="ms-auto flex items-center gap-1">
          <Button variant="ghost" size="icon-sm" aria-label={RC.undo} disabled={!past.length} onClick={undo}>
            <Undo2Icon />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label={RC.redo} disabled={!future.length} onClick={redo}>
            <Redo2Icon />
          </Button>
          <Button variant="outline" size="sm" onClick={() => setSettingsOpen(true)}>
            <SettingsIcon data-icon="inline-start" />
            {RC.settings}
          </Button>
          {canEdit ? (
            <Button size="sm" disabled={save.pending || (!dirty && Boolean(draft.id))} onClick={onSave}>
              {RC.save}
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-[260px_minmax(0,1fr)_300px]">
        {/* Left: preview pickers and the outline */}
        <aside className="flex flex-col gap-3 text-sm">
          <div className="flex flex-col gap-2 rounded-lg border p-3">
            <h3 className="text-xs font-semibold tracking-wide uppercase">{RC.previewTitle}</h3>
            <select aria-label={RC.pickClass} className="border-input bg-background h-8 rounded-md border px-2" value={classId} onChange={(e) => { setClassId(e.target.value); setStudentId(""); }}>
              <option value="">{RC.sampleStudent}</option>
              {(classes.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select aria-label={RC.pickResult} className="border-input bg-background h-8 rounded-md border px-2" value={targetValue(target)} onChange={(e) => setTarget(targetFrom(e.target.value))}>
              <option value="final">{RC.final}</option>
              {(terms.data ?? []).map((t) => (
                <option key={t.id} value={`term:${t.id}`}>
                  {t.name}
                </option>
              ))}
              {classExams.map((x) => (
                <option key={x.id} value={`exam:${x.id}`}>
                  {x.name}
                </option>
              ))}
            </select>
            {classId ? (
              <div className="flex gap-1">
                <select aria-label={RC.pickStudent} className="border-input bg-background h-8 min-w-0 flex-1 rounded-md border px-2" value={input?.student.studentId ?? ""} onChange={(e) => setStudentId(e.target.value)}>
                  {inputs.map((i) => (
                    <option key={i.student.studentId} value={i.student.studentId}>
                      {i.student.rollNumber ? `${i.student.rollNumber}. ` : ""}
                      {i.student.name}
                    </option>
                  ))}
                </select>
                <Button variant="outline" size="sm" disabled={!inputs.length} onClick={worst}>
                  {RC.worstCase}
                </Button>
              </div>
            ) : null}
            {preview.error ? <p className="text-destructive text-xs">{errorMessage(preview.error)}</p> : null}
            {classId && preview.data && inputs.length === 0 ? <p className="text-muted-foreground text-xs">{RC.noCards}</p> : null}
            {overflowText ? <p className={cn("text-xs", overflowText.ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive")}>{overflowText.text}</p> : null}
            {fit && input ? <p className="text-muted-foreground text-xs">{RC.textAt(fit.out.sizes[input.student.studentId] ?? design.style.baseSizePt)}</p> : null}
          </div>

          <div className="flex gap-1">
            {design.pages.map((_, i) => (
              <Button key={i} size="sm" variant={page === i ? "default" : "outline"} onClick={() => { setPage(i); setSelection({ kind: "page", page: i }); }}>
                {RC.pages[i]}
              </Button>
            ))}
            <Button size="sm" variant={selection?.kind === "style" ? "default" : "ghost"} className="ms-auto" onClick={() => setSelection({ kind: "style" })}>
              {RC.paperAndText}
            </Button>
          </div>

          {(["header", "body", "footer"] as const).map((zone) =>
            zone === "body" ? (
              <div key={zone} className="rounded-lg border p-2">
                <div className="mb-1 flex items-center justify-between">
                  <button type="button" className="text-xs font-semibold tracking-wide uppercase" onClick={() => setSelection({ kind: "page", page })}>
                    {RC.body}
                  </button>
                  {canEdit ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger render={<Button size="sm" variant="ghost"><PlusIcon data-icon="inline-start" />{RC.addBlock}</Button>} />
                      <DropdownMenuContent align="end">
                        {BLOCK_TYPES.map((t) => (
                          <DropdownMenuItem key={t} onClick={() => addBl(t)}>
                            <div className="flex flex-col">
                              <span>{RC.blockTitle[t]}</span>
                              <span className="text-muted-foreground text-xs">{RC.blockHint[t]}</span>
                            </div>
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : null}
                </div>
                {p.body.length === 0 ? <p className="text-muted-foreground px-1 py-2 text-xs">{RC.emptyBody}</p> : null}
                <ul className="flex flex-col gap-1">
                  {p.body.map((b, i) => (
                    <BlockItem
                      key={b.id}
                      block={b}
                      selection={selection}
                      first={i === 0}
                      last={i === p.body.length - 1}
                      canEdit={canEdit}
                      onSelect={(childId) => setSelection({ kind: "block", page, id: b.id, childId })}
                      onMove={(by) => setDesign(moveBlock(design, page, b.id, by))}
                      onAddBeside={(t) => addSide(b.id, t)}
                    />
                  ))}
                </ul>
              </div>
            ) : (
              <div key={zone} className="rounded-lg border p-2">
                <div className="mb-1 flex items-center justify-between">
                  <button type="button" className="text-xs font-semibold tracking-wide uppercase" onClick={() => setSelection({ kind: "page", page })}>
                    {zone === "header" ? RC.header : RC.footer}
                  </button>
                  {canEdit ? (
                    <div className="flex">
                      {(["text", "image", "line", "box"] as const).map((t) => {
                        const Icon = ELEMENT_ICONS[t];
                        return (
                          <Button key={t} size="icon-sm" variant="ghost" aria-label={`${RC.addElement} ${RC.elementTitle[t]}`} onClick={() => addEl(zone, t)}>
                            <Icon />
                          </Button>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
                {p[zone].elements.length === 0 ? <p className="text-muted-foreground px-1 text-xs">{RC.emptyZone}</p> : null}
                <ul className="flex max-h-48 flex-col gap-0.5 overflow-auto">
                  {p[zone].elements.map((el) => {
                    const on = selection?.kind === "element" && selection.zone === zone && selection.id === el.id;
                    return (
                      <li key={el.id}>
                        <button type="button" className={cn("w-full truncate rounded px-2 py-1 text-left", on ? "bg-primary text-primary-foreground" : "hover:bg-muted")} onClick={() => setSelection({ kind: "element", page, zone, id: el.id })}>
                          {el.type === "text" ? (el.field === "custom" ? el.text || RC.text : RC.fields[el.field]) : el.type === "image" ? RC.imageSources.find((s) => s.value === el.source)?.label : RC.elementTitle[el.type]}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ),
          )}
        </aside>

        {/* Middle: the page */}
        <main className="min-w-0">
          {input ? (
            <DesignCanvas
              design={design}
              page={page}
              input={input}
              images={images}
              selection={selection}
              onSelect={setSelection}
              onBeginChange={begin}
              onMoveElement={(zone, id, box) => setDesign(updateElement(design, page, zone, id, box), false)}
            />
          ) : (
            <div className="bg-muted/60 text-muted-foreground flex min-h-[60vh] items-center justify-center rounded-lg p-6 text-sm">{preview.isLoading ? "…" : RC.noCards}</div>
          )}
        </main>

        {/* Right: settings for what's selected */}
        <aside className={cn("flex flex-col gap-3", !canEdit && "pointer-events-none opacity-70")}>
          {selection?.kind === "element" && selElement ? (
            <ElementProperties
              el={selElement}
              upload={upload}
              onImage={(id, url) => setImages((m) => ({ ...m, [id]: url }))}
              onChange={(patch) => setDesign(updateElement(design, selection.page, selection.zone, selection.id, patch))}
              onRemove={() => {
                setDesign(removeElement(design, selection.page, selection.zone, selection.id));
                setSelection({ kind: "page", page });
              }}
            />
          ) : selection?.kind === "block" && selBlock ? (
            <BlockProperties
              block={selBlock}
              onChange={(patch) => setDesign(updateBlock(design, selection, patch))}
              onRemove={() => {
                setDesign(removeBlock(design, selection));
                setSelection({ kind: "page", page });
              }}
            />
          ) : selection?.kind === "style" ? (
            <StyleProperties design={design} onChange={(d) => setDesign(d)} />
          ) : (
            <PageProperties
              design={design}
              page={page}
              images={images}
              upload={upload}
              onImage={(id, url) => setImages((m) => ({ ...m, [id]: url }))}
              onPage={(patch) => setDesign(updatePage(design, page, patch))}
              onAddBack={() => {
                setDesign(addBackPage(design));
                setPage(1);
                setSelection({ kind: "page", page: 1 });
              }}
              onPaper={(size) => setDesign(updatePage({ ...design, paper: { ...design.paper, size: "custom", orientation: "portrait", ...size } }, page, { backgroundFit: "fill" }))}
              onRemoveBack={() => {
                setDesign(removeBackPage(design));
                setPage(0);
                setSelection({ kind: "page", page: 0 });
              }}
            />
          )}
        </aside>
      </div>

      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} draft={draft} onChange={(patch) => { setDraft((d) => ({ ...d, ...patch })); setDirty(true); }} classes={classes.data ?? []} />
    </div>
  );
}

function BlockItem({
  block,
  selection,
  first,
  last,
  canEdit,
  onSelect,
  onMove,
  onAddBeside,
}: {
  block: ReportCardBlock;
  selection: Selection;
  first: boolean;
  last: boolean;
  canEdit: boolean;
  onSelect: (childId?: string) => void;
  onMove: (by: -1 | 1) => void;
  onAddBeside: (t: LeafType) => void;
}) {
  const on = (childId?: string) => selection?.kind === "block" && selection.id === block.id && selection.childId === childId;
  const name = (b: { type: string; title?: string }) => (b.title ? `${RC.blockTitle[b.type as LeafType]}: ${b.title}` : RC.blockTitle[b.type as LeafType]);
  return (
    <li className="flex flex-col gap-0.5">
      <div className="flex items-center gap-0.5">
        <button type="button" className={cn("min-w-0 flex-1 truncate rounded px-2 py-1 text-left", on() ? "bg-primary text-primary-foreground" : "hover:bg-muted")} onClick={() => onSelect()}>
          {block.type === "row" ? (
            <span className="flex items-center gap-1">
              <Columns2Icon className="size-3.5" />
              {RC.blockTitle.row}
            </span>
          ) : (
            name(block)
          )}
        </button>
        {canEdit ? (
          <>
            <Button size="icon-sm" variant="ghost" aria-label={RC.up} disabled={first} onClick={() => onMove(-1)}>
              <ArrowUpIcon />
            </Button>
            <Button size="icon-sm" variant="ghost" aria-label={RC.down} disabled={last} onClick={() => onMove(1)}>
              <ArrowDownIcon />
            </Button>
            {block.type !== "row" || block.children.length < 3 ? (
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button size="icon-sm" variant="ghost" aria-label={RC.addBeside}><Columns2Icon /></Button>} />
                <DropdownMenuContent align="end">
                  {BLOCK_TYPES.filter((t) => t !== "spacer").map((t) => (
                    <DropdownMenuItem key={t} onClick={() => onAddBeside(t)}>
                      {RC.addBeside}: {RC.blockTitle[t]}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </>
        ) : null}
      </div>
      {block.type === "row" ? (
        <ul className="ms-4 flex flex-col gap-0.5 border-s ps-1">
          {block.children.map((c) => (
            <li key={c.id}>
              <button type="button" className={cn("w-full truncate rounded px-2 py-1 text-left", on(c.id) ? "bg-primary text-primary-foreground" : "hover:bg-muted")} onClick={() => onSelect(c.id)}>
                {name(c)}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function SettingsDialog({ open, onOpenChange, draft, onChange, classes }: { open: boolean; onOpenChange: (o: boolean) => void; draft: Draft; onChange: (patch: Partial<Draft>) => void; classes: { id: string; name: string }[] }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{RC.settings}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-4 text-sm">
          <label className="flex flex-col gap-1">
            <span className="text-muted-foreground">{RC.name}</span>
            <Input value={draft.name} onChange={(e) => onChange({ name: e.target.value })} autoFocus />
          </label>
          <label className="flex items-center justify-between gap-3">
            <span className="flex flex-col">
              <span>{RC.defaultFor}</span>
              <span className="text-muted-foreground text-xs">{RC.defaultHint}</span>
            </span>
            <Switch checked={draft.isDefault} onCheckedChange={(v) => onChange({ isDefault: Boolean(v) })} />
          </label>
          <div className="flex flex-col gap-1">
            <span>{RC.kindsTitle}</span>
            <div className="flex gap-4">
              {(["exam", "term", "final"] as const).map((k) => (
                <label key={k} className="flex items-center gap-2">
                  <Checkbox
                    checked={draft.resultKinds.includes(k)}
                    onCheckedChange={(v) => onChange({ resultKinds: (["exam", "term", "final"] as const).filter((x) => (x === k ? v : draft.resultKinds.includes(x))) })}
                  />
                  {RC.kinds[k]}
                </label>
              ))}
            </div>
            <span className="text-muted-foreground text-xs">{RC.classesHint.replace("class", "result")}</span>
          </div>
          <div className="flex flex-col gap-1">
            <span>{RC.classesTitle}</span>
            <div className="grid max-h-48 grid-cols-2 gap-1.5 overflow-auto rounded-md border p-2">
              {classes.map((c) => (
                <label key={c.id} className="flex items-center gap-2">
                  <Checkbox
                    checked={draft.applicableClassIds.includes(c.id)}
                    onCheckedChange={(v) => onChange({ applicableClassIds: v ? [...draft.applicableClassIds, c.id] : draft.applicableClassIds.filter((x) => x !== c.id) })}
                  />
                  {c.name}
                </label>
              ))}
            </div>
            <span className="text-muted-foreground text-xs">{RC.classesHint}</span>
          </div>
        </div>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)} disabled={!draft.name.trim()}>
            OK
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
