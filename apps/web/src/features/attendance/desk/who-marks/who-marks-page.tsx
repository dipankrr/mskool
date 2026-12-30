"use client";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { CalendarClockIcon, CheckIcon, ClockIcon, ListChecksIcon, PencilIcon, SmartphoneIcon, UserPlusIcon, UsersIcon, XIcon, type LucideIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { DeskDialog } from "@/features/academics/desk/ui";
import { Card, CardHead, Skeleton, Tag, btn } from "@/features/fees/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { Avatar, DayNav, sectionLabel } from "../shared";
import { usePolicy } from "../use-policy";
import { whoMarksCopy as t } from "./copy";
import { CoverDialog, PickDialog, daysText, useMarkersChanged } from "./parts";

type Overview = inferRouterOutputs<AppRouter>["attendance"]["markers"]["overview"];
type Rule = Overview["whoMarks"];
type Row = Overview["sections"][number];
type MarkerRow = Overview["covers"][number];

const RULES: readonly { key: Rule; icon: LucideIcon; look: string }[] = [
  { key: "section_teachers", icon: UsersIcon, look: "bg-area-students-tint text-area-students" },
  { key: "timetable", icon: ClockIcon, look: "bg-area-fees-tint text-area-fees" },
  { key: "any_teacher", icon: CheckIcon, look: "bg-primary-tint text-primary-strong" },
  { key: "chosen", icon: ListChecksIcon, look: "bg-area-exams-tint text-area-exams" },
];

/**
 * WHO MARKS ATTENDANCE (ADR-105) — the school's rule, what it means for each
 * section on a day, the teachers asking, and who stands in. Picking another
 * rule shows its result below first; nothing changes until it is used.
 */
export function WhoMarksPage() {
  const { scopeArgs, schoolId, activeSession, has } = useActiveContext();
  const utils = trpc.useUtils();
  const changed = useMarkersChanged();
  const canWrite = has("attendance:update");
  const today = todayIso();
  const yearId = activeSession?.id ?? "";
  const [date, setDate] = useState(today);
  const [preview, setPreview] = useState<Rule | null>(null);
  const [dialog, setDialog] = useState<{ kind: "cover" } | { kind: "pick"; row: Row } | { kind: "remove"; row: MarkerRow } | null>(null);
  const branch = { ...scopeArgs(), schoolId: schoolId ?? "" };

  const query = trpc.attendance.markers.overview.useQuery(
    { ...branch, academicYearId: yearId, date, ...(preview ? { preview } : {}) },
    { enabled: canWrite && Boolean(schoolId && yearId), staleTime: 15_000, refetchInterval: 180_000, placeholderData: (old) => old },
  );
  const policy = usePolicy(schoolId ?? "");
  const data = query.data;
  const rule = preview ?? data?.whoMarks ?? "section_teachers";

  const upsert = trpc.attendance.policy.upsert.useMutation({
    onSuccess: async () => {
      await Promise.all([changed(), utils.attendance.policy.get.invalidate()]);
      setPreview(null);
      toast.success(t.saved);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const decide = trpc.attendance.markers.decide.useMutation({ onError: (e) => toast.error(errorMessage(e)), onSettled: () => changed() });
  const remove = trpc.attendance.markers.removeCover.useMutation({
    onSuccess: async () => {
      toast.success(t.removed);
      setDialog(null);
      await changed();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const classes = useMemo(() => {
    const map = new Map<string, Row[]>();
    for (const s of data?.sections ?? []) map.set(s.classId, [...(map.get(s.classId) ?? []), s]);
    return [...map.values()];
  }, [data]);

  // Sections where nobody who marks that day has a login: the office will have to.
  const stuck = (data?.sections ?? []).filter(({ markers: m }) => !m.anyTeacher && m.usual.length > 0 && ![...m.usual, ...m.covers].some((p) => p.joined));

  if (!canWrite) return <p className="p-8 text-muted-foreground">{t.noAccess}</p>;

  const answer = (r: MarkerRow, allow: boolean) =>
    decide.mutate({ ...branch, requestId: r.id, allow }, { onSuccess: () => toast.success(allow ? t.allowed(r.staffName) : t.refused(r.staffName)) });
  const covers = data?.covers ?? [];
  const now = covers.filter((r) => r.fromDate <= today);
  const later = covers.filter((r) => r.fromDate > today);

  return (
    <div className="pb-16">
      <div className="mt-2.5 mb-[22px] flex items-end gap-4">
        <div>
          <h1 className="font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">{t.title}</h1>
          <p className="mt-1.5 text-[14.5px] text-muted-foreground">{t.subtitle}</p>
        </div>
        <button type="button" className={cn(btn.pri, "ml-auto")} onClick={() => setDialog({ kind: "cover" })}><UserPlusIcon />{t.give}</button>
      </div>

      {data?.requests.length ? (
        <Card className="mb-4 pb-2">
          <CardHead title={t.requests} right={<Tag tone="cau">{data.requests.length}</Tag>} />
          <div className="px-2 pt-1.5">
            {data.requests.map((r) => (
              <div key={r.id} className="flex items-center gap-3 rounded-[10px] px-2.5 py-2.5 hover:bg-sunk">
                <Avatar name={r.staffName} seed={r.staffId} size={36} />
                <div className="min-w-0 flex-1">
                  <b className="block truncate text-[14px] font-semibold">{t.asks(r.staffName, sectionLabel(r.className, r.sectionName))}</b>
                  <span className="block truncate text-[13px] text-muted-foreground">
                    {daysText(r.fromDate, r.toDate)}
                    {r.note ? ` · “${r.note}”` : ""}
                  </span>
                </div>
                <button type="button" className={btn.sec} disabled={decide.isPending} onClick={() => answer(r, false)}>{t.refuse}</button>
                <button type="button" className={btn.pri} disabled={decide.isPending} onClick={() => answer(r, true)}><CheckIcon />{t.allow}</button>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <Card className="mb-4 px-[18px] pt-4 pb-[18px]">
        <h3 className="mb-3 text-sm font-semibold">{t.choice}</h3>
        <div role="radiogroup" aria-label={t.choice} className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          {RULES.map(({ key, icon: Icon, look }) => {
            const on = rule === key;
            return (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={!data || upsert.isPending}
                onClick={() => setPreview(key === data?.whoMarks ? null : key)}
                className={cn(
                  "flex flex-col items-start rounded-[14px] p-3.5 text-left shadow-[inset_0_0_0_1px_var(--line-strong)] transition-shadow outline-none hover:shadow-[inset_0_0_0_1px_rgb(16_24_40/0.28)] focus-visible:ring-[3px] focus-visible:ring-primary/20",
                  on && "bg-[#F6FBF8] shadow-[inset_0_0_0_2px_var(--primary)] hover:shadow-[inset_0_0_0_2px_var(--primary)]",
                )}
              >
                <span className="mb-2.5 flex w-full items-center justify-between">
                  <span className={cn("grid size-9 place-items-center rounded-[11px]", look)}><Icon className="size-[18px]" strokeWidth={2.1} /></span>
                  <span className={cn("grid size-5 place-items-center rounded-full shadow-[inset_0_0_0_1.5px_var(--line-strong)]", on && "bg-primary text-white shadow-none")}>{on ? <CheckIcon className="size-3" strokeWidth={3} /> : null}</span>
                </span>
                <b className="text-[14px] font-semibold">{t.rules[key].title}</b>
                <span className="mt-0.5 text-[13px] leading-[1.45] text-muted-foreground">{t.rules[key].body}</span>
              </button>
            );
          })}
        </div>
        {rule === "timetable" && policy.data?.markingMode === "period_wise" ? <p className="mt-3 text-[13px] text-muted-foreground">{t.everyPeriodNote}</p> : null}
        {preview ? (
          <div className="mt-3.5 flex items-center gap-3 rounded-xl bg-area-fees-tint px-3.5 py-2.5">
            <span className="flex-1 text-[13.5px] font-medium text-area-fees">{t.previewing}</span>
            <button type="button" className={btn.ghost} disabled={upsert.isPending} onClick={() => setPreview(null)}>{t.back}</button>
            <button type="button" className={btn.pri} disabled={upsert.isPending} onClick={() => upsert.mutate({ ...branch, data: { whoMarks: preview } })}><CheckIcon />{t.use}</button>
          </div>
        ) : null}
      </Card>

      <div className="grid grid-cols-[minmax(0,1fr)_340px] items-start gap-4">
        <Card>
          <CardHead title={t.each} meta={t.onDay} right={<DayNav date={date} today={today} max={activeSession?.endDate ?? today} onChange={setDate} />} />
          {stuck.length ? <p className="mx-[18px] mt-3 flex items-start gap-2 text-[13px] text-ink-2"><SmartphoneIcon className="mt-0.5 size-4 shrink-0 text-caution" />{t.stuck(stuck.length)}</p> : null}
          {query.error && !data ? <p className="p-5 text-danger">{errorMessage(query.error)}</p> : null}
          <div className={cn("px-[18px] pt-1 pb-3 transition-opacity", query.isPlaceholderData && "opacity-50")}>
            {!data && !query.error ? <div className="grid gap-2 py-3">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div> : null}
            {classes.map((list) => (
              <div key={list[0]!.classId} className="border-b py-1.5 last:border-b-0">
                {list.map((s) => <SectionRow key={s.sectionId} s={s} rule={rule} onPick={() => setDialog({ kind: "pick", row: s })} />)}
              </div>
            ))}
          </div>
        </Card>

        <Card className="sticky top-[76px] pb-3">
          <CardHead title={t.covers} />
          {covers.length === 0 ? (
            <div className="px-[18px] pt-3 pb-2 text-[13px] text-muted-foreground">
              <span className="mb-2.5 grid size-9 place-items-center rounded-[11px] bg-area-exams-tint text-area-exams"><CalendarClockIcon className="size-[18px]" /></span>
              {data ? t.coversEmpty : <Skeleton className="h-10 w-full" />}
            </div>
          ) : (
            <div className="px-2 pt-1.5">
              {[{ title: t.today, rows: now }, { title: t.later, rows: later }].map((g) =>
                g.rows.length ? (
                  <div key={g.title}>
                    <div className="px-2.5 pt-2 pb-0.5 text-[12px] font-semibold text-muted-foreground">{g.title}</div>
                    {g.rows.map((r) => (
                      <div key={r.id} className="group flex items-center gap-2.5 rounded-[10px] px-2.5 py-2 hover:bg-sunk">
                        <Avatar name={r.staffName} seed={r.staffId} />
                        <div className="min-w-0 flex-1">
                          <b className="block truncate text-[13.5px] font-semibold">{r.staffName}</b>
                          <span className="block text-[12.5px] text-muted-foreground">{sectionLabel(r.className, r.sectionName)} · {daysText(r.fromDate, r.toDate)}</span>
                        </div>
                        <button type="button" className={btn.iconSm} title={t.remove} aria-label={`${t.remove}: ${r.staffName}`} onClick={() => setDialog({ kind: "remove", row: r })}><XIcon /></button>
                      </div>
                    ))}
                  </div>
                ) : null,
              )}
            </div>
          )}
        </Card>
      </div>

      {dialog?.kind === "cover" ? <CoverDialog onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "pick" ? <PickDialog section={{ id: dialog.row.sectionId, label: sectionLabel(dialog.row.className, dialog.row.sectionName) }} chosen={dialog.row.chosen} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "remove" ? (
        <DeskDialog
          title={t.removeAsk(dialog.row.staffName, sectionLabel(dialog.row.className, dialog.row.sectionName))}
          body={t.removeBody}
          confirm={t.remove}
          danger
          pending={remove.isPending}
          onClose={() => setDialog(null)}
          onSubmit={() => remove.mutate({ ...branch, coverId: dialog.row.id })}
        />
      ) : null}
    </div>
  );
}

function SectionRow({ s, rule, onPick }: { s: Row; rule: Rule; onPick: () => void }) {
  const m = s.markers;
  return (
    <div className="flex min-h-[46px] items-center gap-3 py-1">
      <b className="w-[108px] shrink-0 truncate text-[14px] font-semibold">{sectionLabel(s.className, s.sectionName)}</b>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1">
        {m.covers.map((p) => <Person key={p.staffId} p={p} cover />)}
        {m.anyTeacher ? <span className="text-[13.5px] text-ink-2">{t.anyone}</span> : null}
        {m.usual.slice(0, 4).map((p) => <Person key={p.staffId} p={p} quiet={m.fallback} />)}
        {m.usual.length > 4 ? <span title={m.usual.slice(4).map((p) => p.name).join(", ")} className="text-[12.5px] font-semibold text-muted-foreground">+{m.usual.length - 4}</span> : null}
        {!m.anyTeacher && m.usual.length === 0 ? <span title={t.nobodyHint}><Tag tone="cau">{t.nobody}</Tag></span> : null}
        {m.fallback && m.usual.length > 0 ? <span className="basis-full text-[12px] text-muted-foreground">{t.fallback[rule === "chosen" ? "chosen" : "timetable"]}</span> : null}
      </div>
      {rule === "chosen" ? (
        <button type="button" className={cn(btn.secSm, "shrink-0")} onClick={onPick}>{s.chosen.length ? <PencilIcon /> : <UserPlusIcon />}{s.chosen.length ? t.change : t.pick}</button>
      ) : null}
    </div>
  );
}

function Person({ p, cover, quiet }: { p: { staffId: string; name: string; joined: boolean }; cover?: boolean; quiet?: boolean }) {
  return (
    <span title={!p.joined ? t.notJoined : cover ? t.instead : undefined} className={cn("inline-flex h-7 items-center gap-1.5 rounded-full bg-sunk pr-2.5 pl-1 text-[13px] font-medium", cover && "bg-area-exams-tint text-area-exams", quiet && "text-muted-foreground")}>
      <Avatar name={p.name} seed={p.staffId} size={20} />
      {p.name}
      {cover ? <CalendarClockIcon className="size-3.5" /> : null}
      {p.joined ? null : <SmartphoneIcon aria-label={t.notJoined} className="size-3.5 text-caution" />}
    </span>
  );
}
