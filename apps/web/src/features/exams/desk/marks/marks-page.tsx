"use client";

import { AlertCircleIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, Loader2Icon, SearchIcon } from "lucide-react";
import Link from "@/components/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { examsCopy as c } from "../copy";
import { useExam, useExamBase, useNames, type EntryGrid } from "../data";
import { cleanMarks, entryOpen, fmtDate, fullName, plain, rollCompare } from "../lib";
import { Card, Crumbs, DeskDialog, Empty, Field, Meter, NoAccess, RowMenu, Seg, Skeleton, Tick, btn, selectClass } from "../ui";

type Flag = null | "absent" | "medical" | "exempt";
type ExemptType = "medical" | "disability" | "board_approved" | "other";
type CellState = {
  value: string;
  flag: Flag;
  exemptionType: ExemptType | null;
  remark: string;
  id: string | null;
  updatedAt: string | null;
  resultStatus: string | null;
  save: "idle" | "dirty" | "saving" | "saved" | "error" | "invalid";
  error: string | null;
};
type Filter = "all" | "blank" | "absent" | "fail";

const keyOf = (studentId: string, componentId: string) => `${studentId}|${componentId}`;
const FLAG_LABEL: Record<Exclude<Flag, null>, string> = { absent: "AB", medical: "MED", exempt: "EX" };
const WAIT_MS = 600;

function fromEntry(e: EntryGrid["entries"][number] | undefined, graded: boolean): CellState {
  if (!e) return { value: "", flag: null, exemptionType: null, remark: "", id: null, updatedAt: null, resultStatus: null, save: "idle", error: null };
  const flag: Flag = e.isExempted ? "exempt" : e.isMedical ? "medical" : e.isAbsent ? "absent" : null;
  return {
    value: graded ? (e.gradeObtained ?? "") : e.marksObtained != null ? plain(e.marksObtained) : (e.gradeObtained ?? ""),
    flag,
    exemptionType: null,
    remark: e.remark ?? "",
    id: e.id,
    updatedAt: typeof e.updatedAt === "string" ? e.updatedAt : new Date(e.updatedAt).toISOString(),
    resultStatus: e.resultStatus,
    save: "idle",
    error: null,
  };
}

const filled = (s: CellState | undefined) => Boolean(s && (s.flag || s.value.trim() !== ""));
const locked = (s: CellState | undefined) => s?.resultStatus === "verified" || s?.resultStatus === "published" || s?.resultStatus === "locked";

/**
 * MARKS ENTRY — one paper, one section, as a sheet. Students down in roll
 * order, the paper's parts across, then the total and a remark. Type and press
 * Enter to go down the column; A, M and E mark absent, medical and exempt.
 * Cells save themselves in small batches a moment after typing stops, each
 * showing saving, saved or why it didn't. Nothing typed is ever thrown away:
 * a refused cell keeps what was typed and says why.
 */
export function MarksPage() {
  const { examId = "", scheduleId = "" } = useParams<{ examId: string; scheduleId: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const { base, has, yearId, ready } = useExamBase();
  const names = useNames();
  const detail = useExam(examId);
  const exam = detail.exam;
  const paper = useMemo(() => [...detail.papers, ...detail.termGrades].find((p) => p.id === scheduleId) ?? null, [detail.papers, detail.termGrades, scheduleId]);
  const classSections = paper ? names.sectionsOf(paper.classId) : [];
  const asked = params.get("section");
  const sectionId = paper?.sectionId ?? (asked && classSections.some((s) => s.id === asked) ? asked : (classSections[0]?.id ?? null));

  const grid = trpc.exam.marks.entry.useQuery(
    { ...base, examId, id: scheduleId, ...(sectionId ? { sectionId } : {}) },
    { enabled: ready && Boolean(paper) && has("marks:read"), staleTime: 0, refetchOnWindowFocus: false },
  );
  const classWide = Boolean(paper) && !paper?.sectionId;
  const enrol = trpc.enrollment.list.useQuery(
    { ...base, academicYearId: yearId, classId: paper?.classId ?? undefined },
    { enabled: ready && classWide && Boolean(yearId && paper) && has("enrollment:read"), staleTime: 60_000 },
  );
  const saveBatch = trpc.exam.marks.saveBatch.useMutation();
  const verify = trpc.exam.marks.verify.useMutation();
  const unverify = trpc.exam.marks.unverify.useMutation();
  const utils = trpc.useUtils();

  const data = grid.data ?? null;
  const graded = data?.isGradedOnly ?? false;
  const components = useMemo(() => [...(data?.components ?? [])].sort((a, b) => a.sequenceNumber - b.sequenceNumber), [data]);

  // ----- roster for this section
  const sectionOf = useMemo(() => {
    if (!enrol.data) return null;
    const rows = enrol.data as unknown as { student: { id: string }; enrollment: { sectionId: string | null } }[];
    return new Map(rows.map((r) => [r.student.id, r.enrollment.sectionId]));
  }, [enrol.data]);
  const roster = useMemo(() => {
    const all = [...(data?.roster ?? [])].sort(rollCompare);
    if (!classWide || !sectionId || !sectionOf) return all;
    return all.filter((s) => (sectionOf.get(s.studentId) ?? null) === sectionId || sectionOf.get(s.studentId) === null);
  }, [data, classWide, sectionId, sectionOf]);

  // ----- the sheet's own state
  const [cells, setCells] = useState<Map<string, CellState>>(new Map());
  const cellsRef = useRef(cells);
  cellsRef.current = cells;
  const loadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!data) return;
    const tag = `${scheduleId}|${sectionId}`;
    const byKey = new Map(data.entries.map((e) => [keyOf(e.studentId, e.componentId), e]));
    setCells((prev) => {
      const next = new Map<string, CellState>();
      for (const s of data.roster) {
        for (const comp of data.components) {
          const k = keyOf(s.studentId, comp.id);
          const had = loadedFor.current === tag ? prev.get(k) : undefined;
          // Keep what is being typed or failed; take the server's for the rest.
          next.set(k, had && (had.save === "dirty" || had.save === "saving" || had.save === "error" || had.save === "invalid") ? had : fromEntry(byKey.get(k), data.isGradedOnly));
        }
      }
      loadedFor.current = tag;
      return next;
    });
  }, [data, scheduleId, sectionId]);

  const patchCell = useCallback((k: string, change: Partial<CellState>) => {
    // The ref moves now too: a key that changes a cell and moves focus (A, M)
    // blurs it in the same tick, and that blur's save must see the change.
    const had = cellsRef.current.get(k);
    if (had) cellsRef.current = new Map(cellsRef.current).set(k, { ...had, ...change });
    setCells((prev) => {
      const next = new Map(prev);
      const was = next.get(k);
      if (was) next.set(k, { ...was, ...change });
      return next;
    });
  }, []);

  // ----- saving: cells typed in the last moment go together
  const queue = useRef<Set<string>>(new Set());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(0);
  const [busy, setBusy] = useState(false);

  const flush = async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!data || !sectionId || queue.current.size === 0) return;
    const keys = [...queue.current];
    queue.current.clear();
    const now = cellsRef.current;
    const send = keys
      .map((k) => ({ k, s: now.get(k)! }))
      .filter(({ s }) => s && s.save === "dirty")
      .map(({ k, s }) => {
        const [studentId, componentId] = k.split("|") as [string, string];
        const value = s.value.trim();
        return {
          k,
          cell: {
            studentId,
            componentId,
            marks: !s.flag && !graded && value !== "" ? value : null,
            grade: !s.flag && graded && value !== "" ? value.toUpperCase() : null,
            isAbsent: s.flag === "absent" || s.flag === "medical",
            isMedical: s.flag === "medical",
            isExempted: s.flag === "exempt",
            exemptionType: s.flag === "exempt" ? (s.exemptionType ?? "other") : null,
            remark: s.remark.trim() || null,
            ...(s.updatedAt ? { expectedUpdatedAt: s.updatedAt } : {}),
          },
        };
      });
    if (send.length === 0) return;
    setCells((prev) => {
      const next = new Map(prev);
      for (const { k } of send) next.set(k, { ...next.get(k)!, save: "saving", error: null });
      return next;
    });
    inFlight.current += 1;
    setBusy(true);
    try {
      const out = await saveBatch.mutateAsync({ ...base, examId, scheduleId, sectionId, subjectId: data.subjectId, cells: send.map((x) => x.cell) });
      setCells((prev) => {
        const next = new Map(prev);
        for (const r of out.saved) {
          const k = keyOf(r.studentId, r.componentId);
          const was = next.get(k);
          if (!was) continue;
          // Typed again while saving: keep the newer text, take the server's stamp.
          const stamp = typeof r.updatedAt === "string" ? r.updatedAt : new Date(r.updatedAt).toISOString();
          next.set(k, { ...was, id: r.id, updatedAt: stamp, resultStatus: r.resultStatus, save: was.save === "dirty" ? "dirty" : "saved", error: null });
        }
        for (const f of out.failed) {
          const k = keyOf(f.studentId, f.componentId);
          const was = next.get(k);
          if (was) next.set(k, { ...was, save: "error", error: f.reason });
        }
        return next;
      });
      if (out.failed.some((f) => /changed this mark|checked or published/.test(f.reason))) {
        toast.warning(c.entry.conflict);
        void grid.refetch();
      }
    } catch (e) {
      const reason = errorMessage(e);
      setCells((prev) => {
        const next = new Map(prev);
        for (const { k } of send) {
          const was = next.get(k);
          if (was && was.save === "saving") next.set(k, { ...was, save: "error", error: reason });
        }
        return next;
      });
    } finally {
      inFlight.current -= 1;
      if (inFlight.current === 0) setBusy(false);
      if (queue.current.size > 0) void flushRef.current();
    }
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;

  const schedule = useCallback((k: string) => {
    queue.current.add(k);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flushRef.current(), WAIT_MS);
  }, []);

  // Send anything waiting before leaving.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (queue.current.size > 0 || inFlight.current > 0) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      void flushRef.current();
    };
  }, []);

  // ----- editing
  const examStatus = data?.examStatus ?? exam?.status ?? "";
  // Published, but a child was added since: their empty cells can still be typed. Published marks stay locked.
  const lateMarks = examStatus === "published" && roster.some((s) => components.some((comp) => !locked(cells.get(keyOf(s.studentId, comp.id)))));
  const readOnlyWhy = !data
    ? null
    : !entryOpen(examStatus) && !lateMarks
      ? examStatus === "published" || examStatus === "locked"
        ? c.entry.readOnly.published
        : c.entry.readOnly.notOpen
      : data.canEnter === false
        ? c.entry.readOnly[data.canEnterReason ?? "no-permission"]
        : !has("marks:create")
          ? c.entry.readOnly["no-permission"]
          : !sectionId
            ? c.entry.pickSection
            : null;
  const canType = readOnlyWhy === null;

  const setValue = (k: string, raw: string, max: string) => {
    const s = cellsRef.current.get(k);
    if (!s || locked(s)) return;
    const value = graded ? raw.toUpperCase().replace(/[^A-Z0-9+-]/g, "").slice(0, 10) : cleanMarks(raw, data?.allowsNegativeMarking);
    const over = !graded && value !== "" && value !== "-" && Number(value) > Number(max);
    patchCell(k, { value, flag: null, save: over ? "invalid" : "dirty", error: over ? c.entry.over(plain(max)) : null });
    if (!over) schedule(k);
  };
  const setFlag = (k: string, flag: Flag, exemptionType: ExemptType | null = null) => {
    const s = cellsRef.current.get(k);
    if (!s || locked(s)) return;
    patchCell(k, { flag, value: flag ? "" : s.value, exemptionType, save: "dirty", error: null });
    schedule(k);
  };
  const setRemark = (studentId: string, remark: string) => {
    const first = components[0];
    if (!first) return;
    const k = keyOf(studentId, first.id);
    const s = cellsRef.current.get(k);
    if (!s || locked(s)) return;
    patchCell(k, { remark, save: "dirty", error: null });
    schedule(k);
  };
  const retryFailed = () => {
    for (const [k, s] of cellsRef.current) {
      if (s.save === "error") {
        patchCell(k, { save: "dirty" });
        queue.current.add(k);
      }
    }
    void flush();
  };

  // ----- keyboard
  const inputs = useRef<Map<string, HTMLInputElement>>(new Map());
  const focusAt = (row: number, col: number) => {
    const el = inputs.current.get(`${row}:${col}`);
    if (el) {
      el.focus();
      el.select();
    }
  };

  // ----- filters, checks
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [exemptFor, setExemptFor] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  useEffect(() => setPicked(new Set()), [sectionId, scheduleId]);

  if (!has("marks:read") && !has("exam:read")) return <NoAccess />;
  if (detail.isLoading || names.loading) return <LoadingSheet />;
  if (!exam || !paper) return <Empty className="mt-6" title={c.exam.notFound} />;

  const subject = names.subjectName(paper.subjectId);
  const classLabel = `${names.className(paper.classId)}${sectionId ? `-${names.sectionName(sectionId)}` : ""}`;
  const fullMarks = components.reduce((s, x) => s + Number(x.maxMarks), 0);
  const studentFilled = (id: string) => components.every((comp) => filled(cells.get(keyOf(id, comp.id))));
  const entered = roster.filter((s) => studentFilled(s.studentId)).length;
  const failedCount = [...cells.values()].filter((s) => s.save === "error").length;
  const invalidCount = [...cells.values()].filter((s) => s.save === "invalid").length;
  const saving = busy || [...cells.values()].some((s) => s.save === "saving" || s.save === "dirty");
  const checking = exam.checkMarks && has("marks:verify") && (entryOpen(examStatus) || lateMarks);
  const verifiedOf = (id: string) => components.length > 0 && components.every((comp) => cells.get(keyOf(id, comp.id))?.resultStatus === "verified");
  // A paper of one part passes at the paper's pass mark, which the school may have typed itself.
  const passOf = (comp: { passMarks: string }) => Number(components.length === 1 && data ? data.passMarks : comp.passMarks);
  const belowPass = (id: string) =>
    components.some((comp) => {
      const s = cells.get(keyOf(id, comp.id));
      return s && !s.flag && s.value !== "" && !graded && Number(s.value) < passOf(comp);
    });
  const q = query.trim().toLowerCase();
  const shown = roster.filter((s) => {
    if (q && !`${fullName(s)} ${s.rollNumber ?? ""} ${s.admissionNumber}`.toLowerCase().includes(q)) return false;
    if (filter === "blank") return !studentFilled(s.studentId);
    if (filter === "absent") return components.some((comp) => cells.get(keyOf(s.studentId, comp.id))?.flag);
    if (filter === "fail") return belowPass(s.studentId);
    return true;
  });

  // Prev / next paper of the same exam, class by class.
  const order = [...detail.papers, ...detail.termGrades].sort(
    (a, b) => names.byClassOrder(a.classId, b.classId) || Number(a.isTermGrade) - Number(b.isTermGrade) || a.examDate.localeCompare(b.examDate) || names.subjectName(a.subjectId).localeCompare(names.subjectName(b.subjectId)),
  );
  const at = order.findIndex((p) => p.id === paper.id);
  const go = (p: (typeof order)[number] | undefined) => {
    if (!p) return;
    void flush();
    const sec = p.sectionId ?? (p.classId === paper.classId ? sectionId : null);
    router.push(`/exams/${examId}/marks/${p.id}${sec ? `?section=${sec}` : ""}`);
  };

  const doVerify = async (ids: string[], undo = false) => {
    if (!data || !sectionId) return;
    const rowIds = ids.flatMap((sid) => components.map((comp) => cells.get(keyOf(sid, comp.id))?.id).filter((x): x is string => Boolean(x)));
    if (rowIds.length === 0) return;
    try {
      await (undo ? unverify : verify).mutateAsync({ ...base, componentResultIds: rowIds, sectionId, subjectId: data.subjectId });
      await Promise.all([grid.refetch(), utils.exam.exam.progress.invalidate()]);
      setPicked(new Set());
      if (!undo) toast.success(c.entry.checkedDone(ids.length));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const checkable = roster.filter((s) => studentFilled(s.studentId) && !verifiedOf(s.studentId)).map((s) => s.studentId);

  return (
    <div className="pb-16">
      <Crumbs items={[{ label: c.exam.crumbs, href: "/exams" }, { label: exam.name, href: `/exams/${examId}?tab=marks` }, { label: c.entry.crumbs }]} />
      <div className="mt-2 mb-4 flex flex-wrap items-end gap-4">
        <div className="min-w-0">
          <h1 className="font-heading text-[28px] leading-[1.1] font-semibold tracking-[-0.01em]">{c.entry.title(subject, classLabel)}</h1>
          <p className="mt-1.5 text-[13.5px] text-muted-foreground">
            {[paper.isTermGrade ? c.entry.termGrade : fmtDate(paper.examDate), graded ? c.entry.grade : c.entry.outOf(plain(fullMarks)), !graded && data ? c.entry.passAt(plain(data.passMarks)) : null]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <SaveState saving={saving} failed={failedCount} invalid={invalidCount} onRetry={retryFailed} />
          <div className="flex items-center rounded-[10px] border border-line-strong bg-card">
            <button type="button" className={cn(btn.iconSm, "rounded-r-none")} onClick={() => go(order[at - 1])} disabled={at <= 0} aria-label={c.entry.prev} title={c.entry.prev}>
              <ChevronLeftIcon />
            </button>
            <span className="h-5 w-px bg-line-strong" />
            <button type="button" className={cn(btn.iconSm, "rounded-l-none")} onClick={() => go(order[at + 1])} disabled={at < 0 || at >= order.length - 1} aria-label={c.entry.next} title={c.entry.next}>
              <ChevronRightIcon />
            </button>
          </div>
        </div>
      </div>

      <Card className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-3.5">
        {!paper.sectionId && classSections.length > 1 ? (
          <div className="flex items-center gap-2">
            <span className="text-[12.5px] font-semibold text-muted-foreground">{c.entry.sections}</span>
            <Seg<string>
              label={c.entry.sections}
              value={sectionId ?? ""}
              onChange={(v) => {
                void flush();
                router.replace(`/exams/${examId}/marks/${scheduleId}?section=${v}`, { scroll: false });
              }}
              options={classSections.map((s) => ({ value: s.id, label: s.name }))}
            />
          </div>
        ) : null}
        <div className="flex min-w-[220px] flex-1 items-center gap-3">
          <span className="text-[13px] font-semibold tabular-nums">{c.entry.filled(entered, roster.length)}</span>
          <Meter value={entered} of={roster.length} tone={entered === roster.length && roster.length > 0 ? "pos" : "cau"} className="max-w-[220px] flex-1" />
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-faint" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={c.result.search} className="h-8 w-[170px] rounded-lg border border-line-strong bg-card pr-2 pl-7 text-[13px] outline-none focus:border-primary" />
          </div>
          <select className={cn(selectClass, "h-8 text-[13px]")} value={filter} onChange={(e) => setFilter(e.target.value as Filter)} aria-label="Filter">
            {(Object.keys(c.entry.filters) as Filter[]).map((f) => (
              <option key={f} value={f}>
                {c.entry.filters[f]}
              </option>
            ))}
          </select>
        </div>
      </Card>

      {readOnlyWhy ? (
        <div className="mb-3 flex items-center gap-2 rounded-[12px] bg-sunk px-4 py-2.5 text-[13px] font-medium text-ink-2">
          <AlertCircleIcon className="size-4 text-muted-foreground" />
          {readOnlyWhy}
          {(examStatus === "published" || examStatus === "locked") && paper ? (
            <Link className={cn(btn.link, "ml-auto")} href={`/results/${paper.classId}?r=exam:${examId}`}>
              {c.results.open} →
            </Link>
          ) : null}
        </div>
      ) : null}

      {grid.isLoading || (classWide && enrol.isLoading) ? (
        <LoadingSheet only />
      ) : grid.isError ? (
        <Empty title={errorMessage(grid.error)} action={<button className={btn.sec} onClick={() => void grid.refetch()}>{c.retry}</button>} />
      ) : classWide && enrol.isLoadingError ? (
        <Empty title={errorMessage(enrol.error)} action={<button className={btn.sec} onClick={() => void enrol.refetch()}>{c.retry}</button>} />
      ) : roster.length === 0 ? (
        <Empty title={c.entry.noStudents} />
      ) : (
        <Card className="overflow-hidden">
          <div className="max-h-[calc(100vh-280px)] overflow-auto">
            <table className="w-full border-separate border-spacing-0 text-[13.5px]">
              <thead className="sticky top-0 z-10 bg-card">
                <tr>
                  {checking ? (
                    <th className="w-10 border-b bg-card py-2.5 pl-4">
                      <button
                        type="button"
                        aria-label={c.entry.check}
                        onClick={() => setPicked(picked.size === checkable.length ? new Set() : new Set(checkable))}
                        disabled={checkable.length === 0}
                      >
                        <Tick on={checkable.length > 0 && picked.size === checkable.length} partial={picked.size > 0 && picked.size < checkable.length} />
                      </button>
                    </th>
                  ) : null}
                  <th className="w-14 border-b bg-card px-3 py-2.5 text-left text-xs font-semibold text-muted-foreground">{c.entry.roll}</th>
                  <th className="border-b bg-card px-3 py-2.5 text-left text-xs font-semibold text-muted-foreground">{c.entry.student}</th>
                  {components.map((comp) => (
                    <th key={comp.id} className="w-[120px] border-b bg-card px-2 py-2 text-left">
                      <div className="text-[12.5px] font-semibold">{graded ? c.entry.grade : comp.name}</div>
                      <div className="text-[11.5px] font-medium text-muted-foreground">
                        {graded ? c.entry.grade : c.entry.outOf(plain(comp.maxMarks))}
                        {comp.isMandatoryPass && components.length > 1 ? ` · ${c.entry.mustPass}` : ""}
                      </div>
                    </th>
                  ))}
                  {components.length > 1 && !graded ? <th className="w-[86px] border-b bg-card px-3 py-2.5 text-right text-xs font-semibold text-muted-foreground">{c.entry.total}</th> : null}
                  <th className="min-w-[200px] border-b bg-card px-3 py-2.5 text-left text-xs font-semibold text-muted-foreground">{c.entry.remark}</th>
                  <th className="w-10 border-b bg-card" />
                </tr>
              </thead>
              <tbody>
                {shown.map((s, row) => {
                  const verified = verifiedOf(s.studentId);
                  const rowCells = components.map((comp) => cells.get(keyOf(s.studentId, comp.id)));
                  const total = rowCells.every((x) => x && (x.flag || x.value !== "")) ? rowCells.reduce((sum, x) => sum + (x && !x.flag ? Number(x.value) || 0 : 0), 0) : null;
                  const rowError = rowCells.find((x) => x?.save === "error" || x?.save === "invalid")?.error ?? null;
                  const rowSaving = rowCells.some((x) => x?.save === "saving" || x?.save === "dirty");
                  const rowSaved = rowCells.some((x) => x?.save === "saved");
                  const firstCell = components[0] ? cells.get(keyOf(s.studentId, components[0].id)) : undefined;
                  return (
                    <tr key={s.studentId} className={cn("group", rowError && "bg-danger-tint/30")}>
                      {checking ? (
                        <td className="border-b py-1 pl-4">
                          {verified ? (
                            <CheckIcon className="size-4 text-primary" strokeWidth={3} aria-label={c.entry.checked} />
                          ) : checkable.includes(s.studentId) ? (
                            <button type="button" aria-label={c.entry.check} onClick={() => setPicked((p) => (p.has(s.studentId) ? new Set([...p].filter((x) => x !== s.studentId)) : new Set([...p, s.studentId])))}>
                              <Tick on={picked.has(s.studentId)} />
                            </button>
                          ) : null}
                        </td>
                      ) : null}
                      <td className="border-b px-3 py-1 text-muted-foreground tabular-nums">{s.rollNumber ?? c.none}</td>
                      <td className="border-b px-3 py-1">
                        <div className="max-w-[260px] truncate font-medium">{fullName(s)}</div>
                      </td>
                      {components.map((comp, col) => {
                        const k = keyOf(s.studentId, comp.id);
                        const cell = cells.get(k);
                        const isLocked = locked(cell);
                        const fail = cell && !cell.flag && cell.value !== "" && !graded && Number(cell.value) < passOf(comp);
                        return (
                          <td key={comp.id} className="border-b px-2 py-1">
                            <div className="relative">
                              <input
                                ref={(el) => {
                                  if (el) inputs.current.set(`${row}:${col}`, el);
                                  else inputs.current.delete(`${row}:${col}`);
                                }}
                                value={cell?.flag ? FLAG_LABEL[cell.flag] : (cell?.value ?? "")}
                                readOnly={!canType || isLocked || Boolean(cell?.flag)}
                                inputMode={graded ? "text" : "decimal"}
                                placeholder={canType && !isLocked ? (graded ? c.entry.gradePh : "–") : ""}
                                aria-label={`${fullName(s)} ${comp.name}`}
                                title={cell?.error ?? undefined}
                                onChange={(e) => setValue(k, e.target.value, comp.maxMarks)}
                                onBlur={() => {
                                  if (queue.current.size) void flush();
                                }}
                                onKeyDown={(e) => {
                                  const key = e.key;
                                  if (key === "Enter" || key === "ArrowDown") {
                                    e.preventDefault();
                                    focusAt(row + 1, col);
                                  } else if (key === "ArrowUp") {
                                    e.preventDefault();
                                    focusAt(row - 1, col);
                                  } else if (key === "ArrowRight" && (e.currentTarget.selectionStart ?? 0) >= e.currentTarget.value.length) {
                                    focusAt(row, col + 1);
                                  } else if (key === "ArrowLeft" && (e.currentTarget.selectionStart ?? 0) === 0) {
                                    focusAt(row, col - 1);
                                  } else if (!canType || isLocked) {
                                    return;
                                  } else if ((key === "Backspace" || key === "Delete") && cell?.flag) {
                                    e.preventDefault();
                                    setFlag(k, null);
                                  } else if (!graded && (key === "a" || key === "A")) {
                                    e.preventDefault();
                                    setFlag(k, "absent");
                                    focusAt(row + 1, col);
                                  } else if (!graded && (key === "m" || key === "M")) {
                                    e.preventDefault();
                                    setFlag(k, "medical");
                                    focusAt(row + 1, col);
                                  } else if (!graded && (key === "e" || key === "E")) {
                                    e.preventDefault();
                                    setExemptFor(k);
                                  } else if (cell?.flag && /^[\d.]$/.test(key)) {
                                    e.preventDefault();
                                    patchCell(k, { flag: null });
                                    setValue(k, key, comp.maxMarks);
                                  }
                                }}
                                className={cn(
                                  "h-9 w-full rounded-[8px] border border-transparent bg-sunk/70 px-2.5 text-right font-semibold tabular-nums outline-none transition-colors",
                                  "hover:border-line-strong focus:border-primary focus:bg-card focus:ring-[3px] focus:ring-primary/15",
                                  graded && "text-center uppercase",
                                  cell?.flag && "bg-neutral-tint text-center text-[12px] tracking-wide text-neutral",
                                  cell?.flag === "absent" && "bg-[#FEF0EE] text-danger",
                                  (cell?.save === "error" || cell?.save === "invalid") && "border-danger bg-danger-tint/60",
                                  isLocked && "bg-primary-tint/40 text-primary-strong",
                                  fail && "text-danger",
                                  (!canType || isLocked) && "cursor-default hover:border-transparent",
                                )}
                              />
                            </div>
                          </td>
                        );
                      })}
                      {components.length > 1 && !graded ? (
                        <td className="border-b px-3 py-1 text-right font-semibold tabular-nums">{total === null ? <span className="text-faint">{c.none}</span> : plain(total)}</td>
                      ) : null}
                      <td className="border-b px-3 py-1">
                        <input
                          value={firstCell?.remark ?? ""}
                          onChange={(e) => setRemark(s.studentId, e.target.value.slice(0, 500))}
                          onBlur={() => {
                            if (queue.current.size) void flush();
                          }}
                          readOnly={!canType || locked(firstCell)}
                          placeholder={canType && !locked(firstCell) ? c.entry.remarkPh : ""}
                          className="h-9 w-full rounded-[8px] border border-transparent bg-transparent px-2 text-[13px] outline-none placeholder:text-faint hover:border-line-strong focus:border-primary focus:bg-card"
                        />
                      </td>
                      <td className="border-b pr-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {rowError ? (
                            <span title={rowError}>
                              <AlertCircleIcon className="size-4 text-danger" />
                            </span>
                          ) : rowSaving ? (
                            <Loader2Icon className="size-4 animate-spin text-faint" />
                          ) : rowSaved ? (
                            <CheckIcon className="size-4 text-primary" />
                          ) : null}
                          {canType ? (
                            <RowMenu
                              className="opacity-0 group-hover:opacity-100 data-[popup-open]:opacity-100"
                              items={[
                                ...components.flatMap((comp) => {
                                      const k = keyOf(s.studentId, comp.id);
                                      const cell = cells.get(k);
                                      if (locked(cell)) return [];
                                      const suffix = components.length > 1 ? ` · ${comp.name}` : "";
                                      return [
                                        { label: `${c.entry.absent}${suffix}`, onClick: () => setFlag(k, "absent") },
                                        { label: `${c.entry.medical}${suffix}`, onClick: () => setFlag(k, "medical") },
                                        { label: `${c.entry.exempt}${suffix}`, onClick: () => setExemptFor(k) },
                                        ...(cell?.flag || cell?.value ? [{ label: `${c.entry.clear}${suffix}`, onClick: () => (cell.flag ? setFlag(k, null) : setValue(k, "", comp.maxMarks)) }] : []),
                                      ];
                                    }),
                                checking && verified ? { label: c.entry.uncheck, onClick: () => void doVerify([s.studentId], true) } : null,
                              ]}
                            />
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t bg-sunk/50 px-4 py-2.5 text-xs text-muted-foreground">
            {canType && !graded ? <span>{c.entry.keys}</span> : <span />}
            {checking ? (
              <div className="ml-auto flex items-center gap-2">
                <span>{c.entry.checkHint}</span>
                <button type="button" className={cn(btn.pri, "h-8 rounded-lg px-3 text-[12.5px]")} disabled={picked.size === 0 || verify.isPending} onClick={() => void doVerify([...picked])}>
                  {c.entry.checkAll(picked.size)}
                </button>
              </div>
            ) : null}
          </div>
        </Card>
      )}

      {exemptFor ? (
        <ExemptDialog
          onClose={() => setExemptFor(null)}
          onSave={(type) => {
            setFlag(exemptFor, "exempt", type);
            setExemptFor(null);
          }}
        />
      ) : null}
    </div>
  );
}

function SaveState({ saving, failed, invalid, onRetry }: { saving: boolean; failed: number; invalid: number; onRetry: () => void }) {
  if (failed === 0 && invalid > 0) {
    return (
      <span className="flex items-center gap-2 text-[13px] font-semibold text-danger">
        <AlertCircleIcon className="size-4" />
        {c.entry.invalidSome(invalid)}
      </span>
    );
  }
  if (failed > 0) {
    return (
      <span className="flex items-center gap-2 text-[13px] font-semibold text-danger">
        <AlertCircleIcon className="size-4" />
        {c.entry.failedSome(failed)}
        <button type="button" className={btn.secSm} onClick={onRetry}>
          {c.entry.retryAll}
        </button>
      </span>
    );
  }
  return (
    <span className={cn("flex items-center gap-1.5 text-[13px] font-medium", saving ? "text-muted-foreground" : "text-primary-strong")}>
      {saving ? <Loader2Icon className="size-4 animate-spin" /> : <CheckIcon className="size-4" />}
      {saving ? c.entry.saving : c.entry.allSaved}
    </span>
  );
}

function ExemptDialog({ onClose, onSave }: { onClose: () => void; onSave: (type: ExemptType) => void }) {
  const [type, setType] = useState<ExemptType>("medical");
  return (
    <DeskDialog title={c.entry.exemptTitle} body={c.entry.exemptBody} confirm={c.entry.exemptDo} pending={false} onClose={onClose} onSubmit={() => onSave(type)}>
      <Field label={c.entry.exemptType}>
        <select className={cn(selectClass, "w-full")} value={type} onChange={(e) => setType(e.target.value as ExemptType)} autoFocus>
          {(Object.keys(c.entry.exemptTypes) as ExemptType[]).map((t) => (
            <option key={t} value={t}>
              {c.entry.exemptTypes[t]}
            </option>
          ))}
        </select>
      </Field>
    </DeskDialog>
  );
}

function LoadingSheet({ only }: { only?: boolean }) {
  return (
    <div className="grid gap-3 pt-2">
      {only ? null : <Skeleton className="h-9 w-72" />}
      <Skeleton className="h-[460px] rounded-[14px]" />
    </div>
  );
}
