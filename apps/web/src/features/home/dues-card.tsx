"use client";

import Link from "@/components/link";

import { localMonthLabel, monthLong, paise, rupeesOf } from "@/features/fees/desk/format";
import { Card, Skeleton } from "@/features/fees/desk/ui";

import { Blank, Failed, Head, Legend, Swatch, TextLink, shortMoney } from "./bits";
import { homeCopy } from "./copy";
import { useFees } from "./data";
import { tip } from "./tip";

const t = homeCopy.dues;
const SHOWN = 10;
const OLD = "var(--danger)";
const NEW = "var(--area-fees)";

/** Classes by what they owe, last months' dues apart from this month's. */
export function DuesCard() {
  const f = useFees();
  if (!f.enabled || f.none) return null;
  const o = f.overview;
  const month = f.month ? monthLong(f.month.key) : "";
  const thisMonth = new Map(f.home?.classes.map((c) => [c.classId, paise(c.thisMonth)]));
  const rows = (f.desk?.byClass ?? [])
    .map((c) => {
      const owed = paise(c.owed);
      const fresh = thisMonth.get(c.classId) ?? 0n;
      return { ...c, total: owed, fresh: fresh > owed ? owed : fresh, old: fresh > owed ? 0n : owed - fresh };
    })
    .filter((c) => c.total > 0n)
    .sort((a, b) => (b.total > a.total ? 1 : b.total < a.total ? -1 : 0));
  const max = Number(rows[0]?.total ?? 1n);
  return (
    <Card className="flex h-full flex-col">
      <Head title={t.title} meta={o && rows.length ? t.meta(o.studentsWithDue, shortMoney(paise(o.allTimeDue))) : null} right={<TextLink href="/fees/dues">{t.all}</TextLink>} />
      {f.failed ? (
        <Failed retry={f.retry} />
      ) : f.loading || !f.month ? (
        <div className="flex flex-col gap-3 p-[18px]">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-4 w-full" />)}</div>
      ) : rows.length === 0 ? (
        <div className="grid flex-1 place-items-center"><Blank title={t.none} body={t.noneBody} /></div>
      ) : (
        <>
          <Legend className="px-[18px] pt-2">
            <span><Swatch color={OLD} />{t.before(month)}</span>
            <span><Swatch color={NEW} />{month}</span>
          </Legend>
          <div className="px-2.5 pt-2 pb-2.5">
            {rows.slice(0, SHOWN).map((c) => (
              <Link
                key={c.classId}
                href={`/fees/dues?class=${c.classId}`}
                className="grid grid-cols-[84px_minmax(0,1fr)_auto] items-center gap-3 rounded-[10px] px-2 py-1.5 transition-colors hover:bg-sunk"
                {...tip({
                  title: `${c.className} · ${t.students(c.owe)}`,
                  rows: [[rupeesOf(c.old), t.before(month), OLD], [rupeesOf(c.fresh), month, NEW]],
                  note: c.oldest ? t.oldest(localMonthLabel(c.oldest)) : undefined,
                })}
              >
                <span className="truncate text-[13px] font-semibold">{c.className}</span>
                <span className="flex h-3 min-w-1 gap-0.5" style={{ width: `${(Number(c.total) / max) * 100}%` }}>
                  {c.old > 0n ? <i className="block h-full min-w-0.5 first:rounded-l-sm last:rounded-r" style={{ flex: `${Number(c.old)} 0 0`, background: OLD }} /> : null}
                  {c.fresh > 0n ? <i className="block h-full min-w-0.5 first:rounded-l-sm last:rounded-r" style={{ flex: `${Number(c.fresh)} 0 0`, background: NEW }} /> : null}
                </span>
                <span className="grid grid-cols-[84px_78px] items-baseline justify-items-end gap-2 whitespace-nowrap">
                  <b className="font-semibold tabular-nums">{rupeesOf(c.total)}</b>
                  <span className="text-xs text-muted-foreground">{t.students(c.owe)}</span>
                </span>
              </Link>
            ))}
            {rows.length > SHOWN ? <div className="px-2 pt-1.5"><TextLink href="/fees/dues">{t.more(rows.length - SHOWN)}</TextLink></div> : null}
          </div>
        </>
      )}
    </Card>
  );
}
