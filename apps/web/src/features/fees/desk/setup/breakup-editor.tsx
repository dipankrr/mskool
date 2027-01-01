"use client";

import { withBlank, type BreakupRow, type TypedBreakup } from "@repo/contracts/fee-breakup";
import { XIcon } from "lucide-react";

import { Input } from "@/components/ui/input";
import { btn } from "../ui";
import { setupCopy } from "./copy";

/**
 * A fee's printed parts (ADR-133). There is always an empty row at the end, so a
 * long list is typed straight down; empty rows are not saved.
 */
export function BreakupEditor({
  rows,
  problem,
  onChange,
  onRemove,
}: {
  rows: BreakupRow[];
  problem: TypedBreakup["problem"];
  onChange: (rows: BreakupRow[]) => void;
  onRemove: () => void;
}) {
  const w = setupCopy.line.breakup;
  const shown = withBlank(rows);
  const set = (i: number, patch: Partial<BreakupRow>) => onChange(shown.map((row, j) => (j === i ? { ...row, ...patch } : row)));
  return (
    <div className="grid gap-2" data-testid="breakup">
      <div className="flex items-baseline gap-2">
        <span className="text-[13px] font-medium">{w.title}</span>
        <button type="button" className="ml-auto text-[12.5px] font-semibold text-muted-foreground hover:text-foreground" onClick={onRemove}>
          {w.off}
        </button>
      </div>
      <p className="text-[12.5px] text-muted-foreground">{w.hint}</p>
      <div className="grid max-h-[280px] gap-1.5 overflow-y-auto p-0.5">
        {shown.map((row, i) => {
          const blank = !row.name && !row.amount;
          return (
            <div key={i} className="grid grid-cols-[1fr_120px_32px] items-center gap-2">
              <Input
                aria-label={`${w.part} ${i + 1}`}
                value={row.name}
                maxLength={60}
                placeholder={i === 0 ? w.partHint : w.part}
                onChange={(e) => set(i, { name: e.target.value })}
              />
              <Input
                aria-label={`${w.partAmount} ${i + 1}`}
                value={row.amount}
                inputMode="decimal"
                placeholder="0"
                className="text-right tabular-nums"
                onChange={(e) => set(i, { amount: e.target.value })}
              />
              {blank ? (
                <span />
              ) : (
                <button type="button" className={btn.iconSm} aria-label={w.remove(row.name.trim())} onClick={() => onChange(shown.filter((_, j) => j !== i))}>
                  <XIcon aria-hidden />
                </button>
              )}
            </div>
          );
        })}
      </div>
      {problem && problem !== "empty" ? <p className="text-[12.5px] text-caution">{w.problem[problem]}</p> : null}
    </div>
  );
}
