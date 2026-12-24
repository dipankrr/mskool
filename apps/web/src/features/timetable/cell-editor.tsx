"use client";

import { teachersOf, type PlacedLesson, type TimetableLesson } from "@repo/contracts/timetable";
import { AlertTriangleIcon, ArrowLeftRightIcon, ArrowRightIcon, CheckIcon, ChevronLeftIcon, LinkIcon, PenLineIcon, SearchIcon, UserRoundIcon, UsersRoundIcon, XIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { parseKey, type Busy, type Fix, type Held } from "@repo/contracts/timetable-board";
import { canShare, clashesAt, dayLoad, findSubjects, matchRank, sameContent, usedLabels } from "./class-logic";
import { Lab, PanelTitle, Swatch, TwoLines, chipClass, chipOn, optClass, type Did, type Words } from "./class-shared";
import { classCopy as c } from "./copy/class";
import { DAYS, clock, clockAp } from "./desk";
import * as edits from "@repo/contracts/timetable-edits";
import { Face, btn, fmtDay } from "./page-parts";
import { useTimetable, type TimetableModel } from "./use-timetable";

/**
 * ONE PERIOD: what is taught, by whom, and with which other sections. Typing
 * finds a subject; Enter puts it in and goes on to the next empty period, so a
 * whole class can be entered without the mouse.
 */

type Body = Pick<TimetableLesson, "subjectId" | "label" | "staffId" | "staff2Id">;
type Subject = TimetableModel["bundle"]["subjects"][number];
type Step =
  | { kind: "list" }
  /** Choosing a teacher for a subject or label; `second` adds one beside the first. */
  | { kind: "teacher"; body: Body; second: boolean }
  /** The chosen teacher is in another class then. */
  | { kind: "ask"; body: Body; busy: Busy; second: boolean };
type Option =
  | { kind: "subject"; subject: Subject; staff: string[]; busy: Busy | null }
  | { kind: "label"; label: string; typed: boolean }
  | { kind: "teacher"; staffId: string | null; busy: Busy | null; sub: string; load: number };

const LIST: Step = { kind: "list" };

export function CellEditor({ cellKey, initial, askTeacher, words, did, onClose, onNext, onMove, escape }: {
  cellKey: string;
  /** What was typed on the cell to open this. */
  initial: string;
  /** Just dropped here, and two teachers share the subject: start with whose period it is. */
  askTeacher?: boolean;
  words: Words;
  did: Did;
  onClose: () => void;
  onNext: (from: string) => void;
  onMove: (held: Held) => void;
  /** Esc steps back inside the panel first; true when it did. */
  escape: React.RefObject<(() => boolean) | null>;
}) {
  const { board, date, bundle, subjectsOf, teachersFor, teacher } = useTimetable();
  const { ownerId, weekday, period } = parseKey(cellKey);
  const slot = board.slots(ownerId, weekday)[period];
  const lesson = board.lesson(cellKey);
  const [q, setQ] = useState(initial);
  const [step, setStep] = useState<Step>(() => (askTeacher && lesson ? { kind: "teacher", body: lesson, second: false } : LIST));
  const [at, setAt] = useState<number | null>(null);
  const byKeys = useRef(false);
  const list = useRef<HTMLDivElement>(null);

  const go = (next: Step) => {
    setStep(next);
    setQ("");
    setAt(null);
  };
  useEffect(() => {
    escape.current = () => {
      if (step.kind === "list") return false;
      setStep(LIST);
      setQ("");
      setAt(null);
      return true;
    };
    return () => {
      escape.current = null;
    };
  }, [step, escape]);

  const load = useMemo(() => dayLoad(board, date, weekday), [board, date, weekday]);
  /** Who teaches each subject anywhere in the school. */
  const teaches = useMemo(() => new Set(bundle.assignments.map((a) => `${a.staffId}|${a.subjectId}`)), [bundle]);

  const options = useMemo<Option[]>(() => {
    if (step.kind === "ask") return [];
    if (step.kind === "teacher") {
      const { body, second } = step;
      const here = body.subjectId ? teachersFor(ownerId, body.subjectId) : [];
      const people = bundle.teachers
        .filter((t) => t.active && (t.teachesClasses || here.includes(t.staffId) || q.trim()) && matchRank(q, t.name) !== null && !(second && t.staffId === body.staffId))
        .map((t) => {
          const busy = board.busy([t.staffId], ownerId, weekday, period);
          const own = here.includes(t.staffId);
          const knows = Boolean(body.subjectId && teaches.has(`${t.staffId}|${body.subjectId}`));
          const name = words.what(body);
          return {
            kind: "teacher" as const,
            staffId: t.staffId,
            busy,
            load: load.get(t.staffId) ?? 0,
            sub: busy ? c.in(`${words.klass(busy.lesson.ownerId)}, ${words.what(busy.lesson)}`) : own ? c.teachesHere(name) : knows ? c.teachesElsewhere(name) : c.free,
            order: (own ? 0 : 100) + (busy ? 40 : 0) + (knows ? 0 : 20),
          };
        })
        .sort((a, b) => a.order - b.order || a.load - b.load);
      // With nobody assigned, Enter must not quietly pick a stranger.
      const none: Option = { kind: "teacher", staffId: null, busy: null, sub: c.noTeacherYetHint, load: 0 };
      if (second || !body.subjectId || q.trim()) return people;
      return here.length ? [...people, none] : [none, ...people];
    }
    const subjects = findSubjects(q, subjectsOf(ownerId), (s) => teachersFor(ownerId, s.subjectId).map(words.teacher)).map((subject): Option => {
      const staff = teachersFor(ownerId, subject.subjectId);
      const busies = staff.map((t) => board.busy([t], ownerId, weekday, period));
      return { kind: "subject", subject, staff, busy: busies.length && busies.every(Boolean) ? busies[0]! : null };
    });
    const typed = q.trim().slice(0, 40);
    const known = [...new Set([...usedLabels(board.doc.lessons.values()), ...c.otherLabels])];
    const labels = known.filter((l) => matchRank(q, l) !== null).slice(0, 6).map((label): Option => ({ kind: "label", label, typed: false }));
    const exact = subjects.some((o) => o.kind === "subject" && o.subject.name.toLocaleLowerCase() === typed.toLocaleLowerCase()) || known.some((l) => l.toLocaleLowerCase() === typed.toLocaleLowerCase());
    return [...subjects, ...labels, ...(typed.length > 2 && !exact ? [{ kind: "label", label: typed, typed: true } as Option] : [])];
  }, [step, q, board, ownerId, weekday, period, bundle, teachersFor, subjectsOf, words, load, teaches]);

  /** Enter with nothing typed must not overwrite: it stays on what is there, or on nothing. */
  const current = step.kind === "list" && !q.trim() ? options.findIndex((o) => (o.kind === "subject" ? lesson?.subjectId === o.subject.subjectId : o.kind === "label" && lesson?.label === o.label)) : !options.length ? -1 : step.kind === "teacher" ? Math.max(0, options.findIndex((o) => o.kind === "teacher" && !o.busy)) : 0;
  const index = at === null ? current : Math.min(at, options.length - 1);
  useEffect(() => {
    if (at !== null) list.current?.querySelector(`[data-i="${index}"]`)?.scrollIntoView({ block: "nearest" });
  }, [index, at]);

  if (!slot) return null;

  const finish = (key: string) => {
    if (byKeys.current) onNext(key);
    else go(LIST);
  };
  const put = (body: Body) => {
    const others = words.others(cellKey);
    did.did(edits.setLesson(board, cellKey, body), others.length ? c.sAlsoIn(others.join(", ")) : undefined);
    finish(cellKey);
  };
  const tryPut = (body: Body, second: boolean, checked: string | null) => {
    const busy = checked ? board.busy([checked], ownerId, weekday, period) : null;
    if (busy) go({ kind: "ask", body, busy, second });
    else put(body);
  };
  const pick = (o: Option | undefined, keys: boolean) => {
    if (!o) return;
    byKeys.current = keys;
    if (o.kind === "label") return put({ subjectId: null, label: o.label, staffId: null, staff2Id: null });
    if (o.kind === "subject") {
      if (lesson?.subjectId === o.subject.subjectId) return finish(cellKey);
      const body: Body = { subjectId: o.subject.subjectId, label: null, staffId: null, staff2Id: null };
      if (o.staff.length !== 1) return go({ kind: "teacher", body, second: false });
      return tryPut({ ...body, staffId: o.staff[0]! }, false, o.staff[0]!);
    }
    if (step.kind !== "teacher") return;
    const { body, second } = step;
    const next: Body = second ? { ...body, staff2Id: o.staffId } : { ...body, staffId: o.staffId, staff2Id: body.staff2Id === o.staffId ? null : body.staff2Id };
    tryPut(next, second, o.staffId);
  };

  const time = c.timeRange(clock(slot.a), clockAp(slot.b));
  const title = step.kind === "teacher" ? (step.second ? c.addSecond : c.whoTakes(words.what(step.body))) : words.where(weekday, period);
  const back = <button type="button" className={cn(btn.iconSm, "-ml-1 size-[26px]")} aria-label={c.back} onClick={() => go(LIST)}><ChevronLeftIcon /></button>;

  return (
    <div role="group" aria-label={`${title}, ${time}`}>
      <PanelTitle title={title} sub={time} before={step.kind === "list" ? null : back} />
      {step.kind === "ask" ? (
        <Ask
          step={step}
          words={words}
          share={!step.second && canShare(board, cellKey, step.body.subjectId, step.busy.lesson)}
          here={words.klass(ownerId)}
          onShare={() => {
            const other = step.busy.lesson.key;
            const doc = edits.join(board, other, cellKey);
            did.did(doc, c.sTogether(`${words.klass(ownerId)} + ${words.klass(step.busy.lesson.ownerId)}`, words.what(step.body)));
            finish(cellKey);
          }}
          onOther={() => go({ kind: "teacher", body: step.second ? { ...step.body, staff2Id: null } : { ...step.body, staffId: null }, second: step.second })}
          onAnyway={() => put(step.body)}
        />
      ) : (
        <>
          {lesson && step.kind === "list" && !q ? (
            <Current cellKey={cellKey} lesson={lesson} words={words} did={did} onClose={onClose} onMove={onMove} onTeacher={(second) => go({ kind: "teacher", body: lesson, second })} />
          ) : null}
          <label className="mb-1.5 flex h-[38px] items-center gap-2 rounded-[10px] px-2.5 shadow-[inset_0_0_0_1.5px_var(--primary),0_0_0_3px_rgb(15_122_68/0.12)]">
            <SearchIcon aria-hidden className="size-4 shrink-0 text-faint" />
            <input
              key={step.kind}
              id="tt-cell-search"
              ref={focusQuietly}
              className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-faint"
              autoComplete="off"
              spellCheck={false}
              value={q}
              role="combobox"
              aria-expanded
              aria-controls="tt-cell-options"
              aria-activedescendant={index >= 0 ? `tt-opt-${index}` : undefined}
              aria-label={step.kind === "teacher" ? c.typeTeacher : c.typeSubject}
              placeholder={step.kind === "teacher" ? c.typeTeacher : lesson ? c.changeTo : c.typeSubject}
              onChange={(e) => {
                setQ(e.target.value);
                setAt(null);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  if (options.length) setAt((index + (e.key === "ArrowDown" ? 1 : index < 0 ? 0 : -1) + options.length) % options.length);
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  pick(options[index], true);
                } else if (e.key === "Backspace" && !q && step.kind !== "list") {
                  go(LIST);
                }
              }}
            />
          </label>
          <div ref={list} id="tt-cell-options" role="listbox" aria-label={title}>
            {options.map((o, i) => (
              <div key={o.kind === "subject" ? o.subject.subjectId : o.kind === "label" ? `l-${o.label}` : (o.staffId ?? "none")}>
                {o.kind === "label" && options[i - 1]?.kind !== "label" ? <Lab className="mt-1 border-t pt-2">{c.other}</Lab> : null}
                <button type="button" role="option" id={`tt-opt-${i}`} data-i={i} aria-selected={i === index} tabIndex={-1} className={cn(optClass, o.kind === "label" && "min-h-9", i === index && "bg-neutral-tint hover:bg-neutral-tint")} onClick={() => pick(o, false)}>
                  <OptionBody option={o} words={words} count={o.kind === "subject" ? board.count(ownerId, o.subject.subjectId) : 0} chosen={o.kind === "teacher" ? Boolean(step.kind === "teacher" && lesson && sameContent(lesson, step.body) && o.staffId && teachersOf(lesson).includes(o.staffId)) : o.kind === "subject" ? lesson?.subjectId === o.subject.subjectId : lesson?.label === o.label} teacherName={o.kind === "teacher" && o.staffId ? (teacher(o.staffId)?.name ?? "") : c.noTeacherYet} />
                </button>
              </div>
            ))}
            {options.length === 0 ? <Lab>{c.nothingMatches}</Lab> : null}
          </div>
          {!lesson && step.kind === "list" ? (
            <p className="mt-1 border-t px-1.5 pt-2 pb-0.5 text-xs text-muted-foreground"><Kbd>Enter</Kbd> {c.enterHint}</p>
          ) : null}
        </>
      )}
    </div>
  );
}

/** Focus on arrival without the page jumping to it. */
const focusQuietly = (el: HTMLInputElement | HTMLButtonElement | null) => el?.focus({ preventScroll: true });

export const Kbd = ({ children }: { children: React.ReactNode }) => <kbd className="rounded-[5px] bg-sunk px-[5px] py-px font-sans text-[11px] font-semibold text-ink-2 shadow-[inset_0_0_0_1px_var(--line-strong)]">{children}</kbd>;

function OptionBody({ option: o, words, count, chosen, teacherName }: { option: Option; words: Words; count: number; chosen: boolean; teacherName: string }) {
  const tick = <CheckIcon className="size-4 shrink-0 text-primary" strokeWidth={2.4} />;
  if (o.kind === "label") {
    return (
      <>
        <PenLineIcon aria-hidden className="mx-1.5 size-4 shrink-0 text-faint" />
        <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{o.typed ? c.useLabel(o.label) : o.label}</span>
        {chosen ? tick : null}
      </>
    );
  }
  if (o.kind === "teacher") {
    return (
      <>
        {o.staffId ? <Face name={teacherName} seed={o.staffId} size={28} className={cn(o.busy && "opacity-45")} /> : <span className="grid size-7 shrink-0 place-items-center rounded-full border border-dashed border-faint text-faint"><UserRoundIcon className="size-3.5" /></span>}
        <TwoLines title={teacherName} sub={o.sub} bad={Boolean(o.busy)} dim={Boolean(o.busy)} />
        {chosen ? tick : o.load ? <span className="text-[12.5px] whitespace-nowrap text-muted-foreground tabular-nums">{c.thatDay(o.load)}</span> : null}
      </>
    );
  }
  const names = o.staff.map(words.teacher);
  return (
    <>
      <Swatch name={o.subject.name} tone={words.tone({ subjectId: o.subject.subjectId })} dim={Boolean(o.busy)} />
      <TwoLines title={o.subject.name} sub={o.busy ? c.isIn(words.teacher(o.busy.staffId), words.klass(o.busy.lesson.ownerId)) : names.join(", ") || c.noTeacher} bad={Boolean(o.busy)} dim={Boolean(o.busy)} />
      {chosen ? tick : count ? <span className="text-[12.5px] whitespace-nowrap text-muted-foreground tabular-nums">{c.countWeek(count)}</span> : null}
    </>
  );
}

const Warn = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="mb-2 rounded-[11px] bg-danger-tint px-3 py-2.5 text-[13.5px] leading-[1.45]">
    <b className="block font-semibold text-danger">{title}</b>
    {children}
  </div>
);
const timeOf = (l: PlacedLesson) => c.timeRange(clock(l.a), clockAp(l.b));

function Ask({ step, words, share, here, onShare, onOther, onAnyway }: { step: Extract<Step, { kind: "ask" }>; words: Words; share: boolean; here: string; onShare: () => void; onOther: () => void; onAnyway: () => void }) {
  const { lesson, staffId } = step.busy;
  const there = words.klass(lesson.ownerId);
  const what = words.what(step.body);
  const rows = [
    share ? { icon: <LinkIcon className="text-primary" />, title: c.takeTogether(here, there), sub: c.takeTogetherHint(what), run: onShare } : null,
    { icon: <UsersRoundIcon className="text-primary" />, title: c.pickOther, sub: c.pickOtherHint, run: onOther },
    { icon: <AlertTriangleIcon className="text-danger" />, title: c.anyway, sub: c.anywayHint, run: onAnyway },
  ].filter((r) => r !== null);
  return (
    <>
      <Warn title={c.alreadyIn(words.teacher(staffId), there)}>{c.lessonThen(words.what(lesson), timeOf(lesson))}</Warn>
      {rows.map((r, i) => (
        <button key={r.title} type="button" ref={i === 0 ? focusQuietly : undefined} className={optClass} onClick={r.run}>
          <span className="mx-1.5 [&_svg]:size-4">{r.icon}</span>
          <TwoLines title={r.title} sub={r.sub} />
        </button>
      ))}
    </>
  );
}

/** The lesson that is there now, with everything that can be done to it. */
function Current({ cellKey, lesson, words, did, onClose, onMove, onTeacher }: { cellKey: string; lesson: TimetableLesson; words: Words; did: Did; onClose: () => void; onMove: (held: Held) => void; onTeacher: (second: boolean) => void }) {
  const { board, assigned } = useTimetable();
  const { ownerId, weekday, period } = parseKey(cellKey);
  const what = words.what(lesson);
  const clashes = clashesAt(board, cellKey);
  const staff = teachersOf(lesson);
  const listed = lesson.subjectId ? assigned(ownerId, lesson.subjectId) : [];
  const strangers = lesson.subjectId ? staff.filter((t) => !listed.includes(t)) : [];
  const others = words.others(cellKey);

  const clear = () => {
    did.did(edits.setLesson(board, cellKey, null), others.length ? c.sClearedToo(others.join(", ")) : c.sCleared(what, words.where(weekday, period)));
    onClose();
  };
  const fix = (f: Fix) => {
    did.did(edits.applyFix(board, f), f.kind === "join" ? c.sTogether(`${words.klass(f.lesson.ownerId)} + ${words.klass(f.other.ownerId)}`, words.what(f.lesson)) : c.sFixed(words.klass(f.to.ownerId), words.what(f.lesson), words.where(f.to.weekday, f.to.period)));
    onClose();
  };
  return (
    <>
      <div style={words.tone(lesson)} className="mb-2 flex items-center gap-2 rounded-[11px] bg-[var(--tint)] px-3 py-2.5 text-[var(--ink)]">
        <div className="min-w-0 flex-1 leading-snug">
          <b className="block truncate text-[15px] font-semibold">{what}</b>
          <span className="block truncate">{staff.length === 2 ? c.and(words.teacher(staff[0]), words.teacher(staff[1])) : staff.length ? words.teacher(staff[0]) : lesson.subjectId ? c.noTeacher : c.notASubject}</span>
        </div>
        <button type="button" className="h-7 rounded-[7px] bg-white/70 px-2.5 text-[12.5px] font-semibold outline-none hover:bg-white focus-visible:ring-2 focus-visible:ring-current" onClick={clear}>{c.clear}</button>
      </div>
      <div className="flex flex-wrap gap-1.5 pb-2">
        <button type="button" className={btn.secSm} onClick={() => onTeacher(false)}>{lesson.staffId ? c.changeTeacher : c.addTeacher}</button>
        {lesson.staff2Id ? (
          <button type="button" className={btn.secSm} onClick={() => did.did(edits.setLesson(board, cellKey, { ...lesson, staff2Id: null }))}>{c.removeTeacher(words.firstName(lesson.staff2Id))}</button>
        ) : lesson.staffId ? (
          <button type="button" className={btn.secSm} onClick={() => onTeacher(true)}>{c.secondTeacher}</button>
        ) : null}
        <button type="button" className={btn.secSm} onClick={() => onMove({ ...lesson, fromKey: cellKey })}>{c.move}</button>
      </div>
      {clashes.map(({ clash, other }) => (
        <Warn key={`${clash.staffId}|${other.key}`} title={c.alsoIn(words.teacher(clash.staffId), words.klass(other.ownerId))}>
          {c.lessonThen(words.what(other), timeOf(other))}
          {clash.from > board.from ? ` ${c.fromDate(fmtDay(clash.from))}` : null}
          {board.fixes(clash).map((f) => (
            <button key={`${f.kind}-${f.kind === "join" ? f.keys.join() : f.key}`} type="button" className="mt-1.5 flex w-full items-center gap-2 rounded-[9px] bg-card px-2.5 py-2 text-left text-[13px] leading-[1.35] shadow-[inset_0_0_0_1px_var(--line-strong)] outline-none hover:shadow-[inset_0_0_0_1.5px_var(--primary)] focus-visible:ring-[3px] focus-visible:ring-primary/20 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-primary" onClick={() => fix(f)}>
              {f.kind === "join" ? <LinkIcon /> : f.kind === "swap" ? <ArrowLeftRightIcon /> : <ArrowRightIcon />}
              <span>{fixText(f, words)}</span>
            </button>
          ))}
        </Warn>
      ))}
      {strangers.map((t) => <p key={t} className="mb-2 rounded-[11px] bg-area-fees-tint px-3 py-2 text-[12.5px] leading-[1.45] text-[#1B4F9C]">{c.notAssigned(words.teacher(t), what, words.klass(ownerId))}</p>)}
      <OtherDays cellKey={cellKey} lesson={lesson} words={words} did={did} />
      <TogetherWith key={cellKey} cellKey={cellKey} lesson={lesson} words={words} did={did} />
    </>
  );
}

function fixText(f: Fix, words: Words): string {
  if (f.kind === "join") return c.fixJoin(words.klass(f.lesson.ownerId), words.klass(f.other.ownerId), words.what(f.lesson));
  const klass = words.klass(f.to.ownerId);
  const to = words.where(f.to.weekday, f.to.period);
  return f.withLesson ? c.fixSwap(klass, words.what(f.lesson), words.what(f.withLesson), to) : c.fixMove(klass, words.what(f.lesson), to);
}

function OtherDays({ cellKey, lesson, words, did }: { cellKey: string; lesson: TimetableLesson; words: Words; did: Did }) {
  const { board } = useTimetable();
  const { ownerId, weekday, period } = parseKey(cellKey);
  const days = [0, 1, 2, 3, 4, 5, 6].filter((d) => board.slots(ownerId, d)[period]);
  if (days.length < 2) return null;
  return (
    <>
      <Lab>{c.otherDays}</Lab>
      <div className="flex gap-1 px-1 pb-2">
        {days.map((d) => {
          const key = `${ownerId}|${d}|${period}`;
          const there = board.lesson(key);
          const on = d === weekday || Boolean(sameContent(there, lesson) && there?.staffId === lesson.staffId);
          const busy = on ? null : board.busy(teachersOf(lesson), ownerId, d, period);
          const why = busy ? c.busyThen(words.teacher(busy.staffId), words.klass(busy.lesson.ownerId)) : there && !on ? c.replaces(words.what(there)) : undefined;
          return (
            <button key={d} type="button" aria-pressed={on} title={why} disabled={d === weekday || Boolean(busy)} className={cn(chipClass, "flex-1 px-0", on && chipOn, busy && "line-through")} onClick={() => did.did(on ? edits.setLesson(board, key, null) : edits.fillRow(board, lesson, ownerId, period, [d]))}>
              {DAYS[d]}
            </button>
          );
        })}
      </div>
    </>
  );
}

/** Other sections taught this same lesson in the same room of time: PE for 6 A and 6 B at once. */
function TogetherWith({ cellKey, lesson, words, did }: { cellKey: string; lesson: TimetableLesson; words: Words; did: Did }) {
  const { board, date, section } = useTimetable();
  const { ownerId, weekday, period } = parseKey(cellKey);
  const [all, setAll] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const slot = board.slots(ownerId, weekday)[period]!;
  const members = board.members(cellKey);
  const joined = (o: string) => members.includes(`${o}|${weekday}|${period}`);
  const classOf = (o: string) => section(board.sections(o)[0]!)?.classId;
  const same = board.owners(date).filter((o) => {
    const s = board.slots(o, weekday)[period];
    return o !== ownerId && s?.a === slot.a && s.b === slot.b;
  });
  if (same.length === 0) return null;
  const near = same.filter((o) => joined(o) || classOf(o) === classOf(ownerId));
  const shown = all || near.length === 0 && same.length <= 6 ? same : near;

  const toggle = (o: string) => {
    const was = joined(o);
    setAsking(null);
    did.did(edits.toggleJoint(board, cellKey, o), was ? c.sLeft(words.klass(o)) : c.sTogether([ownerId, ...members.map((k) => parseKey(k).ownerId).filter((x) => x !== ownerId), o].map(words.klass).join(" + "), words.what(lesson)));
  };
  const askingLesson = asking ? board.lesson(`${asking}|${weekday}|${period}`) : null;
  return (
    <>
      <Lab>{c.togetherWith}</Lab>
      <div className="flex flex-wrap gap-1 px-1 pb-2">
        {shown.map((o) => {
          const there = board.lesson(`${o}|${weekday}|${period}`);
          const on = joined(o);
          return (
            <button key={o} type="button" aria-pressed={on} title={!on && there ? c.replaces(words.what(there)) : undefined} className={cn(chipClass, on && chipOn, asking === o && "shadow-[inset_0_0_0_1.5px_var(--danger)]")} onClick={() => (!on && there && !sameContent(there, lesson) ? setAsking(asking === o ? null : o) : toggle(o))}>
              {words.klass(o)}
            </button>
          );
        })}
        {shown.length < same.length ? <button type="button" className="h-8 rounded-lg px-2 text-[12.5px] font-semibold text-primary-strong outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-primary/20" onClick={() => setAll(true)}>{c.otherClasses}</button> : null}
      </div>
      {asking && askingLesson ? (
        <div role="alert" className="mx-1 mb-2 flex items-center gap-2 rounded-[10px] bg-danger-tint py-1.5 pr-1.5 pl-3 text-[13px]">
          <span className="min-w-0 flex-1">{c.replaceAsk(words.klass(asking), words.what(askingLesson))}</span>
          <button type="button" className={btn.secSm} onClick={() => toggle(asking)}>{c.replace}</button>
          <button type="button" className={btn.iconSm} aria-label={c.cancel} onClick={() => setAsking(null)}><XIcon /></button>
        </div>
      ) : null}
    </>
  );
}
