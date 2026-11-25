"use client";

import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon, UploadIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import {
  REPORT_CARD_COLUMNS,
  REPORT_CARD_FIELDS,
  REPORT_CARD_FONTS,
  REPORT_CARD_SUMMARY,
  type ReportCardColumn,
  type ReportCardDesign,
  type ReportCardElement,
  type ReportCardLeafBlock,
  type ReportCardBlock,
} from "@repo/contracts";
import { paperSize } from "@repo/contracts/report-card-render";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import { RC } from "./copy";
import { Choice, ColorField, NumberField, Row, Section, TextField, Toggle } from "./fields";

type Upload = (file: File, maxEdge?: number) => Promise<{ id: string; url: string } | null>;

function UploadButton({ label, onFile }: { label: string; onFile: (file: File) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => ref.current?.click()}>
        <UploadIcon data-icon="inline-start" />
        {label}
      </Button>
      <input
        ref={ref}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.target.value = "";
        }}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Elements
// ---------------------------------------------------------------------------

export function ElementProperties({ el, onChange, upload, onImage }: { el: ReportCardElement; onChange: (patch: Partial<ReportCardElement>) => void; upload: Upload; onImage: (id: string, url: string) => void }) {
  return (
    <div className="flex flex-col gap-3">
      <Section title={RC.elementTitle[el.type]}>
        {el.type === "text" ? (
          <>
            <Choice label={RC.show} value={el.field} options={REPORT_CARD_FIELDS.map((f) => ({ value: f, label: RC.fields[f] }))} onChange={(field) => onChange({ field })} />
            <TextField label={el.field === "custom" ? RC.text : RC.labelBefore} value={el.text} onChange={(text) => onChange({ text })} />
            <NumberField label={RC.size} value={el.sizePt} step={0.5} min={4} max={48} suffix="pt" onChange={(sizePt) => onChange({ sizePt })} />
            <Toggle label={RC.bold} value={el.bold} onChange={(bold) => onChange({ bold })} />
            <Toggle label={RC.italic} value={el.italic} onChange={(italic) => onChange({ italic })} />
            <Choice label={RC.align} value={el.align} options={RC.aligns} onChange={(align) => onChange({ align })} />
            <ColorField label={RC.colour} value={el.color ?? null} allowNone onChange={(color) => onChange({ color: color ?? undefined })} />
          </>
        ) : null}
        {el.type === "image" ? (
          <>
            <Choice label={RC.show} value={el.source} options={RC.imageSources} onChange={(source) => onChange({ source })} />
            {el.source === "upload" ? (
              <Row label={RC.image}>
                <UploadButton
                  label={el.assetId ? RC.replace : RC.upload}
                  onFile={async (file) => {
                    const up = await upload(file);
                    if (up) {
                      onImage(up.id, up.url);
                      onChange({ assetId: up.id });
                    }
                  }}
                />
              </Row>
            ) : null}
            <Choice label={RC.fit} value={el.fit} options={RC.fits} onChange={(fit) => onChange({ fit })} />
            <NumberField label={RC.rounding} value={el.radiusMm} suffix="mm" onChange={(radiusMm) => onChange({ radiusMm })} />
          </>
        ) : null}
        {el.type === "line" ? (
          <>
            <NumberField label={RC.thickness} value={el.thicknessPt} step={0.25} min={0.25} max={6} suffix="pt" onChange={(thicknessPt) => onChange({ thicknessPt })} />
            <ColorField label={RC.colour} value={el.color ?? null} allowNone onChange={(color) => onChange({ color: color ?? undefined })} />
          </>
        ) : null}
        {el.type === "box" ? (
          <>
            <NumberField label={RC.border} value={el.borderPt} step={0.25} max={6} suffix="pt" onChange={(borderPt) => onChange({ borderPt })} />
            <ColorField label={RC.borderColour} value={el.color ?? null} allowNone onChange={(color) => onChange({ color: color ?? undefined })} />
            <ColorField label={RC.fill} value={el.fill ?? null} allowNone onChange={(fill) => onChange({ fill })} />
            <NumberField label={RC.rounding} value={el.radiusMm} suffix="mm" onChange={(radiusMm) => onChange({ radiusMm })} />
          </>
        ) : null}
      </Section>
      <Section title={RC.position} folded>
        <div className="grid grid-cols-2 gap-x-3 gap-y-2">
          <NumberField label="X" value={el.x} suffix="mm" onChange={(x) => onChange({ x })} />
          <NumberField label="Y" value={el.y} suffix="mm" onChange={(y) => onChange({ y })} />
          <NumberField label={RC.width} value={el.w} suffix="mm" onChange={(w) => onChange({ w })} />
          <NumberField label={RC.height} value={el.h} suffix="mm" onChange={(h) => onChange({ h })} />
        </div>
      </Section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------

const resultValue = (r: Extract<ReportCardLeafBlock, { type: "marks" }>["result"]) => (r.kind === "term" ? `term-${r.position}` : r.kind);
const resultFrom = (v: string): Extract<ReportCardLeafBlock, { type: "marks" }>["result"] =>
  v.startsWith("term-") ? { kind: "term", position: Number(v.slice(5)) } : v === "final" ? { kind: "final" } : { kind: "this" };

function ColumnsEditor({ columns, onChange }: { columns: ReportCardColumn[]; onChange: (c: ReportCardColumn[]) => void }) {
  const set = (i: number, patch: Partial<ReportCardColumn>) => onChange(columns.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (j < 0 || j >= columns.length) return;
    const next = [...columns];
    [next[i], next[j]] = [next[j]!, next[i]!];
    onChange(next);
  };
  return (
    <div className="flex flex-col gap-2">
      {columns.map((c, i) => (
        <div key={i} className="flex flex-col gap-1 rounded-md border p-2">
          <div className="flex items-center gap-1">
            <select
              aria-label={RC.column}
              className="border-input bg-background h-8 min-w-0 flex-1 rounded-md border px-2 text-sm"
              value={c.kind}
              onChange={(e) => set(i, { kind: e.target.value as ReportCardColumn["kind"] })}
            >
              {REPORT_CARD_COLUMNS.map((k) => (
                <option key={k} value={k}>
                  {RC.columns[k]}
                </option>
              ))}
            </select>
            <Button type="button" size="icon-sm" variant="ghost" aria-label={RC.up} onClick={() => move(i, -1)}>
              <ArrowUpIcon />
            </Button>
            <Button type="button" size="icon-sm" variant="ghost" aria-label={RC.down} onClick={() => move(i, 1)}>
              <ArrowDownIcon />
            </Button>
            <Button type="button" size="icon-sm" variant="ghost" aria-label={RC.remove} disabled={columns.length === 1} onClick={() => onChange(columns.filter((_, j) => j !== i))}>
              <XIcon />
            </Button>
          </div>
          {c.kind !== "sources" && c.kind !== "terms" ? (
            <input
              className="border-input bg-background h-7 rounded-md border px-2 text-xs"
              placeholder={RC.headingPlaceholder}
              value={c.label}
              onChange={(e) => set(i, { label: e.target.value })}
            />
          ) : (
            <p className="text-muted-foreground text-xs">{RC.columnHints[c.kind]}</p>
          )}
        </div>
      ))}
      {columns.length < 16 ? (
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...columns, { kind: "marks", label: "" }])}>
          <PlusIcon data-icon="inline-start" />
          {RC.addColumn}
        </Button>
      ) : null}
    </div>
  );
}

/** One column of a marks table, picked on the page. */
export function ColumnProperties({
  block,
  column,
  onBack,
  onBlock,
  onColumn,
  onMove,
  onRemove,
}: {
  block: Extract<ReportCardLeafBlock, { type: "marks" }>;
  column: number | "sub";
  onBack: () => void;
  onBlock: (patch: Partial<ReportCardLeafBlock>) => void;
  onColumn: (patch: Partial<ReportCardColumn>) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const c = column === "sub" ? null : block.columns[column];
  const width = column === "sub" ? block.subjectWidthPct : c?.widthPct;
  const setWidth = (n: number | null) => (column === "sub" ? onBlock({ subjectWidthPct: n } as Partial<ReportCardLeafBlock>) : onColumn({ widthPct: n }));
  return (
    <div className="flex flex-col gap-3">
      <button type="button" className="text-muted-foreground hover:text-foreground flex items-center gap-1 self-start text-xs" onClick={onBack}>
        <ArrowUpIcon className="size-3.5 -rotate-90" />
        {RC.backToTable}
      </button>
      <Section title={column === "sub" ? RC.subjectColumn : c ? c.label || RC.columns[c.kind] : RC.column}>
        {c ? (
          <>
            <Choice label={RC.shows} value={c.kind} options={REPORT_CARD_COLUMNS.map((k) => ({ value: k, label: RC.columns[k] }))} onChange={(kind) => onColumn({ kind })} />
            {c.kind !== "sources" && c.kind !== "terms" ? (
              <TextField label={RC.heading} value={c.label} placeholder={RC.headingPlaceholder} onChange={(label) => onColumn({ label })} />
            ) : (
              <p className="text-muted-foreground text-xs">{RC.columnHints[c.kind]}</p>
            )}
          </>
        ) : (
          <Toggle label={RC.subjectNames} value={block.showSubjectNames} onChange={(showSubjectNames) => onBlock({ showSubjectNames } as Partial<ReportCardLeafBlock>)} />
        )}
        <Row label={RC.width}>
          {width ? (
            <button type="button" className="text-muted-foreground hover:text-foreground text-xs underline" onClick={() => setWidth(null)}>
              {RC.auto}
            </button>
          ) : (
            <span className="text-muted-foreground text-xs">{RC.auto}</span>
          )}
          <input
            type="number"
            aria-label={RC.width}
            className="border-input bg-background h-8 w-16 rounded-md border px-2 text-right text-sm"
            value={width ?? ""}
            placeholder="—"
            min={MIN_PCT}
            max={90}
            onChange={(e) => setWidth(e.target.value === "" ? null : Math.max(MIN_PCT, Math.min(90, Number(e.target.value))))}
          />
          <span className="text-muted-foreground w-4 text-xs">%</span>
        </Row>
        <p className="text-muted-foreground text-xs">{RC.widthHint}</p>
      </Section>
      {c ? (
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" className="flex-1" disabled={column === 0} onClick={() => onMove(-1)}>
            <ArrowUpIcon data-icon="inline-start" className="-rotate-90" />
            {RC.moveLeft}
          </Button>
          <Button type="button" variant="outline" size="sm" className="flex-1" disabled={column === block.columns.length - 1} onClick={() => onMove(1)}>
            {RC.moveRight}
            <ArrowUpIcon data-icon="inline-end" className="rotate-90" />
          </Button>
        </div>
      ) : null}
      {c ? (
        <Button type="button" variant="outline" size="sm" className="text-destructive" disabled={block.columns.length < 2} onClick={onRemove}>
          <Trash2Icon data-icon="inline-start" />
          {RC.removeColumn}
        </Button>
      ) : null}
    </div>
  );
}

const MIN_PCT = 4;

export function BlockProperties({ block, onChange }: { block: ReportCardBlock | ReportCardLeafBlock; onChange: (patch: Partial<ReportCardLeafBlock> | Partial<ReportCardBlock>) => void }) {
  return (
    <div className="flex flex-col gap-3">
      <Section title={RC.blockTitle[block.type]}>
        {block.type === "marks" ? (
          <>
            <TextField label={RC.heading} value={block.title} placeholder={RC.noHeading} onChange={(title) => onChange({ title })} />
            <Choice label={RC.resultShown} value={resultValue(block.result)} options={RC.results} onChange={(v) => onChange({ result: resultFrom(v) })} />
            <Choice label={RC.subjects} value={block.subjects} options={RC.subjectSets} onChange={(subjects) => onChange({ subjects })} />
          </>
        ) : null}
        {block.type === "summary" ? (
          <>
            <Choice label={RC.layout} value={block.layout} options={RC.summaryLayouts} onChange={(layout) => onChange({ layout })} />
            <div className="grid grid-cols-2 gap-1.5">
              {REPORT_CARD_SUMMARY.map((f) => (
                <label key={f} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={block.fields.includes(f)}
                    onCheckedChange={(on) => {
                      const fields = on ? [...block.fields, f] : block.fields.filter((x) => x !== f);
                      if (fields.length) onChange({ fields: REPORT_CARD_SUMMARY.filter((x) => fields.includes(x)) });
                    }}
                  />
                  {RC.summary[f]}
                </label>
              ))}
            </div>
          </>
        ) : null}
        {block.type === "attendance" ? <TextField label={RC.label} value={block.label} onChange={(label) => onChange({ label })} /> : null}
        {block.type === "remarks" ? (
          <>
            <TextField label={RC.label} value={block.label} onChange={(label) => onChange({ label })} />
            <NumberField label={RC.blankLines} value={block.lines} step={1} min={1} max={6} onChange={(lines) => onChange({ lines })} />
          </>
        ) : null}
        {block.type === "gradeKey" ? <TextField label={RC.heading} value={block.title} onChange={(title) => onChange({ title })} /> : null}
        {block.type === "text" ? (
          <>
            <Textarea rows={4} value={block.text} onChange={(e) => onChange({ text: e.target.value })} />
            <NumberField label={RC.size} value={block.sizePt} step={0.5} min={4} max={48} suffix="pt" onChange={(sizePt) => onChange({ sizePt })} />
            <Toggle label={RC.bold} value={block.bold} onChange={(bold) => onChange({ bold })} />
            <Choice label={RC.align} value={block.align} options={RC.aligns} onChange={(align) => onChange({ align })} />
          </>
        ) : null}
        {block.type === "spacer" ? <NumberField label={RC.height} value={block.heightMm} min={1} max={200} suffix="mm" onChange={(heightMm) => onChange({ heightMm })} /> : null}
        {block.type === "row" ? <NumberField label={RC.gap} value={block.gapMm} suffix="mm" onChange={(gapMm) => onChange({ gapMm })} /> : null}
      </Section>

      {block.type === "marks" ? (
        <>
          <Section title={RC.columnsTitle}>
            <ColumnsEditor columns={block.columns} onChange={(columns) => onChange({ columns })} />
          </Section>
          <Section title={RC.rowsTitle}>
            <Toggle label={RC.subjectNames} value={block.showSubjectNames} onChange={(showSubjectNames) => onChange({ showSubjectNames })} />
            <Toggle label={RC.headingRow} value={block.showHeader} onChange={(showHeader) => onChange({ showHeader })} />
            <div className="flex flex-col gap-1">
              <span className="text-muted-foreground text-sm">{RC.footerRows}</span>
              <div className="grid grid-cols-2 gap-1.5">
                {(["total", "percent", "grade", "result"] as const).map((k) => (
                  <label key={k} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={block.footerRows.includes(k)}
                      onCheckedChange={(on) => onChange({ footerRows: (["total", "percent", "grade", "result"] as const).filter((x) => (x === k ? on : block.footerRows.includes(x))) })}
                    />
                    {RC.foot[k]}
                  </label>
                ))}
              </div>
            </div>
            <Choice
              label={RC.rowMode}
              value={block.rows.mode}
              options={RC.rowModes}
              onChange={(mode) => onChange({ rows: mode === "fixed" ? { mode: "fixed", rowHeightMm: 8, count: 10 } : { mode: "flow" } })}
            />
            {block.rows.mode === "fixed" ? (
              <>
                <NumberField label={RC.rowHeight} value={block.rows.rowHeightMm} min={3} max={40} suffix="mm" onChange={(rowHeightMm) => block.rows.mode === "fixed" && onChange({ rows: { ...block.rows, rowHeightMm } })} />
                <NumberField label={RC.printedRows} value={block.rows.count} step={1} min={1} max={40} onChange={(count) => block.rows.mode === "fixed" && onChange({ rows: { ...block.rows, count } })} />
                <p className="text-muted-foreground text-xs">{RC.fixedHint}</p>
              </>
            ) : null}
          </Section>
          <Section title={RC.lookTitle} folded>
            <Choice label={RC.borders} value={block.borders} options={RC.borderStyles} onChange={(borders) => onChange({ borders })} />
            <ColorField label={RC.headingFill} value={block.headerFill ?? null} allowNone onChange={(headerFill) => onChange({ headerFill })} />
            <Row label={RC.textSize}>
              <input
                type="number"
                className="border-input bg-background h-8 w-20 rounded-md border px-2 text-right text-sm"
                placeholder={RC.auto}
                value={block.sizePt ?? ""}
                min={5}
                max={16}
                step={0.5}
                onChange={(e) => onChange({ sizePt: e.target.value === "" ? null : Math.min(16, Math.max(5, Number(e.target.value))) })}
              />
              <span className="text-muted-foreground w-6 text-xs">pt</span>
            </Row>
          </Section>
        </>
      ) : null}

    </div>
  );
}

const paperWidth = (d: ReportCardDesign) => {
  const p = d.paper;
  const base = p.size === "custom" ? { w: p.widthMm, h: p.heightMm } : { A4: { w: 210, h: 297 }, A5: { w: 148, h: 210 }, Legal: { w: 216, h: 356 }, Letter: { w: 216, h: 279 } }[p.size];
  return p.orientation === "landscape" ? base.h : base.w;
};

// ---------------------------------------------------------------------------
// Page and the whole design
// ---------------------------------------------------------------------------

/**
 * How the background meets the page, as three small pictures of the page to
 * pick from (hover shows what each does). Once the paper has the picture's
 * own shape every fit looks the same, so it says so and offers A4 back.
 */
function BackgroundFit({ design, url, fit, onFit, onPaper, onPaperReset }: { design: ReportCardDesign; url: string; fit: ReportCardDesign["pages"][number]["backgroundFit"]; onFit: (f: ReportCardDesign["pages"][number]["backgroundFit"]) => void; onPaper: (size: { widthMm: number; heightMm: number }) => void; onPaperReset: () => void }) {
  const [shape, setShape] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const img = new Image();
    img.onload = () => (img.naturalWidth && img.naturalHeight ? setShape({ w: img.naturalWidth, h: img.naturalHeight }) : null);
    img.src = url;
  }, [url]);
  const { widthMm, heightMm } = paperSize(design);
  const matched = !!shape && Math.abs(shape.h / shape.w - heightMm / widthMm) < 0.01;
  const tileH = 64;
  const tileW = Math.round((tileH * widthMm) / heightMm);
  return (
    <div className="flex flex-col gap-2">
      <span className="text-muted-foreground text-sm">{RC.bgFit}</span>
      <div className={cn("grid grid-cols-3 gap-2", matched && "opacity-60")}>
        {RC.bgFits.map((o) => (
          <Tooltip key={o.value}>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-pressed={fit === o.value}
                  disabled={matched}
                  className={cn(
                    "flex flex-col items-center gap-1 rounded-md border p-1.5 text-xs transition-colors",
                    fit === o.value ? "border-primary bg-primary/5 text-primary" : "hover:border-foreground/30 hover:bg-muted",
                  )}
                  onClick={() => onFit(o.value)}
                >
                  <span
                    className="block rounded-[2px] border bg-white bg-center bg-no-repeat shadow-xs"
                    style={{ width: tileW, height: tileH, backgroundImage: `url("${url}")`, backgroundSize: o.value === "fill" ? "100% 100%" : o.value }}
                  />
                  {o.label}
                </button>
              }
            />
            <TooltipContent>{RC.bgFitHints[o.value]}</TooltipContent>
          </Tooltip>
        ))}
      </div>
      {matched ? (
        <div className="bg-muted/60 flex flex-col gap-1.5 rounded-md p-2 text-xs">
          <p>{RC.matchedNote}</p>
          <Button type="button" size="sm" variant="outline" onClick={onPaperReset}>
            {RC.backToA4}
          </Button>
        </div>
      ) : (
        <>
          <Button type="button" variant="outline" size="sm" disabled={!shape} onClick={() => shape && onPaper({ widthMm: paperWidth(design), heightMm: Math.round((paperWidth(design) * shape.h) / shape.w) })}>
            {RC.matchPaper}
          </Button>
          <p className="text-muted-foreground text-xs">{RC.matchPaperHint}</p>
        </>
      )}
    </div>
  );
}

export function PageProperties({
  design,
  page,
  images,
  onPage,
  upload,
  onImage,
  onAddBack,
  onRemoveBack,
  onPaper,
  onPaperReset,
}: {
  design: ReportCardDesign;
  page: number;
  images: Record<string, string>;
  onPage: (patch: Partial<ReportCardDesign["pages"][number]>) => void;
  upload: Upload;
  onImage: (id: string, url: string) => void;
  onAddBack: () => void;
  onRemoveBack: () => void;
  /** Sets the paper to a custom size matching the background, which then stretches to it — one change, one undo step. */
  onPaper: (size: { widthMm: number; heightMm: number }) => void;
  /** Back to plain A4 portrait (after matching the paper to a picture). */
  onPaperReset: () => void;
}) {
  const p = design.pages[page]!;
  const picture = (key: "backgroundAssetId" | "guideAssetId", label: string, hint: string) => (
    <div className="flex flex-col gap-1">
      <Row label={label}>
        {p[key] ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => onPage({ [key]: null })}>
            {RC.clear}
          </Button>
        ) : null}
        <UploadButton
          label={p[key] && images[p[key]!] ? RC.replace : RC.upload}
          onFile={async (file) => {
            const up = await upload(file, key === "guideAssetId" ? 3000 : 2400);
            if (up) {
              onImage(up.id, up.url);
              onPage({ [key]: up.id });
            }
          }}
        />
      </Row>
      <p className="text-muted-foreground text-xs">{hint}</p>
    </div>
  );
  return (
    <div className="flex flex-col gap-3">
      <Section title={page === 0 ? RC.frontPage : RC.backPage}>
        <NumberField label={RC.headerHeight} value={p.header.heightMm} suffix="mm" onChange={(heightMm) => onPage({ header: { ...p.header, heightMm } })} />
        <NumberField label={RC.footerHeight} value={p.footer.heightMm} suffix="mm" onChange={(heightMm) => onPage({ footer: { ...p.footer, heightMm } })} />
        {picture("backgroundAssetId", RC.background, RC.backgroundHint)}
        {p.backgroundAssetId && images[p.backgroundAssetId] ? (
          <>
            <BackgroundFit design={design} url={images[p.backgroundAssetId]!} fit={p.backgroundFit} onFit={(backgroundFit) => onPage({ backgroundFit })} onPaper={onPaper} onPaperReset={onPaperReset} />
          </>
        ) : null}
        {picture("guideAssetId", RC.guide, RC.guideHint)}
      </Section>
      <Section title={RC.sides}>
        {design.pages.length < 2 ? (
          <Button type="button" variant="outline" size="sm" onClick={onAddBack}>
            <PlusIcon data-icon="inline-start" />
            {RC.addBack}
          </Button>
        ) : (
          <Button type="button" variant="outline" size="sm" className="text-destructive" onClick={onRemoveBack}>
            <Trash2Icon data-icon="inline-start" />
            {RC.removeBack}
          </Button>
        )}
      </Section>
    </div>
  );
}

export function StyleProperties({ design, onChange }: { design: ReportCardDesign; onChange: (d: ReportCardDesign) => void }) {
  const paper = design.paper;
  const style = design.style;
  const setPaper = (patch: Partial<ReportCardDesign["paper"]>) => onChange({ ...design, paper: { ...paper, ...patch } });
  const setStyle = (patch: Partial<ReportCardDesign["style"]>) => onChange({ ...design, style: { ...style, ...patch } });
  return (
    <div className="flex flex-col gap-3">
      <Section title={RC.paper}>
        <Choice label={RC.size} value={paper.size} options={RC.paperSizes} onChange={(size) => setPaper({ size })} />
        {paper.size === "custom" ? (
          <>
            <NumberField label={RC.width} value={paper.widthMm} min={50} max={600} suffix="mm" onChange={(widthMm) => setPaper({ widthMm })} />
            <NumberField label={RC.height} value={paper.heightMm} min={50} max={900} suffix="mm" onChange={(heightMm) => setPaper({ heightMm })} />
          </>
        ) : null}
        <Choice label={RC.orientation} value={paper.orientation} options={RC.orientations} onChange={(orientation) => setPaper({ orientation })} />
        <div className="grid grid-cols-2 gap-x-3 gap-y-2">
          {(["top", "right", "bottom", "left"] as const).map((side) => (
            <NumberField key={side} label={RC.margin[side]} value={paper.margins[side]} suffix="mm" onChange={(v) => setPaper({ margins: { ...paper.margins, [side]: v } })} />
          ))}
        </div>
      </Section>
      <Section title={RC.text}>
        <Choice label={RC.font} value={style.font} options={REPORT_CARD_FONTS.map((f) => ({ value: f, label: RC.fonts[f] }))} onChange={(font) => setStyle({ font })} />
        <NumberField label={RC.baseSize} value={style.baseSizePt} min={6} max={16} suffix="pt" onChange={(baseSizePt) => setStyle({ baseSizePt })} />
        <NumberField label={RC.minSize} value={style.minSizePt} min={5} max={12} suffix="pt" onChange={(minSizePt) => setStyle({ minSizePt })} />
        <Choice label={RC.digits} value={style.digits} options={RC.digitSets} onChange={(digits) => setStyle({ digits })} />
        <ColorField label={RC.textColour} value={style.text} onChange={(text) => text && setStyle({ text })} />
        <ColorField label={RC.accent} value={style.accent} onChange={(accent) => accent && setStyle({ accent })} />
      </Section>
    </div>
  );
}
