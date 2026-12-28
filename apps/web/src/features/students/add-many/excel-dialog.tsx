"use client";

import { DRAFT_FIELDS, draftField, otherClassRows } from "@repo/contracts/student-draft";
import { AlertTriangleIcon, DownloadIcon, FileSpreadsheetIcon, UploadCloudIcon } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Note, btn, selectClass } from "@/features/exams/desk/ui";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { excelRows, rememberColumns, samplesFit, withRemembered, type ImportRow } from "./cells";
import { addManyCopy as c } from "./copy";
import type { ReadFileResult } from "./data";

const MAX_BYTES = 4 * 1024 * 1024;

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function downloadBase64(fileName: string, base64: string) {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function useTemplate(input: { organizationId: string; schoolId: string; academicYearId: string; classId: string; sectionId?: string }) {
  const utils = trpc.useUtils();
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const out = await utils.client.studentDraft.template.query(input);
      downloadBase64(out.fileName, out.base64);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return { download, busy };
}

/**
 * IMPORT AN EXCEL OR CSV FILE (ADR-084, mockups D3/D4). Our template goes
 * straight in; another program's file gets one matching step, remembered for
 * the next file from the same software in this browser.
 */
export function ExcelDialog({
  target,
  className,
  input,
  sections,
  sectionId,
  isNew,
  lastPosition,
  schoolId,
  onImport,
  onClose,
}: {
  target: string;
  /** The class alone: a whole-school file's other classes are left out by it. */
  className: string;
  input: { organizationId: string; schoolId: string; academicYearId: string; classId: string; sectionId?: string };
  sections: { id: string; name: string }[];
  sectionId: string | null;
  isNew?: string;
  lastPosition: number;
  schoolId: string;
  onImport: (rows: ImportRow[]) => Promise<unknown>;
  onClose: () => void;
}) {
  const read = trpc.studentDraft.readFile.useMutation();
  const template = useTemplate(input);
  const fileInput = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<{ name: string; out: ReadFileResult } | null>(null);
  const [targets, setTargets] = useState<(string | null)[]>([]);
  const [putting, setPutting] = useState(false);
  const [anyClass, setAnyClass] = useState(false);

  const put = async (out: ReadFileResult, cols: (string | null)[]) => {
    setPutting(true);
    try {
      const made = excelRows(out.rows, cols, { sectionId, sections, isNew, lastPosition });
      if (made.rows.length === 0) {
        setError(c.excel.empty);
        return;
      }
      if (!out.ours) rememberColumns(schoolId, out.headers, cols);
      await onImport(made.rows);
      toast.success(c.ui.addedToSheet(made.rows.length), made.unknownSection > 0 ? { description: c.excel.noSection(made.unknownSection) } : undefined);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPutting(false);
    }
  };

  const take = async (f: File) => {
    setError(null);
    if (!/\.(xlsx|csv)$/i.test(f.name)) return setError(c.excel.wrongType);
    if (f.size > MAX_BYTES) return setError(c.excel.tooBig);
    try {
      const out = await read.mutateAsync({ ...input, fileName: f.name, base64: toBase64(await f.arrayBuffer()) });
      if (out.rows.length === 0) return setError(c.excel.empty);
      if (out.ours && !out.otherTarget) return void put(out, out.guesses);
      setFile({ name: f.name, out });
      setTargets(out.ours ? out.guesses : withRemembered(schoolId, out.headers, out.guesses));
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const options = [
    ...(sectionId ? [] : [{ value: "section", label: c.excel.sectionCol }]),
    ...DRAFT_FIELDS.map((f) => ({ value: f.key as string, label: f.label })),
  ];
  const matched = targets.filter(Boolean).length;
  const hasName = targets.includes("name");
  const other = file ? otherClassRows(file.out.headers, file.out.rows, className) : null;
  const taken = file ? (anyClass || !other ? file.out.rows : file.out.rows.filter((_, i) => !other.rows.has(i))) : [];
  const count = file ? taken.filter((r) => (r[targets.indexOf("name")] ?? "").trim()).length : 0;

  return (
    <Dialog open onOpenChange={(o) => (!o && !putting ? onClose() : undefined)}>
      <DialogContent className={cn("gap-4", file ? "sm:max-w-[820px]" : "sm:max-w-[600px]")}>
        <DialogHeader>
          <DialogTitle className="font-heading text-xl font-semibold">{file ? c.excel.matchTitle : c.excel.title(target)}</DialogTitle>
          {file ? <DialogDescription>{c.excel.matchBody(matched, targets.length)}</DialogDescription> : null}
        </DialogHeader>

        {!file ? (
          <>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                const f = e.dataTransfer.files[0];
                if (f) void take(f);
              }}
              className={cn(
                "grid place-items-center rounded-[14px] border-2 border-dashed border-line-strong px-6 py-10 text-center transition-colors",
                drag && "border-primary bg-primary-tint/50",
              )}
            >
              {read.isPending || putting ? (
                <div className="flex items-center gap-2 text-[13.5px] font-medium">
                  <Spinner />
                  {c.excel.reading}
                </div>
              ) : (
                <>
                  <UploadCloudIcon className="size-9 text-faint" strokeWidth={1.6} />
                  <div className="mt-2 text-[15px] font-semibold">{c.excel.dropTitle}</div>
                  <p className="mt-1 max-w-[380px] text-[13px] text-muted-foreground">{c.excel.dropBody}</p>
                  <button type="button" className={cn(btn.pri, "mt-4")} onClick={() => fileInput.current?.click()}>
                    {c.excel.choose}
                  </button>
                </>
              )}
              <input
                ref={fileInput}
                type="file"
                accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void take(f);
                }}
              />
            </div>
            {error ? <Note tone="cri">{error}</Note> : null}
            <div className="flex items-center gap-3 rounded-[12px] bg-sunk px-4 py-3">
              <span className="grid size-9 place-items-center rounded-[10px] bg-primary-tint text-primary-strong">
                <FileSpreadsheetIcon className="size-[18px]" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-semibold">{c.excel.template}</div>
                <div className="text-[12.5px] text-muted-foreground">{c.excel.templateBody}</div>
              </div>
              <button type="button" className={btn.secSm} disabled={template.busy} onClick={() => void template.download()}>
                {template.busy ? <Spinner /> : <DownloadIcon />}
                {c.excel.download}
              </button>
            </div>
          </>
        ) : (
          <>
            {file.out.otherTarget ? <Note tone="cau">{c.excel.otherTarget}</Note> : null}
            <div className="text-[12.5px] text-muted-foreground">
              <span className="font-semibold text-foreground">{file.name}</span> · {file.out.sheetName} · {file.out.rows.length} rows
            </div>
            <div className="max-h-[52vh] overflow-auto rounded-[12px] shadow-[inset_0_0_0_1px_var(--color-border)]">
              <table className="w-full border-separate border-spacing-0 text-[13px]">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground">
                    <th className="sticky top-0 border-b bg-sunk px-3 py-2 font-semibold">{c.excel.fileCol}</th>
                    <th className="sticky top-0 border-b bg-sunk px-3 py-2 font-semibold">{c.excel.sample}</th>
                    <th className="sticky top-0 w-[240px] border-b bg-sunk px-3 py-2 font-semibold">{c.excel.goesTo}</th>
                  </tr>
                </thead>
                <tbody>
                  {file.out.headers.map((h, i) => {
                    const t = targets[i] ?? null;
                    const off = !samplesFit(t, file.out.samples[i] ?? []);
                    return (
                      <tr key={i} className={cn(!t && "text-muted-foreground")}>
                        <td className="border-b px-3 py-2 font-semibold">{h || `Column ${i + 1}`}</td>
                        <td className="max-w-[260px] truncate border-b px-3 py-2 text-muted-foreground">{(file.out.samples[i] ?? []).filter(Boolean).join(" · ") || "—"}</td>
                        <td className="border-b px-3 py-1.5">
                          <div className="flex items-center gap-2">
                            <select
                              value={t ?? ""}
                              onChange={(e) => {
                                const v = e.target.value || null;
                                setTargets((all) => all.map((x, j) => (j === i ? v : v && x === v ? null : x)));
                              }}
                              className={cn(selectClass, "h-8 w-full", t && "border-primary/40 bg-primary-tint/40 font-semibold", off && "border-caution bg-caution-tint/50")}
                            >
                              <option value="">{c.excel.skip}</option>
                              {options.map((o) => (
                                <option key={o.value} value={o.value}>
                                  {o.label}
                                </option>
                              ))}
                            </select>
                            {off ? (
                              <span title={c.excel.looksOff}>
                                <AlertTriangleIcon className="size-4 shrink-0 text-caution" />
                              </span>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!hasName ? <Note tone="cau">{c.excel.needName}</Note> : null}
            {other && other.rows.size > 0 ? (
              <Note tone="cau">
                {c.excel.otherClass(other.rows.size, other.names.slice(0, 6).join(", "), className)}
                <label className="mt-1.5 flex items-center gap-2 font-medium">
                  <input type="checkbox" checked={anyClass} onChange={(e) => setAnyClass(e.target.checked)} />
                  {c.excel.otherClassAdd}
                </label>
              </Note>
            ) : null}
            {error ? <Note tone="cri">{error}</Note> : null}
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">{file.out.ours ? "" : c.excel.remembered}</span>
              <button type="button" className={cn(btn.ghost, "ml-auto")} onClick={() => {
                setFile(null);
                setAnyClass(false);
              }} disabled={putting}>
                {c.excel.change}
              </button>
              <button type="button" className={btn.pri} disabled={!hasName || putting || count === 0} onClick={() => void put({ ...file.out, rows: taken }, targets)}>
                {putting ? <Spinner /> : null}
                {c.excel.put(count)}
              </button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export const fieldLabel = (key: string) => (key === "section" ? c.sheet.section : draftField(key as never).label);
