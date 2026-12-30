"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";

import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { academicsCopy as c } from "../copy";
import { startingType, useRefreshAcademics, type ClassRow, type MappingRow, type SectionRow, type SubjectRow, type SubjectType } from "../data";
import { DeskDialog, Field, Seg, Switch, Tick, inputClass } from "../ui";

// ─── Class ────────────────────────────────────────────────────────────────

/** The class after the highest ordinary one (1–12); else the first free rung; else one past the top. */
function suggestOrder(classes: readonly ClassRow[]): number {
  const used = new Set(classes.map((x) => x.numericOrder));
  const top = Math.max(0, ...classes.map((x) => x.numericOrder).filter((n) => n >= 1 && n <= 12));
  if (top < 12 && !used.has(top + 1)) return top + 1;
  for (let n = 1; n <= 12; n++) if (!used.has(n)) return n;
  return Math.min(20, Math.max(0, ...used) + 1);
}

export function ClassDialog({
  row,
  classes,
  onClose,
  onSaved,
}: {
  row: ClassRow | null;
  classes: readonly ClassRow[];
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const { organizationId, writeScopeArgs } = useActiveContext();
  const refresh = useRefreshAcademics();
  const nextOrder = suggestOrder(classes);
  const [name, setName] = useState(row?.name ?? (classes.length ? `Class ${nextOrder}` : ""));
  const [order, setOrder] = useState(String(row?.numericOrder ?? nextOrder));
  const [note, setNote] = useState(row?.description ?? "");
  const create = trpc.academic.class.create.useMutation();
  const update = trpc.academic.class.update.useMutation();
  const pending = create.isPending || update.isPending;
  const orderN = Number(order);
  const orderOk = order.trim() !== "" && Number.isInteger(orderN) && orderN >= -10 && orderN <= 20;
  const clash = classes.find((x) => x.id !== row?.id && x.name.trim().toLowerCase() === name.trim().toLowerCase());

  const submit = async () => {
    const data = { name: name.trim(), numericOrder: orderN, description: note.trim() || undefined };
    try {
      if (row) {
        await update.mutateAsync({ organizationId, id: row.id, data });
        toast.success(c.classes.saved);
        await refresh();
        onSaved?.(row.id);
      } else {
        const scope = writeScopeArgs();
        if (!scope) return;
        const made = await create.mutateAsync({ ...scope, data });
        toast.success(c.classes.created(made.name));
        await refresh();
        onSaved?.(made.id);
      }
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <DeskDialog
      title={row ? c.classForm.editTitle(row.name) : c.classForm.addTitle}
      confirm={row ? c.save : c.classForm.add}
      pending={pending}
      disabled={!name.trim() || !orderOk || Boolean(clash)}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_120px] gap-3">
        <Field label={c.classForm.name} error={clash ? c.sectionForm.taken(clash.name) : null}>
          <input autoFocus className={inputClass} value={name} maxLength={100} placeholder={c.classForm.namePlaceholder} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={c.classForm.order.split(" ")[0]!}>
          <input className={inputClass} type="number" min={-10} max={20} value={order} onChange={(e) => setOrder(e.target.value)} />
        </Field>
      </div>
      <p className="-mt-2 text-xs text-muted-foreground">{c.classForm.orderHint}</p>
      <Field label={c.classForm.description}>
        <input className={inputClass} value={note} maxLength={255} placeholder={c.classForm.descriptionPlaceholder} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </DeskDialog>
  );
}

const LADDER: readonly { name: string; order: number }[] = [
  { name: "Nursery", order: -3 },
  { name: "LKG", order: -2 },
  { name: "UKG", order: -1 },
  ...Array.from({ length: 12 }, (_, i) => ({ name: `Class ${i + 1}`, order: i + 1 })),
];

/** Ticks the usual Indian ladder; a class that could not be made stays ticked for a retry. */
export function LadderDialog({ classes, onClose }: { classes: readonly ClassRow[]; onClose: () => void }) {
  const { writeScopeArgs } = useActiveContext();
  const refresh = useRefreshAcademics();
  const create = trpc.academic.class.createMany.useMutation();
  const have = useMemo(() => new Set(classes.map((x) => x.name.trim().toLowerCase())), [classes]);
  const haveOrder = useMemo(() => new Set(classes.map((x) => x.numericOrder)), [classes]);
  const isHad = (r: { name: string; order: number }) => have.has(r.name.toLowerCase()) || haveOrder.has(r.order);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(LADDER.filter((r) => !isHad(r)).map((r) => r.name)));
  const [busy, setBusy] = useState(false);
  const fresh = LADDER.filter((r) => picked.has(r.name) && !isHad(r));

  const setPreset = (upTo: number) => setPicked(new Set(LADDER.filter((r) => r.order <= upTo && !isHad(r)).map((r) => r.name)));

  const submit = async () => {
    const scope = writeScopeArgs();
    if (!scope) return;
    setBusy(true);
    let failed: string[];
    try {
      const out = await create.mutateAsync({ ...scope, classes: fresh.map((r) => ({ name: r.name, numericOrder: r.order })) });
      failed = out.failed.map((f) => fresh[f.index]!.name);
    } catch (e) {
      setBusy(false);
      toast.error(errorMessage(e));
      await refresh();
      return;
    }
    const made = fresh.length - failed.length;
    await refresh();
    setBusy(false);
    if (made) toast.success(c.classes.createdMany(made));
    if (failed.length) {
      toast.error(c.ladder.failed(failed.length));
      setPicked(new Set(failed));
    } else onClose();
  };

  return (
    <DeskDialog title={c.ladder.title} body={c.ladder.body} confirm={c.ladder.add(fresh.length)} pending={busy} disabled={fresh.length === 0} wide onClose={onClose} onSubmit={() => void submit()}>
      <div className="flex gap-1.5">
        <button type="button" className="h-7 rounded-full bg-sunk px-3 text-[12.5px] font-semibold hover:bg-neutral-tint" onClick={() => setPreset(12)}>{c.ladder.preset}</button>
        <button type="button" className="h-7 rounded-full bg-sunk px-3 text-[12.5px] font-semibold hover:bg-neutral-tint" onClick={() => setPreset(8)}>{c.ladder.primaryOnly}</button>
        <button type="button" className="ml-auto h-7 rounded-full px-3 text-[12.5px] font-semibold text-muted-foreground hover:bg-sunk" onClick={() => setPicked(new Set())}>{c.ladder.clear}</button>
      </div>
      <div className="grid grid-cols-5 gap-1.5">
        {LADDER.map((r) => {
          const had = isHad(r);
          const on = had || picked.has(r.name);
          return (
            <button
              key={r.name}
              type="button"
              disabled={had}
              title={had ? c.ladder.have : undefined}
              onClick={() =>
                setPicked((p) => {
                  const n = new Set(p);
                  if (n.has(r.name)) n.delete(r.name);
                  else n.add(r.name);
                  return n;
                })
              }
              className={cn(
                "flex h-10 items-center gap-2 rounded-[10px] px-2.5 text-left text-[13px] font-semibold shadow-[inset_0_0_0_1px_var(--line-strong)] transition-colors hover:bg-sunk disabled:cursor-default disabled:bg-sunk disabled:text-faint",
                on && !had && "bg-primary-tint text-primary-strong shadow-[inset_0_0_0_1.5px_var(--primary)] hover:bg-primary-tint",
              )}
            >
              <Tick on={on} className={had ? "bg-faint" : undefined} />
              {r.name}
            </button>
          );
        })}
      </div>
    </DeskDialog>
  );
}

// ─── Section ──────────────────────────────────────────────────────────────

const splitNames = (v: string) =>
  [...new Set(v.split(/[,\n]/).map((x) => x.trim()).filter(Boolean))];

/** Next letters after the ones a class already has: A, B → "C". */
function nextLetter(existing: readonly SectionRow[]): string {
  const used = new Set(existing.map((s) => s.name.trim().toUpperCase()));
  for (let i = 0; i < 26; i++) {
    const l = String.fromCharCode(65 + i);
    if (!used.has(l)) return l;
  }
  return "";
}

export function SectionDialog({
  cls,
  row,
  existing,
  onClose,
}: {
  cls: ClassRow;
  row: SectionRow | null;
  existing: readonly SectionRow[];
  onClose: () => void;
}) {
  const { organizationId, writeScopeArgs, activeSession } = useActiveContext();
  const refresh = useRefreshAcademics();
  const create = trpc.academic.section.createMany.useMutation();
  const update = trpc.academic.section.update.useMutation();
  const [names, setNames] = useState(row ? row.name : existing.length === 0 ? "A" : nextLetter(existing));
  const [seats, setSeats] = useState(row?.maxStudents ? String(row.maxStudents) : "");
  const [room, setRoom] = useState(row?.roomNumber ?? "");
  const [stream, setStream] = useState(row?.stream ?? "");
  const [house, setHouse] = useState(row?.house ?? "");
  const [shift, setShift] = useState<"" | "morning" | "day" | "evening">(row?.shift ?? "");
  const [more, setMore] = useState(Boolean(row?.stream || row?.house || row?.shift));
  const [busy, setBusy] = useState(false);

  const list = row ? [names.trim()].filter(Boolean) : splitNames(names);
  const taken = list.filter((n) => existing.some((s) => s.id !== row?.id && s.name.trim().toLowerCase() === n.toLowerCase()));
  const seatsN = seats.trim() ? Number(seats) : null;
  const seatsOk = seatsN === null || (Number.isInteger(seatsN) && seatsN >= 1 && seatsN <= 200);
  // Text fields send "" to clear an old value; seats can only be changed, not
  // cleared (the contract takes a number or nothing), as on the phone.
  const text = (v: string, old: string | null | undefined) => (v.trim() ? v.trim() : old ? "" : undefined);
  const extra = {
    ...(seatsN !== null ? { maxStudents: seatsN } : {}),
    ...(shift ? { shift } : {}),
    roomNumber: text(room, row?.roomNumber),
    stream: text(stream, row?.stream),
    house: text(house, row?.house),
  };

  const submit = async () => {
    setBusy(true);
    try {
      if (row) {
        await update.mutateAsync({
          organizationId,
          id: row.id,
          data: { name: list[0]!, ...extra },
        });
        toast.success(c.sectionForm.saved);
      } else {
        const scope = writeScopeArgs();
        if (!scope || !activeSession) return;
        const made = await create.mutateAsync({ ...scope, sections: list.map((name) => ({ name, classId: cls.id, academicYearId: activeSession.id, ...extra })) });
        toast.success(c.sectionForm.created(made.length));
      }
      await refresh();
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <DeskDialog
      title={row ? c.sectionForm.editTitle(row.name) : c.sectionForm.addTitle(cls.name)}
      body={row ? c.sectionForm.classFixed(cls.name) : undefined}
      confirm={row ? c.save : c.sectionForm.add(list.length)}
      pending={busy}
      disabled={list.length === 0 || taken.length > 0 || !seatsOk}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <Field
        label={row ? c.sectionForm.name : c.sectionForm.names}
        hint={row ? undefined : c.sectionForm.namesHint}
        error={taken.length ? c.sectionForm.taken(taken.join(", ")) : null}
      >
        <input autoFocus className={inputClass} value={names} maxLength={row ? 50 : 300} onChange={(e) => setNames(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={c.sectionForm.seats} error={seatsOk ? null : c.sectionForm.seatsHint}>
          <input className={inputClass} type="number" min={1} max={200} placeholder={c.optional} value={seats} onChange={(e) => setSeats(e.target.value)} />
        </Field>
        <Field label={c.sectionForm.room}>
          <input className={inputClass} maxLength={20} placeholder={c.optional} value={room} onChange={(e) => setRoom(e.target.value)} />
        </Field>
      </div>
      {more ? (
        <>
        <Field label={c.sectionForm.shift}>
          <Seg
            label={c.sectionForm.shift}
            value={shift || "none"}
            options={[
              { value: "none", label: c.sectionForm.shifts.none },
              { value: "morning", label: c.sectionForm.shifts.morning },
              { value: "day", label: c.sectionForm.shifts.day },
              { value: "evening", label: c.sectionForm.shifts.evening },
            ]}
            onChange={(v) => setShift(v === "none" ? "" : (v as "morning" | "day" | "evening"))}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={c.sectionForm.stream}>
            <input className={inputClass} maxLength={50} placeholder={c.sectionForm.streamPlaceholder} value={stream} onChange={(e) => setStream(e.target.value)} />
          </Field>
          <Field label={c.sectionForm.house}>
            <input className={inputClass} maxLength={50} placeholder={c.sectionForm.housePlaceholder} value={house} onChange={(e) => setHouse(e.target.value)} />
          </Field>
        </div>
        </>
      ) : (
        <button type="button" className="-mt-1 justify-self-start text-[13px] font-semibold text-primary-strong hover:underline" onClick={() => setMore(true)}>
          + {c.sectionForm.moreFields}
        </button>
      )}
    </DeskDialog>
  );
}

// ─── Subjects in a class ──────────────────────────────────────────────────

export function AddSubjectsDialog({
  cls,
  subjects,
  mapped,
  types,
  onClose,
}: {
  cls: ClassRow;
  subjects: readonly SubjectRow[];
  mapped: readonly MappingRow[];
  types: readonly SubjectType[];
  onClose: () => void;
}) {
  const { scopeArgs, activeSession, schoolId } = useActiveContext();
  const refresh = useRefreshAcademics();
  const create = trpc.assignment.subjectMapping.createMany.useMutation();
  const left = subjects.filter((s) => !mapped.some((m) => m.subjectId === s.id));
  const [find, setFind] = useState("");
  const shown = find.trim() ? left.filter((s) => [s.name, s.shortName, s.code].some((v) => v?.toLowerCase().includes(find.trim().toLowerCase()))) : left;
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [typeId, setTypeId] = useState<string>(startingType(types) ?? "");
  const [busy, setBusy] = useState(false);
  const yearId = activeSession?.id ?? "";

  const submit = async () => {
    setBusy(true);
    const first = Math.max(0, ...mapped.map((m) => m.sequenceNumber)) + 1;
    const list = left.filter((x) => picked.has(x.id));
    let failed: string[];
    try {
      const out = await create.mutateAsync({
        ...scopeArgs(),
        schoolId: schoolId ?? "",
        mappings: list.map((s, i) => ({ academicYearId: yearId, classId: cls.id, subjectId: s.id, subjectTypeId: typeId, isElective: false, sequenceNumber: first + i })),
      });
      failed = out.failed.map((f) => list[f.index]!.id);
    } catch (e) {
      setBusy(false);
      toast.error(errorMessage(e));
      await refresh();
      return;
    }
    const made = list.length - failed.length;
    await refresh();
    setBusy(false);
    if (made) toast.success(c.addSubjects.added(made));
    if (failed.length) {
      toast.error(c.addSubjects.failed(failed.length));
      setPicked(new Set(failed));
    } else onClose();
  };

  const allOn = left.length > 0 && left.every((s) => picked.has(s.id));
  return (
    <DeskDialog
      title={c.addSubjects.title(cls.name)}
      body={c.addSubjects.body}
      confirm={c.addSubjects.add(picked.size)}
      pending={busy}
      disabled={picked.size === 0 || !typeId}
      wide
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      {left.length === 0 ? (
        <p className="rounded-[10px] bg-sunk px-3 py-4 text-center text-muted-foreground">{c.addSubjects.noneLeft}</p>
      ) : (
        <div className="grid gap-2">
        {left.length > 10 ? (
          <input autoFocus className={inputClass} value={find} onChange={(e) => setFind(e.target.value)} placeholder={c.subjects.search} />
        ) : null}
        <div className="max-h-[320px] overflow-auto rounded-[12px] shadow-[inset_0_0_0_1px_var(--line-strong)]">
          <button
            type="button"
            onClick={() => setPicked(allOn ? new Set() : new Set(left.map((s) => s.id)))}
            className="sticky top-0 z-10 flex h-10 w-full items-center gap-2.5 border-b bg-card px-3 text-left text-[12.5px] font-semibold text-muted-foreground"
          >
            <Tick on={allOn} partial={!allOn && picked.size > 0} />
            {c.mapClasses.all}
            <span className="ml-auto font-medium">{c.nSubjects(left.length)}</span>
          </button>
          {shown.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() =>
                setPicked((p) => {
                  const n = new Set(p);
                  if (n.has(s.id)) n.delete(s.id);
                  else n.add(s.id);
                  return n;
                })
              }
              className="flex h-10 w-full items-center gap-2.5 border-b px-3 text-left last:border-b-0 hover:bg-sunk"
            >
              <Tick on={picked.has(s.id)} />
              <span className="font-semibold">{s.name}</span>
              {s.shortName && s.shortName !== s.name ? <span className="text-muted-foreground">{s.shortName}</span> : null}
              {s.code && s.code !== s.shortName ? <span className="ml-auto text-xs text-faint tabular-nums">{s.code}</span> : null}
            </button>
          ))}
        </div>
        </div>
      )}
      {types.length === 0 ? (
        <p className="text-[13px] text-caution">{c.addSubjects.noType}</p>
      ) : types.length > 1 ? (
        <Field label={c.addSubjects.type} hint={c.mappingForm.typeHint}>
          <TypePicker types={types} value={typeId} onChange={setTypeId} />
        </Field>
      ) : null}
    </DeskDialog>
  );
}

export function TypePicker({ types, value, onChange }: { types: readonly SubjectType[]; value: string; onChange: (id: string) => void }) {
  if (types.length <= 4) {
    return <Seg label={c.mappingForm.type} value={value} options={types.map((t) => ({ value: t.id, label: t.name }))} onChange={onChange} />;
  }
  return (
    <select className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
      {!value ? <option value="">{c.mappingForm.pickType}</option> : null}
      {types.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name}
        </option>
      ))}
    </select>
  );
}

export function MappingDialog({
  cls,
  subject,
  row,
  types,
  onClose,
}: {
  cls: ClassRow;
  subject: SubjectRow | undefined;
  row: MappingRow;
  types: readonly SubjectType[];
  onClose: () => void;
}) {
  const { scopeArgs } = useActiveContext();
  const refresh = useRefreshAcademics();
  const update = trpc.assignment.subjectMapping.update.useMutation();
  const [typeId, setTypeId] = useState(row.subjectTypeId ?? startingType(types) ?? "");
  const [elective, setElective] = useState(row.isElective);
  const submit = async () => {
    try {
      await update.mutateAsync({ ...scopeArgs(), id: row.id, data: { isElective: elective, ...(typeId ? { subjectTypeId: typeId } : {}) } });
      toast.success(c.mappingForm.saved);
      await refresh();
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  return (
    <DeskDialog title={c.mappingForm.title(subject?.name ?? "", cls.name)} confirm={c.save} pending={update.isPending} disabled={!typeId} onClose={onClose} onSubmit={() => void submit()}>
      <Field label={c.mappingForm.type} hint={c.mappingForm.typeHint}>
        <TypePicker types={types} value={typeId} onChange={setTypeId} />
      </Field>
      <div className="flex items-start gap-3 rounded-[12px] bg-sunk px-3.5 py-3">
        <Switch on={elective} onChange={setElective} label={c.mappingForm.elective} />
        <span>
          <b className="block text-[13.5px] font-semibold">{c.mappingForm.elective}</b>
          <span className="text-[12.5px] text-muted-foreground">{c.mappingForm.electiveHint}</span>
        </span>
      </div>
    </DeskDialog>
  );
}

/** A plain "are you sure" in the desk's dialog. */
export function ConfirmDialog({
  title,
  body,
  confirm,
  danger,
  blocked,
  onClose,
  onConfirm,
}: {
  title: string;
  body: string;
  confirm: string;
  danger?: boolean;
  /** Why it cannot go ahead yet; shown in place of the body, with the button off. */
  blocked?: string | null;
  onClose: () => void;
  onConfirm: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <DeskDialog
      title={title}
      body={blocked || body}
      confirm={confirm}
      danger={danger}
      disabled={Boolean(blocked)}
      pending={busy}
      onClose={onClose}
      onSubmit={async () => {
        setBusy(true);
        try {
          await onConfirm();
          onClose();
        } catch (e) {
          toast.error(errorMessage(e));
        } finally {
          setBusy(false);
        }
      }}
    />
  );
}
