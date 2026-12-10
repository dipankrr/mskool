"use client";

import { draftField, type DraftFieldKey } from "@repo/contracts/student-draft";
import { CheckCircle2Icon, CheckIcon, CopyIcon, ScanSearchIcon, Trash2Icon, UsersIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Card, btn } from "@/features/exams/desk/ui";
import { cn } from "@/lib/utils";

import { choicesFor, kindOf, showCell } from "./cells";
import { addManyCopy as c } from "./copy";
import { isBlank, type DraftProblem, type LocalRow } from "./data";

export const SAME_KINDS: DraftProblem["kind"][] = ["already_saved", "in_other_draft", "duplicate_in_draft"];

type Group = keyof typeof c.fix.groups;

function groupOf(p: DraftProblem): Group {
  if (p.kind === "save_failed") return "failed";
  if (SAME_KINDS.includes(p.kind)) return "same";
  if (p.kind === "number_taken" || p.kind === "number_twice") return "number";
  if (p.kind === "missing_line") return "line";
  if (p.kind === "unsure") return "unsure";
  if (p.kind === "wrong") return "wrong";
  return "missing";
}
const ORDER: Group[] = ["failed", "same", "number", "wrong", "unsure", "missing", "line"];

/** A field the chatbot wasn't sure of shows only that ("isn't a date" for "?-06-2016" is the same problem). */
export function oneEach(list: DraftProblem[]): DraftProblem[] {
  const unsure = new Set(list.filter((p) => p.kind === "unsure").map((p) => p.field));
  return list.filter((p) => p.kind === "unsure" || !p.field || !unsure.has(p.field));
}

export type FixActions = {
  set: (id: string, key: DraftFieldKey, value: string) => void;
  checked: (id: string, key: DraftFieldKey) => void;
  show: (id: string, key: string | null) => void;
  remove: (ids: string[]) => void;
  compare: (id: string) => void;
  useAuto: ((id: string) => void) | null;
};

/**
 * TO FIX — only the rows that can't save yet, grouped by what is wrong, each
 * fixable in place. A row fixed here stays in the list ticked, so the clerk
 * sees the list shrink without rows jumping away under the mouse.
 */
export function FixList({
  rows,
  problems,
  readyCount,
  lead,
  actions,
}: {
  rows: LocalRow[];
  problems: Map<string, DraftProblem[]>;
  readyCount: number;
  lead: (r: LocalRow) => string;
  actions: FixActions;
}) {
  const blocking = (id: string) => (problems.get(id) ?? []).filter((p) => p.blocks);
  const open = rows.filter((r) => !isBlank(r) || r.missingLine).filter((r) => blocking(r.id).length > 0);
  // Rows seen in this list since it opened, so a fixed row stays (ticked).
  const [seen, setSeen] = useState<string[]>(() => open.map((r) => r.id));
  const openKey = open.map((r) => r.id).join(",");
  useEffect(() => {
    setSeen((s) => {
      const add = open.map((r) => r.id).filter((id) => !s.includes(id));
      return add.length ? [...s, ...add] : s;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey]);
  const shown = seen.map((id) => rows.find((r) => r.id === id)).filter((r): r is LocalRow => Boolean(r));

  const grouped = useMemo(() => {
    const out = new Map<Group | "fixed", LocalRow[]>();
    for (const r of shown) {
      const list = blocking(r.id);
      const g: Group | "fixed" = list.length === 0 ? "fixed" : ORDER.find((o) => list.some((p) => groupOf(p) === o))!;
      out.set(g, [...(out.get(g) ?? []), r]);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, problems]);
  const notes = rows.filter((r) => !isBlank(r) && blocking(r.id).length === 0 && (problems.get(r.id) ?? []).some((p) => !p.blocks));

  const paperRows = open.filter((r) => r.page || r.line);
  const askText = paperRows
    .map((r) => `P${r.page ?? 1} line ${r.line ?? "?"}: ${blocking(r.id).map((p) => p.message).join("; ")}`)
    .join("\n");

  if (open.length === 0 && shown.length === 0) {
    return (
      <div className="grid place-items-center px-6 py-16 text-center">
        <CheckCircle2Icon className="size-10 text-primary" />
        <div className="mt-3 font-heading text-lg font-semibold">{c.fix.noneTitle}</div>
        <p className="mt-1 text-[13.5px] text-muted-foreground">{c.fix.noneBody(readyCount)}</p>
      </div>
    );
  }

  return (
    <div className={cn("grid gap-5 p-[18px]", paperRows.length > 0 && "lg:grid-cols-[minmax(0,1fr)_280px]")}>
      <div className="min-w-0 max-w-[880px] space-y-5">
        <div>
          <div className="font-heading text-lg font-semibold">{open.length > 0 ? c.fix.head(open.length) : c.fix.noneTitle}</div>
          <p className="text-[13px] text-muted-foreground">{open.length > 0 ? c.fix.headBody : c.fix.noneBody(readyCount)}</p>
        </div>
        {[...ORDER, "fixed" as const].map((g) => {
          const list = grouped.get(g);
          if (!list?.length) return null;
          return (
            <section key={g}>
              <h4 className="mb-2 flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {g === "fixed" ? "Fixed" : c.fix.groups[g]}
                <span className="rounded-full bg-neutral-tint px-1.5 text-[11px] leading-[18px] text-neutral">{list.length}</span>
              </h4>
              <div className="space-y-2">
                {list.map((r) => (
                  <FixCard key={r.id} row={r} lead={lead(r)} problems={oneEach(blocking(r.id))} actions={actions} />
                ))}
              </div>
            </section>
          );
        })}
        {notes.length > 0 ? (
          <section>
            <h4 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{c.fix.notes(notes.length)}</h4>
            <Card className="divide-y">
              {notes.map((r) => (
                <div key={r.id} className="flex items-center gap-3 px-4 py-2 text-[13px]">
                  <span className="w-14 shrink-0 text-xs text-faint tabular-nums">{lead(r)}</span>
                  <span className="w-48 truncate font-medium">{r.values.name}</span>
                  <span className="truncate text-muted-foreground">{(problems.get(r.id) ?? []).filter((p) => !p.blocks).map((p) => p.message).join(" · ")}</span>
                </div>
              ))}
            </Card>
          </section>
        ) : null}
      </div>

      {paperRows.length > 0 ? (
      <aside className="space-y-3">
        {paperRows.length > 0 ? (
          <Card className="p-4">
            <div className="text-[13.5px] font-semibold">{c.fix.askTitle}</div>
            <p className="mt-1 text-[12.5px] text-muted-foreground">{c.fix.askBody(paperRows.length)}</p>
            <button
              type="button"
              className={cn(btn.secSm, "mt-3")}
              onClick={() => {
                void navigator.clipboard.writeText(
                  ["Please check these lines on the register photos again:", askText, "", "Then send the whole code block again with the fixes (same format)."].join("\n"),
                );
                toast.success(c.fix.copied);
              }}
            >
              <CopyIcon />
              {c.fix.copyList}
            </button>
          </Card>
        ) : null}
      </aside>
      ) : null}
    </div>
  );
}

function FixCard({ row, lead, problems, actions }: { row: LocalRow; lead: string; problems: DraftProblem[]; actions: FixActions }) {
  const fixed = problems.length === 0;
  const line = c.fix.line(row.page, row.line);
  const same = problems.find((p) => SAME_KINDS.includes(p.kind));
  const number = problems.find((p) => p.kind === "number_taken" || p.kind === "number_twice");
  const missingLine = problems.find((p) => p.kind === "missing_line");
  return (
    <Card className={cn("px-4 py-3 transition-opacity", fixed && "opacity-60")}>
      <div className="flex items-start gap-3">
        <span className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold tabular-nums", fixed ? "bg-primary text-white" : "bg-neutral-tint text-neutral")}>
          {fixed ? <CheckIcon className="size-3.5" strokeWidth={3} /> : lead}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold">{row.values.name || (missingLine ? "Empty line" : "No name")}</span>
            {line ? <span className="text-xs text-muted-foreground">{line}</span> : null}
            {fixed ? <span className="text-xs font-semibold text-primary-strong">Ready to save</span> : null}
          </div>
          {!fixed ? (
            <div className="mt-2 space-y-2">
              {problems
                .filter((p) => p.field && !SAME_KINDS.includes(p.kind) && p.kind !== "number_taken" && p.kind !== "number_twice")
                .map((p) => (
                  <FieldFix key={`${p.kind}-${p.field}`} row={row} problem={p} actions={actions} />
                ))}
              {problems
                .filter((p) => !p.field || SAME_KINDS.includes(p.kind) || p.kind === "number_taken" || p.kind === "number_twice")
                .filter((p) => p.kind !== "missing_line")
                .map((p) => (
                  <div key={`${p.kind}-${p.message}`} className="flex items-center gap-2 text-[13px]">
                    <span className={cn("size-1.5 shrink-0 rounded-full", p.kind === "unsure" ? "bg-caution" : "bg-danger")} />
                    <span>{p.message}</span>
                  </div>
                ))}
              {missingLine ? <p className="text-[13px] text-muted-foreground">The chatbot counted this line but didn&apos;t send it. Is someone written there?</p> : null}
            </div>
          ) : null}
        </div>
        {!fixed ? (
          <div className="flex shrink-0 items-center gap-1">
            {same ? (
              <button type="button" className={btn.secSm} onClick={() => actions.compare(row.id)}>
                <UsersIcon />
                {c.fix.compare}
              </button>
            ) : null}
            {number && actions.useAuto ? (
              <button type="button" className={btn.secSm} onClick={() => actions.useAuto!(row.id)}>
                {c.fix.useAuto}
              </button>
            ) : null}
            {missingLine ? (
              <>
                <button type="button" className={btn.secSm} onClick={() => actions.show(row.id, "name")}>
                  {c.fix.typeIt}
                </button>
                <button type="button" className={btn.ghostSm} onClick={() => actions.remove([row.id])}>
                  {c.fix.emptyLine}
                </button>
              </>
            ) : (
              <>
                <button type="button" className={btn.iconSm} title={c.fix.open} aria-label={c.fix.open} onClick={() => actions.show(row.id, problems[0]?.field ?? null)}>
                  <ScanSearchIcon />
                </button>
                <button type="button" className={cn(btn.iconSm, "hover:text-danger")} title={c.fix.remove} aria-label={c.fix.remove} onClick={() => actions.remove([row.id])}>
                  <Trash2Icon />
                </button>
              </>
            )}
          </div>
        ) : null}
      </div>
    </Card>
  );
}

/** One field's problem with its fix right there: a box to type in or a list to pick from. */
function FieldFix({ row, problem, actions }: { row: LocalRow; problem: DraftProblem; actions: FixActions }) {
  const key = problem.field as DraftFieldKey;
  const raw = row.values[key] ?? "";
  const [text, setText] = useState(raw);
  useEffect(() => setText(raw), [raw]);
  const choices = choicesFor(key);
  const label = draftField(key).label;
  const kind = kindOf(key);
  const tone = problem.kind === "unsure" ? "amber" : "red";
  const commit = () => {
    if (text !== raw) actions.set(row.id, key, text);
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className={cn("w-[120px] shrink-0 text-[12.5px] font-semibold", tone === "red" ? "text-danger" : "text-caution")}>{label}</span>
      {choices ? (
        <div className="flex flex-wrap gap-1">
          {choices.map((x) => (
            <button
              key={x.value}
              type="button"
              onClick={() => actions.set(row.id, key, x.value)}
              className={cn(
                "h-7 rounded-full px-2.5 text-[12.5px] font-semibold shadow-[inset_0_0_0_1px_var(--color-line-strong)] hover:bg-foreground/5",
                showCell(key, raw) === x.label && "bg-foreground text-white shadow-none",
              )}
            >
              {x.label}
            </button>
          ))}
        </div>
      ) : (
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") setText(raw);
          }}
          placeholder={kind === "date" ? "dd-mm-yyyy" : kind === "phone" ? "10 digits" : label}
          className={cn(
            "h-8 w-[220px] rounded-lg border bg-card px-2.5 text-[13px] outline-none focus:ring-[3px]",
            tone === "red" ? "border-danger/50 focus:border-danger focus:ring-danger/15" : "border-caution/60 focus:border-caution focus:ring-caution/15",
          )}
        />
      )}
      <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted-foreground">{problem.message}</span>
      {problem.kind === "unsure" ? (
        <button type="button" className={btn.ghostSm} onClick={() => actions.checked(row.id, key)}>
          <CheckIcon />
          {c.fix.looksRight}
        </button>
      ) : null}
    </div>
  );
}
