"use client";

import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  LayersIcon,
  ListPlusIcon,
  PencilIcon,
  PlusIcon,
  RotateCcwIcon,
  SearchIcon,
  Trash2Icon,
  UsersIcon,
} from "lucide-react";
import Link from "@/components/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { academicsCopy as c } from "../copy";
import {
  STAGE_ORDER,
  stageOf,
  sumStrength,
  useClassList,
  useMappingCache,
  useRefreshAcademics,
  useSectionList,
  useSetupHealth,
  useStrength,
  useSubjectList,
  useSubjectTypes,
  useTeachingOverview,
  useYearMappings,
  type ClassRow,
  type MappingRow,
  type SectionRow,
} from "../data";
import { Card, CardHead, Dot, Face, HealthStrip, NoAccess, PageHead, RowMenu, Skeleton, StrengthBar, Tag, btn, shortName, td, th, type HealthItem } from "../ui";
import { ClassesFigures } from "./figures";
import { AddSubjectsDialog, ClassDialog, ConfirmDialog, LadderDialog, MappingDialog, SectionDialog } from "./dialogs";

type DialogState =
  | { kind: "class"; row: ClassRow | null }
  | { kind: "ladder" }
  | { kind: "section"; row: SectionRow | null }
  | { kind: "retireClass"; row: ClassRow }
  | { kind: "retireSection"; row: SectionRow }
  | { kind: "addSubjects" }
  | { kind: "mapping"; row: MappingRow }
  | { kind: "unmap"; row: MappingRow };

/**
 * CLASSES — the school's ladder on the left, one class open on the right with
 * its sections (strength against seats, class teacher), its subjects in
 * report-card order and who teaches each, all editable in place.
 *
 * Mounted from the /classes layout so the list stays put while the open class
 * changes with the URL (/classes/<id>).
 */
export function ClassesDesk() {
  const params = useParams<{ classId?: string }>();
  const router = useRouter();
  const search = useSearchParams();
  const { has, activeSession } = useActiveContext();
  const classes = useClassList();
  const sections = useSectionList();
  const strength = useStrength();
  const mappings = useYearMappings();
  const health = useSetupHealth();
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [query, setQuery] = useState("");
  const [showRetired, setShowRetired] = useState(false);

  const selectedId = params.classId ?? null;
  const selected = classes.rows.find((x) => x.id === selectedId) ?? null;

  // Open the first class when none is named; ?create=1 (the sidebar's + Add class) opens the form.
  useEffect(() => {
    if (!selectedId && classes.rows.length > 0) router.replace(`/classes/${classes.rows[0]!.id}${search.get("create") ? `?create=${search.get("create")}` : ""}`);
  }, [selectedId, classes.rows, router, search]);
  // ?create=section and ?create=subjects (setup) open the first class that has none.
  useEffect(() => {
    const what = search.get("create");
    if (what !== "section" && what !== "subjects") return;
    const loaded = what === "section" ? sections.data : mappings.data;
    if (!classes.data || !loaded) return;
    const by = what === "section" ? sections.byClass : mappings.byClass;
    const bare = classes.rows.find((x) => !by.has(x.id));
    if (bare && has(what === "section" ? "section:create" : "subject:create")) setDialog(what === "section" ? { kind: "section", row: null } : { kind: "addSubjects" });
    const to = bare?.id ?? selectedId;
    router.replace(to ? `/classes/${to}` : "/classes");
  }, [search, has, classes.data, classes.rows, sections.data, sections.byClass, mappings.data, mappings.byClass, router, selectedId]);
  useEffect(() => {
    if (search.get("create") === "1" && has("class:create") && classes.data) {
      setDialog(classes.rows.length === 0 ? { kind: "ladder" } : { kind: "class", row: null });
      router.replace(selectedId ? `/classes/${selectedId}` : "/classes");
    }
  }, [search, has, classes.data, classes.rows.length, router, selectedId]);

  if (!has("class:read")) return <NoAccess />;

  const healthItems = [
    health.noSections?.length
      ? { key: "sections", text: c.health.noSections(health.noSections.length), href: `/classes/${health.noSections[0]!.id}` }
      : null,
    health.noSubjects?.length ? { key: "subjects", text: c.health.noSubjects(health.noSubjects.length), href: "/subjects?view=grid" } : null,
    health.noClassTeacher ? { key: "ct", text: c.health.noClassTeacher(health.noClassTeacher), href: "/teaching?gaps=1" } : null,
    health.noTeacher ? { key: "teacher", text: c.health.noTeacher(health.noTeacher), href: "/teaching?gaps=1" } : null,
    health.noTerms ? { key: "terms", text: c.health.noTerms, href: "/terms" } : null,
  ].filter((x): x is NonNullable<typeof x> => x !== null) satisfies HealthItem[];

  const q = query.trim().toLowerCase();
  const visible = q ? classes.rows.filter((x) => x.name.toLowerCase().includes(q)) : classes.rows;
  const stages = STAGE_ORDER.map((stage) => ({ stage, rows: visible.filter((x) => stageOf(x.numericOrder) === stage) })).filter((g) => g.rows.length > 0);
  const issueOf = (cls: ClassRow) =>
    sections.data && !sections.byClass.has(cls.id) ? c.classes.issueSections : mappings.data && !mappings.byClass.has(cls.id) ? c.classes.issueSubjects : null;

  return (
    <div className="pb-16">
      <PageHead
        title={c.classes.title}
        sub={activeSession?.name ?? " "}
        right={
          has("class:create") ? (
            <>
              <button type="button" className={btn.sec} onClick={() => setDialog({ kind: "ladder" })}>
                <ListPlusIcon />
                {c.classes.addMany}
              </button>
              <button type="button" className={btn.pri} onClick={() => setDialog({ kind: "class", row: null })}>
                <PlusIcon />
                {c.classes.addClass}
              </button>
            </>
          ) : null
        }
      />
      <ClassesFigures />
      {/* Setup gaps are for the people who fix them; a teacher reads the desk without them. */}
      {has("section:create") || has("subject:create") || has("teacher_assignment:create") ? (
        <HealthStrip items={healthItems} loading={!classes.data || !sections.data} />
      ) : null}

      {classes.isLoading ? (
        <div className="grid grid-cols-[300px_minmax(0,1fr)] gap-4">
          <Card className="h-[480px] p-4"><Skeleton className="h-full w-full" /></Card>
          <Card className="h-[480px] p-4"><Skeleton className="h-full w-full" /></Card>
        </div>
      ) : classes.rows.length === 0 ? (
        <Card className="px-8 py-14 text-center">
          <div className="mx-auto mb-4 grid size-12 place-items-center rounded-2xl bg-area-classes-tint text-area-classes"><LayersIcon className="size-6" /></div>
          <h2 className="font-heading text-xl font-semibold">{c.classes.empty}</h2>
          <p className="mx-auto mt-1.5 max-w-md text-muted-foreground">{c.classes.emptyBody}</p>
          {has("class:create") ? (
            <div className="mt-5 flex justify-center gap-2">
              <button type="button" className={btn.pri} onClick={() => setDialog({ kind: "ladder" })}><ListPlusIcon />{c.classes.addMany}</button>
              <button type="button" className={btn.sec} onClick={() => setDialog({ kind: "class", row: null })}><PlusIcon />{c.classes.addClass}</button>
            </div>
          ) : null}
        </Card>
      ) : (
        <div className="grid grid-cols-[300px_minmax(0,1fr)] items-start gap-4">
          {/* the ladder */}
          <Card className="sticky top-[76px] flex max-h-[calc(100vh-96px)] flex-col overflow-hidden">
            {classes.rows.length > 8 ? (
              <div className="border-b p-2.5">
                <label className="flex h-[34px] items-center gap-2 rounded-[9px] bg-sunk px-2.5 text-muted-foreground focus-within:ring-[3px] focus-within:ring-primary/15">
                  <SearchIcon className="size-[15px]" />
                  <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={c.classes.search} className="h-full flex-1 bg-transparent text-[13.5px] text-foreground outline-none placeholder:text-faint" />
                </label>
              </div>
            ) : null}
            <nav className="min-h-0 flex-1 overflow-y-auto p-1.5" aria-label={c.classes.title}>
              {stages.length === 0 ? <p className="px-3 py-6 text-center text-[13px] text-muted-foreground">{c.classes.noMatch}</p> : null}
              {stages.map((g) => (
                <div key={g.stage} className="mb-1">
                  <div className="px-2.5 pt-2.5 pb-1 text-[11px] font-semibold tracking-[0.06em] text-faint uppercase">{c.stages[g.stage]}</div>
                  {g.rows.map((cls) => {
                    const own = sections.byClass.get(cls.id) ?? [];
                    const n = sumStrength(own.map((s) => strength.bySection.get(s.id))).students;
                    const on = cls.id === selectedId;
                    const issue = issueOf(cls);
                    return (
                      <Link
                        key={cls.id}
                        href={`/classes/${cls.id}`}
                        aria-current={on ? "page" : undefined}
                        className={cn(
                          "group relative flex h-11 items-center gap-2.5 rounded-[10px] px-2.5 transition-colors",
                          on ? "bg-area-classes-tint" : "hover:bg-sunk",
                        )}
                      >
                        {on ? <span className="absolute top-2.5 bottom-2.5 left-0 w-[3px] rounded-full bg-area-classes" /> : null}
                        <span className="min-w-0 flex-1">
                          <b className={cn("block truncate text-[13.5px] leading-tight font-semibold", on && "text-area-classes")}>{cls.name}</b>
                          <span className="block truncate text-[11.5px] text-muted-foreground">
                            {own.length ? own.map((s) => s.name).join(" · ") : c.classes.noSectionsYet}
                          </span>
                        </span>
                        {issue ? <Dot title={issue} /> : null}
                        <span className={cn("min-w-[28px] text-right text-[12.5px] font-semibold tabular-nums", n ? "text-ink-2" : "text-faint")}>{n || "–"}</span>
                      </Link>
                    );
                  })}
                </div>
              ))}
            </nav>
            {has("class:delete") ? <RetiredClasses open={showRetired} onToggle={() => setShowRetired((v) => !v)} /> : null}
          </Card>

          {/* the open class */}
          {selected ? (
            <ClassDetail key={selected.id} cls={selected} classes={classes.rows} onDialog={setDialog} />
          ) : (
            <Card className="px-6 py-16 text-center text-muted-foreground">{c.classes.pick}</Card>
          )}
        </div>
      )}

      <Dialogs dialog={dialog} selected={selected} classes={classes.rows} onClose={() => setDialog(null)} onClassMade={(id) => router.push(`/classes/${id}`)} />
    </div>
  );
}

function RetiredClasses({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { scopeArgs, organizationId } = useActiveContext();
  const refresh = useRefreshAcademics();
  const retired = trpc.academic.class.listRetired.useQuery(scopeArgs(), { staleTime: 60_000 });
  const back = trpc.academic.class.reactivate.useMutation({
    onSuccess: async (row) => {
      toast.success(c.classes.broughtBack(row.name));
      await refresh();
      await retired.refetch();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const rows = retired.data ?? [];
  if (rows.length === 0) return null;
  return (
    <div className="border-t">
      <button type="button" onClick={onToggle} className="flex h-10 w-full items-center gap-2 px-4 text-left text-[12.5px] font-semibold text-muted-foreground hover:text-foreground">
        {c.classes.retired(rows.length)}
        <ChevronDownIcon className={cn("ml-auto size-3.5 transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div className="max-h-48 overflow-y-auto px-1.5 pb-2">
          {rows.map((row) => (
            <div key={row.id} className="flex h-9 items-center gap-2 rounded-[9px] px-2.5 text-[13px] text-muted-foreground hover:bg-sunk">
              <span className="flex-1 truncate line-through decoration-faint">{row.name}</span>
              <button type="button" className={btn.ghostSm} disabled={back.isPending} onClick={() => back.mutate({ organizationId, id: row.id })}>
                <RotateCcwIcon />
                {c.bringBack}
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ClassDetail({ cls, classes, onDialog }: { cls: ClassRow; classes: readonly ClassRow[]; onDialog: (d: DialogState) => void }) {
  const { has } = useActiveContext();
  const sections = useSectionList();
  const strength = useStrength();
  const overview = useTeachingOverview();
  const own = sections.byClass.get(cls.id) ?? [];
  const total = sumStrength(own.map((s) => strength.bySection.get(s.id)));
  const ctOn = overview.data?.classTeachersEnabled ?? false;
  const idx = classes.findIndex((x) => x.id === cls.id);

  return (
    <div className="grid min-w-0 gap-4">
      <Card className="px-[22px] py-[18px]">
        <div className="flex items-start gap-4">
          <div className="grid size-12 shrink-0 place-items-center rounded-[14px] bg-area-classes-tint font-heading text-lg font-semibold text-area-classes">
            {cls.name.replace(/^(class|grade|std\.?|standard)\s+/i, "").slice(0, 3)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5">
              <h2 className="truncate font-heading text-[26px] leading-tight font-semibold">{cls.name}</h2>
              <Tag tone="neu">{c.stages[stageOf(cls.numericOrder)]}</Tag>
            </div>
            <p className="mt-1 text-[13.5px] text-muted-foreground">
              {[c.nSections(own.length), c.classes.strength(total.students, total.boys, total.girls), cls.description].filter(Boolean).join(" · ")}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <span className="mr-1 inline-flex rounded-lg shadow-[inset_0_0_0_1px_var(--line-strong)]">
              <StepLink to={classes[idx - 1]} label={c.classes.prev} dir="up" />
              <span className="w-px bg-line-strong" />
              <StepLink to={classes[idx + 1]} label={c.classes.next} dir="down" />
            </span>
            {has("student:read") && total.students > 0 ? (
              <Link href={`/students?class=${cls.id}`} className={cn(btn.secSm, "ml-1")}><UsersIcon />{c.sections.openStudents}</Link>
            ) : null}
            {has("class:update") ? (
              <button type="button" className={cn(btn.secSm, "ml-1")} onClick={() => onDialog({ kind: "class", row: cls })}><PencilIcon />{c.edit}</button>
            ) : null}
            <RowMenu items={[has("class:delete") && { label: c.classes.retireClass, danger: true, icon: <Trash2Icon />, onClick: () => onDialog({ kind: "retireClass", row: cls }) }]} />
          </div>
        </div>
      </Card>

      <SectionsCard cls={cls} rows={own} ctOn={ctOn} onDialog={onDialog} />
      <CurriculumCard cls={cls} sections={own} onDialog={onDialog} />
    </div>
  );
}

/** Previous / next class, so the office can walk the ladder without the list. */
function StepLink({ to, label, dir }: { to: ClassRow | undefined; label: (name: string) => string; dir: "up" | "down" }) {
  const Icon = dir === "up" ? ChevronUpIcon : ChevronDownIcon;
  if (!to) return <span className="grid h-[30px] w-8 place-items-center text-faint/60"><Icon className="size-4" /></span>;
  return (
    <Link href={`/classes/${to.id}`} title={label(to.name)} aria-label={label(to.name)} className="grid h-[30px] w-8 place-items-center text-ink-2 hover:bg-foreground/5 hover:text-foreground">
      <Icon className="size-4" />
    </Link>
  );
}

function SectionsCard({ cls, rows, ctOn, onDialog }: { cls: ClassRow; rows: readonly SectionRow[]; ctOn: boolean; onDialog: (d: DialogState) => void }) {
  const { has } = useActiveContext();
  const strength = useStrength();
  const overview = useTeachingOverview();
  const sections = useSectionList();
  const showGroup = rows.some((s) => s.stream || s.house || s.shift);
  const showRoom = rows.some((s) => s.roomNumber);
  return (
    <Card className="overflow-hidden">
      <CardHead
        title={c.sections.title}
        meta={rows.length ? String(rows.length) : undefined}
        right={has("section:create") ? <button type="button" className={btn.secSm} onClick={() => onDialog({ kind: "section", row: null })}><PlusIcon />{c.sections.add}</button> : null}
        className="pb-3"
      />
      {sections.isLoading ? (
        <div className="px-[18px] pb-4"><Skeleton className="h-20 w-full" /></div>
      ) : rows.length === 0 ? (
        <div className="mx-[18px] mb-4 rounded-[12px] border border-dashed border-line-strong px-4 py-6 text-center text-[13px] text-muted-foreground">
          {c.sections.empty}{" "}
          {has("section:create") ? <button type="button" className={btn.link} onClick={() => onDialog({ kind: "section", row: null })}>{c.sections.add}</button> : null}
        </div>
      ) : (
        <table className="w-full border-separate border-spacing-0 text-[13.5px]">
          <thead>
            <tr>
              <th className={cn(th, "w-[90px] pl-[18px]")}>{c.sections.section}</th>
              {ctOn ? <th className={th}>{c.sections.classTeacher}</th> : null}
              <th className={cn(th, "w-[220px]")}>{c.sections.strength}</th>
              {showRoom ? <th className={th}>{c.sections.room}</th> : null}
              {showGroup ? <th className={th}>{c.sections.group}</th> : null}
              <th className={cn(th, "w-[150px]")} />
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const st = strength.bySection.get(s.id);
              const ct = overview.bySection.get(s.id)?.classTeacher ?? null;
              const group = [s.shift ? c.sectionForm.shifts[s.shift] : null, s.stream, s.house].filter(Boolean).join(" · ");
              return (
                <tr key={s.id} className="group hover:bg-sunk/60">
                  <td className={cn(td, "pl-[18px]")}>
                    <span className="inline-grid h-7 min-w-7 place-items-center rounded-lg bg-sunk px-2 font-heading text-[15px] font-semibold">{s.name}</span>
                  </td>
                  {ctOn ? (
                    <td className={td}>
                      {ct ? (
                        <span className="flex items-center gap-2"><Face name={ct.name} seed={ct.staffId} />{ct.name}</span>
                      ) : (
                        <Link href={`/teaching?class=${cls.id}`} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-caution hover:underline">
                          <Dot />{c.sections.noClassTeacher}
                        </Link>
                      )}
                    </td>
                  ) : null}
                  <td className={td}>
                    <span title={st ? c.classes.strength(st.students, st.boys, st.girls) : undefined}>
                      <StrengthBar n={st?.students ?? 0} max={s.maxStudents} />
                    </span>
                  </td>
                  {showRoom ? <td className={cn(td, "text-ink-2")}>{s.roomNumber || c.none}</td> : null}
                  {showGroup ? <td className={cn(td, "text-ink-2")}>{group || c.none}</td> : null}
                  <td className={cn(td, "pr-3 text-right")}>
                    <span className="inline-flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      {has("student:read") && st?.students ? (
                        <Link href={`/students?class=${cls.id}&section=${s.id}`} className={btn.ghostSm}><UsersIcon />{c.sections.openStudents}</Link>
                      ) : null}
                      <RowMenu
                        items={[
                          has("section:update") && { label: c.edit, icon: <PencilIcon />, onClick: () => onDialog({ kind: "section", row: s }) },
                          has("section:delete") && { label: c.sections.retire, danger: true, icon: <Trash2Icon />, onClick: () => onDialog({ kind: "retireSection", row: s }) },
                        ]}
                      />
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {has("section:delete") ? <RetiredSections cls={cls} /> : null}
    </Card>
  );
}

function RetiredSections({ cls }: { cls: ClassRow }) {
  const { scopeArgs, organizationId, activeSession } = useActiveContext();
  const refresh = useRefreshAcademics();
  const yearId = activeSession?.id ?? "";
  const retired = trpc.academic.section.listRetired.useQuery({ ...scopeArgs(), academicYearId: yearId }, { enabled: Boolean(yearId), staleTime: 60_000 });
  const back = trpc.academic.section.reactivate.useMutation({
    onSuccess: async (row) => {
      toast.success(c.sections.broughtBack(row.name));
      await refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const rows = (retired.data ?? []).filter((s) => s.classId === cls.id);
  if (rows.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 border-t px-[18px] py-2.5 text-[12.5px] text-muted-foreground">
      <span className="font-semibold">{c.sections.retiredList(rows.length)}</span>
      {rows.map((s) => (
        <button key={s.id} type="button" disabled={back.isPending} onClick={() => back.mutate({ organizationId, id: s.id })} className="inline-flex h-6 items-center gap-1 rounded-full bg-sunk px-2.5 font-semibold hover:bg-neutral-tint hover:text-foreground" title={c.bringBack}>
          <RotateCcwIcon className="size-3" />
          {s.name}
        </button>
      ))}
    </div>
  );
}

function CurriculumCard({ cls, sections, onDialog }: { cls: ClassRow; sections: readonly SectionRow[]; onDialog: (d: DialogState) => void }) {
  const { has, scopeArgs } = useActiveContext();
  const mappings = useYearMappings();
  const subjects = useSubjectList();
  const types = useSubjectTypes();
  const overview = useTeachingOverview();
  const refresh = useRefreshAcademics();
  const cache = useMappingCache();
  const update = trpc.assignment.subjectMapping.update.useMutation();
  const rows = useMemo(
    () => [...(mappings.byClass.get(cls.id) ?? [])].sort((a, b) => a.sequenceNumber - b.sequenceNumber || (subjects.byId.get(a.subjectId)?.name ?? "").localeCompare(subjects.byId.get(b.subjectId)?.name ?? "")),
    [mappings.byClass, cls.id, subjects.byId],
  );
  const canEdit = has("subject:update");
  const canTeach = has("teacher_assignment:read");
  const [moving, setMoving] = useState(false);

  /** Rewrites the order as 1..n with the row moved, saving only the rows that changed. */
  const move = async (from: number, to: number) => {
    if (to < 0 || to >= rows.length) return;
    const next = [...rows];
    const [it] = next.splice(from, 1);
    next.splice(to, 0, it!);
    setMoving(true);
    try {
      const changed = next.map((m, i) => ({ m, seq: i + 1 })).filter(({ m, seq }) => m.sequenceNumber !== seq);
      const saved = await Promise.all(changed.map(({ m, seq }) => update.mutateAsync({ ...scopeArgs(), id: m.id, data: { sequenceNumber: seq } })));
      saved.forEach((row) => cache.replace(row));
    } catch (e) {
      await refresh();
      toast.error(errorMessage(e));
    } finally {
      setMoving(false);
    }
  };

  const teachersOf = (subjectId: string) =>
    sections.map((s) => {
      const subj = overview.bySection.get(s.id)?.subjects.find((x) => x.subjectId === subjectId);
      return { section: s, teachers: subj?.teachers ?? [] };
    });

  return (
    <Card className="overflow-hidden">
      <CardHead
        title={c.curriculum.title}
        meta={rows.length ? `${rows.length} · ${c.curriculum.subtitle}` : c.curriculum.subtitle}
        right={
          <>
            <Link href="/subjects?view=grid" className={btn.ghostSm}>{c.curriculum.allSubjects}</Link>
            {has("subject:create") ? <button type="button" className={btn.secSm} onClick={() => onDialog({ kind: "addSubjects" })}><PlusIcon />{c.curriculum.add}</button> : null}
          </>
        }
        className="pb-3"
      />
      {mappings.isLoading ? (
        <div className="px-[18px] pb-4"><Skeleton className="h-24 w-full" /></div>
      ) : rows.length === 0 ? (
        <div className="mx-[18px] mb-4 rounded-[12px] border border-dashed border-line-strong px-4 py-6 text-center text-[13px] text-muted-foreground">
          {c.curriculum.empty}{" "}
          {has("subject:create") ? <button type="button" className={btn.link} onClick={() => onDialog({ kind: "addSubjects" })}>{c.curriculum.add}</button> : null}
        </div>
      ) : (
        <table className={cn("w-full border-separate border-spacing-0 text-[13.5px]", moving && "opacity-60")}>
          <thead>
            <tr>
              <th className={cn(th, "w-10 pl-[18px]")}>#</th>
              <th className={th}>{c.curriculum.subject}</th>
              <th className={th}>{c.curriculum.type}</th>
              {canTeach && sections.length > 0 ? <th className={cn(th, "w-[45%]")}>{c.curriculum.teachers}</th> : null}
              <th className={cn(th, "w-[110px]")} />
            </tr>
          </thead>
          <tbody>
            {rows.map((m, i) => {
              const s = subjects.byId.get(m.subjectId);
              const type = m.subjectTypeId ? types.byId.get(m.subjectTypeId) : null;
              return (
                <tr key={m.id} className="group hover:bg-sunk/60">
                  <td className={cn(td, "pl-[18px] text-faint tabular-nums")}>{i + 1}</td>
                  <td className={td}>
                    <span className="flex items-center gap-2">
                      <b className="font-semibold">{s?.name ?? "…"}</b>
                      {s?.shortName && s.shortName !== s.name ? <span className="text-muted-foreground">{s.shortName}</span> : null}
                      {m.isElective ? <Tag tone="info">{c.curriculum.elective}</Tag> : null}
                    </span>
                  </td>
                  <td className={td}>
                    {type ? (
                      <span className="text-ink-2">{type.name}</span>
                    ) : m.subjectTypeId ? (
                      <span className="text-faint">…</span>
                    ) : (
                      <button type="button" disabled={!canEdit} title={c.curriculum.typeMissingHint} onClick={() => onDialog({ kind: "mapping", row: m })}>
                        <Tag tone="cau" dot>{c.curriculum.typeMissing}</Tag>
                      </button>
                    )}
                  </td>
                  {canTeach && sections.length > 0 ? (
                    <td className={cn(td, "whitespace-normal")}>
                      <span className="flex flex-wrap gap-1">
                        {teachersOf(m.subjectId).map(({ section, teachers }) => (
                          <Link
                            key={section.id}
                            href={`/teaching?class=${cls.id}`}
                            className={cn(
                              "inline-flex h-6 items-center gap-1.5 rounded-[7px] pr-2 pl-0.5 text-xs font-medium",
                              teachers.length ? "bg-sunk text-ink-2 hover:bg-neutral-tint" : "bg-caution-tint text-caution hover:shadow-[inset_0_0_0_1px_#F0C77A]",
                            )}
                          >
                            <span className={cn("grid h-5 min-w-5 place-items-center rounded-[5px] px-1 text-[11px] font-bold", teachers.length ? "bg-card" : "bg-white/70")}>{section.name}</span>
                            {teachers.length ? teachers.map((t) => shortName(t.name)).join(", ") : c.curriculum.noTeacher}
                          </Link>
                        ))}
                      </span>
                    </td>
                  ) : null}
                  <td className={cn(td, "pr-3 text-right")}>
                    <span className="inline-flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      {canEdit ? (
                        <>
                          <button type="button" className={btn.iconSm} aria-label={c.curriculum.moveUp} disabled={i === 0 || moving} onClick={() => void move(i, i - 1)}><ArrowUpIcon /></button>
                          <button type="button" className={btn.iconSm} aria-label={c.curriculum.moveDown} disabled={i === rows.length - 1 || moving} onClick={() => void move(i, i + 1)}><ArrowDownIcon /></button>
                        </>
                      ) : null}
                      <RowMenu
                        items={[
                          canEdit && { label: c.edit, icon: <PencilIcon />, onClick: () => onDialog({ kind: "mapping", row: m }) },
                          has("subject:delete") && { label: c.remove, danger: true, icon: <Trash2Icon />, onClick: () => onDialog({ kind: "unmap", row: m }) },
                        ]}
                      />
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function Dialogs({
  dialog,
  selected,
  classes,
  onClose,
  onClassMade,
}: {
  dialog: DialogState | null;
  selected: ClassRow | null;
  classes: readonly ClassRow[];
  onClose: () => void;
  onClassMade: (id: string) => void;
}) {
  const { organizationId, scopeArgs } = useActiveContext();
  const router = useRouter();
  const refresh = useRefreshAcademics();
  const sections = useSectionList();
  const mappings = useYearMappings();
  const subjects = useSubjectList();
  const types = useSubjectTypes();
  const strength = useStrength();
  const retireClass = trpc.academic.class.deactivate.useMutation();
  const retireSection = trpc.academic.section.deactivate.useMutation();
  const unmap = trpc.assignment.subjectMapping.end.useMutation();
  if (!dialog) return null;
  const own = selected ? (sections.byClass.get(selected.id) ?? []) : [];

  switch (dialog.kind) {
    case "class":
      return <ClassDialog row={dialog.row} classes={classes} onClose={onClose} onSaved={dialog.row ? undefined : onClassMade} />;
    case "ladder":
      return <LadderDialog classes={classes} onClose={onClose} />;
    case "section":
      return selected ? <SectionDialog cls={selected} row={dialog.row} existing={own} onClose={onClose} /> : null;
    case "retireClass":
      return (
        <ConfirmDialog
          title={c.classes.retireTitle(dialog.row.name)}
          body={c.classes.retireBody}
          blocked={(() => {
            const n = sumStrength((sections.byClass.get(dialog.row.id) ?? []).map((s) => strength.bySection.get(s.id))).students;
            return n ? c.classes.retireBlocked(dialog.row.name, n) : null;
          })()}
          confirm={c.retire}
          danger
          onClose={onClose}
          onConfirm={async () => {
            await retireClass.mutateAsync({ organizationId, id: dialog.row.id });
            toast.success(c.classes.retiredToast(dialog.row.name));
            await refresh();
            router.replace("/classes");
          }}
        />
      );
    case "retireSection":
      return (
        <ConfirmDialog
          title={c.sections.retireTitle(dialog.row.name)}
          body={c.sections.retireBody}
          blocked={(() => {
            const n = strength.bySection.get(dialog.row.id)?.students ?? 0;
            return n ? c.sections.retireBlocked(dialog.row.name, n) : null;
          })()}
          confirm={c.retire}
          danger
          onClose={onClose}
          onConfirm={async () => {
            await retireSection.mutateAsync({ organizationId, id: dialog.row.id });
            toast.success(c.sections.retiredToast(dialog.row.name));
            await refresh();
          }}
        />
      );
    case "addSubjects":
      return selected ? (
        <AddSubjectsDialog cls={selected} subjects={subjects.rows} mapped={mappings.byClass.get(selected.id) ?? []} types={types.rows} onClose={onClose} />
      ) : null;
    case "mapping":
      return selected ? <MappingDialog cls={selected} subject={subjects.byId.get(dialog.row.subjectId)} row={dialog.row} types={types.rows} onClose={onClose} /> : null;
    case "unmap": {
      const name = subjects.byId.get(dialog.row.subjectId)?.name ?? "";
      return (
        <ConfirmDialog
          title={c.curriculum.removeTitle(name, selected?.name ?? "")}
          body={c.curriculum.removeBody}
          confirm={c.remove}
          danger
          onClose={onClose}
          onConfirm={async () => {
            await unmap.mutateAsync({ ...scopeArgs(), id: dialog.row.id });
            toast.success(c.curriculum.removed(name));
            await refresh();
          }}
        />
      );
    }
  }
}
