"use client";

import { Popover } from "@base-ui/react/popover";
import { CheckIcon, ClockIcon, PlusIcon, SearchIcon, UserMinusIcon } from "lucide-react";
import Link from "@/components/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Spinner } from "@/components/ui/spinner";
import { DeskPopover } from "@/features/students/desk-list/desk-popover";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { academicsCopy as c } from "../copy";
import {
  useAcademicsBase,
  useClassList,
  useRefreshAcademics,
  useTeachingOverview,
  type DirectoryRow,
  type OverviewSection,
  type TeacherRef,
} from "../data";
import { Card, CardHead, Face, NoAccess, NoSession, PageHead, Seg, Skeleton, Switch, Tag, btn, fmtDay, shortName, td, th } from "../ui";

const t = c.teaching;
type View = "class" | "teacher";

/** What a box stands for: a section's class teacher, or one subject in one section. */
type Slot = { section: OverviewSection; role: "class_teacher" } | { section: OverviewSection; role: "subject_teacher"; subjectId: string; subjectName: string };

/**
 * TEACHING — who teaches what this session. By class: each class's sections
 * against its subjects (and the class teacher, when the branch uses them),
 * every box a teacher picker. By teacher: each person's classes and load, so
 * the office can see who is free before assigning.
 */
export function TeachingPage() {
  const router = useRouter();
  const search = useSearchParams();
  const { has, session, yearId } = useAcademicsBase();
  const { scopeArgs } = useActiveContext();
  const classes = useClassList();
  const overview = useTeachingOverview();
  const refresh = useRefreshAcademics();
  const [view, setView] = useState<View>("class");
  const [classId, setClassId] = useState<string | null>(search.get("class"));
  const [onlyGaps, setOnlyGaps] = useState(search.get("gaps") === "1");
  const [pickOpen, setPickOpen] = useState(false);
  const [who, setWho] = useState("");
  const [freeOnly, setFreeOnly] = useState(false);
  const toggle = trpc.assignment.setClassTeachers.useMutation({
    onSuccess: async (r) => {
      toast.success(r.classTeachersEnabled ? t.settingOn : t.settingOff);
      await refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (!has("teacher_assignment:read")) return <NoAccess />;
  if (!yearId) return (<div className="pb-16"><PageHead title={t.title} /><NoSession /></div>);

  const data = overview.data;
  // The switch shows the new setting at once; the grid and figures change only
  // when the slow overview is back, so they never mix the old and new setting.
  const switching = toggle.isPending || (toggle.isSuccess && overview.isFetching && data?.classTeachersEnabled !== toggle.variables?.enabled);
  const totals = data?.totals;
  const gaps = totals ? totals.noTeacher + (data.classTeachersEnabled ? totals.noClassTeacher : 0) : 0;
  const order = new Map(classes.rows.map((x, i) => [x.id, i]));
  const byClass = new Map<string, { classId: string; className: string; sections: OverviewSection[] }>();
  for (const s of data?.sections ?? []) {
    const g = byClass.get(s.classId) ?? { classId: s.classId, className: s.className, sections: [] };
    g.sections.push(s);
    byClass.set(s.classId, g);
  }
  const groups = [...byClass.values()]
    .sort((a, b) => (order.get(a.classId) ?? 999) - (order.get(b.classId) ?? 999))
    .map((g) => ({ ...g, sections: g.sections.sort((a, b) => a.sectionName.localeCompare(b.sectionName, undefined, { numeric: true })) }));
  const groupGaps = (g: (typeof groups)[number]) =>
    g.sections.reduce((a, s) => a + s.gaps + (data?.classTeachersEnabled && !s.classTeacher ? 1 : 0), 0);
  const shown = groups.filter((g) => (!classId || g.classId === classId) && (!onlyGaps || groupGaps(g) > 0));
  const picked = groups.find((g) => g.classId === classId);

  return (
    <div className="min-w-0 pb-16">
      <PageHead
        title={t.title}
        sub={t.subtitle(session?.name ?? "")}
        chip={
          data ? (
            gaps > 0 ? (
              <button type="button" onClick={() => setOnlyGaps(true)}>
                <Tag tone="cau" className="px-3 text-[13px] leading-7"><ClockIcon className="size-3.5" strokeWidth={2.4} />{t.gapsChip(gaps)}</Tag>
              </button>
            ) : (
              <Tag tone="pos" className="px-3 text-[13px] leading-7"><CheckIcon className="size-3.5" strokeWidth={2.4} />{c.health.allSet}</Tag>
            )
          ) : null
        }
        right={
          has("school_settings:update") && data ? (
            <label className="flex h-9 items-center gap-2.5 rounded-[10px] bg-card px-3 text-[13px] font-semibold shadow-[inset_0_0_0_1px_var(--line-strong)]" title={t.classTeachersHint}>
              <Switch on={switching ? toggle.variables!.enabled : data.classTeachersEnabled} disabled={toggle.isPending} label={t.classTeachersOn} onChange={(enabled) => toggle.mutate({ ...scopeArgs(), enabled })} />
              {t.classTeachers}
            </label>
          ) : null
        }
      />

      {/* the figures */}
      {data && totals ? (
        <Card className="mb-4 grid grid-cols-3 [&>div]:px-5 [&>div]:py-4 [&>div+div]:border-l">
          <div>
            <div className="text-[12.5px] font-medium text-muted-foreground">{t.slotsFilled}</div>
            <div className="mt-1 font-heading text-[26px] leading-none font-medium">
              {totals.filled - (data.classTeachersEnabled ? data.sections.filter((s) => s.classTeacher).length : 0)}
              <span className="text-[15px] text-muted-foreground"> / {totals.slots - (data.classTeachersEnabled ? data.sections.length : 0)}</span>
            </div>
            <Meter value={totals.slots - (data.classTeachersEnabled ? data.sections.length : 0) - totals.noTeacher} max={totals.slots - (data.classTeachersEnabled ? data.sections.length : 0)} />
          </div>
          <div>
            <div className="text-[12.5px] font-medium text-muted-foreground">{t.classTeachers}</div>
            {data.classTeachersEnabled ? (
              <>
                <div className="mt-1 font-heading text-[26px] leading-none font-medium">
                  {data.sections.length - totals.noClassTeacher}
                  <span className="text-[15px] text-muted-foreground"> / {data.sections.length}</span>
                </div>
                <Meter value={data.sections.length - totals.noClassTeacher} max={data.sections.length} />
              </>
            ) : (
              <p className="mt-2 text-[13px] text-muted-foreground">{t.classTeachersHint}</p>
            )}
          </div>
          <TeacherFigure />
        </Card>
      ) : overview.isLoading ? (
        <Card className="mb-4 h-[92px] p-4"><Skeleton className="h-full w-full" /></Card>
      ) : null}

      <Card className="mb-4 flex flex-wrap items-center gap-2.5 px-3.5 py-2.5">
        <Seg label={t.title} value={view} options={[{ value: "class", label: t.bySection }, { value: "teacher", label: t.byTeacher }]} onChange={setView} />
        {view === "class" ? (
          <>
            <DeskPopover
              open={pickOpen}
              onOpenChange={setPickOpen}
              set={Boolean(classId)}
              popupClassName="w-[260px] max-h-[420px] overflow-auto"
              trigger={<>{picked?.className ?? t.allClasses}</>}
            >
              <PickRow on={!classId} onClick={() => { setClassId(null); setPickOpen(false); router.replace("/teaching"); }}>{t.allClasses}</PickRow>
              {groups.map((g) => (
                <PickRow key={g.classId} on={g.classId === classId} onClick={() => { setClassId(g.classId); setPickOpen(false); }}>
                  {g.className}
                  {groupGaps(g) ? <span className="ml-auto text-xs font-semibold text-caution">{groupGaps(g)}</span> : null}
                </PickRow>
              ))}
            </DeskPopover>
            <label className="ml-1 flex items-center gap-2 text-[13px] font-semibold text-ink-2">
              <Switch on={onlyGaps} onChange={setOnlyGaps} label={t.onlyGaps} />
              {t.onlyGaps}
            </label>
          </>
        ) : (
          <>
            <label className="flex h-[34px] w-[260px] items-center gap-2 rounded-[9px] bg-sunk px-2.5 text-muted-foreground focus-within:ring-[3px] focus-within:ring-primary/15">
              <SearchIcon className="size-[15px]" />
              <input value={who} onChange={(e) => setWho(e.target.value)} placeholder={t.findTeacher} className="h-full flex-1 bg-transparent text-[13.5px] text-foreground outline-none placeholder:text-faint" />
            </label>
            <label className="ml-1 flex items-center gap-2 text-[13px] font-semibold text-ink-2">
              <Switch on={freeOnly} onChange={setFreeOnly} label={t.showFree} />
              {t.showFree}
            </label>
          </>
        )}
        {!has("teacher_assignment:create") ? <span className="ml-auto text-[12.5px] text-muted-foreground">{t.readOnly}</span> : null}
      </Card>

      {overview.isLoading ? (
        <Card className="h-[320px] p-4"><Skeleton className="h-full w-full" /></Card>
      ) : !data || data.sections.length === 0 ? (
        <Card className="px-6 py-12 text-center text-muted-foreground">{t.noSections}</Card>
      ) : view === "class" ? (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
          {shown.length === 0 ? <Card className="px-6 py-12 text-center text-muted-foreground">{c.health.allSet}</Card> : null}
          {shown.map((g) => (
            <ClassGrid key={g.classId} classId={g.classId} className={g.className} sections={g.sections} ctOn={data.classTeachersEnabled} onlyGaps={onlyGaps} gapCount={groupGaps(g)} />
          ))}
        </div>
      ) : (
        <ByTeacher sections={data.sections} ctOn={data.classTeachersEnabled} q={who} freeOnly={freeOnly} />
      )}
    </div>
  );
}

function PickRow({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className="flex h-9 w-full items-center gap-2 rounded-[9px] px-2.5 text-left font-semibold hover:bg-sunk aria-pressed:bg-primary-tint aria-pressed:text-primary-strong">
      {children}
    </button>
  );
}

function Meter({ value, max }: { value: number; max: number }) {
  const pct = max ? (value / max) * 100 : 0;
  return (
    <span className="mt-2.5 block h-1.5 overflow-hidden rounded-full bg-neutral-tint">
      <i className={cn("block h-full rounded-full", pct >= 100 ? "bg-primary" : "bg-caution")} style={{ width: `${pct}%` }} />
    </span>
  );
}

function TeacherFigure() {
  const { orgArgs, has } = useAcademicsBase();
  const dir = trpc.assignment.teacherDirectory.useQuery(orgArgs, { enabled: has("teacher_assignment:read"), staleTime: 60_000 });
  const rows = (dir.data ?? []).filter((r) => r.teachesClasses);
  const busy = rows.filter((r) => r.slots > 0).length;
  return (
    <div>
      <div className="text-[12.5px] font-medium text-muted-foreground">{t.teachersBusy}</div>
      {dir.data ? (
        <>
          <div className="mt-1 font-heading text-[26px] leading-none font-medium">
            {busy}
            <span className="text-[15px] text-muted-foreground"> / {rows.length}</span>
          </div>
          <p className="mt-2 text-[12.5px] text-muted-foreground">{rows.length - busy > 0 ? t.teachersFree(rows.length - busy) : t.teachersAllBusy}</p>
        </>
      ) : (
        <Skeleton className="mt-1 h-[44px] w-24" />
      )}
    </div>
  );
}

function ClassGrid({
  classId,
  className,
  sections,
  ctOn,
  onlyGaps,
  gapCount,
}: {
  classId: string;
  className: string;
  sections: readonly OverviewSection[];
  ctOn: boolean;
  onlyGaps: boolean;
  gapCount: number;
}) {
  // Every section of a class takes the same mapped subjects; the union keeps a column for each.
  const subjects = useMemo(() => {
    const map = new Map<string, { subjectId: string; name: string; short: string | null }>();
    for (const s of sections) for (const x of s.subjects) if (!map.has(x.subjectId)) map.set(x.subjectId, { subjectId: x.subjectId, name: x.subjectName, short: x.shortName });
    return [...map.values()];
  }, [sections]);

  return (
    <Card className="overflow-hidden">
      <CardHead
        title={<Link href={`/classes/${classId}`} className="hover:underline">{className}</Link>}
        meta={[c.nSections(sections.length), c.nSubjects(subjects.length)].join(" · ")}
        right={gapCount ? <Tag tone="cau" dot>{gapCount}</Tag> : <Tag tone="pos"><CheckIcon className="size-3" strokeWidth={3} /></Tag>}
        className="pb-3"
      />
      {subjects.length === 0 && !ctOn ? (
        <p className="px-[18px] pb-4 text-[13px] text-muted-foreground">
          {t.noSubjects} <Link className={btn.link} href={`/classes/${classId}`}>{c.curriculum.add}</Link>
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-0 text-[13px]">
            <thead>
              <tr>
                <th className={cn(th, "sticky left-0 z-10 w-[84px] pl-[18px]")}>{t.section}</th>
                {ctOn ? <th className={cn(th, "min-w-[150px] bg-[#FAFBFC]")}>{t.classTeacher}</th> : null}
                {subjects.map((s) => (
                  <th key={s.subjectId} className={cn(th, "min-w-[140px]")} title={s.name}>{s.short || s.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sections.map((sec) => (
                <tr key={sec.sectionId}>
                  <td className={cn(td, "sticky left-0 z-10 bg-card pl-[18px]")}>
                    <span className="inline-grid h-7 min-w-7 place-items-center rounded-lg bg-sunk px-2 font-heading text-[15px] font-semibold">{sec.sectionName}</span>
                  </td>
                  {ctOn ? (
                    <td className={cn(td, "bg-[#FAFBFC] px-2")}>
                      <SlotCell slot={{ section: sec, role: "class_teacher" }} teachers={sec.classTeacher ? [sec.classTeacher] : []} dim={onlyGaps && Boolean(sec.classTeacher)} />
                    </td>
                  ) : null}
                  {subjects.map((s) => {
                    const own = sec.subjects.find((x) => x.subjectId === s.subjectId);
                    return (
                      <td key={s.subjectId} className={cn(td, "px-2")}>
                        {own ? (
                          <SlotCell
                            slot={{ section: sec, role: "subject_teacher", subjectId: s.subjectId, subjectName: s.name }}
                            teachers={own.teachers}
                            dim={onlyGaps && own.teachers.length > 0}
                          />
                        ) : (
                          <span className="px-2 text-faint">{c.none}</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/** One box: the teacher(s), or an amber Assign; either opens the picker. */
function SlotCell({ slot, teachers, dim }: { slot: Slot; teachers: readonly TeacherRef[]; dim?: boolean }) {
  const { has } = useAcademicsBase();
  const [open, setOpen] = useState(false);
  const canEdit = has("teacher_assignment:create") || has("teacher_assignment:update");
  const what = slot.role === "class_teacher" ? t.classTeacher : slot.subjectName;
  const label = t.pickerFor(what, `${slot.section.className} ${slot.section.sectionName}`);

  const face =
    teachers.length === 0 ? (
      canEdit ? (
        <span className="flex h-8 w-full items-center gap-1.5 rounded-[9px] border border-dashed border-[#F0C77A] px-2.5 text-[12.5px] font-semibold text-caution">
          <PlusIcon className="size-3.5" strokeWidth={2.4} />
          {t.assign}
        </span>
      ) : (
        // Someone who can't assign sees the gap, not a button that does nothing.
        <span className="flex h-8 w-full items-center px-2.5 text-[12.5px] text-faint">{c.curriculum.noTeacher}</span>
      )
    ) : (
      <span className={cn("flex h-8 w-full min-w-0 items-center gap-1.5 rounded-[9px] px-1.5 text-left", dim && "opacity-40")}>
        <Face name={teachers[0]!.name} seed={teachers[0]!.staffId} size={22} />
        <span className="min-w-0 flex-1 truncate font-medium">{teachers.length === 1 ? teachers[0]!.name : shortName(teachers[0]!.name)}</span>
        {teachers.length > 1 ? <span className="rounded-full bg-neutral-tint px-1.5 text-[11px] font-semibold text-neutral">{t.multiple(teachers.length - 1)}</span> : null}
        {teachers.some((x) => x.effectiveTo) ? <ClockIcon className="size-3 shrink-0 text-caution" /> : null}
      </span>
    );

  if (!canEdit) return <div title={teachers.map((x) => x.name).join(", ") || undefined}>{face}</div>;

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger aria-label={label} title={teachers.map((x) => x.name).join(", ") || undefined} className="block w-full rounded-[9px] outline-none hover:bg-sunk focus-visible:ring-[3px] focus-visible:ring-primary/25 data-[popup-open]:bg-sunk data-[popup-open]:ring-[3px] data-[popup-open]:ring-primary/15">
        {face}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={4} className="z-50">
          <Popover.Popup className="w-[320px] rounded-[14px] bg-popover text-sm shadow-pop outline-none">
            {open ? <Picker slot={slot} teachers={teachers} label={label} onDone={() => setOpen(false)} /> : null}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Picker({ slot, teachers, label, onDone }: { slot: Slot; teachers: readonly TeacherRef[]; label: string; onDone: () => void }) {
  const { has, orgArgs, yearId } = useAcademicsBase();
  const { scopeArgs } = useActiveContext();
  const utils = trpc.useUtils();
  // Only the teaching reads change; refetching the whole desk made the box lag.
  const refresh = () => Promise.all([utils.assignment.overview.invalidate(), utils.assignment.teacherDirectory.invalidate(), utils.timetable.get.invalidate()]);
  const dir = trpc.assignment.teacherDirectory.useQuery(orgArgs, { staleTime: 60_000 });
  const create = trpc.assignment.teacherAssignment.create.useMutation();
  const end = trpc.assignment.teacherAssignment.end.useMutation();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  /** A teacher being removed who still has periods: the next one picked takes them. */
  const [going, setGoing] = useState<{ teacher: TeacherRef; periods: number } | null>(null);
  const current = new Set(teachers.map((x) => x.staffId));
  const query = q.trim().toLowerCase();
  const rows = (dir.data ?? [])
    .filter((r) => r.teachesClasses || current.has(r.staffId))
    .filter((r) => !query || r.name.toLowerCase().includes(query) || r.designation?.toLowerCase().includes(query))
    .sort((a, b) => Number(current.has(b.staffId)) - Number(current.has(a.staffId)) || a.slots - b.slots || a.name.localeCompare(b.name));

  const role = slot.role;
  const subjectId = slot.role === "subject_teacher" ? slot.subjectId : null;
  const base = { sectionId: slot.section.sectionId, academicYearId: yearId, role, ...(subjectId ? { subjectId } : {}) };

  const periodsOf = async (assignmentId: string) => (await utils.timetable.usage.fetch({ ...orgArgs, assignmentId }, { staleTime: 0 })).periods;

  /** No one yet: assign. One already: hand over (closes theirs, opens the new one together). */
  const pick = async (r: DirectoryRow) => {
    if (current.has(r.staffId) || busy) return;
    setBusy(r.staffId);
    try {
      const from = going?.teacher ?? (teachers.length === 1 && has("teacher_assignment:update") ? teachers[0]! : null);
      if (from) {
        const before = role === "subject_teacher" ? (going?.periods ?? (await periodsOf(from.assignmentId))) : 0;
        const { successor } = await end.mutateAsync({ ...scopeArgs(), id: from.assignmentId, successor: { ...base, staffId: r.staffId, subjectId } });
        // They get the periods they are free for; say what is left.
        const left = before && successor ? before - (await periodsOf(successor.id)) : 0;
        toast.success(t.changed(r.name), left > 0 ? { description: t.leftWithout(left, r.name), duration: 10_000 } : undefined);
      } else {
        await create.mutateAsync({ ...scopeArgs(), ...base, staffId: r.staffId });
        toast.success(t.assigned(r.name));
      }
      await refresh();
      onDone();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const remove = async (x: TeacherRef) => {
    if (busy) return;
    setBusy(x.staffId);
    try {
      if (!going && slot.role === "subject_teacher") {
        const periods = await periodsOf(x.assignmentId);
        if (periods > 0) return setGoing({ teacher: x, periods });
      }
      await end.mutateAsync({ ...scopeArgs(), id: x.assignmentId });
      toast.success(t.removed);
      await refresh();
      onDone();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <div className="border-b px-3.5 pt-3 pb-2.5">
        <b className="block text-[13.5px] font-semibold">{label}</b>
        {teachers.length ? (
          <div className="mt-2 grid gap-1">
            {teachers.map((x) => (
              <div key={x.assignmentId} className="flex items-center gap-2 rounded-[9px] bg-sunk px-2 py-1.5">
                <Face name={x.name} seed={x.staffId} size={22} />
                <span className="min-w-0 flex-1 truncate font-medium">{x.name}</span>
                {x.effectiveTo ? <span className="text-[11.5px] text-caution">{t.untilDate(fmtDay(x.effectiveTo))}</span> : null}
                {has("teacher_assignment:update") ? (
                  <button type="button" className={cn(btn.iconSm, "size-7 text-muted-foreground hover:text-danger")} aria-label={t.removeTeacher} title={t.removeTeacher} onClick={() => void remove(x)}>
                    {busy === x.staffId ? <Spinner className="size-3.5" /> : <UserMinusIcon className="size-3.5" />}
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
        {going ? (
          <div role="alert" className="mt-2.5 text-[13px]">
            <b className="block font-semibold">{t.whoTakes(going.teacher.name, going.periods)}</b>
            <span className="text-muted-foreground">{t.whoTakesBody}</span>
            <div className="mt-2 flex gap-1.5">
              <button type="button" className={btn.secSm} onClick={() => void remove(going.teacher)}>{t.leaveEmpty}</button>
              <button type="button" className={btn.ghostSm} onClick={() => setGoing(null)}>{c.cancel}</button>
            </div>
          </div>
        ) : null}
      </div>
      <div className="p-2">
        <label className="mb-1.5 flex h-[34px] items-center gap-2 rounded-[9px] bg-sunk px-2.5 text-muted-foreground focus-within:ring-[3px] focus-within:ring-primary/15">
          <SearchIcon className="size-[15px]" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.pickerSearch} className="h-full flex-1 bg-transparent text-[13.5px] text-foreground outline-none placeholder:text-faint" />
        </label>
        <div className="max-h-[260px] overflow-y-auto">
          {dir.isLoading ? <Skeleton className="h-24 w-full" /> : null}
          {!dir.isLoading && rows.length === 0 ? <p className="px-2 py-4 text-center text-[13px] text-muted-foreground">{t.pickerEmpty}</p> : null}
          {rows.map((r) => {
            const on = current.has(r.staffId);
            return (
              <button
                key={r.staffId}
                type="button"
                // Not disabled while saving: a disabled button drops focus and the popover would close early.
                disabled={on || (!has("teacher_assignment:create") && teachers.length !== 1)}
                aria-busy={busy === r.staffId}
                onClick={() => void pick(r)}
                className={cn("flex w-full items-center gap-2.5 rounded-[9px] px-2 py-1.5 text-left hover:bg-sunk disabled:cursor-default disabled:hover:bg-transparent", on && "bg-primary-tint disabled:hover:bg-primary-tint")}
              >
                <Face name={r.name} seed={r.staffId} size={28} />
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-[13px] font-semibold">{r.name}</b>
                  <span className="block truncate text-[11.5px] text-muted-foreground">
                    {[r.designation, r.userId ? null : t.pickerNoLogin].filter(Boolean).join(" · ") || " "}
                  </span>
                </span>
                {busy === r.staffId ? (
                  <Spinner className="size-4" />
                ) : on ? (
                  <CheckIcon className="size-4 text-primary-strong" strokeWidth={2.6} />
                ) : (
                  <span className={cn("text-[11.5px] font-medium whitespace-nowrap", r.slots === 0 ? "text-primary-strong" : "text-faint")}>{t.pickerLoad(r.slots, r.sections)}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

type Load = { staffId: string; name: string; classTeacherOf: string[]; teaches: { key: string; label: string; classId: string }[] };

function ByTeacher({ sections, ctOn, q, freeOnly }: { sections: readonly OverviewSection[]; ctOn: boolean; q: string; freeOnly: boolean }) {
  const { orgArgs } = useAcademicsBase();
  const dir = trpc.assignment.teacherDirectory.useQuery(orgArgs, { staleTime: 60_000 });

  const loads = useMemo(() => {
    const map = new Map<string, Load>();
    const get = (x: TeacherRef) => {
      const l = map.get(x.staffId) ?? { staffId: x.staffId, name: x.name, classTeacherOf: [], teaches: [] };
      map.set(x.staffId, l);
      return l;
    };
    for (const s of sections) {
      const sec = `${s.className} ${s.sectionName}`;
      if (s.classTeacher) get(s.classTeacher).classTeacherOf.push(sec);
      for (const subj of s.subjects) for (const x of subj.teachers) get(x).teaches.push({ key: `${s.sectionId}:${subj.subjectId}`, label: `${sec} · ${subj.shortName || subj.subjectName}`, classId: s.classId });
    }
    return map;
  }, [sections]);

  const people = (dir.data ?? [])
    .filter((r) => r.teachesClasses || loads.has(r.staffId))
    .map((r) => ({ r, load: loads.get(r.staffId) }))
    .filter(({ r, load }) => (!freeOnly || !load?.teaches.length) && (!q.trim() || r.name.toLowerCase().includes(q.trim().toLowerCase())))
    .sort((a, b) => (b.load?.teaches.length ?? 0) - (a.load?.teaches.length ?? 0) || a.r.name.localeCompare(b.r.name));

  return (
    <Card className="overflow-hidden">
      {dir.isLoading ? (
        <div className="p-5"><Skeleton className="h-48 w-full" /></div>
      ) : people.length === 0 ? (
        <p className="px-6 py-12 text-center text-muted-foreground">{t.noStaff}</p>
      ) : (
        <table className="w-full border-separate border-spacing-0 text-[13.5px]">
          <thead>
            <tr>
              <th className={cn(th, "w-[260px] pl-[18px]")}>{t.teacher}</th>
              {ctOn ? <th className={cn(th, "w-[150px]")}>{t.classTeacherOf}</th> : null}
              <th className={th}>{t.teaches}</th>
              <th className={cn(th, "w-[130px] text-right pr-[18px]")}>{t.load}</th>
            </tr>
          </thead>
          <tbody>
            {people.map(({ r, load }) => (
              <tr key={r.staffId} className="hover:bg-sunk/60">
                <td className={cn(td, "pl-[18px]")}>
                  <span className="flex items-center gap-2.5">
                    <Face name={r.name} seed={r.staffId} size={30} />
                    <span className="min-w-0">
                      <b className="block truncate font-semibold">{r.name}</b>
                      <span className="block truncate text-xs text-muted-foreground">{r.designation || " "}</span>
                    </span>
                  </span>
                </td>
                {ctOn ? (
                  <td className={td}>
                    {load?.classTeacherOf.length ? (
                      <span className="flex flex-wrap gap-1">
                        {load.classTeacherOf.map((x) => <Tag key={x} tone="pos">{x}</Tag>)}
                      </span>
                    ) : (
                      <span className="text-faint">{c.none}</span>
                    )}
                  </td>
                ) : null}
                <td className={cn(td, "whitespace-normal")}>
                  {load?.teaches.length ? (
                    <span className="flex flex-wrap gap-1">
                      {load.teaches.map((x) => (
                        <Link key={x.key} href={`/classes/${x.classId}`} className="inline-flex h-6 items-center rounded-[7px] bg-sunk px-2 text-xs font-medium text-ink-2 hover:bg-neutral-tint">{x.label}</Link>
                      ))}
                    </span>
                  ) : (
                    <span className="text-[13px] font-medium text-primary-strong">{t.free}</span>
                  )}
                </td>
                <td className={cn(td, "pr-[18px] text-right font-semibold tabular-nums")}>
                  {load?.teaches.length ? t.loadValue(load.teaches.length, new Set(load.teaches.map((x) => x.key.split(":")[0])).size) : <span className="text-faint">0</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
