"use client";

import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowUpIcon,
  CheckCircle2Icon,
  ChevronLeftIcon,
  ChevronRightIcon,
  Columns2Icon,
  CopyIcon,
  EyeIcon,
  FileTextIcon,
  ImageIcon,
  LayersIcon,
  MinusIcon,
  PlusIcon,
  Redo2Icon,
  SettingsIcon,
  SquareIcon,
  Trash2Icon,
  TriangleAlertIcon,
  TypeIcon,
  Undo2Icon,
  UserSquareIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import type { ReportCardBlock, ReportCardDesign, ReportCardElement, ReportCardField, SaveReportCardTemplateInput } from "@repo/contracts";
import { paperSize, renderReportCards, type RenderInput } from "@repo/contracts/report-card-render";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useClasses } from "@/features/classes/use-classes";
import { useExamList, useTerms } from "@/features/exams/desk/data";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { intlLocale } from "@/lib/i18n";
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
  alignElements,
  moveBlockTo,
  reorderElement,
  moveColumn,
  newBlock,
  newElement,
  newId,
  removeBackPage,
  removeBlock,
  removeColumn,
  removeElement,
  setColumnWidths,
  updateBlock,
  updateColumn,
  updateElement,
  updatePage,
  type LeafType,
  type Selection,
  type Zone,
} from "./design-state";
import { BlockProperties, ColumnProperties, ElementProperties, PageProperties, StyleProperties } from "./properties";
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

type Panel = "add" | "layers" | "preview" | "paper";
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

/** Text fields offered first in Add; every field is in the inspector's list. */
const QUICK_FIELDS: ReportCardField[] = ["schoolName", "studentName", "classSection", "rollNumber", "admissionNumber", "resultName", "session", "dateOfBirth", "fatherName", "motherName", "issueDate", "custom"];

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

/**
 * THE REPORT CARD EDITOR (ADR-080), full screen on the web.
 * - Top: back, name, undo/redo, zoom, whether the page fits every card, save.
 * - Left rail: Add (fields, images, lines, boxes, blocks), Layers (what's on
 *   the page, in order), Preview (whose card it's drawn with), Paper (size,
 *   margins, fonts, digits).
 * - Middle: the page as it prints. Click anything on it; drag and resize the
 *   header and footer; double-click text to type.
 * - Right: the selected thing's settings.
 * Keys: Delete, Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y, Ctrl+D duplicates, arrows nudge (Shift = 5 mm), Esc.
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
  const [selection, setSelection] = useState<Selection>({ kind: "page", page: 0 });
  const [images, setImages] = useState(initialImages);
  const [settingsOpen, setSettingsOpen] = useState(!initial.id);
  const [panel, setPanel] = useState<Panel>(initial.id ? "layers" : "add");
  const [zoom, setZoom] = useState<"fit" | number>("fit");
  const [fitScale, setFitScale] = useState(1);
  const [addTo, setAddTo] = useState<Zone>("header");
  const [multi, setMulti] = useState<string[]>([]);
  // Shift-picked elements belong to the one selection; any other pick clears them.
  const select = useCallback((s: Selection) => {
    setSelection(s);
    setMulti([]);
  }, []);
  const save = useSaveDesign();
  const upload = useUploadDesignImage();
  const design = draft.design;

  // ---- Edits with undo
  const designRef = useRef(design);
  useEffect(() => {
    designRef.current = design;
  }, [design]);
  const begin = useCallback(() => {
    setPast((p) => [...p.slice(-80), designRef.current]);
    setFuture([]);
  }, []);
  const setDesign = useCallback((next: ReportCardDesign, withUndo = true) => {
    if (withUndo) {
      setPast((p) => [...p.slice(-80), designRef.current]);
      setFuture([]);
    }
    designRef.current = next;
    setDraft((d) => ({ ...d, design: next }));
    setDirty(true);
  }, []);
  const undo = useCallback(() => {
    setPast((p) => {
      const prev = p[p.length - 1];
      if (!prev) return p;
      const cur = designRef.current;
      setFuture((f) => [cur, ...f]);
      designRef.current = prev;
      setDraft((d) => ({ ...d, design: prev }));
      setDirty(true);
      return p.slice(0, -1);
    });
  }, []);
  const redo = useCallback(() => {
    setFuture((f) => {
      const next = f[0];
      if (!next) return f;
      const cur = designRef.current;
      setPast((p) => [...p, cur]);
      designRef.current = next;
      setDraft((d) => ({ ...d, design: next }));
      setDirty(true);
      return f.slice(1);
    });
  }, []);

  const draftKey = `rc-draft:${initial.id ?? "new"}`;
  const [found, setFound] = useState<{ design: ReportCardDesign; at: number } | null>(null);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(draftKey);
      if (!raw) return;
      const kept = JSON.parse(raw) as { design: ReportCardDesign; at: number };
      if (JSON.stringify(kept.design) !== JSON.stringify(initial.design)) setFound(kept);
      else localStorage.removeItem(draftKey);
    } catch {
      /* no storage: nothing to offer */
    }
    // Once, on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!dirty || found) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(draftKey, JSON.stringify({ design, at: Date.now() }));
      } catch {
        /* full or blocked: the warning on leaving still stands */
      }
    }, 800);
    return () => clearTimeout(t);
  }, [design, dirty, found, draftKey]);
  const forgetDraft = () => {
    try {
      localStorage.removeItem(draftKey);
    } catch {
      /* nothing kept */
    }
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
  const terms = useTerms();
  const exams = useExamList();
  const [classId, setClassId] = useState<string>("");
  const [target, setTarget] = useState<Target>({ kind: "final" });
  const [studentId, setStudentId] = useState<string>("");
  const preview = trpc.exam.reportCards.preview.useQuery(
    { ...scopeArgs(), academicYearId: academicYearId ?? "", classId, target },
    { enabled: Boolean(classId && academicYearId), staleTime: 60_000, retry: false },
  );
  const inputs = useMemo(() => (classId ? ((preview.data?.inputs ?? []) as RenderInput[]) : []), [classId, preview.data]);
  const { schools, schoolId } = useActiveContext();
  const logoUrl = schools.find((s) => s.id === schoolId)?.logo?.url ?? null;
  const sample = useMemo(() => {
    const s = sampleInput(target.kind);
    return { ...s, school: { ...s.school, logoUrl } };
  }, [target.kind, logoUrl]);
  const input = inputs.find((i) => i.student.studentId === studentId) ?? inputs[0] ?? (classId ? null : sample);
  const classExams = useMemo(
    () => (exams.data ?? []).filter((e) => !classId || ((e as { scheduledClassIds?: string[] }).scheduledClassIds ?? []).includes(classId)),
    [exams.data, classId],
  );
  const fit = useMemo(() => {
    const all = inputs.length ? inputs : input ? [input] : [];
    if (all.length === 0) return null;
    return { out: renderReportCards(design, all, { images }), count: all.length };
  }, [design, inputs, input, images]);

  // ---- Selection
  const { widthMm } = paperSize(design);
  const zoneWidth = widthMm - design.paper.margins.left - design.paper.margins.right;
  const p = design.pages[page] ?? design.pages[0]!;
  const selElement = selection?.kind === "element" ? findElement(design, selection) : null;
  const selBlock = selection?.kind === "block" ? findBlock(design, selection) : null;

  const addEl = (el: ReportCardElement) => {
    // Lands centred, below anything already in the zone.
    const bottom = Math.max(0, ...p[addTo].elements.map((e) => e.y + e.h));
    const placed = { ...el, x: Math.max(0, Math.round((zoneWidth - el.w) / 2)), y: Math.min(bottom + 1, Math.max(0, p[addTo].heightMm - el.h)) } as ReportCardElement;
    setDesign(addElement(design, page, addTo, placed));
    setSelection({ kind: "element", page, zone: addTo, id: placed.id });
  };
  const addField = (field: ReportCardField) => {
    const el = newElement("text", zoneWidth) as Extract<ReportCardElement, { type: "text" }>;
    const big = field === "schoolName";
    addEl({ ...el, field, text: field === "custom" ? "Your text" : "", w: big ? 120 : 70, h: big ? 9 : 6, sizePt: big ? 16 : 10, bold: big || field === "studentName", align: big ? "center" : "left" });
  };
  const addImage = (source: "logo" | "photo" | "upload") => {
    const el = newElement("image", zoneWidth) as Extract<ReportCardElement, { type: "image" }>;
    addEl({ ...el, source, ...(source === "photo" ? { w: 25, h: 30, fit: "cover" as const } : source === "upload" ? { w: 40, h: 15 } : {}) });
  };
  const addBl = (type: LeafType) => {
    const b = newBlock(type);
    setDesign(addBlock(design, page, b, selection?.kind === "block" ? selection.id : undefined));
    setSelection({ kind: "block", page, id: b.id });
  };
  const addSide = (rowOf: string, type: LeafType) => {
    const b = newBlock(type);
    const next = addBeside(design, page, rowOf, b);
    setDesign(next);
    const row = next.pages[page]!.body.find((x) => x.type === "row" && x.children.some((c) => c.id === b.id));
    if (row) setSelection({ kind: "block", page, id: row.id, childId: b.id });
  };

  const removeSelected = useCallback(() => {
    if (selection?.kind === "element") {
      setDesign(removeElement(designRef.current, selection.page, selection.zone, selection.id));
      setSelection({ kind: "page", page: selection.page });
    } else if (selection?.kind === "block" && typeof selection.column === "number") {
      setDesign(removeColumn(designRef.current, selection, selection.column));
      setSelection({ ...selection, column: undefined });
    } else if (selection?.kind === "block") {
      setDesign(removeBlock(designRef.current, selection));
      setSelection({ kind: "page", page: selection.page });
    }
  }, [selection, setDesign]);
  const duplicateSelected = useCallback(() => {
    if (selection?.kind !== "element") return;
    const el = findElement(designRef.current, selection);
    if (!el) return;
    const copy = { ...el, id: newId(el.type), x: el.x + 3, y: el.y + 3 } as ReportCardElement;
    setDesign(addElement(designRef.current, selection.page, selection.zone, copy));
    setSelection({ ...selection, id: copy.id });
  }, [selection, setDesign]);

  // ---- Keys
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || settingsOpen) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      } else if (mod && e.key.toLowerCase() === "d" && canEdit) {
        e.preventDefault();
        duplicateSelected();
      } else if ((e.key === "Delete" || e.key === "Backspace") && canEdit) {
        if (selection?.kind === "element" || selection?.kind === "block") {
          e.preventDefault();
          removeSelected();
        }
      } else if (e.key === "Escape") {
        setSelection({ kind: "page", page });
      } else if (selection?.kind === "element" && canEdit && e.key.startsWith("Arrow")) {
        e.preventDefault();
        const step = e.shiftKey ? 5 : 0.5;
        const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key] ?? [0, 0];
        let next = designRef.current;
        for (const id of [selection.id, ...multi]) {
          const el = next.pages[selection.page]?.[selection.zone].elements.find((x) => x.id === id);
          if (!el || el.locked) continue;
          next = updateElement(next, selection.page, selection.zone, id, { x: Math.max(0, el.x + d[0]!), y: Math.max(0, el.y + d[1]!) });
        }
        setDesign(next);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selection, multi, page, canEdit, settingsOpen, undo, redo, removeSelected, duplicateSelected, setDesign]);

  const onSave = async () => {
    if (!draft.name.trim()) {
      setSettingsOpen(true);
      return;
    }
    const out = await save.submit({ ...draft });
    if (!out) return;
    setDirty(false);
    forgetDraft();
    toast.success(RC.saved);
    if (!draft.id) {
      setDraft((d) => ({ ...d, id: out.id }));
      router.replace(`/exams/report-cards/${out.id}`);
    }
  };

  const badCards = useMemo(() => {
    if (!fit) return [];
    const seen = new Map<string, { studentId: string; name: string; roll: string | null; page: number; over: number }>();
    for (const o of fit.out.overflow) {
      if (seen.has(o.studentId)) continue;
      const who = (inputs.find((i) => i.student.studentId === o.studentId) ?? input)?.student;
      seen.set(o.studentId, { studentId: o.studentId, name: who?.name ?? "", roll: who?.rollNumber ?? null, page: o.page - 1, over: Math.max(0, o.neededMm - o.availableMm) });
    }
    return [...seen.values()];
  }, [fit, inputs, input]);
  const shownCut = input && fit ? fit.out.overflow.find((o) => o.studentId === input.student.studentId && o.page - 1 === page) : undefined;
  const studentIndex = input ? inputs.findIndex((i) => i.student.studentId === input.student.studentId) : -1;
  const stepStudent = (by: 1 | -1) => {
    if (!inputs.length) return;
    const next = inputs[(studentIndex + by + inputs.length) % inputs.length];
    if (next) setStudentId(next.student.studentId);
  };
  const goToCard = (studentId: string, side: number) => {
    setStudentId(studentId);
    setPage(side);
    setSelection({ kind: "page", page: side });
  };

  const fitStatus = (() => {
    if (!fit) return null;
    const bad = fit.out.overflow;
    if (bad.length === 0) return { ok: true, short: fit.count === 1 ? RC.fitsShort : RC.fitsAllShort(fit.count), long: RC.fitsAll(fit.count) };
    const who = (inputs.find((i) => i.student.studentId === bad[0]!.studentId) ?? input)?.student.name ?? "";
    const n = new Set(bad.map((b) => b.studentId)).size;
    return { ok: false, short: RC.overflowShort(n), long: RC.overflow(n, fit.count, who, bad[0]!.neededMm, bad[0]!.availableMm) };
  })();
  const shownScale = zoom === "fit" ? fitScale : zoom;
  const stepZoom = (dir: 1 | -1) => {
    const next = dir > 0 ? ZOOMS.find((z) => z > shownScale + 0.01) : [...ZOOMS].reverse().find((z) => z < shownScale - 0.01);
    setZoom(next ?? (dir > 0 ? ZOOMS[ZOOMS.length - 1]! : ZOOMS[0]!));
  };

  const inspectorTitle =
    selection?.kind === "element" && selElement
      ? RC.elementTitle[selElement.type]
      : selection?.kind === "block" && selBlock && selection.column !== undefined
        ? RC.columnTitle
        : selection?.kind === "block" && selBlock
        ? RC.blockTitle[selBlock.type as keyof typeof RC.blockTitle]
        : selection?.kind === "style"
          ? RC.paperAndText
          : page === 0
            ? RC.frontPage
            : RC.backPage;

  return (
    <div className="bg-background fixed inset-0 z-40 flex flex-col">
      {/* ---- Top bar */}
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-2">
        <Link
          href="/print/designs#report"
          className={cn(buttonVariants({ variant: "ghost", size: "sm" }))}
          onClick={(e) => {
            if (dirty && canEdit && !window.confirm(RC.leaveConfirm)) e.preventDefault();
          }}
        >
          <ArrowLeftIcon data-icon="inline-start" />
          {RC.back}
        </Link>
        <button type="button" className="hover:bg-muted max-w-64 truncate rounded px-2 py-1 text-sm font-semibold" onClick={() => setSettingsOpen(true)}>
          {draft.name || RC.untitled}
        </button>
        {draft.isDefault ? <Badge variant="secondary">{RC.defaultBadge}</Badge> : null}
        <span className="text-muted-foreground text-xs">{dirty ? RC.unsaved : draft.id ? RC.allSaved : ""}</span>

        <div className="mx-auto flex items-center gap-1">
          <IconButton label={`${RC.undo} (Ctrl+Z)`} onClick={undo} disabled={!past.length}>
            <Undo2Icon />
          </IconButton>
          <IconButton label={`${RC.redo} (Ctrl+Y)`} onClick={redo} disabled={!future.length}>
            <Redo2Icon />
          </IconButton>
          <span className="bg-border mx-1 h-5 w-px" />
          <IconButton label={RC.zoomOut} onClick={() => stepZoom(-1)}>
            <ZoomOutIcon />
          </IconButton>
          <button type="button" className="hover:bg-muted w-16 rounded py-1 text-center text-xs tabular-nums" onClick={() => setZoom(zoom === "fit" ? 1 : "fit")} title={RC.zoomToggle}>
            {zoom === "fit" ? RC.fit : `${Math.round(shownScale * 100)}%`}
          </button>
          <IconButton label={RC.zoomIn} onClick={() => stepZoom(1)}>
            <ZoomInIcon />
          </IconButton>
        </div>

        {fitStatus?.ok ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <span className="flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2Icon className="size-3.5" />
                  {fitStatus.short}
                </span>
              }
            />
            <TooltipContent className="max-w-xs">{fitStatus.long}</TooltipContent>
          </Tooltip>
        ) : fitStatus ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <button type="button" className="bg-destructive/10 text-destructive hover:bg-destructive/15 flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium">
                  <TriangleAlertIcon className="size-3.5" />
                  {fitStatus.short}
                </button>
              }
            />
            <DropdownMenuContent align="end" className="w-72">
              <DropdownMenuGroup>
                <DropdownMenuLabel>{RC.dontFitTitle}</DropdownMenuLabel>
                {badCards.slice(0, 30).map((b) => (
                  <DropdownMenuItem key={b.studentId} onClick={() => goToCard(b.studentId, b.page)}>
                    <span className="min-w-0 flex-1 truncate">
                      {b.roll ? `${b.roll}. ` : ""}
                      {b.name}
                    </span>
                    <span className="text-muted-foreground text-xs tabular-nums">{RC.overBy(b.over, design.pages.length > 1 ? (RC.pages[b.page] ?? null) : null)}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        <Button variant="ghost" size="sm" onClick={() => setSettingsOpen(true)}>
          <SettingsIcon data-icon="inline-start" />
          {RC.settings}
        </Button>
        {canEdit ? (
          <Button size="sm" disabled={save.pending || (!dirty && Boolean(draft.id))} onClick={onSave}>
            {RC.save}
          </Button>
        ) : null}
      </header>

      <div className="flex min-h-0 flex-1">
        {/* ---- Rail */}
        <nav className="flex w-16 shrink-0 flex-col items-center gap-1 border-r py-2" aria-label={RC.panels}>
          {(
            [
              ["add", PlusIcon, RC.addTab],
              ["layers", LayersIcon, RC.layersTab],
              ["preview", EyeIcon, RC.previewTab],
              ["paper", FileTextIcon, RC.paperTab],
            ] as const
          ).map(([key, Icon, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={panel === key}
              className={cn("flex w-14 flex-col items-center gap-0.5 rounded-md py-1.5 text-[10px]", panel === key ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted")}
              onClick={() => {
                setPanel(key);
                if (key === "paper") setSelection({ kind: "style" });
              }}
            >
              <Icon className="size-5" />
              {label}
            </button>
          ))}
        </nav>

        {/* ---- Panel */}
        <aside className="flex w-72 shrink-0 flex-col overflow-y-auto border-r p-3 text-sm">
          {panel === "add" ? (
            <div className="flex flex-col gap-4">
              <div className="bg-muted flex rounded-md p-0.5 text-xs">
                {(["header", "footer"] as const).map((z) => (
                  <button key={z} type="button" className={cn("flex-1 rounded py-1", addTo === z ? "bg-background font-medium shadow-sm" : "text-muted-foreground")} onClick={() => setAddTo(z)}>
                    {RC.addTo(z === "header" ? RC.header : RC.footer)}
                  </button>
                ))}
              </div>
              <PanelGroup title={RC.fieldsGroup}>
                <div className="grid grid-cols-2 gap-1">
                  {QUICK_FIELDS.map((f) => (
                    <AddTile key={f} icon={<TypeIcon />} label={f === "custom" ? RC.ownText : (RC.fieldsShort[f] ?? RC.fields[f])} onClick={() => addField(f)} disabled={!canEdit} />
                  ))}
                </div>
              </PanelGroup>
              <PanelGroup title={RC.picturesGroup}>
                <div className="grid grid-cols-2 gap-1">
                  <AddTile icon={<ImageIcon />} label={RC.logoTile} onClick={() => addImage("logo")} disabled={!canEdit} />
                  <AddTile icon={<UserSquareIcon />} label={RC.photoTile} onClick={() => addImage("photo")} disabled={!canEdit} />
                  <AddTile icon={<ImageIcon />} label={RC.signatureTile} onClick={() => addImage("upload")} disabled={!canEdit} />
                  <AddTile icon={<MinusIcon />} label={RC.elementTitle.line} onClick={() => addEl(newElement("line", zoneWidth))} disabled={!canEdit} />
                  <AddTile icon={<SquareIcon />} label={RC.elementTitle.box} onClick={() => addEl(newElement("box", zoneWidth))} disabled={!canEdit} />
                </div>
              </PanelGroup>
              <PanelGroup title={RC.blocksGroup} hint={RC.blocksHint}>
                <div className="flex flex-col gap-1">
                  {BLOCK_TYPES.map((t) => (
                    <button key={t} type="button" disabled={!canEdit} className="hover:bg-muted flex flex-col rounded-md border px-2.5 py-1.5 text-left disabled:opacity-50" onClick={() => addBl(t)}>
                      <span className="font-medium">{RC.blockTitle[t]}</span>
                      <span className="text-muted-foreground text-xs">{RC.blockHint[t]}</span>
                    </button>
                  ))}
                </div>
              </PanelGroup>
            </div>
          ) : null}

          {panel === "layers" ? (
            <div className="flex flex-col gap-3">
              <LayerZone title={RC.header} items={p.header.elements} zone="header" page={page} selection={selection} onSelect={setSelection} />
              <div>
                <h3 className="text-muted-foreground mb-1 text-xs font-semibold tracking-wide uppercase">{RC.body}</h3>
                {p.body.length === 0 ? <p className="text-muted-foreground text-xs">{RC.emptyBody}</p> : null}
                <ul className="flex flex-col gap-0.5">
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
              <LayerZone title={RC.footer} items={p.footer.elements} zone="footer" page={page} selection={selection} onSelect={setSelection} />
            </div>
          ) : null}

          {panel === "preview" ? (
            <div className="flex flex-col gap-2">
              <p className="text-muted-foreground text-xs">{RC.previewHint}</p>
              <label className="flex flex-col gap-1">
                <span className="text-muted-foreground text-xs">{RC.pickClass}</span>
                <select
                  className="border-input bg-background h-8 rounded-md border px-2"
                  value={classId}
                  onChange={(e) => {
                    setClassId(e.target.value);
                    setStudentId("");
                  }}
                >
                  <option value="">{RC.sampleStudent}</option>
                  {(classes.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-muted-foreground text-xs">{RC.pickResult}</span>
                <select className="border-input bg-background h-8 rounded-md border px-2" value={targetValue(target)} onChange={(e) => setTarget(targetFrom(e.target.value))}>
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
              </label>
              {classId ? (
                <>
                  <label className="flex flex-col gap-1">
                    <span className="text-muted-foreground text-xs">{RC.pickStudent}</span>
                    <select className="border-input bg-background h-8 rounded-md border px-2" value={input?.student.studentId ?? ""} onChange={(e) => setStudentId(e.target.value)}>
                      {inputs.map((i) => (
                        <option key={i.student.studentId} value={i.student.studentId}>
                          {i.student.rollNumber ? `${i.student.rollNumber}. ` : ""}
                          {i.student.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!inputs.length}
                    onClick={() => {
                      const most = [...inputs].sort((a, b) => b.main.card.subjects.length - a.main.card.subjects.length)[0];
                      if (most) setStudentId(most.student.studentId);
                    }}
                  >
                    {RC.worstCase}
                  </Button>
                </>
              ) : null}
              {preview.isFetching ? <p className="text-muted-foreground text-xs">…</p> : null}
              {preview.error ? <p className="text-destructive text-xs">{errorMessage(preview.error)}</p> : null}
              {classId && preview.data && inputs.length === 0 ? <p className="text-muted-foreground text-xs">{RC.noCards}</p> : null}
              {fitStatus ? <p className={cn("text-xs", fitStatus.ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive")}>{fitStatus.long}</p> : null}
              {fit && input ? <p className="text-muted-foreground text-xs">{RC.textAt(fit.out.sizes[input.student.studentId] ?? design.style.baseSizePt)}</p> : null}
            </div>
          ) : null}

          {panel === "paper" ? <StyleProperties design={design} onChange={(d) => setDesign(d)} /> : null}
        </aside>

        {/* ---- Canvas */}
        <main className="bg-muted/70 relative min-w-0 flex-1">
          {input ? (
            <DesignCanvas
              design={design}
              page={page}
              input={input}
              images={images}
              selection={selection}
              zoom={zoom}
              canEdit={canEdit}
              onFitScale={setFitScale}
              onSelect={(s) => {
                select(s);
                if (s?.kind === "element" || s?.kind === "block") setPanel((cur) => (cur === "paper" ? "layers" : cur));
              }}
              onBeginChange={begin}
              onMoveElement={(zone, id, box) => setDesign(updateElement(designRef.current, page, zone, id, box), false)}
              onEditText={(zone, id, text) => setDesign(updateElement(designRef.current, page, zone, id, { text }))}
              onColumnWidths={(sel, sub, cols) => setDesign(setColumnWidths(designRef.current, sel, sub, cols), false)}
              onColumnLabel={(sel, index, label) => setDesign(updateColumn(designRef.current, sel, index, { label }))}
              onMoveBlockTo={(id, to) => setDesign(moveBlockTo(designRef.current, page, id, to), false)}
              multi={multi}
              onToggleMulti={(_zone, id) => setMulti((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))}
              onPatchElement={(zone, id, patch) => setDesign(updateElement(designRef.current, page, zone, id, patch))}
              onAlign={(zone, ids, how) => setDesign(alignElements(designRef.current, page, zone, ids, how))}
              onElementAction={(zone, id, action) => {
                const d = designRef.current;
                if (action === "delete") {
                  setDesign(removeElement(d, page, zone, id));
                  select({ kind: "page", page });
                } else if (action === "duplicate") {
                  const el = d.pages[page]?.[zone].elements.find((x) => x.id === id);
                  if (!el) return;
                  const copy = { ...el, id: newId(el.type), x: el.x + 3, y: el.y + 3, locked: undefined } as ReportCardElement;
                  setDesign(addElement(d, page, zone, copy));
                  select({ kind: "element", page, zone, id: copy.id });
                } else setDesign(reorderElement(d, page, zone, id, action === "forward" ? 1 : -1));
              }}
              onBlockAction={(sel, action) => {
                if (action === "delete") {
                  setDesign(removeBlock(designRef.current, sel));
                  setSelection({ kind: "page", page });
                } else setDesign(moveBlock(designRef.current, page, sel.id, action === "up" ? -1 : 1));
              }}
            />
          ) : (
            <div className="text-muted-foreground flex h-full items-center justify-center text-sm">{preview.isLoading ? "…" : RC.noCards}</div>
          )}
          {found ? (
            <div className="bg-background absolute top-3 right-3 z-20 flex max-w-sm flex-col gap-2 rounded-lg border p-3 text-xs shadow-md">
              <p>{RC.draftFound(new Date(found.at).toLocaleString(intlLocale))}</p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() => {
                    setDesign(found.design);
                    setFound(null);
                  }}
                >
                  {RC.restore}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    forgetDraft();
                    setFound(null);
                  }}
                >
                  {RC.discard}
                </Button>
              </div>
            </div>
          ) : null}
          {input && inputs.length > 1 ? (
            <div className="bg-background/95 absolute top-3 left-3 flex items-center gap-0.5 rounded-full border p-0.5 text-xs shadow-sm">
              <IconButton label={RC.prevStudent} onClick={() => stepStudent(-1)}>
                <ChevronLeftIcon />
              </IconButton>
              <span className="max-w-48 truncate px-1 tabular-nums" title={RC.previewOf}>
                {input.student.rollNumber ? `${input.student.rollNumber}. ` : ""}
                {input.student.name}
                <span className="text-muted-foreground"> · {studentIndex + 1}/{inputs.length}</span>
              </span>
              <IconButton label={RC.nextStudent} onClick={() => stepStudent(1)}>
                <ChevronRightIcon />
              </IconButton>
            </div>
          ) : null}
          {shownCut ? (
            <div className="border-destructive/30 bg-background/95 text-destructive absolute bottom-16 left-1/2 flex max-w-md -translate-x-1/2 items-start gap-2 rounded-lg border px-3 py-2 text-xs shadow-sm">
              <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
              <span>{RC.cutBanner(shownCut.neededMm, shownCut.availableMm)}</span>
            </div>
          ) : null}
          {/* Sides */}
          <div className="bg-background absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border p-1 shadow-sm">
            {design.pages.map((_, i) => (
              <button
                key={i}
                type="button"
                className={cn("rounded-full px-3 py-1 text-xs", page === i ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
                onClick={() => {
                  setPage(i);
                  setSelection({ kind: "page", page: i });
                }}
              >
                {RC.pages[i]}
              </button>
            ))}
            {canEdit && design.pages.length < 2 ? (
              <button
                type="button"
                className="text-muted-foreground hover:bg-muted rounded-full px-3 py-1 text-xs"
                onClick={() => {
                  setDesign(addBackPage(design));
                  setPage(1);
                  setSelection({ kind: "page", page: 1 });
                }}
              >
                + {RC.pages[1]}
              </button>
            ) : null}
          </div>
        </main>

        {/* ---- Inspector */}
        <aside className={cn("flex w-80 shrink-0 flex-col border-l", !canEdit && "pointer-events-none opacity-70")}>
          <div className="flex h-11 shrink-0 items-center gap-1 border-b px-3">
            <h2 className="flex-1 truncate text-sm font-semibold">{inspectorTitle}</h2>
            {selection?.kind === "element" ? (
              <IconButton label={`${RC.duplicate} (Ctrl+D)`} onClick={duplicateSelected}>
                <CopyIcon />
              </IconButton>
            ) : null}
            {selection?.kind === "element" || selection?.kind === "block" ? (
              <IconButton label={`${RC.remove} (Delete)`} onClick={removeSelected}>
                <Trash2Icon />
              </IconButton>
            ) : null}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {selection?.kind === "element" && selElement ? (
              <ElementProperties
                el={selElement}
                upload={upload}
                onImage={(id, url) => setImages((m) => ({ ...m, [id]: url }))}
                onChange={(patch) => setDesign(updateElement(design, selection.page, selection.zone, selection.id, patch))}
              />
            ) : selection?.kind === "block" && selBlock?.type === "marks" && selection.column !== undefined ? (
              <ColumnProperties
                block={selBlock}
                column={selection.column}
                onBack={() => setSelection({ ...selection, column: undefined })}
                onBlock={(patch) => setDesign(updateBlock(design, selection, patch))}
                onColumn={(patch) => typeof selection.column === "number" && setDesign(updateColumn(design, selection, selection.column, patch))}
                onMove={(by) => {
                  if (typeof selection.column !== "number") return;
                  setDesign(moveColumn(design, selection, selection.column, by));
                  setSelection({ ...selection, column: Math.max(0, Math.min(selBlock.columns.length - 1, selection.column + by)) });
                }}
                onRemove={removeSelected}
              />
            ) : selection?.kind === "block" && selBlock ? (
              <BlockProperties block={selBlock} onChange={(patch) => setDesign(updateBlock(design, selection, patch))} />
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
                onPaper={(size) => setDesign(updatePage({ ...design, paper: { ...design.paper, size: "custom", orientation: "portrait", ...size } }, page, { backgroundFit: "fill" }))}
                onPaperReset={() => setDesign({ ...design, paper: { ...design.paper, size: "A4", orientation: "portrait" } })}
                onAddBack={() => {
                  setDesign(addBackPage(design));
                  setPage(1);
                  setSelection({ kind: "page", page: 1 });
                }}
                onRemoveBack={() => {
                  setDesign(removeBackPage(design));
                  setPage(0);
                  setSelection({ kind: "page", page: 0 });
                }}
              />
            )}
          </div>
        </aside>
      </div>

      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        draft={draft}
        onChange={(patch) => {
          setDraft((d) => ({ ...d, ...patch }));
          setDirty(true);
        }}
        classes={classes.data ?? []}
      />
    </div>
  );
}

function IconButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={label} disabled={disabled} onClick={onClick}>
            {children}
          </Button>
        }
      />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function PanelGroup({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">{title}</h3>
      {hint ? <p className="text-muted-foreground -mt-1 text-xs">{hint}</p> : null}
      {children}
    </section>
  );
}

function AddTile({ icon, label, onClick, disabled }: { icon: ReactNode; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} className="hover:bg-muted flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-left text-xs disabled:opacity-50 [&_svg]:size-3.5 [&_svg]:shrink-0">
      {icon}
      <span className="truncate">{label}</span>
    </button>
  );
}

function LayerZone({ title, items, zone, page, selection, onSelect }: { title: string; items: ReportCardElement[]; zone: Zone; page: number; selection: Selection; onSelect: (s: Selection) => void }) {
  return (
    <div>
      <h3 className="text-muted-foreground mb-1 text-xs font-semibold tracking-wide uppercase">{title}</h3>
      {items.length === 0 ? <p className="text-muted-foreground text-xs">{RC.emptyZone}</p> : null}
      <ul className="flex flex-col gap-0.5">
        {items.map((el) => {
          const on = selection?.kind === "element" && selection.zone === zone && selection.id === el.id;
          const Icon = el.type === "text" ? TypeIcon : el.type === "image" ? ImageIcon : el.type === "line" ? MinusIcon : SquareIcon;
          return (
            <li key={el.id}>
              <button type="button" className={cn("flex w-full items-center gap-2 truncate rounded px-2 py-1 text-left", on ? "bg-primary text-primary-foreground" : "hover:bg-muted")} onClick={() => onSelect({ kind: "element", page, zone, id: el.id })}>
                <Icon className="size-3.5 shrink-0 opacity-70" />
                <span className="truncate">{el.type === "text" ? (el.field === "custom" ? el.text || RC.text : RC.fields[el.field]) : el.type === "image" ? RC.imageSources.find((s) => s.value === el.source)?.label : RC.elementTitle[el.type]}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function BlockItem({ block, selection, first, last, canEdit, onSelect, onMove, onAddBeside }: { block: ReportCardBlock; selection: Selection; first: boolean; last: boolean; canEdit: boolean; onSelect: (childId?: string) => void; onMove: (by: -1 | 1) => void; onAddBeside: (t: LeafType) => void }) {
  const [beside, setBeside] = useState(false);
  const on = (childId?: string) => selection?.kind === "block" && selection.id === block.id && selection.childId === childId;
  const name = (b: { type: string; title?: string }) => (b.title ? `${RC.blockTitle[b.type as LeafType]}: ${b.title}` : RC.blockTitle[b.type as LeafType]);
  return (
    <li className="flex flex-col gap-0.5">
      <div className="group flex items-center gap-0.5">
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
          <span className="flex opacity-0 group-hover:opacity-100 focus-within:opacity-100">
            <Button size="icon-sm" variant="ghost" aria-label={RC.up} disabled={first} onClick={() => onMove(-1)}>
              <ArrowUpIcon />
            </Button>
            <Button size="icon-sm" variant="ghost" aria-label={RC.down} disabled={last} onClick={() => onMove(1)}>
              <ArrowDownIcon />
            </Button>
            {block.type !== "row" || block.children.length < 3 ? (
              <Button size="icon-sm" variant="ghost" aria-label={RC.addBeside} onClick={() => setBeside((v) => !v)}>
                <Columns2Icon />
              </Button>
            ) : null}
          </span>
        ) : null}
      </div>
      {beside ? (
        <div className="ms-2 flex flex-wrap gap-1 rounded-md border p-1.5">
          <span className="text-muted-foreground w-full text-xs">{RC.addBeside}</span>
          {BLOCK_TYPES.filter((t) => t !== "spacer").map((t) => (
            <button
              key={t}
              type="button"
              className="hover:bg-muted rounded border px-1.5 py-0.5 text-xs"
              onClick={() => {
                onAddBeside(t);
                setBeside(false);
              }}
            >
              {RC.blockTitle[t]}
            </button>
          ))}
        </div>
      ) : null}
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
                  <Checkbox checked={draft.resultKinds.includes(k)} onCheckedChange={(v) => onChange({ resultKinds: (["exam", "term", "final"] as const).filter((x) => (x === k ? v : draft.resultKinds.includes(x))) })} />
                  {RC.kinds[k]}
                </label>
              ))}
            </div>
            <span className="text-muted-foreground text-xs">{RC.kindsHint}</span>
          </div>
          <div className="flex flex-col gap-1">
            <span>{RC.classesTitle}</span>
            <div className="grid max-h-48 grid-cols-2 gap-1.5 overflow-auto rounded-md border p-2">
              {classes.map((c) => (
                <label key={c.id} className="flex items-center gap-2">
                  <Checkbox checked={draft.applicableClassIds.includes(c.id)} onCheckedChange={(v) => onChange({ applicableClassIds: v ? [...draft.applicableClassIds, c.id] : draft.applicableClassIds.filter((x) => x !== c.id) })} />
                  {c.name}
                </label>
              ))}
            </div>
            <span className="text-muted-foreground text-xs">{RC.classesHint}</span>
          </div>
        </div>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)} disabled={!draft.name.trim()}>
            {RC.done}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
