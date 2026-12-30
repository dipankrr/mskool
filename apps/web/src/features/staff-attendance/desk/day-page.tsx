"use client";

import { AlertTriangleIcon, CalendarIcon, CheckIcon, InfoIcon, PencilIcon, SmartphoneIcon, Undo2Icon } from "lucide-react";
import Link from "@/components/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { keepPreviousData } from "@tanstack/react-query";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { MarkedLine, Section, ToCheck } from "./check-in-day";
import { staffAttCopy as c } from "./copy";
import { GROUPS, addDays, dayLong, dayName, dayShort, jobLine, matches, useAttScope, useSave, whenSaved, type Day, type DayPerson, type Group, type LeaveType, type StaffMark } from "./data";
import { MARKS, describe, describeDraft, draftOf, firstDraft, firstType, isChange, isMarked, leftNote, pickable, sameDraft, sortCheckIns, type Draft, type MarkKind } from "./logic";
import { AttendanceReady, type ReadyInfo } from "./ready";
import { AttTabs, Card, ClosedStrip, DeskDialog, Failed, Nothing, PageHead, PersonCell, SaveBar, SearchBox, Skeleton, Stepper, Strip, Tag, btn, inputClass } from "./ui";

const t = c.day;
type DayOffChoice = ReadyInfo["settings"]["dayOffChoice"];
type Edits = Readonly<Record<string, { mark: Draft; seen: string }>>;
type Clash = { people: { staffId: string; seen: string; mark: StaffMark }[]; conflicts: { staffId: string; name: string; by: string | null; state: DayPerson["state"] }[] };

const DOT: Record<MarkKind, string> = { present: "bg-present", late: "bg-[#F0B45A]", half: "bg-[#D9822B]", absent: "bg-absent", leave: "bg-area-classes", on_duty: "bg-area-students" };
/** How a mark looks once it is chosen. The exceptions carry colour, so the eye finds them down the list. */
const CHOSEN: Record<MarkKind, string> = {
  present: "bg-card text-primary-strong shadow-[0_1px_2px_rgb(16_24_40/0.12)]",
  late: "bg-[#F0B45A] text-[#4A2A00] hover:text-[#4A2A00]",
  half: "bg-[#F0B45A] text-[#4A2A00] hover:text-[#4A2A00]",
  absent: "bg-danger text-white hover:text-white",
  leave: "bg-area-classes text-white hover:text-white",
  on_duty: "bg-area-students text-white hover:text-white",
};
const ROW: Partial<Record<string, string>> = { absent: "bg-[#FFFAF9]", leave: "bg-[#FAFAFF]", late: "bg-[#FFFDF6]", half: "bg-[#FFFDF6]" };
const DONE: Partial<Record<string, "pos" | "cau" | "cri" | "neu" | "info">> = { present: "pos", on_duty: "pos", late: "cau", half: "cau", absent: "cri", off: "neu", unmarked: "cau", future: "neu" };

const small = cn(inputClass, "h-8 w-auto px-2 text-[12.5px]");

export function StaffDayPage() {
  return <AttendanceReady>{(info) => <DayLoader info={info} />}</AttendanceReady>;
}

function DayLoader({ info }: { info: ReadyInfo }) {
  const { scope } = useAttScope();
  const router = useRouter();
  const asked = useSearchParams().get("date");
  const date = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : info.today;
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState<string | null>(null);
  const page = trpc.staffAttendance.day.useQuery({ ...scope, date }, { placeholderData: keepPreviousData });
  const data = page.data;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const open = (to: string) => router.replace(to === info.today ? "/staff/attendance" : `/staff/attendance?date=${to}`, { scroll: false });
  const go = (to: string) => (dirty ? setLeaving(to) : open(to));

  if (page.error && !data) return <Failed onRetry={() => void page.refetch()} />;
  const shownToday = date === info.today;
  return (
    <div className="pb-16">
      <PageHead
        title={t.title}
        sub={data && !page.isPlaceholderData && date >= info.settings.startsOn ? t.sub(dayLong(date), data.people.length) : dayLong(date)}
        right={
          <>
            {shownToday ? null : (
              <button type="button" className={btn.ghost} onClick={() => go(info.today)}>
                {t.back}
              </button>
            )}
            <Stepper
              label={shownToday ? t.today(dayShort(date)) : dayName(date)}
              previous={t.previous}
              next={t.next}
              onPrevious={date > info.settings.startsOn ? () => go(addDays(date, -1)) : null}
              onNext={() => go(addDays(date, 1))}
              date={{ value: date, min: info.settings.startsOn, label: t.pick, onChange: go }}
            />
          </>
        }
      />
      <AttTabs on="day" />
      {date < info.settings.startsOn ? (
        <Nothing
          title={t.before}
          sub={t.beforeSub(dayName(info.settings.startsOn))}
          action={
            <button type="button" className={btn.sec} onClick={() => go(info.settings.startsOn)}>
              {t.goStart}
            </button>
          }
        />
      ) : !data || page.isPlaceholderData ? (
        <div aria-busy>
          <Skeleton className="h-[72px] w-full rounded-[14px]" />
          <Skeleton className="mt-4 h-[520px] w-full rounded-[14px]" />
        </div>
      ) : (
        <DayBody key={date} data={data} dayOffChoice={info.settings.dayOffChoice} onGo={go} onDirty={setDirty} />
      )}
      {leaving ? (
        <DeskDialog
          title={t.leaveAsk}
          body={t.leaveAskSub}
          confirm={t.leaveGo}
          dismiss={t.stay}
          danger
          pending={false}
          onClose={() => setLeaving(null)}
          onSubmit={() => {
            setDirty(false);
            setLeaving(null);
            open(leaving);
          }}
        />
      ) : null}
    </div>
  );
}

function DayBody({ data, dayOffChoice, onGo, onDirty }: { data: Day; dayOffChoice: DayOffChoice; onGo: (date: string) => void; onDirty: (dirty: boolean) => void }) {
  const { scope, can } = useAttScope();
  const saveDay = trpc.staffAttendance.saveDay.useMutation();
  const { pending, save, refresh } = useSave();
  const [edits, setEdits] = useState<Edits>({});
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState("");
  const [only, setOnly] = useState<MarkKind | null>(null);
  const [clash, setClash] = useState<Clash | null>(null);
  const [catching, setCatching] = useState(false);

  const { people, types, date, today } = data;
  const [correcting, setCorrecting] = useState<ReadonlySet<string>>(new Set());
  const future = date > today;
  const someSaved = people.some((p) => isMarked(p.state));
  const missing = people.some((p) => p.state.kind === "unmarked");
  const expected = people.filter((p) => p.state.kind !== "off" && p.state.kind !== "worked_off").length;
  /** Staff check in by themselves, so nobody starts as present and only what is left needs marking (K15). */
  const onPhones = data.checkIn !== null && !future && !data.closed && expected > 0;
  /** A finished day is read first and changed on purpose, so a stray click can't alter it. */
  const reading = !can.mark || data.closed || (!onPhones && someSaved && !missing && !editing && !future && expected > 0);

  const start = useCallback((p: DayPerson): Draft => (reading || onPhones ? draftOf(p.state) : firstDraft(p)), [reading, onPhones]);
  const draftFor = useCallback((p: DayPerson): Draft => (p.staffId in edits ? edits[p.staffId]!.mark : start(p)), [edits, start]);
  const drafts = useMemo(() => new Map(people.map((p) => [p.staffId, draftFor(p)])), [people, draftFor]);
  const changed = useMemo(() => (reading ? [] : people.filter((p) => isChange(p.state, drafts.get(p.staffId) ?? null))), [people, drafts, reading]);

  const touched = Object.keys(edits).length > 0;
  useEffect(() => {
    onDirty(touched);
    return () => onDirty(false);
  }, [touched, onDirty]);

  const set = (p: DayPerson, mark: Draft) =>
    setEdits((was) => {
      const next = { ...was, [p.staffId]: { mark, seen: was[p.staffId]?.seen ?? p.seen } };
      // Clicking back to where it started is not a change.
      if (sameDraft(mark, start(p))) delete next[p.staffId];
      return next;
    });

  const submit = async (people_: Clash["people"], replace: boolean) => {
    const result = await save(
      () => saveDay.mutateAsync({ ...scope, date, people: people_, replace }),
      (r) => (r.conflicts.length ? null : t.savedToast(dayLong(date))),
    );
    if (!result) return;
    if (result.conflicts.length) {
      setClash({ people: people_, conflicts: result.conflicts });
      return;
    }
    setClash(null);
    setEdits({});
    setEditing(false);
    setCorrecting(new Set());
    setOnly(null);
  };
  const payload = () =>
    changed.map((p) => ({ staffId: p.staffId, seen: edits[p.staffId]?.seen ?? p.seen, mark: drafts.get(p.staffId) ?? ({ kind: "clear" } as const) }));

  const count = (kind: string) => people.filter((p) => drafts.get(p.staffId)?.kind === kind).length;
  const summary = [...MARKS, "worked_off" as const]
    .map((k): [number, string] => [changed.filter((p) => drafts.get(p.staffId)?.kind === k).length, t.count[k]])
    .concat([[changed.filter((p) => !drafts.get(p.staffId)).length, t.count.clear]])
    .filter(([n]) => n)
    .map(([n, label]) => `${n} ${label}`)
    .join(", ");

  if (!people.length) return <Nothing title={t.nobody} sub={t.nobodySub} />;
  const shown = people.filter((p) => matches(p, query) && (!only || drafts.get(p.staffId)?.kind === only));
  const [gap, ...moreGaps] = data.gaps;
  const offName = data.groups.teaching.name ?? data.groups.office.name;

  return (
    <>
      {gap && can.mark ? (
        <Strip
          tone="warn"
          icon={<AlertTriangleIcon />}
          title={t.gap(dayName(gap.date), gap.names.length)}
          action={
            <button type="button" className={btn.secSm} onClick={() => (moreGaps.length ? setCatching(true) : onGo(gap.date))}>
              {moreGaps.length ? t.catchUp : t.markThem}
            </button>
          }
        >
          · {t.gapNames(gap.names.slice(0, 4).join(", "), Math.max(0, gap.names.length - 4))}
          {moreGaps.length ? `, ${t.gapMore(moreGaps.length)}` : ""}
        </Strip>
      ) : null}
      {data.closed ? (
        <ClosedStrip date={date} />
      ) : future ? (
        <Strip tone="info" icon={<InfoIcon />} title={t.future}>
          {t.futureSub}
        </Strip>
      ) : expected === 0 ? (
        <Strip tone="info" icon={<CalendarIcon />} title={t.offTitle(offName)}>
          {t.offSub}
        </Strip>
      ) : !onPhones && someSaved && (reading || (missing && !touched && !changed.length)) ? (
        <Strip
          tone="good"
          icon={<CheckIcon />}
          title={t.saved}
          action={
            can.mark && reading ? (
              <button type="button" className={btn.secSm} onClick={() => setEditing(true)}>
                <PencilIcon />
                {t.change}
              </button>
            ) : null
          }
        >
          {missing
            ? t.savedLeft(people.filter((p) => p.state.kind === "unmarked").map((p) => p.name).join(", "))
            : data.lastSaved
              ? t.savedBy(data.lastSaved.by ?? "", whenSaved(data.lastSaved.at))
              : null}
        </Strip>
      ) : null}

      {onPhones ? <PhoneStrips data={data} onGo={onGo} /> : null}
      {onPhones ? (
        <PhoneCounts people={people} />
      ) : expected > 0 ? (
        <Card className="mb-3.5 overflow-hidden">
          <div role="group" aria-label={c.find} className="grid grid-cols-3 gap-px bg-border md:grid-cols-6">
            {MARKS.map((k) => {
              const n = count(k);
              const on = only === k;
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={on}
                  disabled={!n && !on}
                  onClick={() => setOnly(on ? null : k)}
                  className={cn("bg-card px-[18px] py-3 text-left outline-none hover:bg-sunk focus-visible:shadow-[inset_0_0_0_2px_var(--primary)] disabled:hover:bg-card", on && "bg-foreground text-white hover:bg-foreground")}
                >
                  <b className={cn("block font-heading text-[25px] leading-[1.1] font-medium tabular-nums", !n && !on && "text-faint")}>{n}</b>
                  <span className={cn("mt-0.5 flex items-center gap-1.5 text-[12.5px]", on ? "text-white" : "text-muted-foreground")}>
                    <i className={cn("size-2 rounded-[3px]", DOT[k])} aria-hidden />
                    {k === "leave" ? c.onLeave : c.status[k]}
                  </span>
                </button>
              );
            })}
          </div>
        </Card>
      ) : null}

      <div className="mb-3.5 flex flex-wrap items-center gap-2">
        <SearchBox value={query} onChange={setQuery} />
        {only || query ? (
          <button type="button" className={btn.ghost} onClick={() => (setOnly(null), setQuery(""))}>
            {c.showAll}
          </button>
        ) : null}
        {touched || editing ? (
          <button type="button" className={cn(btn.ghost, "ml-auto")} onClick={() => (setEdits({}), setEditing(false), setCorrecting(new Set()))}>
            <Undo2Icon />
            {t.undo}
          </button>
        ) : null}
      </div>

      {!shown.length ? (
        <Nothing title={c.noMatch} sub={c.noMatchSub} />
      ) : onPhones ? (
        <PhoneSections
          data={data}
          people={shown}
          drafts={drafts}
          correcting={correcting}
          dayOffChoice={dayOffChoice}
          onCorrect={(id) => setCorrecting((was) => new Set([...was, id]))}
          onSet={set}
        />
      ) : (
        GROUPS.map((group) => (
          <GroupCard key={group} group={group} people={shown.filter((p) => p.group === group)} off={data.groups[group]}>
            {(p) => (
              <Row
                key={p.staffId}
                person={p}
                draft={drafts.get(p.staffId) ?? null}
                types={types}
                date={date}
                future={future}
                reading={reading}
                partly={someSaved}
                dayOffChoice={dayOffChoice}
                onSet={(mark) => set(p, mark)}
              />
            )}
          </GroupCard>
        ))
      )}

      {reading || (!changed.length && !touched) ? null : (
        <SaveBar
          actions={
            <button type="button" className={btn.pri} disabled={pending || !changed.length} onClick={() => void submit(payload(), false)}>
              {pending ? <Spinner /> : null}
              {t.savePeople(changed.length)}
            </button>
          }
        >
          <b className="mr-2 font-semibold text-white">{t.notSaved}</b>
          <span aria-live="polite">{summary || t.nothing}</span>
        </SaveBar>
      )}

      {catching ? (
        <CatchUpDialog
          gaps={data.gaps}
          onOpen={(to) => {
            setCatching(false);
            onGo(to);
          }}
          onClose={() => setCatching(false)}
        />
      ) : null}
      {clash ? (
        <ClashDialog
          clash={clash}
          types={types}
          pending={pending}
          onMine={() => void submit(clash.people, true)}
          onTheirs={() => {
            setEdits((was) => Object.fromEntries(Object.entries(was).filter(([id]) => !clash.conflicts.some((x) => x.staffId === id))));
            setClash(null);
            void refresh();
          }}
        />
      ) : null}
    </>
  );
}

/** How check-ins work today, and other days that still have some waiting. */
function PhoneStrips({ data, onGo }: { data: Day; onGo: (date: string) => void }) {
  const { can } = useAttScope();
  const p = c.phones;
  const auto = data.checkIn!.way !== "office";
  const [other, ...more] = data.waiting;
  return (
    <>
      <Strip
        tone="info"
        icon={<SmartphoneIcon />}
        title={auto ? p.auto : p.office}
        action={
          can.manage ? (
            <Link href="/staff/attendance/settings" className={btn.secSm}>
              {p.change}
            </Link>
          ) : null
        }
      >
        {auto ? p.autoSub : p.officeSub}
      </Strip>
      {other ? (
        <Strip
          tone="warn"
          icon={<AlertTriangleIcon />}
          title={p.otherDays(dayName(other.date), other.count, more.length)}
          action={
            <button type="button" className={btn.secSm} onClick={() => onGo(other.date)}>
              {p.openDay}
            </button>
          }
        />
      ) : null}
    </>
  );
}

function PhoneCounts({ people }: { people: DayPerson[] }) {
  const s = c.phones.stat;
  const sorted = sortCheckIns(people);
  const of = (...kinds: string[]) => sorted.marked.filter((p) => kinds.includes(p.state.kind)).length;
  const items: [string, number, string][] = [
    [s.in, of("present", "on_duty", "worked_off"), "bg-present"],
    [s.late, of("late", "half"), DOT.late],
    [s.check, sorted.waiting.length, "bg-caution"],
    [s.notIn, sorted.notIn.length, "bg-faint"],
    [s.absent, of("absent"), DOT.absent],
    [s.leave, sorted.leave.length, DOT.leave],
  ];
  return (
    <Card className="mb-3.5 overflow-hidden">
      <dl className="grid grid-cols-3 gap-px bg-border md:grid-cols-6">
        {items.map(([label, n, dot]) => (
          <div key={label} className="flex flex-col-reverse justify-end bg-card px-[18px] py-3">
            <dt className="mt-0.5 flex items-center gap-1.5 text-[12.5px] whitespace-nowrap text-muted-foreground">
              <i className={cn("size-2 shrink-0 rounded-[3px]", dot)} aria-hidden />
              {label}
            </dt>
            <dd className={cn("font-heading text-[25px] leading-[1.1] font-medium tabular-nums", !n && "text-faint")}>{n}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/** A check-in day, in the order it needs somebody: to check, not in yet, then everyone already answered. */
function PhoneSections({
  data,
  people,
  drafts,
  correcting,
  dayOffChoice,
  onCorrect,
  onSet,
}: {
  data: Day;
  people: DayPerson[];
  drafts: ReadonlyMap<string, Draft>;
  correcting: ReadonlySet<string>;
  dayOffChoice: DayOffChoice;
  onCorrect: (staffId: string) => void;
  onSet: (p: DayPerson, mark: Draft) => void;
}) {
  const { can } = useAttScope();
  const p = c.phones;
  const auto = data.checkIn!.way !== "office";
  const s = sortCheckIns(people);
  // Someone just told no is not "the rest": the office decides about them one by one.
  const rest = s.notIn.filter((x) => !drafts.get(x.staffId) && !x.recordSaysAway && x.checkIn?.state !== "refused");
  const row = (x: DayPerson, idle?: string) => (
    <Row key={x.staffId} person={x} draft={drafts.get(x.staffId) ?? null} types={data.types} date={data.date} future={false} reading={!can.mark} partly={false} dayOffChoice={dayOffChoice} idle={idle} onSet={(mark) => onSet(x, mark)} />
  );
  const answered = (x: DayPerson) => (correcting.has(x.staffId) ? row(x) : <MarkedLine key={x.staffId} person={x} types={data.types} onChange={can.mark ? () => onCorrect(x.staffId) : null} />);
  return (
    <>
      <ToCheck people={s.waiting} auto={auto} worked={c.choiceDone[dayOffChoice].toLowerCase()} />
      {s.notIn.length ? (
        <Section
          title={p.notIn}
          meta={p.notInSub}
          action={
            can.mark && rest.length > 1 ? (
              <button type="button" className={btn.secSm} onClick={() => rest.forEach((x) => onSet(x, { kind: "present" }))}>
                {p.restPresent}
              </button>
            ) : null
          }
        >
          {s.notIn.map((x) => row(x, x.checkIn?.state === "refused" ? p.saidNo(x.checkIn.refusal) : p.noCheckIn))}
        </Section>
      ) : null}
      {s.marked.length ? (
        <Section title={p.marked} meta={c.people(s.marked.length)}>
          {s.marked.map(answered)}
        </Section>
      ) : null}
      {s.leave.length ? <Section title={p.stat.leave}>{s.leave.map(answered)}</Section> : null}
      {s.off.length ? <Section title={p.dayOff}>{s.off.map((x) => row(x))}</Section> : null}
    </>
  );
}

function GroupCard({ group, people, off, children }: { group: Group; people: DayPerson[]; off: { off: boolean; name: string | null }; children: (p: DayPerson) => React.ReactNode }) {
  if (!people.length) return null;
  return (
    <Card className="mb-3.5 overflow-hidden">
      <div className="flex items-baseline gap-2 border-b px-[18px] py-3">
        <h2 className="text-sm font-semibold">{c.group[group]}</h2>
        <span className="text-[12.5px] text-muted-foreground">
          {c.people(people.length)}
          {off.off ? ` · ${t.offGroup(off.name)}` : ""}
        </span>
      </div>
      <div className="divide-y">{people.map(children)}</div>
    </Card>
  );
}

function Row({
  person: p,
  draft,
  types,
  date,
  future,
  reading,
  partly,
  dayOffChoice,
  idle,
  onSet,
}: {
  person: DayPerson;
  draft: Draft;
  types: LeaveType[];
  date: string;
  future: boolean;
  reading: boolean;
  partly: boolean;
  dayOffChoice: DayOffChoice;
  /** What to say while nothing is chosen. */
  idle?: string;
  onSet: (mark: Draft) => void;
}) {
  const dayOff = p.state.kind === "off" || p.state.kind === "worked_off";
  const kind = reading ? p.state.kind : (draft?.kind ?? "");
  return (
    <div className={cn("grid min-h-14 items-center gap-x-3.5 gap-y-2 px-[18px] py-2 lg:grid-cols-[214px_auto_1fr]", ROW[kind])}>
      <PersonCell person={p} sub={jobLine(p, { from: addDays(date, -14), to: date })} />
      {reading ? (
        <span className="lg:w-[132px]">
          {p.state.kind === "leave" ? (
            <Tag tone="neu" className="bg-area-classes-tint text-area-classes">
              {c.status.leave}
            </Tag>
          ) : p.state.kind === "worked_off" ? (
            <Tag tone="info">{c.status.worked_off}</Tag>
          ) : (
            <Tag tone={DONE[p.state.kind] ?? "neu"}>{c.status[p.state.kind]}</Tag>
          )}
        </span>
      ) : dayOff ? (
        draft?.kind === "worked_off" ? (
          <span className="flex items-center gap-2">
            <span className="inline-flex h-[34px] items-center rounded-[10px] bg-area-fees px-3 text-[12.5px] font-semibold text-white">{c.status.worked_off}</span>
            <button type="button" className={btn.ghostSm} onClick={() => onSet(null)}>
              {t.unwork}
            </button>
          </span>
        ) : (
          <span className="flex items-center gap-3">
            <Tag tone="neu">{c.status.off}</Tag>
            {future ? null : <WorkedButton name={p.name} onClick={() => onSet({ kind: "worked_off", choice: dayOffChoice })} />}
          </span>
        )
      ) : (
        <Marks person={p} draft={draft} types={types} future={future} onSet={onSet} />
      )}
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-[12.5px] text-muted-foreground">
        <Detail person={p} draft={draft} types={types} reading={reading} partly={partly} idle={idle} onSet={onSet} />
      </div>
    </div>
  );
}

function WorkedButton({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <button type="button" className={btn.secSm} aria-label={`${t.worked}: ${name}`} onClick={onClick}>
      {t.worked}
    </button>
  );
}

/** The six marks. Arrow keys walk them, so a long list can be done without the mouse. */
function Marks({ person: p, draft, types, future, onSet }: { person: DayPerson; draft: Draft; types: LeaveType[]; future: boolean; onSet: (mark: Draft) => void }) {
  const choose = (k: MarkKind) => {
    if (k === "leave" || k === "half") {
      // A leave already recorded for the day keeps its own type.
      const was = draft?.kind === "leave" || draft?.kind === "half" ? draft.typeId : undefined;
      const current = pickable(types, p.left, k === "half").some((x) => x.id === was) ? was : undefined;
      const typeId = current ?? firstType(types, p.left, k === "half");
      if (!typeId) return;
      onSet(k === "leave" ? { kind: "leave", typeId } : { kind: "half", typeId, half: "second" });
    } else if (k === "late") onSet({ kind: "late", minutes: null });
    else onSet({ kind: k });
  };
  return (
    <div
      role="group"
      aria-label={p.name}
      className="inline-flex w-fit gap-0.5 rounded-[10px] bg-[#ECEEF3] p-[3px]"
      onKeyDown={(e) => {
        const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
        all[all.indexOf(document.activeElement as HTMLButtonElement) + step]?.focus();
      }}
    >
      {MARKS.map((k) => {
        const on = draft?.kind === k;
        const closed = future && k !== "leave" && k !== "half";
        return (
          <button
            key={k}
            type="button"
            aria-pressed={on}
            disabled={closed}
            title={closed ? t.futureSub : undefined}
            // On a day to come, pressing it again takes the leave off.
            onClick={() => (on ? (future ? onSet(null) : undefined) : choose(k))}
            className={cn(
              "h-[30px] rounded-lg px-2.5 text-[12.5px] font-semibold whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:opacity-40 disabled:hover:text-muted-foreground",
              on && CHOSEN[k],
            )}
          >
            {c.status[k]}
          </button>
        );
      })}
    </div>
  );
}

function Detail({ person: p, draft, types, reading, partly, idle, onSet }: { person: DayPerson; draft: Draft; types: LeaveType[]; reading: boolean; partly: boolean; idle?: string; onSet: (mark: Draft) => void }) {
  if (reading) {
    const text = describe(p.state, types);
    return text === c.status[p.state.kind] ? null : <span>{text}</span>;
  }
  switch (draft?.kind) {
    case "late":
      return (
        <label className="flex items-center gap-2">
          <input
            className={cn(small, "w-16 tabular-nums")}
            inputMode="numeric"
            maxLength={3}
            placeholder={c.none}
            aria-label={t.minutesLabel(p.name)}
            value={draft.minutes ?? ""}
            onChange={(e) => {
              const n = Number(e.target.value.replace(/\D/g, ""));
              onSet({ kind: "late", minutes: n ? Math.min(n, 600) : null });
            }}
          />
          {t.minutes}
        </label>
      );
    case "half":
    case "leave": {
      const isHalf = draft.kind === "half";
      const note = leftNote(types, p.left, draft.typeId, isHalf ? 0.5 : 1);
      return (
        <>
          {isHalf ? (
            <select className={small} aria-label={t.which(p.name)} value={draft.half} onChange={(e) => onSet({ ...draft, half: e.target.value as "first" | "second" })}>
              <option value="first">{c.halfOff.first}</option>
              <option value="second">{c.halfOff.second}</option>
            </select>
          ) : null}
          <select className={small} aria-label={t.countsAs(p.name)} value={draft.typeId} onChange={(e) => onSet({ ...draft, typeId: e.target.value })}>
            {pickable(types, p.left, isHalf, draft.typeId).map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
          <span className={cn(note.bad && "font-medium text-danger")}>{note.text}</span>
        </>
      );
    }
    case "worked_off":
      return (
        <select className={small} aria-label={t.gets(p.name)} value={draft.choice} onChange={(e) => onSet({ kind: "worked_off", choice: e.target.value as "pay" | "off" | "note" })}>
          {(["pay", "off", "note"] as const).map((k) => (
            <option key={k} value={k}>
              {c.choice[k]}
            </option>
          ))}
        </select>
      );
    case "absent":
      return <span>{t.noLeave}</span>;
    case "on_duty":
      return <span>{t.duty}</span>;
    case "present":
      return partly && p.state.kind === "unmarked" ? <span className="text-caution">{t.wasUnmarked}</span> : p.isMe ? <span className="text-faint">{t.you}</span> : null;
    default:
      return p.recordSaysAway && p.state.kind === "unmarked" ? <span className="text-caution">{t.away}</span> : idle ? <span>{idle}</span> : null;
  }
}

/** Days that were missed, marked together when nothing special happened on them. */
function CatchUpDialog({ gaps, onOpen, onClose }: { gaps: Day["gaps"]; onOpen: (date: string) => void; onClose: () => void }) {
  const { scope } = useAttScope();
  const fill = trpc.staffAttendance.fillDays.useMutation();
  const { pending, save } = useSave(onClose);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const all = picked.size === gaps.length;
  const toggle = (date: string) =>
    setPicked((was) => {
      const next = new Set(was);
      if (!next.delete(date)) next.add(date);
      return next;
    });
  const row = "flex items-center gap-3 px-3.5 py-2";
  const box = "size-4 accent-[var(--primary)]";
  return (
    <DeskDialog
      wide
      title={t.fillTitle(gaps.length)}
      body={t.fillSub}
      confirm={t.fillGo(picked.size)}
      pending={pending}
      disabled={!picked.size}
      onClose={onClose}
      onSubmit={() => void save(() => fill.mutateAsync({ ...scope, dates: [...picked] }), (r) => t.filled(r.marks))}
    >
      <div className="overflow-hidden rounded-xl text-[13.5px] shadow-[inset_0_0_0_1px_var(--border)]">
        <label className={cn(row, "cursor-pointer border-b bg-sunk font-semibold")}>
          <input type="checkbox" className={box} checked={all} onChange={() => setPicked(all ? new Set() : new Set(gaps.map((g) => g.date)))} />
          {t.fillAll}
        </label>
        <ul className="max-h-[320px] divide-y overflow-y-auto">
          {gaps.map((g) => (
            <li key={g.date} className={row}>
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                <input type="checkbox" className={box} checked={picked.has(g.date)} onChange={() => toggle(g.date)} />
                <span className="w-[92px] font-semibold">{dayName(g.date)}</span>
                <span className="truncate text-[12.5px] text-muted-foreground" title={g.names.join(", ")}>
                  {g.names.length <= 3 ? g.names.join(", ") : t.fillNames(g.names.length)}
                </span>
              </label>
              <button type="button" className={btn.ghostSm} onClick={() => onOpen(g.date)}>
                {t.fillOpen}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <p className="text-xs text-muted-foreground">{t.fillAway}</p>
    </DeskDialog>
  );
}

/** Two people marked the same day. Names what each of them said, and lets this person choose. */
function ClashDialog({ clash, types, pending, onMine, onTheirs }: { clash: Clash; types: LeaveType[]; pending: boolean; onMine: () => void; onTheirs: () => void }) {
  const mine = new Map(clash.people.map((p) => [p.staffId, p.mark]));
  return (
    <Dialog open onOpenChange={(open) => (!open && !pending ? onTheirs() : undefined)}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle className="font-heading text-xl font-semibold">{t.clashTitle}</DialogTitle>
          <DialogDescription>{t.clashSub}</DialogDescription>
        </DialogHeader>
        <ul className="max-h-72 divide-y overflow-y-auto text-[13.5px]">
          {clash.conflicts.map((x) => (
            <li key={x.staffId} className="py-2.5">
              <b className="font-semibold">{x.name}</b>
              <span className="block text-muted-foreground">{t.clashBy(x.by, describe(x.state, types).toLowerCase())}</span>
              <span className="block text-muted-foreground">{t.clashMine(describeDraft(mine.get(x.staffId) ?? null, types).toLowerCase())}</span>
            </li>
          ))}
        </ul>
        <div className="flex justify-end gap-2">
          <button type="button" className={btn.ghost} disabled={pending} onClick={onTheirs}>
            {t.clashKeep}
          </button>
          <button type="button" className={btn.pri} disabled={pending} onClick={onMine}>
            {pending ? <Spinner /> : null}
            {t.clashSave}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
