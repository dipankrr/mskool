"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { payrollCopy as c } from "./copy";
import { monthLongYear } from "./data";
import { SearchBox, Tag, btn } from "./ui";

/** The month by name with the ones beside it, where it stands, and a way to find somebody in it. */
export function MonthHead({ months, month, state, sub, search, right }: { months: readonly string[]; /** Oldest first. */ month: string; state: { tone: "cau" | "pos" | "neu"; text: string }; sub: ReactNode; search?: { value: string; onChange: (v: string) => void }; right?: ReactNode }) {
  const router = useRouter();
  const at = months.indexOf(month);
  const go = (m: string | undefined) => m && router.replace(`/payroll/month?month=${m}`, { scroll: false });
  return (
    <div className="mt-2.5 mb-[18px] flex flex-wrap items-center gap-x-3 gap-y-2.5">
      <div className="-ml-1.5 flex items-center gap-1.5">
        <button type="button" className={btn.iconSm} aria-label={c.month.previous} title={c.month.previous} disabled={at <= 0} onClick={() => go(months[at - 1])}>
          <ChevronLeftIcon aria-hidden />
        </button>
        <h1 className="font-heading text-[30px] leading-[1.1] font-semibold tracking-[-0.01em]">{monthLongYear(month)}</h1>
        <button type="button" className={btn.iconSm} aria-label={c.month.next} title={c.month.next} disabled={at < 0 || at >= months.length - 1} onClick={() => go(months[at + 1])}>
          <ChevronRightIcon aria-hidden />
        </button>
      </div>
      <Tag tone={state.tone}>{state.text}</Tag>
      <p className="min-w-0 flex-1 basis-52 text-[13px] text-muted-foreground">{sub}</p>
      <div className="flex flex-wrap items-center gap-2">
        {search ? <SearchBox value={search.value} onChange={search.onChange} placeholder={c.month.search} className="w-48" /> : null}
        {right}
      </div>
    </div>
  );
}
