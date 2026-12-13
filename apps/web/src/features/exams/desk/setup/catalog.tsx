"use client";

import { PlusIcon, StarIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { useCreateParam } from "@/lib/use-create-param";
import { cn } from "@/lib/utils";

import { examsCopy as e } from "../copy";
import { useExamBase, useScales, useSubjectTypes, type ScaleRow, type SubjectTypeRow } from "../data";
import { plain } from "../lib";
import { Card, CardHead, DeskDialog, Field, RowMenu, Seg, Skeleton, Tag, btn, inputClass, td, th } from "../ui";
import { setupCopy as c } from "./copy";

// ---------------------------------------------------------------------------
// Grading scales
// ---------------------------------------------------------------------------

type Band = { grade: string; from: string; point: string; descriptor: string };

/** A scale's bands, best first, each "from %" up to the next band's start. */
export function ScalesSection() {
  const { base, has } = useExamBase();
  const scales = useScales();
  const utils = trpc.useUtils();
  const makeDefault = trpc.exam.gradingScales.makeDefault.useMutation();
  const [editing, setEditing] = useState<ScaleRow | "new" | null>(null);
  const canEdit = has("exam:update");
  const list = (scales.data ?? []).filter((s) => s.isActive);
  useCreateParam(Boolean(scales.data) && canEdit, () => setEditing("new"));

  return (
    <Card>
      <CardHead
        title={c.scales.title}
        meta={c.scales.sub}
        right={
          canEdit ? (
            <button type="button" className={cn(btn.pri, "h-[30px] rounded-lg px-3 text-[12.5px]")} onClick={() => setEditing("new")}>
              <PlusIcon className="size-3.5" />
              {c.scales.add}
            </button>
          ) : null
        }
      />
      {scales.isLoading ? (
        <div className="p-[18px]">
          <Skeleton className="h-32" />
        </div>
      ) : list.length === 0 ? (
        <p className="px-[18px] py-8 text-[13.5px] text-muted-foreground">{c.scales.none}</p>
      ) : (
        <div className="grid gap-3 p-[18px] md:grid-cols-2 xl:grid-cols-3">
          {list.map((s) => {
            const bands = [...s.bands].sort((a, b) => Number(b.minMarks) - Number(a.minMarks));
            return (
              <div key={s.id} className="rounded-[12px] border p-4">
                <div className="mb-3 flex items-center gap-2">
                  <b className="font-heading text-base font-semibold">{s.name}</b>
                  {s.isDefault ? <Tag tone="pos">{c.scales.default}</Tag> : null}
                  {s.isLocked ? <Tag tone="neu">{c.scales.used}</Tag> : null}
                  {canEdit ? (
                    <button type="button" className={cn(btn.secSm, "ml-auto")} onClick={() => setEditing(s)}>
                        {c.scales.edit}
                      </button>
                  ) : null}
                  {canEdit && !s.isDefault ? (
                    <RowMenu
                      items={[
                        !s.isDefault
                          ? {
                              label: c.scales.makeDefault,
                              icon: <StarIcon className="size-4" />,
                              onClick: () =>
                                void makeDefault
                                  .mutateAsync({ ...base, id: s.id })
                                  .then(() => utils.exam.gradingScales.list.invalidate())
                                  .then(() => toast.success(c.saved))
                                  .catch((err) => toast.error(errorMessage(err))),
                            }
                          : null,
                      ]}
                    />
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {bands.map((b) => (
                    <span key={b.id} className="rounded-lg bg-sunk px-2 py-1 text-[12px]" title={b.descriptor ?? undefined}>
                      <b className="font-semibold">{b.gradeLabel}</b> <span className="tabular-nums text-muted-foreground">{plain(b.minMarks)}+</span>
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {editing ? <ScaleDialog scale={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
    </Card>
  );
}

const STARTER: Band[] = [
  { grade: "A1", from: "91", point: "10", descriptor: "Outstanding" },
  { grade: "A2", from: "81", point: "9", descriptor: "Excellent" },
  { grade: "B1", from: "71", point: "8", descriptor: "Very good" },
  { grade: "B2", from: "61", point: "7", descriptor: "Good" },
  { grade: "C1", from: "51", point: "6", descriptor: "Above average" },
  { grade: "C2", from: "41", point: "5", descriptor: "Average" },
  { grade: "D", from: "33", point: "4", descriptor: "Pass" },
  { grade: "E", from: "0", point: "0", descriptor: "Needs improvement" },
];

function ScaleDialog({ scale, onClose }: { scale: ScaleRow | null; onClose: () => void }) {
  const { base } = useExamBase();
  const utils = trpc.useUtils();
  const create = trpc.exam.gradingScales.create.useMutation();
  const update = trpc.exam.gradingScales.update.useMutation();
  const replace = trpc.exam.gradingScales.replaceBands.useMutation();
  const [name, setName] = useState(scale?.name ?? c.scales.starterName);
  const [bands, setBands] = useState<Band[]>(
    scale
      ? [...scale.bands].sort((a, b) => Number(b.minMarks) - Number(a.minMarks)).map((b) => ({ grade: b.gradeLabel, from: plain(b.minMarks), point: b.gradePoint ? plain(b.gradePoint) : "", descriptor: b.descriptor ?? "" }))
      : STARTER,
  );
  const [error, setError] = useState<string | null>(null);
  const locked = scale?.isLocked ?? false;
  const set = (i: number, change: Partial<Band>) => setBands((l) => l.map((b, j) => (j === i ? { ...b, ...change } : b)));

  const problem = (() => {
    if (bands.some((b) => !b.grade.trim())) return c.scales.needGrade;
    const sorted = [...bands].sort((a, b) => Number(a.from) - Number(b.from));
    if (Number(sorted[0]?.from ?? 1) !== 0) return c.scales.noBottom;
    for (let i = 1; i < sorted.length; i++) if (Number(sorted[i]!.from) <= Number(sorted[i - 1]!.from) || Number(sorted[i]!.from) > 100) return c.scales.gap(sorted[i]!.from);
    return null;
  })();

  const payload = () => {
    const sorted = [...bands].sort((a, b) => Number(a.from) - Number(b.from));
    return sorted.map((b, i) => ({
      minMarks: String(Number(b.from)),
      maxMarks: String(i === sorted.length - 1 ? 100 : Number(sorted[i + 1]!.from)),
      gradeLabel: b.grade.trim().toUpperCase(),
      gradePoint: b.point.trim() ? String(Number(b.point)) : null,
      ...(b.descriptor.trim() ? { descriptor: b.descriptor.trim() } : {}),
      sequenceNumber: sorted.length - i,
    }));
  };

  const submit = async () => {
    setError(null);
    try {
      if (scale) {
        if (name.trim() !== scale.name) await update.mutateAsync({ ...base, id: scale.id, data: { name: name.trim() } });
        if (!locked) await replace.mutateAsync({ ...base, id: scale.id, bands: payload() });
      } else {
        await create.mutateAsync({ ...base, name: name.trim(), bands: payload() });
      }
      await Promise.all([utils.exam.gradingScales.list.invalidate(), utils.exam.resultsV2.class.invalidate()]);
      toast.success(c.saved);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <DeskDialog
      wide
      title={scale ? c.scales.editTitle(scale.name) : c.scales.newTitle}
      body={locked ? c.scales.lockedNote : c.scales.bandsHelp}
      confirm={e.save}
      pending={create.isPending || update.isPending || replace.isPending}
      disabled={!name.trim() || (!locked && Boolean(problem))}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <Field label={c.scales.name}>
        <input className={inputClass} value={name} onChange={(ev) => setName(ev.target.value)} placeholder="CBSE 9-point" autoFocus />
      </Field>
      <div className="max-h-[360px] overflow-y-auto rounded-[12px] border">
        <table className="w-full text-[13px]">
          <thead className="sticky top-0 bg-sunk">
            <tr className="text-xs text-muted-foreground">
              <th className="w-[90px] px-2.5 py-2 text-left font-semibold">{c.scales.grade}</th>
              <th className="w-[90px] px-2 py-2 text-left font-semibold">{c.scales.from}</th>
              <th className="w-[70px] px-2 py-2 text-left font-semibold">{c.scales.to}</th>
              <th className="w-[70px] px-2 py-2 text-left font-semibold">{c.scales.point}</th>
              <th className="px-2 py-2 text-left font-semibold">{c.scales.descriptor}</th>
              <th className="w-9" />
            </tr>
          </thead>
          <tbody>
            {bands.map((b, i) => {
              const above = [...bands].map((x) => Number(x.from)).filter((f) => f > Number(b.from));
              const to = above.length ? Math.min(...above) : 100;
              return (
                <tr key={i} className="border-t">
                  <td className="px-2 py-1.5">
                    <input className={cn(inputClass, "h-8 font-semibold uppercase")} value={b.grade} disabled={locked} onChange={(ev) => set(i, { grade: ev.target.value.slice(0, 10) })} />
                  </td>
                  <td className="px-2 py-1.5">
                    <input className={cn(inputClass, "h-8 tabular-nums")} value={b.from} disabled={locked} onChange={(ev) => set(i, { from: ev.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" />
                  </td>
                  <td className="px-2 py-1.5 tabular-nums text-muted-foreground">{`< ${to}`}</td>
                  <td className="px-2 py-1.5">
                    <input className={cn(inputClass, "h-8 tabular-nums")} value={b.point} disabled={locked} onChange={(ev) => set(i, { point: ev.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" />
                  </td>
                  <td className="px-2 py-1.5">
                    <input className={cn(inputClass, "h-8")} value={b.descriptor} disabled={locked} onChange={(ev) => set(i, { descriptor: ev.target.value.slice(0, 100) })} />
                  </td>
                  <td className="px-1 py-1.5">
                    {!locked && bands.length > 1 ? (
                      <button type="button" className={btn.iconSm} onClick={() => setBands((l) => l.filter((_, j) => j !== i))} aria-label={e.remove}>
                        <Trash2Icon />
                      </button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!locked ? (
        <button type="button" className={cn(btn.ghostSm, "w-fit")} onClick={() => setBands((l) => [...l, { grade: "", from: "", point: "", descriptor: "" }])}>
          <PlusIcon />
          {c.scales.addBand}
        </button>
      ) : null}
      {(!locked && problem) || error ? <p className="text-[13px] font-medium text-danger">{error ?? problem}</p> : null}
    </DeskDialog>
  );
}

// ---------------------------------------------------------------------------
// Subject types
// ---------------------------------------------------------------------------

type Entered = "exam" | "term_grade";
type Marks = "number" | "grade";

/** Three questions per type: how it's entered, number or grade, and whether it counts. */
export function TypesSection() {
  const { base, has } = useExamBase();
  const types = useSubjectTypes();
  const utils = trpc.useUtils();
  const preset = trpc.exam.subjectTypes.applyPreset.useMutation();
  const makeDefault = trpc.exam.subjectTypes.makeDefault.useMutation();
  const retire = trpc.exam.subjectTypes.deactivate.useMutation();
  const [editing, setEditing] = useState<SubjectTypeRow | "new" | null>(null);
  const [retiring, setRetiring] = useState<SubjectTypeRow | null>(null);
  const canEdit = has("exam:update");
  const list = types.data ?? [];
  const refresh = () => utils.exam.subjectTypes.list.invalidate();
  const addPreset = () => void preset.mutateAsync(base).then(refresh).catch((err) => toast.error(errorMessage(err)));

  return (
    <Card>
      <CardHead
        title={c.types.title}
        meta={c.types.sub}
        right={
          canEdit ? (
            <>
              <button type="button" className={cn(btn.pri, "h-[30px] rounded-lg px-3 text-[12.5px]")} onClick={() => setEditing("new")}>
                <PlusIcon className="size-3.5" />
                {c.types.add}
              </button>
            </>
          ) : null
        }
      />
      {types.isLoading ? (
        <div className="p-[18px]">
          <Skeleton className="h-24" />
        </div>
      ) : list.length === 0 ? (
        <div className="grid justify-items-center gap-3 px-[18px] py-10 text-center text-[13.5px] text-muted-foreground">
          <p>{c.types.none}</p>
          {canEdit ? (
            <button type="button" className={btn.pri} disabled={preset.isPending} onClick={addPreset}>
              {c.types.presets}
            </button>
          ) : null}
        </div>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-[13.5px]">
            <thead>
              <tr>
                <th className={cn(th, "pl-[18px]")}>{c.types.name}</th>
                <th className={th}>{c.types.entered}</th>
                <th className={th}>{c.types.marks}</th>
                <th className={th}>{c.types.counts}</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {list.map((t) => (
                <tr key={t.id} className="hover:bg-sunk/60">
                  <td className={cn(td, "pl-[18px]")}>
                    <span className="font-semibold">{t.name}</span>
                    {t.isDefault ? <Tag tone="pos" className="ml-2">{c.types.default}</Tag> : null}
                  </td>
                  <td className={td}>{c.types.enteredOpts[(t.assessmentMode as Entered) ?? "exam"]}</td>
                  <td className={td}>{t.isGradedOnly ? c.types.marksOpts.grade : c.types.marksOpts.number}</td>
                  <td className={td}>{t.countsTowardResult ? <Tag tone="pos">{c.types.countsOpts.yes}</Tag> : <Tag tone="neu">{c.types.countsOpts.no}</Tag>}</td>
                  <td className={cn(td, "w-10 pr-3 text-right")}>
                    <span className="inline-flex items-center gap-1">
                    {canEdit ? (
                      <button type="button" className={btn.secSm} onClick={() => setEditing(t)}>
                        {e.edit}
                      </button>
                    ) : null}
                    {canEdit && !t.isDefault ? (
                      <RowMenu
                        items={[
                          !t.isDefault
                            ? {
                                label: c.types.makeDefault,
                                onClick: () =>
                                  void makeDefault
                                    .mutateAsync({ ...base, id: t.id })
                                    .then(refresh)
                                    .catch((err) => toast.error(errorMessage(err))),
                              }
                            : null,
                          !t.isDefault ? { label: c.types.retire, danger: true, onClick: () => setRetiring(t) } : null,
                        ]}
                      />
                    ) : null}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing ? <TypeDialog type={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
      {retiring ? (
        <DeskDialog
          danger
          title={c.types.retireTitle(retiring.name)}
          body={c.types.retireBody}
          confirm={c.types.retire}
          pending={retire.isPending}
          onClose={() => setRetiring(null)}
          onSubmit={() =>
            void retire
              .mutateAsync({ ...base, id: retiring.id })
              .then(refresh)
              .then(() => setRetiring(null))
              .catch((err) => toast.error(errorMessage(err)))
          }
        />
      ) : null}
    </Card>
  );
}

function TypeDialog({ type, onClose }: { type: SubjectTypeRow | null; onClose: () => void }) {
  const { base } = useExamBase();
  const utils = trpc.useUtils();
  const create = trpc.exam.subjectTypes.create.useMutation();
  const update = trpc.exam.subjectTypes.update.useMutation();
  const [name, setName] = useState(type?.name ?? "");
  const [entered, setEntered] = useState<Entered>((type?.assessmentMode as Entered) ?? "exam");
  const [marks, setMarks] = useState<Marks>(type?.isGradedOnly ? "grade" : "number");
  const [counts, setCounts] = useState(type?.countsTowardResult ?? true);
  const [error, setError] = useState<string | null>(null);
  const used = type?.hasAssessmentData ?? false;
  const countsOn = marks === "grade" ? false : counts;

  const submit = async () => {
    setError(null);
    const data = { name: name.trim(), assessmentMode: entered, isGradedOnly: marks === "grade", countsTowardResult: countsOn };
    try {
      if (type) await update.mutateAsync({ ...base, id: type.id, data: used ? { name: data.name } : data });
      else await create.mutateAsync({ ...base, data });
      await utils.exam.subjectTypes.list.invalidate();
      toast.success(c.saved);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <DeskDialog title={type ? c.types.editTitle(type.name) : c.types.newTitle} body={used ? c.types.used : undefined} confirm={e.save} pending={create.isPending || update.isPending} disabled={!name.trim()} onClose={onClose} onSubmit={() => void submit()}>
      <Field label={c.types.name}>
        <input className={inputClass} value={name} onChange={(ev) => setName(ev.target.value)} autoFocus placeholder="Co-curricular" />
      </Field>
      <fieldset disabled={used} className="grid gap-3">
        <Field label={c.types.entered}>
          <Seg<Entered> label={c.types.entered} value={entered} onChange={setEntered} options={(["exam", "term_grade"] as const).map((v) => ({ value: v, label: c.types.enteredOpts[v] }))} />
        </Field>
        <Field label={c.types.marks}>
          <Seg<Marks> label={c.types.marks} value={marks} onChange={setMarks} options={(["number", "grade"] as const).map((v) => ({ value: v, label: c.types.marksOpts[v] }))} />
        </Field>
        <Field label={c.types.counts} hint={marks === "grade" ? c.types.gradeNoCount : undefined}>
          <Seg<"yes" | "no">
            label={c.types.counts}
            value={countsOn ? "yes" : "no"}
            onChange={(v) => marks !== "grade" && setCounts(v === "yes")}
            options={(["yes", "no"] as const).map((v) => ({ value: v, label: c.types.countsOpts[v] }))}
          />
        </Field>
      </fieldset>
      {error ? <p className="text-[13px] font-medium text-danger">{error}</p> : null}
    </DeskDialog>
  );
}
