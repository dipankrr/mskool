"use client";

import { ArrowLeftIcon, ClipboardPasteIcon, PlusIcon, PrinterIcon, SearchIcon } from "lucide-react";
import Link from "@/components/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  markedOn,
  markPaid,
  moveMark,
  OLD_FEE_MODES,
  setAmount,
  sharedNumbers,
  unmark,
  type OldFeeMode,
  type OldFeeRow,
  type OldFeeStamp,
} from "@repo/contracts/old-fees";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { monthLong, monthShort, printHtml } from "../format";
import { Shell } from "../student/dialogs";
import { Card, Seg, Skeleton, Tag, btn } from "../ui";
import { CheckView } from "./check-view";
import { nextMonthOf, shownColumns, type Column } from "./columns";
import { oldFeesCopy as t } from "./copy";
import { Grid, type Fix, type GridHandlers } from "./grid";
import { PasteDialog } from "./paste-dialog";
import { blankSheetHtml } from "./print";
import { ClassStrip, StudentRail } from "./rail";
import { columnsOf, feeNames, firstMonthOf, issueText, newId, rs, useOldFeesBase, useSame, useSheet, type Work } from "./use-old-fees";

type Filter = "all" | "untouched" | "check" | "due";

/** ONE CLASS'S SHEET. Mockup: docs/design/web/prototype/fees-before.html. */
export function OldFeesSheetPage({ classId }: { classId: string }) {
  const { base } = useOldFeesBase();
  const { query, sheet, work, change, flush, state, rowNow, allowed } = useSheet(classId);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const checking = params.get("view") === "check";
  const go = (view: "check" | null) => router.push(view ? `${pathname}?view=check` : pathname, { scroll: true });

  const [stamp, setStamp] = useState<OldFeeStamp | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [section, setSection] = useState("");
  const [find, setFind] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [extra, setExtra] = useState<string[]>([]);
  const [paste, setPaste] = useState<string | null>(null);
  const [ask, setAsk] = useState<"finish" | "reopen" | null>(null);

  const all = useMemo(() => (sheet?.students ?? []).flatMap((s) => work.get(s.studentId) ?? []), [sheet, work]);
  const everyNow = useMemo(() => columnsOf(sheet?.students ?? []), [sheet]);
  const every = useSame(everyNow, JSON.stringify(everyNow));
  const namesNow = useMemo(() => feeNames(every, sheet?.students ?? []), [every, sheet]);
  const names = useSame(namesNow, JSON.stringify([...namesNow]));
  // A month ahead shows once somebody paid it, or when it is asked for.
  const marked = useMemo(() => new Set(all.flatMap((w) => w.cells.filter((c) => c.marked > 0 || c.due.paid > 0).map((c) => c.due.key))), [all]);
  const columnsNow = useMemo(() => shownColumns(every, marked, extra), [every, marked, extra]);
  const columns = useSame(columnsNow, columnsNow.map((c) => `${c.key}${c.ahead}`).join());
  const nextMonth = useMemo(() => nextMonthOf(every, columns), [every, columns]);
  const totals = useMemo(
    () =>
      all.reduce(
        (sum, w) => ({
          received: sum.received + w.totals.received,
          waiting: sum.waiting + w.totals.waiting,
          off: sum.off + w.totals.off,
          due: sum.due + w.totals.due,
          oldDue: sum.oldDue + w.totals.oldDue,
        }),
        { received: 0, waiting: 0, off: 0, due: 0, oldDue: 0 },
      ),
    [all],
  );
  // What is already in mskool counts as received as well: the register has it too.
  const inApp = useMemo(() => all.reduce((n, w) => n + w.student.saved.reduce((m, p) => m + p.amount, 0), 0), [all]);
  const sharedNow = useMemo(() => {
    const byId = new Map(all.map((w) => [w.student.studentId, w.student.name]));
    const out = new Map<string, string>();
    for (const [number, ids] of sharedNumbers(all.map((w) => ({ studentId: w.student.studentId, row: w.row })))) {
      for (const id of ids) if (!all.find((w) => w.student.studentId === id)?.row.ok.includes(`shared:${number}`)) out.set(id, `${number}|${ids.map((x) => byId.get(x)).join(", ")}`);
    }
    return out;
  }, [all]);
  const shared = useSame(sharedNow, JSON.stringify([...sharedNow]));

  // Old money, so not today: until someone picks the day it isn't known, and it
  // counts before the school joined instead of in today's cash.
  const day: OldFeeStamp = stamp ?? { date: null, mode: "cash" };
  const readOnly = !sheet || sheet.session.closed || sheet.state === "finished" || sheet.state === "billing";
  const needsLook = useCallback((w: Work) => w.issues.length > 0 || w.student.saveError !== null || shared.has(w.student.studentId), [shared]);
  const [held, setHeld] = useState<{ filter: Filter; ids: Set<string> }>({ filter: "all", ids: new Set() });
  const passes = useCallback(
    (w: Work) => (filter === "untouched" ? w.untouched : filter === "check" ? needsLook(w) : filter === "due" ? w.totals.due > 0 : true),
    [filter, needsLook],
  );
  const list = useMemo(() => {
    const words = find.trim().toLowerCase();
    return all.filter(
      (w) =>
        (!section || w.student.sectionId === section) &&
        (!words || `${w.student.name} ${w.student.admissionNumber} ${w.student.rollNumber ?? ""}`.toLowerCase().includes(words)) &&
        // A row being worked on stays in view though it no longer fits the filter.
        (passes(w) || (held.filter === filter && held.ids.has(w.student.studentId))),
    );
  }, [all, section, find, passes, held, filter]);

  const now = useRef({ day, list, names, work });
  useEffect(() => {
    now.current = { day, list, names, work };
  });
  const edit = useCallback(
    (id: string, make: (w: Work, row: OldFeeRow) => OldFeeRow) => {
      const w = now.current.work.get(id);
      const row = rowNow(id);
      if (!w || !row) return;
      setHeld((h) => (h.filter === filter ? { filter, ids: new Set([...h.ids, id]) } : { filter, ids: new Set([id]) }));
      change(new Map([[id, make(w, row)]]));
    },
    [rowNow, change, filter],
  );
  const undoable = useCallback(
    (edits: Map<string, OldFeeRow>, said: string) => {
      const before = new Map([...edits.keys()].flatMap((id) => (rowNow(id) ? [[id, rowNow(id)!] as const] : [])));
      change(edits);
      toast.success(said, { action: { label: t.grid.undo, onClick: () => change(before) }, duration: 8_000 });
    },
    [change, rowNow],
  );

  const on = useMemo<GridHandlers>(
    () => ({
      toggle: (id, key) =>
        edit(id, (w, row) => (markedOn(row, key) > 0 && w.cells.find((c) => c.due.key === key)?.left === 0 ? unmark(row, key) : markPaid(w.student.facts, row, key, now.current.day, newId()))),
      amount: (id, key, n) => edit(id, (w, row) => setAmount(w.student.facts, row, key, n, now.current.day, newId())),
      oldDue: (id, n) => edit(id, (_, row) => ({ ...row, oldDue: n })),
      open: (id) => setSelected((s) => (s === id ? null : id)),
      all: (c: Column) => {
        const edits = new Map<string, OldFeeRow>();
        for (const w of now.current.list) {
          const cell = w.cells.find((x) => x.due.key === c.key);
          // The row as it is now, not as last drawn: two columns can be pressed in one breath.
          const row = rowNow(w.student.studentId);
          if (!row || !cell || markedOn(row, c.key) > 0 || cell.left <= 0 || row.free) continue;
          edits.set(w.student.studentId, markPaid(w.student.facts, row, c.key, now.current.day, newId()));
        }
        if (edits.size > 0) undoable(edits, t.grid.ticked(edits.size, now.current.names.get(c.key) ?? ""));
      },
    }),
    [edit, undoable, rowNow],
  );

  /** One sentence per problem, and the buttons that settle it. */
  const fixesOf = useCallback(
    (w: Work) => {
      const id = w.student.studentId;
      const fine = (what: string): Fix => ({ label: t.fix.fine, run: () => edit(id, (_, row) => ({ ...row, ok: [...row.ok, what] })) });
      const notes = w.issues
        .filter((i) => i.code !== "new_unknown" && i.code !== "free_paid")
        .map((i) => {
          const fixes: Fix[] = [];
          if (i.code === "gap" && i.key && i.otherKey) {
            const { key, otherKey } = i;
            fixes.push({ label: t.fix.move(every.find((c) => c.key === otherKey)?.month ? monthShort(every.find((c) => c.key === otherKey)!.month!) : (names.get(otherKey) ?? "")), run: () => edit(id, (x, row) => moveMark(x.student.facts, row, key, otherKey)) }, fine(i.id));
          }
          if (i.code === "price_changed" && i.key) {
            const { key } = i;
            fixes.push({ label: t.fix.price, run: () => edit(id, (x, row) => markPaid(x.student.facts, unmark(row, key), key, now.current.day, newId())) }, fine(i.id));
          }
          if ((i.code === "gone" || i.code === "over") && i.key) {
            const { key } = i;
            fixes.push({ label: t.fix.take, run: () => edit(id, (_, row) => unmark(row, key)) });
          }
          return { text: issueText(i, names), blocks: i.blocks, fixes };
        });
      // One line however many months were paid.
      const free = w.issues.filter((i) => i.code === "free_paid" && i.key);
      if (free.length > 0) {
        notes.unshift({
          text: t.freePaid(rs(free.reduce((n, i) => n + (i.amount ?? 0), 0))),
          blocks: true,
          fixes: [{ label: t.fix.take, run: () => edit(id, (_, row) => free.reduce((acc, i) => unmark(acc, i.key!), row)) }],
        });
      }
      if (w.student.saveError && w.issues.every((i) => !i.blocks)) notes.unshift({ text: w.student.saveError, blocks: true, fixes: [] });
      const twin = shared.get(id);
      if (twin) {
        const [number, who] = twin.split("|") as [string, string];
        notes.push({ text: t.shared(number, who), blocks: false, fixes: [fine(`shared:${number}`)] });
      }
      return notes;
    },
    [edit, names, shared, every],
  );

  // Rows copied from Excel can be pasted anywhere on the page.
  useEffect(() => {
    if (readOnly || checking) return;
    const onPaste = (e: ClipboardEvent) => {
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (!text.includes("\t") || !text.trim().includes("\n")) return;
      if (e.target instanceof HTMLTextAreaElement) return;
      e.preventDefault();
      setPaste(text);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [readOnly, checking]);

  const utils = trpc.useUtils();
  const register = trpc.oldFees.setRegister.useMutation({ onError: (e) => toast.error(errorMessage(e)) });
  const setRegister = (total: number | null) => {
    utils.oldFees.sheet.setData({ ...base, classId }, (old) => (old ? { ...old, registerTotal: total } : old));
    register.mutate({ ...base, classId, total });
  };
  const after = async () => {
    setAsk(null);
    await Promise.all([query.refetch(), utils.oldFees.board.invalidate(), utils.fees.invalidate()]);
  };
  const finish = trpc.oldFees.finish.useMutation({
    onSuccess: async () => {
      toast.success(t.finish.done(sheet?.className ?? ""));
      await after();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const reopen = trpc.oldFees.reopen.useMutation({ onSuccess: after, onError: (e) => toast.error(errorMessage(e)) });

  if (!allowed) return <Card className="mt-6 p-6 text-muted-foreground">{t.noAccess}</Card>;
  if (query.isError && !sheet) {
    return (
      <Card className="mt-6 flex items-center gap-3 p-6">
        {errorMessage(query.error)}
        <button type="button" className={btn.secSm} onClick={() => void query.refetch()}>
          {t.retry}
        </button>
      </Card>
    );
  }
  if (!sheet || all.length < sheet.students.length) {
    return (
      <div className="grid gap-3 pt-2">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-[420px] rounded-[14px]" />
      </div>
    );
  }

  const unsavedPayments = all.filter((w) => w.totals.received > 0 || w.row.oldDue > 0 || w.row.free).length;
  if (checking && !readOnly) {
    return (
      <CheckView
        sheet={sheet}
        classId={classId}
        work={all}
        columns={every}
        names={names}
        totals={totals}
        inApp={inApp}
        onRegister={setRegister}
        flush={flush}
        reload={() => query.refetch()}
        onBack={() => go(null)}
        onOpen={(id) => {
          setFilter("all");
          setSection("");
          setFind("");
          setSelected(id);
          go(null);
        }}
        onShowUntouched={() => {
          setFilter("untouched");
          setHeld({ filter: "untouched", ids: new Set() });
          go(null);
        }}
        onNothing={() => {
          const edits = new Map(all.filter((w) => w.untouched).map((w) => [w.student.studentId, { ...w.row, nothingPaid: true }]));
          undoable(edits, t.check.untouched(edits.size));
        }}
      />
    );
  }

  const open = selected ? work.get(selected) : undefined;
  const unsure = all.filter((w) => w.issues.some((i) => i.code === "new_unknown"));
  const counts = { all: all.length, untouched: all.filter((w) => w.untouched).length, check: all.filter(needsLook).length, due: all.filter((w) => w.totals.due > 0).length };
  const saying = { idle: "", waiting: t.save.waiting, saving: t.save.saving, saved: t.save.saved, failed: t.save.failed }[state];

  const railBody = open ? (
    <StudentRail
      key={open.student.studentId}
      work={open}
      firstMonth={firstMonthOf(sheet)}
      names={names}
      stamp={day}
      today={sheet.today}
      canLetOff={sheet.canLetOff}
      readOnly={readOnly}
      sameAsk={unsure.filter((w) => w !== open).length}
      notes={
        <Notes list={fixesOf(open)} readOnly={readOnly} />
      }
      onChange={(row) => edit(open.student.studentId, () => row)}
      onSameForAll={() => undoable(new Map(unsure.map((w) => [w.student.studentId, { ...w.row, isNew: false }])), t.rail.notNew(unsure.length))}
      onStep={(by) => {
        const at = list.findIndex((w) => w.student.studentId === selected);
        setSelected(list[(at + by + list.length) % list.length]?.student.studentId ?? null);
      }}
      onClose={() => setSelected(null)}
    />
  ) : null;

  return (
    <div>
      <Link href="/fees/old" className={cn(btn.ghostSm, "mb-1.5 -ml-2.5")}>
        <ArrowLeftIcon />
        {t.back}
      </Link>
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2.5">
        <h1 className="font-heading text-[28px] leading-[1.15] font-semibold">{sheet.className}</h1>
        <Tag tone={sheet.state === "started" ? "cau" : readOnly ? "pos" : "info"}>{t.state[sheet.state]}</Tag>
        <span role="status" className={cn("text-[13px] text-muted-foreground", state === "failed" && "font-semibold text-danger")}>
          {saying}
        </span>
        {readOnly ? (
          sheet.session.closed ? null : (
            <button type="button" className={cn(btn.sec, "ml-auto")} onClick={() => setAsk("reopen")}>
              {t.open.again}
            </button>
          )
        ) : (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <button type="button" className={btn.ghost} onClick={() => printHtml(blankSheetHtml(sheet, columns, names), () => toast.error(t.print.blocked))}>
              <PrinterIcon />
              {t.print.button}
            </button>
            <button type="button" className={btn.sec} onClick={() => setPaste("")}>
              <ClipboardPasteIcon />
              {t.paste.button}
            </button>
            {sheet.state === "started" && unsavedPayments === 0 ? (
              <button type="button" className={btn.pri} onClick={() => setAsk("finish")}>
                {t.finish.button}
              </button>
            ) : (
              <button type="button" className={btn.pri} onClick={() => go("check")} disabled={sheet.state === "no_plan" || all.length === 0}>
                {sheet.state === "started" ? t.check.buttonLater : t.check.button}
              </button>
            )}
          </div>
        )}
      </div>

      {sheet.session.closed || readOnly || sheet.state === "started" ? (
        <p className="mb-4 text-[13.5px] text-muted-foreground">
          {sheet.session.closed ? t.closed : sheet.state === "started" ? t.started : sheet.state === "finished" ? t.reopen.finished : t.reopen.billing}
        </p>
      ) : null}

      {sheet.state === "no_plan" || all.length === 0 ? (
        <Card className="flex flex-wrap items-center gap-3 p-6">
          {all.length === 0 ? t.emptyClass : t.noPlan}
          {all.length === 0 ? null : (
            <Link href={`/fees/setup?step=plans&class=${classId}`} className={btn.secSm}>
              {t.open.plan}
            </Link>
          )}
        </Card>
      ) : (
        <Card className={cn("grid overflow-hidden", open && "lg:grid-cols-[minmax(0,1fr)_340px]")}>
          <div className="min-w-0">
            {readOnly ? null : (
              <div className="flex flex-wrap items-center gap-2.5 border-b px-3.5 py-2.5 text-[13.5px]">
                <span className="font-semibold">{t.stamp.lead}</span>
                <input
                  type="date"
                  aria-label={t.stamp.day}
                  max={sheet.today}
                  min={sheet.earliest}
                  value={day.date ?? ""}
                  onChange={(e) => setStamp({ ...day, date: e.target.value || null })}
                  className="h-8 rounded-lg border border-line-strong bg-card px-2 outline-none focus:border-primary"
                />
                <label className="flex items-center gap-1.5 text-muted-foreground">
                  <input type="checkbox" className="size-4 accent-primary" checked={day.date === null} onChange={(e) => setStamp({ ...day, date: e.target.checked ? null : sheet.today })} />
                  {t.stamp.unknown}
                </label>
                <Seg<OldFeeMode> value={day.mode} label={t.stamp.how} onChange={(mode) => setStamp({ ...day, mode })} options={OLD_FEE_MODES.map((m) => ({ value: m, label: t.modes[m] }))} />
              </div>
            )}
            <div className="flex flex-wrap items-center gap-1.5 border-b px-3.5 py-2">
              {(["all", "untouched", "check", "due"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={filter === f}
                  onClick={() => {
                    setFilter(f);
                    setHeld({ filter: f, ids: new Set() });
                  }}
                  className={cn("h-[30px] rounded-full px-3 text-[12.5px] font-semibold text-muted-foreground hover:bg-sunk", filter === f && "bg-foreground text-white hover:bg-foreground")}
                >
                  {t.filter[f]} <span className={cn("tabular-nums", f === "check" && counts.check > 0 && filter !== f && "text-caution")}>{counts[f]}</span>
                </button>
              ))}
              {sheet.sections.length > 1 ? (
                <select aria-label={t.filter.section} value={section} onChange={(e) => setSection(e.target.value)} className="h-[30px] rounded-lg border border-line-strong bg-card px-2 text-[12.5px] font-semibold">
                  <option value="">{t.filter.allSections}</option>
                  {sheet.sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              ) : null}
              <label className="ml-auto flex h-[30px] items-center gap-1.5 rounded-lg border border-line-strong px-2 focus-within:border-primary max-sm:w-full">
                <SearchIcon className="size-3.5 text-muted-foreground" aria-hidden />
                <input type="search" aria-label={t.filter.find} placeholder={t.filter.find} value={find} onChange={(e) => setFind(e.target.value)} className="w-[150px] bg-transparent text-[13px] outline-none max-sm:w-full" />
              </label>
              {nextMonth && !readOnly ? (
                <span className="flex items-center gap-2 max-sm:w-full max-sm:justify-between sm:pl-1.5">
                  <span className="text-[12.5px] text-muted-foreground">{t.grid.laterMonths}</span>
                  <button type="button" className={btn.secSm} onClick={() => setExtra([...extra, nextMonth])}>
                    <PlusIcon />
                    {t.grid.addMonth(monthLong(nextMonth))}
                  </button>
                </span>
              ) : null}
            </div>
            {list.length === 0 ? (
              <p className="p-6 text-muted-foreground">{t.noOne}</p>
            ) : (
              <Grid list={list} firstMonth={firstMonthOf(sheet)} columns={columns} names={names} selected={selected} readOnly={readOnly} on={on} fixesOf={fixesOf} spellOut={filter === "check"} />
            )}
            <ClassStrip sheet={sheet} totals={{ ...totals, received: totals.received + inApp }} onRegister={setRegister} />
          </div>
          {open ? <aside className="border-l border-line-strong max-lg:hidden lg:max-h-[calc(100vh-180px)] lg:overflow-y-auto">{railBody}</aside> : null}
        </Card>
      )}

      {readOnly || sheet.state === "no_plan" || all.length === 0 ? null : (
        <p className="mt-3 text-[13px] text-muted-foreground">
          {t.rail.hint} <span className="max-lg:hidden">{t.rail.keys}</span>
        </p>
      )}

      {open ? <PhoneRail onClose={() => setSelected(null)} name={open.student.name}>{railBody}</PhoneRail> : null}
      {paste !== null ? (
        <PasteDialog
          text={paste}
          list={all}
          columns={every}
          names={names}
          stamp={day}
          onClose={() => setPaste(null)}
          onAdd={(edits) => {
            setPaste(null);
            undoable(edits, t.paste.added(edits.size));
          }}
        />
      ) : null}
      {ask === "finish" ? (
        <Shell title={t.finish.title(sheet.className)} body={t.finish.body} confirm={t.finish.confirm} pending={finish.isPending} onClose={() => setAsk(null)} onSubmit={() => finish.mutate({ ...base, classId })} />
      ) : null}
      {ask === "reopen" ? (
        <Shell title={t.reopen.title} body={t.reopen.body} confirm={t.reopen.confirm} pending={reopen.isPending} onClose={() => setAsk(null)} onSubmit={() => reopen.mutate({ ...base, classId })} />
      ) : null}
    </div>
  );
}

function Notes({ list, readOnly }: { list: { text: string; blocks: boolean; fixes: Fix[] }[]; readOnly: boolean }) {
  if (list.length === 0) return null;
  return (
    <div className="grid gap-2">
      {list.map((n) => (
        <div key={n.text} className={cn("rounded-xl px-3 py-2.5 text-[13px]", n.blocks ? "bg-danger-tint text-danger" : "bg-caution-tint text-caution")}>
          {n.text}
          {n.fixes.length > 0 && !readOnly ? (
            <span className="mt-1.5 flex flex-wrap gap-1.5">
              {n.fixes.map((f) => (
                <button key={f.label} type="button" onClick={f.run} className="rounded-md border border-current/30 bg-card px-2 text-[12.5px] leading-6 font-semibold hover:bg-sunk">
                  {f.label}
                </button>
              ))}
            </span>
          ) : null}
        </div>
      ))}
    </div>
  );
}

/** Below the desk width the panel opens over the sheet. */
function PhoneRail({ name, children, onClose }: { name: string; children: React.ReactNode; onClose: () => void }) {
  const [small, setSmall] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(max-width: 1023px)");
    const set = () => setSmall(q.matches);
    set();
    q.addEventListener("change", set);
    return () => q.removeEventListener("change", set);
  }, []);
  if (!small) return null;
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent showCloseButton={false} className="max-h-[88vh] gap-0 overflow-y-auto p-0">
        <DialogTitle className="sr-only">{name}</DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  );
}

