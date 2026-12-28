"use client";

import { useMemo, useState } from "react";
import { markedOn, readPaste, type OldFeeRow, type OldFeeStamp, type PasteColumn } from "@repo/contracts/old-fees";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

import { shortDate } from "../format";
import { btn, td, th } from "../ui";
import { oldFeesCopy as t } from "./copy";
import type { Column } from "./columns";
import { newId, rs, type Work } from "./use-old-fees";

const select = "h-8 rounded-lg border border-line-strong bg-card px-2 text-[13px]";

/** Rows copied from the school's own Excel: what each column is, who each row is, then add. */
export function PasteDialog({
  text: first,
  list,
  columns,
  names,
  stamp,
  onAdd,
  onClose,
}: {
  text: string;
  list: Work[];
  columns: Column[];
  names: Map<string, string>;
  stamp: OldFeeStamp;
  onAdd: (edits: Map<string, OldFeeRow>) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(first);
  const [given, setGiven] = useState<PasteColumn[] | undefined>();
  const [who, setWho] = useState<Record<number, string>>({});
  const byId = useMemo(() => new Map(list.map((w) => [w.student.studentId, w])), [list]);
  const read = useMemo(
    () =>
      text.trim()
        ? readPaste(
            text,
            list.map((w) => ({ studentId: w.student.studentId, name: w.student.name, admissionNumber: w.student.admissionNumber, rollNumber: w.student.rollNumber })),
            columns.map((c) => ({ key: c.key, head: c.head, month: c.month })),
            (id, key) => byId.get(id)?.cells.find((c) => c.due.key === key)?.due.net ?? null,
            given,
          )
        : null,
    [text, list, columns, byId, given],
  );
  const rows = (read?.rows ?? []).map((r) => ({ ...r, to: r.studentId ?? (who[r.line] || null) }));
  const matched = rows.filter((r) => r.to);

  const edits = () => {
    const out = new Map<string, OldFeeRow>();
    for (const r of matched) {
      const w = byId.get(r.to!);
      if (!w) continue;
      const row = out.get(r.to!) ?? w.row;
      const open = new Map(w.cells.map((c) => [c.due.key, c]));
      const items = Object.fromEntries(Object.entries(r.items).filter(([k]) => markedOn(row, k) === 0 && open.has(k) && !["closed", "in_app"].includes(open.get(k)!.state)));
      const prices = Object.fromEntries(Object.keys(items).map((k) => [k, open.get(k)!.due.net]));
      out.set(r.to!, {
        ...row,
        nothingPaid: Object.keys(items).length > 0 ? false : row.nothingPaid,
        oldDue: r.oldDue !== null && row.oldDue === 0 && w.student.facts.oldDueInApp === null ? r.oldDue : row.oldDue,
        prices: { ...row.prices, ...prices },
        receipts:
          Object.keys(items).length > 0
            ? [...row.receipts, { id: newId(), date: r.date ?? stamp.date, mode: r.mode ?? stamp.mode, ...(r.number ? { number: r.number.slice(0, 50) } : {}), items }]
            : row.receipts,
      });
    }
    return out;
  };

  const valueOf = (c: PasteColumn) => (typeof c === "object" ? `due:${c.dueKey}` : c);
  const fixed = ["skip", "name", "admission", "roll", "date", "number", "mode", "old"] as const;

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{t.paste.title}</DialogTitle>
          <DialogDescription>{t.paste.body}</DialogDescription>
        </DialogHeader>
        {!read ? (
          <>
            <textarea
              autoFocus
              aria-label={t.paste.box}
              placeholder={t.paste.box}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setGiven(undefined);
              }}
              className="h-44 w-full rounded-xl border border-line-strong bg-sunk p-3 font-mono text-[13px] outline-none focus:border-primary"
            />
            {text.trim() ? <p className="text-[13px] text-danger">{t.paste.cantRead}</p> : null}
          </>
        ) : (
          <div className="grid gap-4">
            <div className="flex flex-wrap gap-x-4 gap-y-2.5">
              {read.headings.map((h, i) => (
                <label key={`${h}-${i}`} className="grid gap-1 text-[12.5px] text-muted-foreground">
                  <span className="max-w-[130px] truncate font-semibold text-foreground">{h || "–"}</span>
                  <select
                    className={cn(select, valueOf(read.columns[i]!) === "skip" && "text-muted-foreground")}
                    value={valueOf(read.columns[i]!)}
                    onChange={(e) => {
                      const v = e.target.value;
                      const next: PasteColumn = v.startsWith("due:") ? { dueKey: v.slice(4) } : (v as Exclude<PasteColumn, object>);
                      setGiven(read.columns.map((c, at) => (at === i ? next : valueOf(c) === v && v !== "skip" ? "skip" : c)));
                    }}
                  >
                    {fixed.map((f) => (
                      <option key={f} value={f}>
                        {t.paste[f]}
                      </option>
                    ))}
                    {columns.map((c) => (
                      <option key={c.key} value={`due:${c.key}`}>
                        {names.get(c.key)}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <p className="text-[13.5px]">
              <b className="font-semibold">{t.paste.found(matched.length, rows.length)}</b><span className="ml-2 text-muted-foreground">{t.paste.keep}</span>
            </p>
            <div className="max-h-[42vh] overflow-auto rounded-xl border">
              <table className="w-full border-separate border-spacing-0 text-[13px]">
                <thead>
                  <tr>
                    <th className={cn(th, "sticky top-0")}>{t.grid.student}</th>
                    <th className={cn(th, "sticky top-0")}>{t.rail.day}</th>
                    <th className={cn(th, "sticky top-0")}>{t.rail.covers}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.line} className={cn(!r.to && "bg-caution-tint/60")}>
                      <td className={td}>
                        {r.studentId ? (
                          <span className="font-semibold">{byId.get(r.studentId)?.student.name}</span>
                        ) : (
                          <span className="grid gap-1">
                            {r.name || r.admissionNumber || t.paste.line(r.line)}
                            <select
                              aria-label={t.paste.who}
                              className={select}
                              value={who[r.line] ?? ""}
                              onChange={(e) => setWho({ ...who, [r.line]: e.target.value })}
                            >
                              <option value="">{t.paste.leave}</option>
                              {[...list]
                                .sort((a, b) => Number(r.maybe.includes(b.student.studentId)) - Number(r.maybe.includes(a.student.studentId)))
                                .map((w) => (
                                  <option key={w.student.studentId} value={w.student.studentId}>
                                    {w.student.name} · {w.student.admissionNumber}
                                  </option>
                                ))}
                            </select>
                          </span>
                        )}
                      </td>
                      <td className={cn(td, "align-top")}>
                        {r.date ? shortDate(r.date) : stamp.date ? shortDate(stamp.date) : t.stamp.unknown}
                        {r.number ? <span className="block text-muted-foreground">{r.number}</span> : null}
                      </td>
                      <td className={cn(td, "whitespace-normal")}>
                        {[...Object.entries(r.items).map(([k, n]) => `${names.get(k) ?? ""} ${rs(n)}`), ...(r.oldDue ? [`${t.grid.oldDue} ${rs(r.oldDue)}`] : [])].join(", ")}
                        {r.bad.map((b, i) => (
                          <span key={i} className="block text-caution">
                            {b.code === "date" ? t.paste.badDate(b.text) : b.code === "amount" ? t.paste.badAmount(b.text, b.column) : t.paste.tenTimes(b.text, b.column)}
                          </span>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className={btn.pri}
                disabled={matched.length === 0}
                onClick={() => onAdd(edits())}
              >
                {t.paste.add(new Set(matched.map((r) => r.to)).size)}
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
