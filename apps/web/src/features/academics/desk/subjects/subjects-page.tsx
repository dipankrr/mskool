"use client";

import { Popover } from "@base-ui/react/popover";
import { BookOpenIcon, CheckIcon, LayersIcon, PencilIcon, PlusIcon, SearchIcon, Trash2Icon } from "lucide-react";
import Link from "@/components/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Spinner } from "@/components/ui/spinner";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { ConfirmDialog, TypePicker } from "../classes/dialogs";
import { academicsCopy as c } from "../copy";
import {
  startingType,
  useAcademicsBase,
  useMappingCache,
  useClassList,
  useRefreshAcademics,
  useSubjectList,
  useSubjectTypes,
  useYearMappings,
  type ClassRow,
  type MappingRow,
  type SubjectRow,
} from "../data";
import { Card, DeskDialog, Field, HealthStrip, NoAccess, PageHead, RowMenu, Seg, Skeleton, Tick, btn, inputClass, td, th } from "../ui";

type View = "list" | "grid";
type DialogState = { kind: "subject"; row: SubjectRow | null } | { kind: "retire"; row: SubjectRow } | { kind: "mapClasses"; row: SubjectRow };

/**
 * "Class 6" → "6", "Std VII" → "VII". Only a name that is just a class word and a
 * number is shortened: "Board B · ICSE 9" stays whole, or it would read as Class 9.
 */
function shortClass(name: string): string {
  const m = name.trim().match(/^(?:class|std\.?|standard|grade)\s+([0-9]{1,2}|[ivx]{1,4})$/i);
  return m ? m[1]!.toUpperCase() : name;
}

/**
 * SUBJECTS — the school's catalogue, and the session's subjects × classes
 * grid. The grid is the desk's way to set up a school's curriculum in one
 * sitting: one click puts a subject in a class, a ticked box opens its type
 * and core/elective, and a row's end puts the subject in every class at once.
 */
export function SubjectsPage() {
  const router = useRouter();
  const search = useSearchParams();
  const { has, session, yearId } = useAcademicsBase();
  const classes = useClassList();
  const subjects = useSubjectList();
  const mappings = useYearMappings();
  const [view, setView] = useState<View>(search.get("view") === "grid" ? "grid" : "list");
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<DialogState | null>(null);

  useEffect(() => {
    if (search.get("create") && has("subject:create")) {
      setDialog({ kind: "subject", row: null });
      router.replace("/subjects");
    }
  }, [search, has, router]);

  // Arriving from another link while already here (setup's "Next") switches too.
  useEffect(() => {
    if (search.get("view") === "grid") setView("grid");
  }, [search]);

  const switchView = (v: View) => {
    setView(v);
    router.replace(v === "grid" ? "/subjects?view=grid" : "/subjects");
  };

  if (!has("subject:read")) return <NoAccess />;

  const q = query.trim().toLowerCase();
  const rows = q
    ? subjects.rows.filter((s) => [s.name, s.shortName, s.code].some((v) => v?.toLowerCase().includes(q)))
    : subjects.rows;
  const unmapped = classes.data && mappings.data ? classes.rows.filter((cls) => !mappings.byClass.has(cls.id)) : [];

  return (
    <div className="pb-16">
      <PageHead
        title={c.subjects.title}
        sub={subjects.data ? c.subjects.subtitle(subjects.rows.length, session?.name ?? "") : " "}
        right={
          has("subject:create") ? (
            <button type="button" className={btn.pri} onClick={() => setDialog({ kind: "subject", row: null })}>
              <PlusIcon />
              {c.subjects.add}
            </button>
          ) : null
        }
      />
      {yearId && unmapped.length > 0 && has("subject:create") ? (
        <HealthStrip items={[{ key: "unmapped", text: c.health.noSubjects(unmapped.length), onClick: () => switchView("grid") }]} />
      ) : null}

      <Card className="overflow-hidden">
        <div className="flex items-center gap-2.5 border-b px-3.5 py-2.5">
          <Seg
            label={c.subjects.title}
            value={view}
            options={[
              { value: "list", label: c.subjects.viewList },
              { value: "grid", label: c.subjects.viewGrid },
            ]}
            onChange={switchView}
          />
          <label className="flex h-[34px] w-[260px] items-center gap-2 rounded-[9px] bg-sunk px-2.5 text-muted-foreground focus-within:ring-[3px] focus-within:ring-primary/15">
            <SearchIcon className="size-[15px]" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={c.subjects.search} className="h-full flex-1 bg-transparent text-[13.5px] text-foreground outline-none placeholder:text-faint" />
          </label>
          {view === "grid" && has("subject:create") ? <span className="ml-auto text-[12.5px] text-muted-foreground">{c.subjects.gridHint}</span> : null}
        </div>

        {subjects.isLoading || classes.isLoading ? (
          <div className="p-5"><Skeleton className="h-64 w-full" /></div>
        ) : subjects.rows.length === 0 ? (
          <div className="px-8 py-14 text-center">
            <div className="mx-auto mb-4 grid size-12 place-items-center rounded-2xl bg-area-classes-tint text-area-classes"><BookOpenIcon className="size-6" /></div>
            <h2 className="font-heading text-xl font-semibold">{c.subjects.empty}</h2>
            <p className="mx-auto mt-1.5 max-w-md text-muted-foreground">{c.subjects.emptyBody}</p>
            {has("subject:create") ? (
              <button type="button" className={cn(btn.pri, "mt-5")} onClick={() => setDialog({ kind: "subject", row: null })}><PlusIcon />{c.subjects.add}</button>
            ) : null}
          </div>
        ) : rows.length === 0 ? (
          <p className="px-6 py-12 text-center text-muted-foreground">{c.subjects.noMatch}</p>
        ) : view === "list" ? (
          <SubjectList rows={rows} classes={classes.rows} onDialog={setDialog} />
        ) : !yearId ? (
          <p className="px-6 py-12 text-center text-muted-foreground">{c.noSession}</p>
        ) : (
          <SubjectGrid rows={rows} classes={classes.rows} onDialog={setDialog} />
        )}
      </Card>

      <Dialogs dialog={dialog} classes={classes.rows} onClose={() => setDialog(null)} />
    </div>
  );
}

function SubjectList({ rows, classes, onDialog }: { rows: readonly SubjectRow[]; classes: readonly ClassRow[]; onDialog: (d: DialogState) => void }) {
  const { has, yearId } = useAcademicsBase();
  const mappings = useYearMappings();
  const classOf = useMemo(() => new Map(classes.map((x) => [x.id, x])), [classes]);
  return (
    <table className="w-full border-separate border-spacing-0 text-[13.5px]">
      <thead>
        <tr>
          <th className={cn(th, "pl-[18px]")}>{c.subjects.subject}</th>
          <th className={cn(th, "w-[110px]")}>{c.subjects.short}</th>
          <th className={cn(th, "w-[90px]")}>{c.subjects.code}</th>
          {yearId ? <th className={th}>{c.subjects.classes}</th> : null}
          <th className={cn(th, "w-[190px]")} />
        </tr>
      </thead>
      <tbody>
        {rows.map((s) => {
          const taken = (mappings.data ?? [])
            .filter((m) => m.subjectId === s.id)
            .map((m) => classOf.get(m.classId))
            .filter((x): x is ClassRow => Boolean(x))
            .sort((a, b) => a.numericOrder - b.numericOrder);
          return (
            <tr key={s.id} className="group hover:bg-sunk/60">
              <td className={cn(td, "pl-[18px]")}>
                <b className="font-semibold">{s.name}</b>
              </td>
              <td className={cn(td, "text-ink-2")}>{s.shortName || <span className="text-faint">{c.none}</span>}</td>
              <td className={cn(td, "text-ink-2 tabular-nums")}>{s.code || <span className="text-faint">{c.none}</span>}</td>
              {yearId ? (
                <td className={cn(td, "whitespace-normal")}>
                  {taken.length === 0 ? (
                    <span className="text-[13px] text-faint">{c.subjects.notTaught}</span>
                  ) : (
                    <span className="flex flex-wrap items-center gap-1">
                      {taken.map((cls) => (
                        <Link key={cls.id} href={`/classes/${cls.id}`} title={cls.name} className="inline-grid h-6 min-w-7 place-items-center rounded-[7px] bg-area-classes-tint px-1.5 text-xs font-semibold text-area-classes hover:shadow-[inset_0_0_0_1px_currentColor]">
                          {shortClass(cls.name)}
                        </Link>
                      ))}
                      <span className="ml-1 text-xs text-muted-foreground">{c.subjects.coverage(taken.length, classes.length)}</span>
                    </span>
                  )}
                </td>
              ) : null}
              <td className={cn(td, "pr-3 text-right")}>
                <span className="inline-flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                  {yearId && has("subject:create") && taken.length < classes.length ? (
                    <button type="button" className={btn.ghostSm} onClick={() => onDialog({ kind: "mapClasses", row: s })}><LayersIcon />{c.subjects.addToClasses}</button>
                  ) : null}
                  <RowMenu
                    items={[
                      has("subject:update") && { label: c.edit, icon: <PencilIcon />, onClick: () => onDialog({ kind: "subject", row: s }) },
                      has("subject:delete") && { label: c.subjects.retire, danger: true, icon: <Trash2Icon />, onClick: () => onDialog({ kind: "retire", row: s }) },
                    ]}
                  />
                </span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function SubjectGrid({ rows, classes, onDialog }: { rows: readonly SubjectRow[]; classes: readonly ClassRow[]; onDialog: (d: DialogState) => void }) {
  const { has, yearId } = useAcademicsBase();
  const { scopeArgs } = useActiveContext();
  const mappings = useYearMappings();
  const types = useSubjectTypes();
  const cache = useMappingCache();
  const create = trpc.assignment.subjectMapping.create.useMutation();
  const [busy, setBusy] = useState<string | null>(null);
  const canMap = has("subject:create");
  const typeId = startingType(types.rows);

  const put = async (s: SubjectRow, cls: ClassRow) => {
    if (!typeId) {
      toast.error(c.addSubjects.noType);
      return;
    }
    const key = `${s.id}:${cls.id}`;
    setBusy(key);
    try {
      const seq = Math.max(0, ...(mappings.byClass.get(cls.id) ?? []).map((m) => m.sequenceNumber)) + 1;
      const made = await create.mutateAsync({
        ...scopeArgs(),
        academicYearId: yearId,
        classId: cls.id,
        subjectId: s.id,
        data: { academicYearId: yearId, classId: cls.id, subjectId: s.id, subjectTypeId: typeId, isElective: false, sequenceNumber: seq },
      });
      cache.add(made);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const colCount = (cls: ClassRow) => mappings.byClass.get(cls.id)?.length ?? 0;
  // A short label ("6") reads best; two classes that would share one show their full names.
  const labels = useMemo(() => {
    const short = classes.map((cls) => shortClass(cls.name));
    return classes.map((cls, i) => (short.filter((x) => x === short[i]).length > 1 ? cls.name : short[i]!));
  }, [classes]);

  return (
    <div className="max-h-[calc(100vh-250px)] overflow-auto">
      <table className="border-separate border-spacing-0 text-[13px]">
        <thead>
          <tr>
            <th className="sticky top-0 left-0 z-30 min-w-[220px] border-r border-b bg-card px-[18px] py-2 text-left text-xs font-semibold text-muted-foreground">{c.subjects.subject}</th>
            {classes.map((cls, i) => {
              const n = colCount(cls);
              return (
                <th key={cls.id} className="sticky top-0 z-20 min-w-[64px] border-b bg-card px-1 py-2 text-center align-bottom">
                  <Link href={`/classes/${cls.id}`} title={cls.name} className="mx-auto block max-w-[92px] rounded-md px-1 py-0.5 hover:bg-sunk">
                    <b className={cn("block font-semibold text-foreground", labels[i]!.length > 4 ? "text-[11.5px] leading-tight" : "text-[13px]")}>{labels[i]}</b>
                    <span className={cn("block text-[11px] font-medium", n ? "text-faint" : "text-caution")}>{n}</span>
                  </Link>
                </th>
              );
            })}
            <th className="sticky top-0 z-20 min-w-[120px] border-b bg-card px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => {
            const missing = classes.filter((cls) => !mappings.byPair.has(`${s.id}:${cls.id}`));
            return (
              <tr key={s.id} className="group/row">
                <td className="sticky left-0 z-10 border-r border-b bg-card px-[18px] py-1.5 group-hover/row:bg-[#FAFAFB]">
                  <b className="block truncate font-semibold">{s.name}</b>
                  {s.shortName && s.shortName !== s.name ? <span className="block text-[11.5px] text-muted-foreground">{s.shortName}</span> : null}
                </td>
                {classes.map((cls) => {
                  const key = `${s.id}:${cls.id}`;
                  const m = mappings.byPair.get(key);
                  return (
                    <td key={cls.id} className="border-b p-1 text-center group-hover/row:bg-[#FAFAFB]">
                      {m ? (
                        <MappedCell s={s} cls={cls} m={m} />
                      ) : (
                        <button
                          type="button"
                          disabled={!canMap || busy !== null}
                          title={c.subjects.putIn(s.name, cls.name)}
                          aria-label={c.subjects.putIn(s.name, cls.name)}
                          onClick={() => void put(s, cls)}
                          className="group/cell mx-auto grid size-9 place-items-center rounded-[9px] text-faint transition-colors enabled:hover:bg-primary-tint enabled:hover:text-primary-strong disabled:cursor-default"
                        >
                          {busy === key ? (
                            <Spinner className="size-4" />
                          ) : (
                            <>
                              <span className="size-1.5 rounded-full bg-[#D5D9E0] group-enabled/cell:group-hover/cell:hidden" />
                              <PlusIcon className="hidden size-4 group-enabled/cell:group-hover/cell:block" strokeWidth={2.4} />
                            </>
                          )}
                        </button>
                      )}
                    </td>
                  );
                })}
                <td className="border-b px-3 text-right group-hover/row:bg-[#FAFAFB]">
                  {canMap && missing.length > 0 ? (
                    <button type="button" className={cn(btn.ghostSm, "opacity-0 group-hover/row:opacity-100 focus:opacity-100")} onClick={() => onDialog({ kind: "mapClasses", row: s })}>
                      <LayersIcon />
                      {c.subjects.addToClasses}
                    </button>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="flex items-center gap-4 px-[18px] py-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="grid size-5 place-items-center rounded-md bg-primary text-white"><CheckIcon className="size-3" strokeWidth={3} /></span>{c.subjects.gridCore}</span>
        <span className="flex items-center gap-1.5"><span className="grid size-5 place-items-center rounded-md bg-card text-[10px] font-bold text-area-fees shadow-[inset_0_0_0_1.5px_var(--area-fees)]">E</span>{c.subjects.gridElective}</span>
        <span className="flex items-center gap-1.5"><span className="grid size-5 place-items-center"><span className="size-1.5 rounded-full bg-[#D5D9E0]" /></span>{c.subjects.gridNone}</span>
      </div>
    </div>
  );
}

/** A ticked box; opens its type, core/elective and Remove. */
function MappedCell({ s, cls, m }: { s: SubjectRow; cls: ClassRow; m: MappingRow }) {
  const { has } = useAcademicsBase();
  const { scopeArgs } = useActiveContext();
  const types = useSubjectTypes();
  const cache = useMappingCache();
  const update = trpc.assignment.subjectMapping.update.useMutation();
  const end = trpc.assignment.subjectMapping.end.useMutation();
  const [open, setOpen] = useState(false);
  const canEdit = has("subject:update");
  const type = m.subjectTypeId ? types.byId.get(m.subjectTypeId) : null;

  const patch = async (data: { isElective?: boolean; subjectTypeId?: string }) => {
    try {
      cache.replace(await update.mutateAsync({ ...scopeArgs(), id: m.id, data }));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const remove = async () => {
    try {
      await end.mutateAsync({ ...scopeArgs(), id: m.id });
      setOpen(false);
      cache.drop(m.id);
      toast.success(c.curriculum.removed(s.name));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const face = m.isElective ? (
    <span className="grid size-7 place-items-center rounded-[8px] bg-card text-[11px] font-bold text-area-fees shadow-[inset_0_0_0_1.5px_var(--area-fees)]">E</span>
  ) : (
    <span className={cn("grid size-7 place-items-center rounded-[8px] text-white", m.subjectTypeId ? "bg-primary" : "bg-caution")}>
      <CheckIcon className="size-4" strokeWidth={3} />
    </span>
  );

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        title={[s.name, cls.name, type?.name ?? c.curriculum.typeMissing, m.isElective ? c.curriculum.elective : c.curriculum.core].join(" · ")}
        className="mx-auto grid size-9 place-items-center rounded-[9px] outline-none hover:bg-sunk focus-visible:ring-[3px] focus-visible:ring-primary/25 data-[popup-open]:bg-sunk"
      >
        {face}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="center" sideOffset={4} className="z-50">
          <Popover.Popup className="w-[280px] rounded-[14px] bg-popover p-3.5 text-sm shadow-pop outline-none">
            <div className="mb-3">
              <b className="block font-semibold">{s.name}</b>
              <span className="text-[12.5px] text-muted-foreground">{cls.name}</span>
            </div>
            <div className="grid gap-3">
              <div className="grid gap-1.5">
                <span className="text-xs font-semibold text-muted-foreground">{c.curriculum.kind}</span>
                <Seg
                  label={c.curriculum.kind}
                  value={m.isElective ? "e" : "c"}
                  options={[
                    { value: "c", label: c.curriculum.core },
                    { value: "e", label: c.curriculum.elective },
                  ]}
                  onChange={(v) => canEdit && void patch({ isElective: v === "e" })}
                />
              </div>
              {types.rows.length > 1 || !m.subjectTypeId ? (
                <div className="grid gap-1.5">
                  <span className="text-xs font-semibold text-muted-foreground">{c.curriculum.type}</span>
                  <TypePicker types={types.rows} value={m.subjectTypeId ?? ""} onChange={(id) => canEdit && void patch({ subjectTypeId: id })} />
                </div>
              ) : null}
              <div className="flex items-center gap-2 border-t pt-3">
                <Link href={`/classes/${cls.id}`} className={btn.ghostSm}>{cls.name} →</Link>
                {has("subject:delete") ? (
                  <button type="button" className={cn(btn.ghostSm, "ml-auto text-danger hover:bg-danger-tint")} disabled={end.isPending} onClick={() => void remove()}>
                    <Trash2Icon />
                    {c.remove}
                  </button>
                ) : null}
              </div>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Dialogs({ dialog, classes, onClose }: { dialog: DialogState | null; classes: readonly ClassRow[]; onClose: () => void }) {
  const { scopeArgs } = useActiveContext();
  const refresh = useRefreshAcademics();
  const retire = trpc.subject.deactivate.useMutation();
  const mappings = useYearMappings();
  if (!dialog) return null;
  switch (dialog.kind) {
    case "subject":
      return <SubjectDialog row={dialog.row} onClose={onClose} />;
    case "mapClasses":
      return <MapClassesDialog subject={dialog.row} classes={classes} onClose={onClose} />;
    case "retire":
      return (
        <ConfirmDialog
          title={c.subjects.retireTitle(dialog.row.name)}
          body={c.subjects.retireBody}
          blocked={(() => {
            const taking = classes.filter((x) => mappings.byPair.has(`${dialog.row.id}:${x.id}`));
            return taking.length ? c.subjects.retireBlocked(dialog.row.name, taking.map((x) => x.name)) : null;
          })()}
          confirm={c.retire}
          danger
          onClose={onClose}
          onConfirm={async () => {
            await retire.mutateAsync({ ...scopeArgs(), id: dialog.row.id });
            toast.success(c.subjects.retired(dialog.row.name));
            await refresh();
          }}
        />
      );
  }
}

export function SubjectDialog({ row, onClose, onSaved }: { row: SubjectRow | null; onClose: () => void; onSaved?: (s: SubjectRow) => void }) {
  const { scopeArgs, schoolId } = useActiveContext();
  const subjects = useSubjectList();
  const refresh = useRefreshAcademics();
  const create = trpc.subject.create.useMutation();
  const update = trpc.subject.update.useMutation();
  const [name, setName] = useState(row?.name ?? "");
  const [short, setShort] = useState(row?.shortName ?? "");
  const [code, setCode] = useState(row?.code ?? "");
  const clash = subjects.rows.find((s) => s.id !== row?.id && s.name.trim().toLowerCase() === name.trim().toLowerCase());
  const submit = async () => {
    const data = {
      name: name.trim(),
      shortName: short.trim() || (row?.shortName ? "" : undefined),
      code: code.trim() || (row?.code ? "" : undefined),
    };
    try {
      if (row) {
        const saved = await update.mutateAsync({ ...scopeArgs(), schoolId: schoolId ?? "", id: row.id, data });
        toast.success(c.subjects.saved);
        onSaved?.(saved);
      } else {
        const made = await create.mutateAsync({ ...scopeArgs(), schoolId: schoolId ?? "", data });
        toast.success(c.subjects.created(made.name));
        onSaved?.(made);
      }
      await refresh();
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  return (
    <DeskDialog
      title={row ? c.subjectForm.editTitle(row.name) : c.subjectForm.addTitle}
      confirm={row ? c.save : c.subjectForm.add}
      pending={create.isPending || update.isPending}
      disabled={!name.trim() || Boolean(clash)}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <Field label={c.subjectForm.name} error={clash ? c.sectionForm.taken(clash.name) : null}>
        <input autoFocus className={inputClass} value={name} maxLength={150} placeholder={c.subjectForm.namePlaceholder} onChange={(e) => setName(e.target.value)} />
      </Field>
      <div className="grid grid-cols-[minmax(0,1fr)_120px] gap-3">
        <Field label={c.subjectForm.short} hint={c.subjectForm.shortHint}>
          <input className={inputClass} value={short} maxLength={20} placeholder={c.subjectForm.shortPlaceholder} onChange={(e) => setShort(e.target.value)} />
        </Field>
        <Field label={c.subjectForm.code}>
          <input className={inputClass} value={code} maxLength={20} placeholder={c.subjectForm.codePlaceholder} onChange={(e) => setCode(e.target.value)} />
        </Field>
      </div>
    </DeskDialog>
  );
}

/** Puts one subject in many classes; classes already taking it stay ticked and untouched. */
function MapClassesDialog({ subject, classes, onClose }: { subject: SubjectRow; classes: readonly ClassRow[]; onClose: () => void }) {
  const { scopeArgs, schoolId } = useActiveContext();
  const { yearId } = useAcademicsBase();
  const mappings = useYearMappings();
  const types = useSubjectTypes();
  const refresh = useRefreshAcademics();
  const create = trpc.assignment.subjectMapping.createMany.useMutation();
  const has = (cls: ClassRow) => mappings.byPair.has(`${subject.id}:${cls.id}`);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  // The types may land after the dialog opens, so the starting one is derived.
  const [chosenType, setTypeId] = useState("");
  const typeId = chosenType || startingType(types.rows) || "";
  const [busy, setBusy] = useState(false);
  const fresh = classes.filter((x) => picked.has(x.id) && !has(x));

  const submit = async () => {
    setBusy(true);
    const nextIn = (id: string) => Math.max(0, ...(mappings.byClass.get(id) ?? []).map((m) => m.sequenceNumber)) + 1;
    let failed: string[];
    try {
      const out = await create.mutateAsync({
        ...scopeArgs(),
        schoolId: schoolId ?? "",
        mappings: fresh.map((cls) => ({ academicYearId: yearId, classId: cls.id, subjectId: subject.id, subjectTypeId: typeId, isElective: false, sequenceNumber: nextIn(cls.id) })),
      });
      failed = out.failed.map((f) => fresh[f.index]!.id);
    } catch (e) {
      setBusy(false);
      toast.error(errorMessage(e));
      await refresh();
      return;
    }
    const made = fresh.length - failed.length;
    await refresh();
    setBusy(false);
    if (made) toast.success(c.subjects.mapRowDone(subject.name, made));
    if (failed.length) {
      toast.error(c.addSubjects.failed(failed.length));
      setPicked(new Set(failed));
    } else onClose();
  };

  return (
    <DeskDialog
      title={c.mapClasses.title(subject.name)}
      body={c.mapClasses.body}
      confirm={c.mapClasses.add(fresh.length)}
      pending={busy}
      disabled={fresh.length === 0 || !typeId}
      wide
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <div className="flex gap-1.5">
        <button type="button" className="h-7 rounded-full bg-sunk px-3 text-[12.5px] font-semibold hover:bg-neutral-tint" onClick={() => setPicked(new Set(classes.map((x) => x.id)))}>{c.mapClasses.all}</button>
        <button type="button" className="h-7 rounded-full px-3 text-[12.5px] font-semibold text-muted-foreground hover:bg-sunk" onClick={() => setPicked(new Set())}>{c.mapClasses.clear}</button>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {classes.map((cls) => {
          const had = has(cls);
          const on = had || picked.has(cls.id);
          return (
            <button
              key={cls.id}
              type="button"
              disabled={had}
              onClick={() =>
                setPicked((p) => {
                  const n = new Set(p);
                  if (n.has(cls.id)) n.delete(cls.id);
                  else n.add(cls.id);
                  return n;
                })
              }
              className={cn(
                "flex min-h-10 min-w-0 items-center gap-2 rounded-[10px] px-2.5 py-1.5 text-left text-[13px] font-semibold leading-tight shadow-[inset_0_0_0_1px_var(--line-strong)] hover:bg-sunk disabled:cursor-default disabled:bg-sunk disabled:text-faint",
                on && !had && "bg-primary-tint text-primary-strong shadow-[inset_0_0_0_1.5px_var(--primary)] hover:bg-primary-tint",
              )}
            >
              <Tick on={on} className={had ? "bg-faint" : undefined} />
              <span className="line-clamp-2" title={cls.name}>{cls.name}</span>
            </button>
          );
        })}
      </div>
      {types.rows.length > 1 ? (
        <Field label={c.addSubjects.type} hint={c.mappingForm.typeHint}>
          <TypePicker types={types.rows} value={typeId} onChange={setTypeId} />
        </Field>
      ) : types.rows.length === 0 ? (
        <p className="text-[13px] text-caution">{c.addSubjects.noType}</p>
      ) : null}
    </DeskDialog>
  );
}
