"use client";

import { ClockIcon, EraserIcon, LinkIcon, SparklesIcon, UnlinkIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";

import { keyOf, parseKey, type Held } from "@repo/contracts/timetable-board";
import { CellEditor } from "./cell-editor";
import { useCellDrag } from "./class-drag";
import { ClassGrid, whyNot } from "./class-grid";
import { daySpan, nextEmpty, sameContent } from "./class-logic";
import { DayPanel, FillPanel, HoldBar, RowPanel, fillRowWith } from "./class-panels";
import { ClassPop, popId, selectorOf, useDid, useWords, type Pop } from "./class-shared";
import { ClassPicker, ClassSwitcher, Meter } from "./class-switcher";
import { ClassTray, heldFromTray } from "./class-tray";
import { classCopy as c } from "./copy/class";
import { clockAp, useDesk } from "./desk";
import * as edits from "@repo/contracts/timetable-edits";
import { GiveTo } from "./give-to";
import { RowMenu, btn, fmtDay } from "./page-parts";
import { useTimetable } from "./use-timetable";
import { loads } from "./views-logic";

const NONE: ReadonlySet<string> = new Set();
const noop = () => undefined;

/**
 * BY CLASS: one class's week, the subjects beside it, and one panel at a time
 * for the period, day or row being worked on. The person either has a panel
 * open or holds a lesson to place, never both.
 */
export function ClassView() {
  const { bundle, board, date, canEdit, teachersFor, section, ownerName } = useTimetable();
  const desk = useDesk();
  const { ownerId, openClass, setDialog, dialog, openKey, clearOpenKey } = desk;
  const words = useWords();
  const did = useDid();
  const [pop, setPop] = useState<Pop | null>(null);
  const [wantHeld, setHeld] = useState<Held | null>(null);
  const [printing, setPrinting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [clip, setClip] = useState<Held | null>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const focusAfter = useRef<string | null>(null);
  const escape = useRef<(() => boolean) | null>(null);

  const [shown, setShown] = useState(ownerId);
  if (shown !== ownerId) {
    setShown(ownerId);
    setPop(null);
    setHeld(null);
    setSelected(null);
    setFresh(new Set());
  }

  // An undo can take away the very lesson that is being moved.
  const source = wantHeld?.fromKey ? board.lesson(wantHeld.fromKey) : null;
  const held = wantHeld && (!wantHeld.fromKey || sameContent(source, wantHeld)) ? wantHeld : null;

  const focusCell = (key: string) => requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-k="${key}"]`)?.focus({ preventScroll: true }));
  const show = (next: Pop) => {
    setHeld(null);
    setPop((now) => (now && popId(now) === popId(next) ? null : next));
    setSelected(next.type === "cell" ? next.key : null);
  };
  const hold = (next: Held | null) => {
    setPop(null);
    setHeld(next);
  };
  const closePop = (refocus: boolean) => {
    const was = pop;
    setPop(null);
    focusAfter.current = refocus && was ? selectorOf(was) : null;
  };

  useEffect(() => {
    if (!openKey) return;
    clearOpenKey();
    if (parseKey(openKey).ownerId !== ownerId) return;
    root.current?.querySelector(`[data-k="${openKey}"]`)?.scrollIntoView({ block: "center", inline: "nearest" });
    setHeld(null);
    setSelected(openKey);
    if (!canEdit) return;
    setPop({ type: "cell", key: openKey, q: "" });
    // A dialog that is closing takes the keyboard back to its own button; the editor needs it.
    setTimeout(() => document.querySelector<HTMLElement>("#tt-cell-search")?.focus({ preventScroll: true }), 300);
  }, [openKey, ownerId, canEdit, clearOpenKey]);

  useEffect(() => {
    if (!fresh.size) return;
    const t = setTimeout(() => setFresh(new Set()), 1700);
    return () => clearTimeout(t);
  }, [fresh]);

  /** Puts the held lesson in a cell, or says why it can't go there. */
  const placeAt = (key: string, h: Held, dropped: boolean) => {
    const { weekday, period } = parseKey(key);
    const there = board.lesson(key);
    if (!h.fromKey && !dropped && sameContent(h, there) && h.staffId === there!.staffId) {
      const others = words.others(key);
      return did.did(edits.setLesson(board, key, null), others.length ? c.sClearedToo(others.join(", ")) : undefined);
    }
    const fit = board.fit(h, ownerId, weekday, period);
    if (!fit.ok) {
      const why = whyNot(fit, words);
      return why ? did.say(why.full) : hold(null);
    }
    const others = words.others(h.fromKey ?? key);
    const what = words.what(h);
    const message = others.length ? c.sAlsoIn(others.join(", ")) : fit.ok === "swap" ? c.sSwapped(what, words.what(there!)) : fit.ok === "replace" ? c.sReplaced(what, words.what(there!)) : h.fromKey || dropped ? c.sPut(what, words.where(weekday, period)) : undefined;
    did.did(edits.place(board, h, ownerId, weekday, period), message);
    setFresh(new Set([key]));
    if (h.fromKey) {
      setHeld(null);
      setSelected(key);
      focusCell(key);
    }
  };

  useCellDrag({
    enabled: canEdit && !held,
    ghost,
    onStart: ({ key, tray }) => {
      const lesson = key ? board.lesson(key) : null;
      const next = tray ? heldFromTray(tray, (s) => teachersFor(ownerId, s)) : lesson ? { ...lesson, fromKey: key } : null;
      if (!next) return false;
      flushSync(() => {
        setDragging(true);
        setSelected(null);
        hold(next);
      });
      return true;
    },
    onDrop: (key) => {
      setDragging(false);
      setHeld(null);
      if (!key || !held) return;
      placeAt(key, held, true);
      // Two teachers share the subject: ask whose period this is.
      const { weekday, period } = parseKey(key);
      if (!held.fromKey && held.subjectId && teachersFor(ownerId, held.subjectId).length > 1 && board.fit(held, ownerId, weekday, period).ok) {
        setSelected(key);
        setPop({ type: "cell", key, q: "", askTeacher: true });
      }
    },
    onCancel: () => {
      setDragging(false);
      setHeld(null);
    },
  });

  const step = (n: number) => {
    const owners = board.owners(date);
    const next = owners[owners.indexOf(ownerId) + n];
    if (next) openClass(next);
  };
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e) => {
    if (dialog) return;
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      step(e.key === "ArrowUp" ? -1 : 1);
    } else if (e.key === "Escape" && held && !dragging) setHeld(null);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    const onPrint = () => flushSync(() => setPrinting(true));
    const onPrinted = () => setPrinting(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeprint", onPrint);
    window.addEventListener("afterprint", onPrinted);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeprint", onPrint);
      window.removeEventListener("afterprint", onPrinted);
    };
  }, []);

  const onGridClick = (e: React.MouseEvent) => {
    const key = canEdit && e.target instanceof Element ? e.target.closest<HTMLElement>("[data-k]")?.dataset.k : undefined;
    if (!key) return;
    if (held) placeAt(key, held, false);
    else show({ type: "cell", key, q: "" });
  };
  const onGridKey = (e: React.KeyboardEvent) => {
    const key = canEdit && !pop && e.target instanceof HTMLElement ? e.target.dataset.k : undefined;
    if (!key || e.altKey || e.nativeEvent.isComposing) return;
    const { weekday, period } = parseKey(key);
    const move = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
    const lesson = board.lesson(key);
    const mod = e.ctrlKey || e.metaKey;
    if (move) {
      e.preventDefault();
      // Over a day that ends early or has no school, to the next one that has this period.
      for (let d = weekday + move[0]!, p = period + move[1]!; d >= 0 && d < 7 && p >= 0; d += move[0]!, p += move[1]!) {
        const next = keyOf(ownerId, d, p);
        const el = root.current?.querySelector<HTMLElement>(`[data-k="${next}"]`);
        if (el) {
          setSelected(next);
          return el.focus();
        }
        if (move[1]) return;
      }
    } else if ((e.key === "Delete" || e.key === "Backspace") && lesson && !held) {
      e.preventDefault();
      const others = words.others(key);
      did.did(edits.setLesson(board, key, null), others.length ? c.sClearedToo(others.join(", ")) : c.sCleared(words.what(lesson), words.where(weekday, period)));
    } else if (mod && e.key.toLowerCase() === "c" && lesson) {
      e.preventDefault();
      setClip({ subjectId: lesson.subjectId, label: lesson.label, staffId: lesson.staffId, staff2Id: lesson.staff2Id });
      did.say(c.sLifted(words.what(lesson)));
    } else if (mod && e.key.toLowerCase() === "v" && clip && !held) {
      e.preventDefault();
      // Pasted into another class, a subject goes to that class's own teacher.
      const own = clip.subjectId ? teachersFor(ownerId, clip.subjectId) : [];
      placeAt(key, own.length && !(clip.staffId && own.includes(clip.staffId)) ? { ...clip, staffId: own[0]!, staff2Id: null } : clip, true);
    } else if (!mod && !held && e.key.length === 1 && /^\p{L}$/u.test(e.key)) {
      e.preventDefault();
      show({ type: "cell", key, q: e.key });
    }
  };

  const goNext = (from: string) => {
    const next = nextEmpty(board, from);
    if (next) {
      root.current?.querySelector(`[data-k="${next}"]`)?.scrollIntoView({ block: "nearest" });
      setSelected(next);
      setPop({ type: "cell", key: next, q: "" });
    } else {
      closePop(true);
      setSelected(from);
      did.say(c.sClassFull(words.klass(ownerId)));
    }
  };
  const onFresh = useCallback((list: string[]) => setFresh(new Set(list)), []);
  const onHold = (id: string) => {
    const next = heldFromTray(id, (s) => teachersFor(ownerId, s));
    setSelected(null);
    hold(held && !held.fromKey && sameContent(held, next) ? null : next);
  };
  const holdRef = useRef(onHold);
  holdRef.current = onHold;
  const staffRef = useRef<(subjectId: string) => void>(() => undefined);
  staffRef.current = (subjectId) => show({ type: "staff", subjectId });
  const stableStaff = useCallback((subjectId: string) => staffRef.current(subjectId), []);
  const stableHold = useCallback((id: string) => holdRef.current(id), []);

  if (!ownerId) return null;
  const total = board.total(ownerId);
  const filled = board.filled(ownerId);
  const group = board.setup.groups.find((g) => g.id === ownerId);
  const timing = board.timingName(ownerId);
  const span = daySpan(board.day(ownerId, board.mainDay(ownerId)));
  const range = timing && span ? c.timingsOf(timing, clockAp(span.from), clockAp(span.to)) : null;
  const [count, filledWord] = c.filled(filled, total);
  const openTimings = () => setDialog({ kind: "timings", timingId: board.setup.sectionTimings[board.sections(ownerId)[0]!] });
  const openTogether = () => {
    const mine = section(ownerId);
    const mate = board.owners(date).find((o) => o !== ownerId && section(o)?.classId === mine?.classId && board.setup.sectionTimings[o] === board.setup.sectionTimings[ownerId]);
    setPop(null);
    setDialog({ kind: "together", sectionIds: group ? [] : mate ? [ownerId, mate] : [ownerId] });
  };
  const panel = { ownerId, words, did, onClose: () => setPop(null), onFresh };

  return (
    <div ref={root} className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1fr)_250px] xl:grid-cols-[minmax(0,1fr)_276px]">
      <style>{`@keyframes tt-fresh{0%,35%{box-shadow:inset 0 0 0 2.5px var(--primary)}}.tt-fresh{animation:tt-fresh 1.6s ease-out}@media(prefers-reduced-motion:reduce){.tt-fresh{animation:none}}`}</style>
      <section className="min-w-0 rounded-[14px] bg-card shadow-card">
        <div className="flex flex-wrap items-center gap-1 px-2.5 pt-2.5">
          <ClassSwitcher words={words} open={pop?.type === "picker"} onOpen={() => show({ type: "picker" })} />
          {total ? (
            <span className="ml-2.5 flex items-center gap-1 text-[13.5px] whitespace-nowrap text-muted-foreground">
              <b className="font-semibold text-foreground tabular-nums">{count}</b> {filledWord}
              <Meter n={filled} of={total} className="ml-2 w-16" />
            </span>
          ) : null}
          <span className="ml-auto flex items-center gap-1">
            {range ? canEdit ? <button type="button" className={`${btn.ghostSm} max-xl:hidden`} onClick={openTimings}><ClockIcon />{range}</button> : <span className="flex items-center gap-1.5 px-2.5 text-[13px] text-muted-foreground max-xl:hidden"><ClockIcon className="size-3.5" />{range}</span> : null}
            {canEdit ? (
              <RowMenu
                label={c.more}
                items={[
                  { label: c.setTimings, icon: <ClockIcon />, onClick: openTimings },
                  group ? { label: c.separate, icon: <UnlinkIcon />, onClick: () => setDialog({ kind: "separate", groupId: group.id }) } : { label: c.together, icon: <LinkIcon />, onClick: openTogether },
                  filled > 0 && "sep",
                  filled > 0 && { label: c.clearClass, icon: <EraserIcon />, danger: true, onClick: () => did.did(edits.clearGrid(board, ownerId), c.sClassCleared(words.klass(ownerId))) },
                ]}
              />
            ) : null}
          </span>
        </div>
        {group ? (
          <div className="mx-3 mt-2 flex items-center gap-2.5 rounded-[10px] bg-area-fees-tint py-1.5 pr-2 pl-3 text-[13.5px] text-[#1B4F9C]">
            <LinkIcon className="size-4 shrink-0" />
            <span className="min-w-0 flex-1"><b className="font-semibold">{c.togetherLine(words.klass(ownerId), fmtDay(group.to))[0]}</b> {group.to < bundle.session.endDate ? c.togetherLine("", "")[1] : null}</span>
            {canEdit ? <button type="button" className={btn.secSm} onClick={() => setDialog({ kind: "separate", groupId: group.id })}>{c.separate}</button> : null}
          </div>
        ) : null}
        {!total ? (
          <div className="grid justify-items-center gap-3 px-6 py-20 text-center">
            <div>
              <h2 className="font-heading text-lg font-semibold">{c.noTimings(words.klass(ownerId))}</h2>
              {canEdit ? <p className="mt-1 text-muted-foreground">{c.noTimingsBody}</p> : null}
            </div>
            {canEdit ? <button type="button" className={btn.pri} onClick={openTimings}>{c.setTimings}</button> : null}
          </div>
        ) : (
          <>
            {filled === 0 ? (
              canEdit ? (
                <div className="mx-3 mt-2 flex items-center gap-3 rounded-[10px] bg-primary-tint py-1.5 pr-2 pl-3 text-[13.5px] text-primary-strong">
                  <span className="min-w-0 flex-1"><b className="font-semibold">{c.startTitle}</b> {c.startBody}</span>
                  <button type="button" data-pop="fill-start" aria-haspopup="dialog" aria-expanded={pop?.type === "fill" && pop.at === "start"} className={btn.secSm} onClick={() => show({ type: "fill", at: "start" })}><SparklesIcon />{c.startFill}</button>
                </div>
              ) : <p className="px-5 pt-3 text-muted-foreground">{c.nothingYet}</p>
            ) : null}
            <div onClick={onGridClick} onKeyDown={onGridKey}>
              <ClassGrid
                ownerId={ownerId}
                words={words}
                held={held}
                selected={selected}
                pop={pop}
                fresh={fresh}
                above={(group ? 50 : 0) + (filled === 0 ? 50 : 0)}
                onDay={(weekday) => show({ type: "day", weekday })}
                onRow={(period) => (held && !held.fromKey ? fillRowWith({ held, ownerId, period, replace: false, board, words, did, onFresh }) : show({ type: "row", period }))}
              />
            </div>
          </>
        )}
      </section>
      <ClassTray ownerId={ownerId} words={words} held={held} fillOpen={pop?.type === "fill" && pop.at === "tray"} onHold={stableHold} onFill={() => show({ type: "fill", at: "tray" })} onStaff={stableStaff} />
      {held && !dragging ? <HoldBar held={held} ownerId={ownerId} words={words} onTeacher={(staffId) => setHeld({ ...held, staffId })} onDone={() => setHeld(null)} /> : null}
      {held && dragging
        ? createPortal(
            <div ref={ghost} style={words.tone(held)} className="pointer-events-none fixed top-0 left-0 z-[90] -rotate-[1.5deg] rounded-[9px] bg-[var(--tint)] px-3 py-2 text-[13.5px] font-semibold whitespace-nowrap text-[var(--ink)] shadow-[0_10px_28px_rgb(16_24_40/0.28)]">
              {words.what(held)}
              <small className="block text-xs font-medium">{words.teacher(held.staffId) || (held.subjectId ? c.noTeacher : "")}</small>
            </div>,
            document.body,
          )
        : null}
      {printing
        ? createPortal(
            // A sheet of its own at the top of the page: globals.css hides everything else on paper.
            <div className="tt-paper [print-color-adjust:exact]">
              <style>{`@media print{@page{size:A4 landscape;margin:10mm}body>*:not(.tt-paper){display:none!important}.tt-paper,.tt-paper *{visibility:visible!important}}`}</style>
              <h1 className="font-heading text-2xl font-semibold">{c.printTitle(ownerName(ownerId))}</h1>
              {range ? <p className="mb-1 text-[13px] text-muted-foreground">{range}</p> : null}
              <ClassGrid ownerId={ownerId} words={words} held={null} selected={null} pop={null} fresh={NONE} above={0} paper onRow={noop} onDay={noop} />
            </div>,
            document.body,
          )
        : null}
      <ClassPop pop={pop} focusAfter={focusAfter} onClose={closePop} onEscape={() => escape.current?.() ?? false}>
        {pop?.type === "cell" ? (
          <CellEditor key={pop.key} cellKey={pop.key} initial={pop.q} askTeacher={pop.askTeacher} words={words} did={did} escape={escape} onClose={() => closePop(true)} onNext={goNext} onMove={hold} />
        ) : pop?.type === "day" ? (
          <DayPanel key={pop.weekday} weekday={pop.weekday} {...panel} />
        ) : pop?.type === "row" ? (
          <RowPanel key={pop.period} period={pop.period} {...panel} />
        ) : pop?.type === "fill" ? (
          <FillPanel {...panel} />
        ) : pop?.type === "staff" ? (
          <GiveTo ownerId={ownerId} subjectId={pop.subjectId} from={null} title={c.whoTeaches(words.what({ subjectId: pop.subjectId, label: null }), words.klass(ownerId))} what={words.what({ subjectId: pop.subjectId, label: null })} load={loads(board.placed(date))} onDone={() => closePop(true)} />
        ) : pop?.type === "picker" ? (
          <ClassPicker words={words} onPick={(o) => { closePop(true); if (o !== ownerId) openClass(o); }} onTogether={openTogether} />
        ) : null}
      </ClassPop>
    </div>
  );
}
