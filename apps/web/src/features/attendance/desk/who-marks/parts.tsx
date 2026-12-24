"use client";

import { CheckIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { DeskDialog, Field, Seg, inputClass } from "@/features/academics/desk/ui";
import { Skeleton } from "@/features/fees/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { SearchBox } from "@/features/timetable/views-parts";
import { errorMessage } from "@/lib/errors";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { SectionPicker, useSectionOptions } from "../section-picker";
import { Avatar, addDaysIso, dayWeekShort } from "../shared";
import { whoMarksCopy as t } from "./copy";

/** "Thu 24 Dec", or "Thu 24 Dec to Mon 28 Dec". */
export const daysText = (from: string, to: string) => (from === to ? dayWeekShort(from) : t.days(dayWeekShort(from), dayWeekShort(to)));

/** Everything that shows who may mark, after any change to it. */
export function useMarkersChanged() {
  const utils = trpc.useUtils();
  return () => Promise.all([utils.attendance.markers.invalidate(), utils.home.attendanceToday.invalidate()]);
}

/**
 * The branch's teachers with a search box. People who can't be named stay in
 * the list with the reason, so the office isn't left wondering where they are.
 */
export function TeacherPick({ picked, onToggle, blocked, autoFocus }: { picked: ReadonlySet<string>; onToggle: (staffId: string, name: string) => void; blocked?: (staffId: string) => string | null; autoFocus?: boolean }) {
  const { scopeArgs, schoolId } = useActiveContext();
  const query = trpc.attendance.markers.candidates.useQuery({ ...scopeArgs(), schoolId: schoolId ?? "" }, { enabled: Boolean(schoolId), staleTime: 60_000 });
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const rank = (s: string) => (s === "ready" ? 0 : 1);
    return (query.data ?? []).filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => rank(a.state) - rank(b.state));
  }, [query.data, q]);
  return (
    <div className="grid gap-1.5">
      <SearchBox value={q} onChange={setQ} label={t.dialog.find} />
      <div className="-mx-1 h-[232px] overflow-y-auto px-1" role="listbox" aria-multiselectable data-autofocus={autoFocus}>
        {query.isLoading ? <div className="grid gap-2 py-1">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div> : null}
        {query.error ? <p className="p-2 text-[13px] text-danger">{errorMessage(query.error)}</p> : null}
        {list.map((p) => {
          const why = p.state !== "ready" ? t.dialog.states[p.state] : (blocked?.(p.staffId) ?? null);
          const on = picked.has(p.staffId);
          return (
            <button
              key={p.staffId}
              type="button"
              role="option"
              aria-selected={on}
              disabled={Boolean(why) && !on}
              onClick={() => onToggle(p.staffId, p.name)}
              className={cn("flex min-h-[46px] w-full items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-left outline-none hover:bg-sunk focus-visible:ring-[3px] focus-visible:ring-primary/20 disabled:cursor-not-allowed disabled:hover:bg-transparent", on && "bg-primary-tint hover:bg-primary-tint")}
            >
              <span className={cn(why && !on && "opacity-50")}><Avatar name={p.name} seed={p.staffId} /></span>
              <span className="min-w-0 flex-1 leading-[1.3]">
                <b className={cn("block truncate text-[13.5px] font-semibold", why && !on && "text-muted-foreground")}>{p.name}</b>
                {why || p.designation ? <span className="block truncate text-[12.5px] text-muted-foreground">{why || p.designation}</span> : null}
              </span>
              {on ? <CheckIcon className="size-4 shrink-0 text-primary" strokeWidth={2.6} /> : null}
            </button>
          );
        })}
        {query.data && list.length === 0 ? <p className="px-2 py-3 text-[13px] text-muted-foreground">{t.dialog.none}</p> : null}
      </div>
    </div>
  );
}

/** Names someone else for a section, for today, tomorrow or a range. */
export function CoverDialog({ section, usual, onClose }: { section?: { id: string; label: string }; usual?: readonly string[]; onClose: () => void }) {
  const { scopeArgs, schoolId, activeSession } = useActiveContext();
  const { options } = useSectionOptions();
  const changed = useMarkersChanged();
  const today = todayIso();
  const end = activeSession?.endDate ?? undefined;
  const [sectionId, setSectionId] = useState(section?.id ?? "");
  const [who, setWho] = useState<{ staffId: string; name: string } | null>(null);
  const [when, setWhen] = useState<"today" | "tomorrow" | "dates">("today");
  const [range, setRange] = useState({ from: today, to: today });
  const from = when === "today" ? today : when === "tomorrow" ? addDaysIso(today, 1) : range.from;
  const to = when === "dates" ? range.to : from;
  const label = section?.label ?? options.find((o) => o.id === sectionId)?.label ?? "";
  const give = trpc.attendance.markers.giveCover.useMutation({
    onSuccess: async () => {
      toast.success(t.dialog.done(who!.name, label, daysText(from, to)));
      onClose();
      await changed();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <DeskDialog
      title={section ? t.dialog.titleFor(section.label) : t.dialog.title}
      body={t.dialog.body}
      confirm={t.dialog.confirm}
      pending={give.isPending}
      disabled={!sectionId || !who || !from || !to || to < from}
      onClose={onClose}
      onSubmit={() => give.mutate({ ...scopeArgs(), schoolId: schoolId ?? "", data: { sectionId, staffId: who!.staffId, fromDate: from, toDate: to } })}
    >
      {section ? null : (
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] font-semibold">{t.dialog.section}</span>
          <SectionPicker options={options} value={sectionId} onPick={setSectionId} placeholder={t.dialog.pickSection} align="end" />
        </div>
      )}
      <TeacherPick
        picked={new Set(who ? [who.staffId] : [])}
        onToggle={(staffId, name) => setWho(who?.staffId === staffId ? null : { staffId, name })}
        blocked={(id) => (usual?.includes(id) ? t.dialog.already : null)}
      />
      <div className="grid gap-2.5 border-t pt-3.5">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] font-semibold">{t.dialog.days}</span>
          <Seg
            label={t.dialog.days}
            value={when}
            options={[{ value: "today", label: t.dialog.today }, { value: "tomorrow", label: t.dialog.tomorrow }, { value: "dates", label: t.dialog.dates }]}
            onChange={setWhen}
          />
        </div>
        {when === "dates" ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label={t.dialog.from}>
              <input type="date" className={inputClass} value={range.from} min={today} max={end} onChange={(e) => e.target.value && setRange((r) => ({ from: e.target.value, to: r.to < e.target.value ? e.target.value : r.to }))} />
            </Field>
            <Field label={t.dialog.to}>
              <input type="date" className={inputClass} value={range.to} min={range.from} max={end} onChange={(e) => e.target.value && setRange((r) => ({ ...r, to: e.target.value }))} />
            </Field>
          </div>
        ) : (
          <p className="text-right text-[12.5px] text-muted-foreground">{dayWeekShort(from)}</p>
        )}
      </div>
    </DeskDialog>
  );
}

/** The teachers picked for one section, when the school picks them itself. */
export function PickDialog({ section, chosen, onClose }: { section: { id: string; label: string }; chosen: readonly { staffId: string }[]; onClose: () => void }) {
  const { scopeArgs, schoolId } = useActiveContext();
  const changed = useMarkersChanged();
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(chosen.map((p) => p.staffId)));
  const save = trpc.attendance.markers.setChosen.useMutation({
    onSuccess: async () => {
      toast.success(t.pickSaved(section.label));
      onClose();
      await changed();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <DeskDialog
      title={t.pickTitle(section.label)}
      confirm={t.pickSave}
      pending={save.isPending}
      aside={picked.size ? <span className="ml-3.5 text-[13px] text-muted-foreground">{t.picked(picked.size)}</span> : null}
      onClose={onClose}
      onSubmit={() => save.mutate({ ...scopeArgs(), schoolId: schoolId ?? "", data: { sectionId: section.id, staffIds: [...picked] } })}
    >
      <TeacherPick
        picked={picked}
        onToggle={(id) =>
          setPicked((old) => {
            const next = new Set(old);
            if (!next.delete(id)) next.add(id);
            return next;
          })
        }
      />
    </DeskDialog>
  );
}
