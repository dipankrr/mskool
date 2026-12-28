"use client";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { CheckIcon, PlusIcon, SearchIcon } from "lucide-react";
import Link from "@/components/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAcademicsBase } from "@/features/academics/desk/data";
import { DayNav } from "@/features/attendance/desk/shared";
import { errorMessage } from "@/lib/errors";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { coverCopy as c } from "./copy/cover";
import { clock } from "./desk";
import { Card, Face, NoAccess, NoSession, PageHead, Skeleton, Tag, btn, inputClass } from "./page-parts";

type Day = inferRouterOutputs<AppRouter>["timetable"]["coverDay"];
type Person = Day["people"][number];
type Lesson = Person["lessons"][number];
type Item = { ownerId: string; period: number; awayId: string; staffId: string | null };
type Open = { is: "pick"; awayId: string; ownerId: string; period: number } | { is: "add" };

const minuteNow = () => {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(new Date()).split(":");
  return Number(h) * 60 + Number(m);
};

/**
 * COVER (ADR-109): who is away on a day, and who takes each of their periods.
 * The timetable itself never changes; the day after, it is as it was.
 */
export function CoverPage() {
  const { has, yearId, yearArgs, session } = useAcademicsBase();
  const utils = trpc.useUtils();
  const search = useSearchParams();
  const today = todayIso();
  const [date, setDate] = useState(() => search.get("date") ?? today);
  /** Said to be away here, day by day; nothing is saved until a period is given. */
  const [said, setSaid] = useState<Record<string, string[]>>({});
  const [open, setOpen] = useState<Open | null>(null);
  const can = has("timetable:update");
  const day = trpc.timetable.coverDay.useQuery(
    { ...yearArgs, date, alsoAway: said[date] ?? [] },
    { enabled: can && Boolean(yearId), staleTime: 15_000, retry: false, refetchInterval: 180_000, placeholderData: (old) => (old?.date === date ? old : undefined) },
  );
  const save = trpc.timetable.setCovers.useMutation({ retry: false });
  if (!can) return <NoAccess />;
  if (!yearId) return (<div className="pb-16"><PageHead title={c.title} /><NoSession /></div>);

  const data = day.data;
  const past = date < today;
  const minute = minuteNow();
  const isOver = (l: Lesson) => past || (date === today && l.b <= minute);
  const rows = (data?.people ?? []).flatMap((p) => p.lessons.map((l) => ({ p, l })));
  const need = rows.filter(({ l }) => !l.cover && !l.withName && !isOver(l));
  const fillable = need.filter(({ l }) => l.suggest);
  const nameOf = (id: string) => data?.teachers.find((t) => t.staffId === id)?.name ?? "";
  const picking = open?.is === "pick" ? rows.find(({ p, l }) => p.staffId === open.awayId && l.ownerId === open.ownerId && l.period === open.period) : undefined;

  const put = async (items: Item[]) => {
    setOpen(null);
    try {
      const done = await save.mutateAsync({ ...yearArgs, date, items });
      toast.success(done.given ? c.saved(done.given) : c.taken);
    } catch (cause) {
      toast.error(errorMessage(cause));
    }
    await Promise.all([utils.timetable.coverDay.invalidate(), utils.timetable.covers.invalidate(), utils.home.invalidate(), utils.attendance.markers.invalidate()]);
  };
  const item = (p: Person, l: Lesson, staffId: string | null): Item => ({ ownerId: l.ownerId, period: l.period, awayId: p.staffId, staffId });
  const notAway = (p: Person) => {
    const given = p.lessons.filter((l) => l.cover);
    setSaid((all) => ({ ...all, [date]: (all[date] ?? []).filter((id) => id !== p.staffId) }));
    if (given.length) void put(given.map((l) => item(p, l, null)));
  };
  const busy = save.isPending;

  return (
    <div className="pb-16">
      <PageHead
        title={c.title}
        sub={c.sub}
        right={
          <>
            <Link href="/timetable" className={btn.sec}>{c.back}</Link>
            <DayNav date={date} today={today} max={session && session.endDate > today ? session.endDate : today} onChange={setDate} />
          </>
        }
      />
      {day.error && !data ? (
        <Notice title={c.failed} body={errorMessage(day.error)} action={<button type="button" className={btn.sec} onClick={() => void day.refetch()}>{c.retry}</button>} />
      ) : !data ? (
        <div className="grid gap-3.5"><Skeleton className="h-[84px] rounded-[14px]" /><Skeleton className="h-[320px] rounded-[14px]" /></div>
      ) : data.closed ? (
        <Notice title={c.closed(data.closed.reason)} />
      ) : !data.published ? (
        <Notice title={c.noTimetable} body={c.noTimetableBody} />
      ) : (
        <div className="grid gap-3.5">
          {data.people.length ? (
            <Card className="flex flex-wrap items-center gap-x-4 gap-y-3 px-[18px] py-4">
              <div className="min-w-0 flex-1">
                {past ? null : <h2 className={cn("font-heading text-xl font-semibold", need.length ? "text-danger" : "text-primary-strong")}>{need.length ? c.need(need.length) : c.allSet}</h2>}
                <p className="text-[13.5px] text-muted-foreground">{past ? c.past : `${c.away(data.people.map((p) => p.name))}. ${need.length > 1 && fillable.length ? c.fillHint : c.told}`}</p>
              </div>
              {fillable.length ? (
                <button type="button" className={btn.pri} disabled={busy} onClick={() => void put(fillable.map(({ p, l }) => item(p, l, l.suggest)))}>
                  {fillable.length === need.length ? c.fill(need.length) : c.fillSome(fillable.length)}
                </button>
              ) : null}
            </Card>
          ) : (
            <Notice title={c.nobody} body={data.seesAway ? c.nobodyBody : c.cantSee} />
          )}

          {data.people.map((p) => (
            <Card key={p.staffId} className="overflow-hidden">
              <div className="flex items-center gap-3 px-[18px] py-3">
                <Face name={p.name} seed={p.staffId} size={34} />
                <b className="min-w-0 truncate text-[15px] font-semibold">{p.name}</b>
                <Tag tone={p.why === "absent" ? "cri" : p.why === "leave" ? "cau" : "neu"}>{c.why[p.why]}</Tag>
                {p.part === "day" ? null : <Tag tone="neu">{c.part[p.part]}</Tag>}
                {p.why === "picked" && !past ? <button type="button" className={cn(btn.ghostSm, "ml-auto")} disabled={busy} onClick={() => notAway(p)}>{c.notAway}</button> : null}
              </div>
              {p.lessons.length ? null : <p className="border-t px-[18px] py-3 text-muted-foreground">{c.noneToTeach}</p>}
              <ul>
                {p.lessons.map((l) => {
                  const over = isOver(l);
                  return (
                    <li key={l.ownerId + l.period} className={cn("grid min-h-[54px] grid-cols-[132px_minmax(0,1fr)_minmax(0,1.3fr)] items-center gap-4 border-t px-[18px] py-2", over && "opacity-60")}>
                      <span className="leading-tight">
                        <b className="block font-semibold tabular-nums">{clock(l.a)} – {clock(l.b)}</b>
                        <span className="text-xs text-muted-foreground">{c.period(l.period + 1)}</span>
                      </span>
                      <span className="min-w-0 leading-tight">
                        <b className="block truncate font-semibold">{l.where}</b>
                        <span className="block truncate text-[13px] text-muted-foreground">{l.what}</span>
                      </span>
                      <span className="flex min-w-0 items-center justify-end gap-2">
                        {l.cover ? (
                          <>
                            <CheckIcon className="size-4 shrink-0 text-primary-strong" strokeWidth={2.4} />
                            <b className="min-w-0 truncate font-semibold text-primary-strong">{l.cover.name}</b>
                            {over ? null : <button type="button" className={btn.secSm} disabled={busy} onClick={() => setOpen({ is: "pick", awayId: p.staffId, ownerId: l.ownerId, period: l.period })}>{c.change}</button>}
                          </>
                        ) : l.withName ? (
                          <span className="truncate text-muted-foreground">{c.withName(l.withName)}</span>
                        ) : over ? (
                          <span className="text-muted-foreground">{c.nobodyTook}</span>
                        ) : (
                          <>
                            {l.suggest ? <button type="button" className={cn(btn.secSm, "min-w-0 shrink")} disabled={busy} onClick={() => void put([item(p, l, l.suggest)])}><span className="truncate">{c.suggested(nameOf(l.suggest))}</span></button> : null}
                            <button type="button" className={cn(btn.secSm, "shrink-0", !l.suggest && "text-danger")} disabled={busy} onClick={() => setOpen({ is: "pick", awayId: p.staffId, ownerId: l.ownerId, period: l.period })}>{c.pick}</button>
                          </>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </Card>
          ))}
          {past ? null : <div><button type="button" className={btn.sec} onClick={() => setOpen({ is: "add" })}><PlusIcon />{c.addAway}</button></div>}
        </div>
      )}

      {picking && data ? (
        <PickDialog person={picking.p} lesson={picking.l} teachers={data.teachers} onClose={() => setOpen(null)} onPick={(staffId) => void put([item(picking.p, picking.l, staffId)])} />
      ) : null}
      {open?.is === "add" && data ? (
        <AddDialog
          teachers={data.teachers.filter((t) => !data.people.some((p) => p.staffId === t.staffId))}
          onClose={() => setOpen(null)}
          onAdd={(id) => {
            setOpen(null);
            setSaid((all) => ({ ...all, [date]: [...new Set([...(all[date] ?? []), id])] }));
          }}
        />
      ) : null}
    </div>
  );
}

function Notice({ title, body, action }: { title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="grid justify-items-center gap-3 rounded-[14px] bg-card px-6 py-12 text-center shadow-card">
      <div>
        <h2 className="font-heading text-lg font-semibold">{title}</h2>
        {body ? <p className="mt-1 text-muted-foreground">{body}</p> : null}
      </div>
      {action}
    </div>
  );
}

/** Everyone free for one period, best first, each with why. */
function PickDialog({ person, lesson: l, teachers, onPick, onClose }: { person: Person; lesson: Lesson; teachers: Day["teachers"]; onPick: (staffId: string | null) => void; onClose: () => void }) {
  const of = new Map(teachers.map((t) => [t.staffId, t]));
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle className="font-heading text-xl font-semibold">{c.who(l.where)}</DialogTitle>
          <DialogDescription>{c.where(l.what, l.period + 1, `${clock(l.a)} – ${clock(l.b)}`, person.name)}</DialogDescription>
        </DialogHeader>
        {l.cover ? (
          <div className="flex items-center gap-3 rounded-[10px] bg-primary-tint px-3 py-2">
            <Face name={l.cover.name} seed={l.cover.staffId} size={30} />
            <b className="min-w-0 flex-1 truncate font-semibold">{l.cover.name}</b>
            <button type="button" className={cn(btn.secSm, "text-danger")} onClick={() => onPick(null)}>{c.takeBack}</button>
          </div>
        ) : null}
        <ul className="-mx-2 max-h-[52vh] divide-y overflow-y-auto">
          {l.free.length ? null : <li className="px-2 py-3 text-muted-foreground">{c.noneFree}</li>}
          {l.free.map((f, i) => {
            const t = of.get(f.staffId);
            const why = [f.knowsClass ? c.knows(l.where) : f.knowsSubject ? c.knowsSubject(l.what) : null, c.thatDay(f.today), t?.covers ? c.lately(t.covers) : null].filter(Boolean).join(" · ");
            return (
              <li key={f.staffId} className="flex min-h-[52px] items-center gap-3 px-2 py-2">
                <Face name={t?.name ?? ""} seed={f.staffId} size={30} />
                <span className="min-w-0 flex-1 leading-tight">
                  <b className="block truncate font-semibold">{t?.name}</b>
                  <span className="text-[12.5px] text-muted-foreground">{why}</span>
                </span>
                <button type="button" className={i === 0 && !l.cover ? cn(btn.pri, "h-[30px] rounded-lg px-2.5 text-[12.5px]") : btn.secSm} aria-label={`${c.choose} ${t?.name}`} onClick={() => onPick(f.staffId)}>{c.choose}</button>
              </li>
            );
          })}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

/** Someone away whom neither attendance nor leave names. */
function AddDialog({ teachers, onAdd, onClose }: { teachers: Day["teachers"]; onAdd: (staffId: string) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const list = teachers.filter((t) => t.name.toLowerCase().includes(q.trim().toLowerCase())).sort((x, y) => Number(y.lessons > 0) - Number(x.lessons > 0));
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle className="font-heading text-xl font-semibold">{c.addTitle}</DialogTitle>
          <DialogDescription>{c.addBody}</DialogDescription>
        </DialogHeader>
        <label className="relative block">
          <SearchIcon className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input autoFocus className={cn(inputClass, "w-full pl-9")} aria-label={c.find} placeholder={c.find} value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <div className="-mx-2 max-h-[46vh] overflow-y-auto">
          {list.length ? null : <p className="px-2 py-3 text-muted-foreground">{c.noMatch}</p>}
          {list.map((t) => (
            <button key={t.staffId} type="button" disabled={!t.lessons} onClick={() => onAdd(t.staffId)} className="flex min-h-[48px] w-full items-center gap-3 rounded-[9px] px-2 py-1.5 text-left hover:bg-sunk focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50">
              <Face name={t.name} seed={t.staffId} size={30} />
              <span className="min-w-0 leading-tight">
                <b className="block truncate font-semibold">{t.name}</b>
                <span className="text-[12.5px] text-muted-foreground">{c.thatDay(t.lessons)}</span>
              </span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
