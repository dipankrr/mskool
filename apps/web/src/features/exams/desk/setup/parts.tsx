"use client";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { examsCopy as e } from "../copy";
import { useExamBase, useNames, useScales, useSubjectTypes } from "../data";
import { plain } from "../lib";
import { Card, DeskDialog, Empty, RowMenu, Seg, Skeleton, Tick, btn, inputClass, selectClass, td, th } from "../ui";
import { setupCopy as c } from "./copy";

type Row = inferRouterOutputs<AppRouter>["exam"]["resultsV2"]["classSubjects"][number];
type Part = { id?: string; name: string; max: string; pass: string; must: boolean; scale: string | null };

/**
 * SUBJECT MARKING — per class, each subject's parts (Theory, Practical…),
 * whether it is combined from others (Science = Physics + Chemistry +
 * Biology), and its grading scale. A new paper takes its parts from here.
 */
export function PartsSection({ classId, setClassId }: { classId: string | null; setClassId: (id: string) => void }) {
  const { base, yearId, has } = useExamBase();
  const names = useNames();
  const types = useSubjectTypes();
  const scales = useScales();
  const utils = trpc.useUtils();
  const picked = classId ?? names.classes[0]?.id ?? null;
  const q = trpc.exam.resultsV2.classSubjects.useQuery({ ...base, academicYearId: yearId, classId: picked ?? "" }, { enabled: Boolean(yearId && picked) && has("subject:read"), staleTime: 30_000 });
  const saveScale = trpc.exam.resultsV2.saveSubjectScale.useMutation();
  const [editing, setEditing] = useState<Row | null>(null);
  const [combining, setCombining] = useState<Row | null>(null);
  const canEdit = has("subject:update");
  const rows = q.data ?? [];
  const byMapping = new Map(rows.map((r) => [r.mappingId, r]));
  const activeScales = (scales.data ?? []).filter((s) => s.isActive);
  const refresh = () => Promise.all([utils.exam.resultsV2.classSubjects.invalidate(), utils.exam.resultsV2.class.invalidate()]);

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 px-[18px] pt-4 pb-3">
        <h3 className="text-sm font-semibold">{c.parts.title}</h3>
        <span className="text-[12.5px] text-muted-foreground">{c.parts.sub}</span>
        <select className={cn(selectClass, "ml-auto min-w-[160px]")} value={picked ?? ""} onChange={(ev) => setClassId(ev.target.value)} aria-label={c.parts.pickClass}>
          {names.classes.map((k) => (
            <option key={k.id} value={k.id}>
              {k.name}
            </option>
          ))}
        </select>
      </div>
      {q.isLoading ? (
        <div className="p-[18px]">
          <Skeleton className="h-40" />
        </div>
      ) : q.isError ? (
        <Empty title={errorMessage(q.error)} />
      ) : rows.length === 0 ? (
        <p className="px-[18px] py-8 text-[13.5px] text-muted-foreground">{c.parts.noSubjects}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13.5px]">
            <thead>
              <tr>
                <th className={cn(th, "pl-[18px]")}>{c.parts.cols.subject}</th>
                <th className={th}>{c.parts.cols.type}</th>
                <th className={th}>{c.parts.cols.parts}</th>
                <th className={th}>{c.parts.cols.combined}</th>
                <th className={th}>{c.parts.cols.scale}</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const members = rows.filter((x) => x.combinedIntoMappingId === r.mappingId);
                const parent = r.combinedIntoMappingId ? byMapping.get(r.combinedIntoMappingId) : null;
                return (
                  <tr key={r.mappingId} className="hover:bg-sunk/60">
                    <td className={cn(td, "pl-[18px]", parent && "pl-8")}>
                      <span className="font-semibold">{r.name}</span>
                      {r.isElective ? <span className="ml-2 rounded-md bg-neutral-tint px-1.5 text-[11px] font-semibold text-neutral">{c.takes.optional}</span> : null}
                      {parent ? <span className="block text-xs text-muted-foreground">{c.parts.partOf(parent.name)}</span> : null}
                    </td>
                    <td className={cn(td, "text-ink-2")}>{r.subjectTypeId ? (types.byId.get(r.subjectTypeId)?.name ?? e.none) : e.none}</td>
                    <td className={td}>
                      <button type="button" disabled={!canEdit} onClick={() => setEditing(r)} className="rounded-lg px-1.5 py-0.5 text-left hover:bg-sunk disabled:hover:bg-transparent">
                        {r.parts.length <= 1 ? (
                          <span className="text-ink-2">{r.parts[0]?.defaultMaxMarks ? `${plain(r.parts[0].defaultMaxMarks)} · pass ${plain(r.parts[0].defaultPassPercent)}%` : (r.parts[0]?.name ?? e.none)}</span>
                        ) : (
                          r.parts.map((p) => `${p.name}${p.defaultMaxMarks ? ` ${plain(p.defaultMaxMarks)}` : ""}${p.mustPassOnOwn ? "*" : ""}`).join(" + ")
                        )}
                      </button>
                    </td>
                    <td className={cn(td, "text-ink-2")}>
                      {members.length ? c.parts.madeFrom(members.map((m) => m.name).join(", "), c.parts.howOpts[r.combineMethod ?? "average"]) : <span className="text-faint">{c.parts.noCombined}</span>}
                    </td>
                    <td className={td}>
                      <select
                        className={cn(selectClass, "h-8 min-w-[150px]")}
                        disabled={!canEdit || saveScale.isPending}
                        value={r.gradingScaleId ?? ""}
                        onChange={(ev) =>
                          void saveScale
                            .mutateAsync({ ...base, mappingId: r.mappingId, gradingScaleId: ev.target.value || null })
                            .then(refresh)
                            .then(() => toast.success(c.saved))
                            .catch((err) => toast.error(errorMessage(err)))
                        }
                      >
                        <option value="">{c.parts.scaleDefault}</option>
                        {activeScales.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className={cn(td, "w-10 pr-3 text-right")}>
                      {canEdit ? (
                        <RowMenu
                          items={[
                            { label: c.parts.edit, onClick: () => setEditing(r) },
                            !parent ? { label: members.length ? c.parts.combineTitle(r.name) : c.parts.makeCombined, onClick: () => setCombining(r) } : null,
                          ]}
                        />
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {editing ? <PartsDialog row={editing} onClose={() => setEditing(null)} onDone={refresh} /> : null}
      {combining ? <CombineDialog row={combining} rows={rows} onClose={() => setCombining(null)} onDone={refresh} /> : null}
    </Card>
  );
}

function PartsDialog({ row, onClose, onDone }: { row: Row; onClose: () => void; onDone: () => Promise<unknown> }) {
  const { base } = useExamBase();
  const scales = useScales();
  const save = trpc.exam.resultsV2.saveParts.useMutation();
  const [parts, setParts] = useState<Part[]>(
    row.parts.length
      ? row.parts.map((p) => ({ id: p.id, name: p.name, max: p.defaultMaxMarks ? plain(p.defaultMaxMarks) : "", pass: plain(p.defaultPassPercent), must: p.mustPassOnOwn, scale: p.gradingScaleId }))
      : [{ name: "Written", max: "100", pass: "33", must: false, scale: null }],
  );
  const [error, setError] = useState<string | null>(null);
  const set = (i: number, change: Partial<Part>) => setParts((l) => l.map((p, j) => (j === i ? { ...p, ...change } : p)));
  const activeScales = (scales.data ?? []).filter((s) => s.isActive);
  const bad = parts.some((p) => !p.name.trim() || p.pass === "" || Number(p.pass) > 100);

  const submit = async () => {
    setError(null);
    try {
      await save.mutateAsync({
        ...base,
        mappingId: row.mappingId,
        parts: parts.map((p) => ({ ...(p.id ? { id: p.id } : {}), name: p.name.trim(), defaultMaxMarks: p.max.trim() || null, defaultPassPercent: p.pass.trim(), mustPassOnOwn: p.must, gradingScaleId: p.scale })),
      });
      await onDone();
      toast.success(c.saved);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <DeskDialog wide title={c.parts.editParts(row.name)} body={c.parts.partsBody} confirm={e.save} pending={save.isPending} disabled={bad} onClose={onClose} onSubmit={() => void submit()}>
      <div className="overflow-hidden rounded-[12px] border">
        <table className="w-full text-[13px]">
          <thead className="bg-sunk">
            <tr className="text-xs text-muted-foreground">
              <th className="px-2.5 py-2 text-left font-semibold">{c.parts.name}</th>
              <th className="w-[90px] px-2 py-2 text-left font-semibold">{c.parts.full}</th>
              <th className="w-[80px] px-2 py-2 text-left font-semibold">{c.parts.pass}</th>
              <th className="w-[90px] px-2 py-2 text-center font-semibold">{c.parts.mustPass}</th>
              <th className="px-2 py-2 text-left font-semibold">{c.parts.scale}</th>
              <th className="w-9" />
            </tr>
          </thead>
          <tbody>
            {parts.map((p, i) => (
              <tr key={i} className="border-t">
                <td className="px-2 py-1.5">
                  <input className={cn(inputClass, "h-8")} value={p.name} onChange={(ev) => set(i, { name: ev.target.value })} />
                </td>
                <td className="px-2 py-1.5">
                  <input className={cn(inputClass, "h-8 tabular-nums")} value={p.max} onChange={(ev) => set(i, { max: ev.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" />
                </td>
                <td className="px-2 py-1.5">
                  <input className={cn(inputClass, "h-8 tabular-nums")} value={p.pass} onChange={(ev) => set(i, { pass: ev.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" />
                </td>
                <td className="px-2 py-1.5 text-center">
                  <button type="button" className="inline-grid" onClick={() => set(i, { must: !p.must })} aria-label={c.parts.mustPass}>
                    <Tick on={p.must} />
                  </button>
                </td>
                <td className="px-2 py-1.5">
                  <select className={cn(selectClass, "h-8 w-full")} value={p.scale ?? ""} onChange={(ev) => set(i, { scale: ev.target.value || null })}>
                    <option value="">{c.parts.scaleDefault}</option>
                    {activeScales.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-1 py-1.5">
                  {parts.length > 1 ? (
                    <button type="button" className={btn.iconSm} onClick={() => setParts((l) => l.filter((_, j) => j !== i))} aria-label={e.remove}>
                      <Trash2Icon />
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className={cn(btn.ghostSm, "w-fit")} disabled={parts.length >= 10} onClick={() => setParts((l) => [...l, { name: l.length === 1 ? "Practical" : `Part ${l.length + 1}`, max: "", pass: "33", must: false, scale: null }])}>
        <PlusIcon />
        {c.parts.addPart}
      </button>
      {error ? <p className="text-[13px] font-medium text-danger">{error}</p> : null}
    </DeskDialog>
  );
}

function CombineDialog({ row, rows, onClose, onDone }: { row: Row; rows: Row[]; onClose: () => void; onDone: () => Promise<unknown> }) {
  const { base } = useExamBase();
  const save = trpc.exam.resultsV2.saveCombined.useMutation();
  const current = rows.filter((x) => x.combinedIntoMappingId === row.mappingId).map((x) => x.mappingId);
  const [members, setMembers] = useState<string[]>(current);
  const [method, setMethod] = useState<"average" | "add_up">(row.combineMethod ?? "average");
  const [error, setError] = useState<string | null>(null);
  const candidates = rows.filter((x) => x.mappingId !== row.mappingId && !rows.some((y) => y.combinedIntoMappingId === x.mappingId) && (!x.combinedIntoMappingId || x.combinedIntoMappingId === row.mappingId));

  const submit = async (combine: boolean) => {
    setError(null);
    try {
      await save.mutateAsync({ ...base, mappingId: row.mappingId, combine: combine ? { method, memberMappingIds: members } : null });
      await onDone();
      toast.success(c.saved);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <DeskDialog title={c.parts.combineTitle(row.name)} body={c.parts.combineBody} confirm={c.parts.combine} pending={save.isPending} disabled={members.length < 2} onClose={onClose} onSubmit={() => void submit(true)}>
      <div className="grid gap-1.5">
        <span className="text-[13px] font-semibold">{c.parts.members}</span>
        <div className="flex flex-wrap gap-1.5">
          {candidates.map((x) => {
            const on = members.includes(x.mappingId);
            return (
              <button key={x.mappingId} type="button" onClick={() => setMembers(on ? members.filter((m) => m !== x.mappingId) : [...members, x.mappingId])} className={cn("flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium", on ? "bg-primary-tint text-primary-strong" : "bg-sunk")}>
                <Tick on={on} className="size-3.5" />
                {x.name}
              </button>
            );
          })}
        </div>
      </div>
      <div className="grid gap-1.5">
        <span className="text-[13px] font-semibold">{c.parts.combineBy}</span>
        <Seg<"average" | "add_up"> label={c.parts.combineBy} value={method} onChange={setMethod} options={(["average", "add_up"] as const).map((v) => ({ value: v, label: c.parts.howOpts[v] }))} />
      </div>
      {current.length ? (
        <button type="button" className={cn(btn.ghostSm, "w-fit text-danger")} onClick={() => void submit(false)} disabled={save.isPending}>
          {c.parts.uncombine}
        </button>
      ) : null}
      {error ? <p className="text-[13px] font-medium text-danger">{error}</p> : null}
    </DeskDialog>
  );
}
