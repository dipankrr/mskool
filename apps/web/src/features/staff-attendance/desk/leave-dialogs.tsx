"use client";

import { keepPreviousData } from "@tanstack/react-query";
import { useState } from "react";

import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { num, staffAttCopy as c } from "./copy";
import { dayFull, dayName, dayShort, monthName, useAttScope, useSave, weekdayOf, type LeavePage, type LeaveRow, type LeaveType, type Person, type Preview } from "./data";
import { pickable, readDays } from "./logic";
import { DeskDialog, Field, Seg, Skeleton, btn, inputClass } from "./ui";

const t = c.leaveForm;
/** More day chips than this and the rest are only counted. */
const CHIPS = 21;

const isoDate = /^\d{4}-\d{2}-\d{2}$/;
export const typeLeft = (page: LeavePage, staffId: string) => page.balances.filter((b) => b.staffId === staffId).map((b) => ({ typeId: b.typeId, days: b.left }));

/**
 * Record a leave, or change one. What it comes to is worked out by the server
 * as the dates are picked, with the same rules the save uses, so nothing is a
 * surprise afterwards.
 */
export function LeaveDialog({ page, staffId, leave, onOpen, onClose }: { page: LeavePage; staffId?: string; leave?: LeaveRow; onOpen: (leave: LeaveRow) => void; onClose: () => void }) {
  const { scope } = useAttScope();
  const here = page.people.filter((p) => !p.leftOn || p.leftOn >= page.today || p.staffId === leave?.staffId);
  const [who, setWho] = useState(leave?.staffId ?? staffId ?? "");
  const left = typeLeft(page, who);
  const types = leaveTypes(page.types, left, leave?.typeId);
  const [chosen, setChosen] = useState(leave?.typeId ?? types.find((x) => x.kind === "normal" && (left.find((l) => l.typeId === x.id)?.days ?? 1) > 0)?.id ?? types[0]?.id ?? "");
  // Someone else may not have an earned day to give.
  const typeId = types.some((x) => x.id === chosen) ? chosen : (types[0]?.id ?? "");
  const type = types.find((x) => x.id === typeId);
  const [from, setFrom] = useState(leave?.from ?? page.today);
  const [to, setTo] = useState(leave?.to ?? page.today);
  const [half, setHalf] = useState<"first" | "second" | null>(leave?.half ?? null);
  const [note, setNote] = useState(leave?.note ?? "");
  const [cancelling, setCancelling] = useState(false);

  const person = page.people.find((p) => p.staffId === who);
  const oneDay = from === to;
  const wanted = { staffId: who, typeId, from, to, half: type?.halfDays && oneDay ? half : null, ...(leave ? { leaveId: leave.id } : {}) };
  const ready = Boolean(who && typeId) && isoDate.test(from) && isoDate.test(to);
  const preview = trpc.staffAttendance.leave.preview.useQuery({ ...scope, ...wanted }, { enabled: ready, placeholderData: keepPreviousData, staleTime: 0 });
  const fresh = ready && preview.data && !preview.isPlaceholderData ? preview.data : null;

  const saveLeave = trpc.staffAttendance.leave.save.useMutation();
  const cancel = trpc.staffAttendance.leave.cancel.useMutation();
  const { pending, save } = useSave(onClose);

  if (cancelling && leave) {
    return (
      <DeskDialog
        title={t.cancelAsk(person?.name ?? "")}
        body={t.cancelAskSub}
        confirm={t.cancelLeave}
        dismiss={t.keep}
        danger
        pending={pending}
        onClose={() => setCancelling(false)}
        onSubmit={() => void save(() => cancel.mutateAsync({ ...scope, leaveId: leave.id }), t.cancelled)}
      />
    );
  }
  return (
    <DeskDialog
      wide
      title={leave ? t.change(person?.name ?? "") : t.title}
      body={leave ? t.changeSub : undefined}
      confirm={leave ? t.saveChange : t.saveNew}
      dismiss={leave ? c.close : undefined}
      aside={
        leave ? (
          <button type="button" className={cn(btn.ghost, "text-danger")} disabled={pending} onClick={() => setCancelling(true)}>
            {t.cancelLeave}
          </button>
        ) : null
      }
      pending={pending}
      disabled={!fresh || Boolean(fresh.problem)}
      onClose={onClose}
      onSubmit={() => void save(() => saveLeave.mutateAsync({ ...scope, ...wanted, note }), t.saved(person?.name ?? ""))}
    >
      {leave ? null : (
        <Field label={t.person}>
          <select className={inputClass} value={who} autoFocus={!staffId} onChange={(e) => setWho(e.target.value)}>
            <option value="" disabled>
              {t.pickPerson}
            </option>
            {here.map((p) => (
              <option key={p.staffId} value={p.staffId}>
                {p.name}
                {p.designation ? `, ${p.designation}` : ""}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label={t.type}>
        <select className={inputClass} value={typeId} onChange={(e) => setChosen(e.target.value)}>
          {types.map((x) => {
            const days = who ? left.find((l) => l.typeId === x.id)?.days : null;
            return (
              <option key={x.id} value={x.id}>
                {days === null || days === undefined ? x.name : t.typeLeft(x.name, num(days))}
              </option>
            );
          })}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t.from}>
          <input
            type="date"
            className={inputClass}
            min={page.startsOn}
            value={from}
            onChange={(e) => {
              // The last day follows the first, so a one-day leave is one click.
              if (to === from || to < e.target.value) setTo(e.target.value);
              setFrom(e.target.value);
            }}
          />
        </Field>
        <Field label={t.to}>
          <input type="date" className={inputClass} min={from || page.startsOn} value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
      </div>
      {type?.halfDays && oneDay ? (
        <div className="flex h-8 flex-wrap items-center gap-4 text-[13.5px]">
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={half !== null} onChange={(e) => setHalf(e.target.checked ? "second" : null)} />
            {t.half}
          </label>
          {half ? (
            <Seg
              label={t.which}
              value={half}
              options={[
                { value: "first", label: c.halfOff.first },
                { value: "second", label: c.halfOff.second },
              ]}
              onChange={setHalf}
            />
          ) : null}
        </div>
      ) : null}
      <Field label={t.note}>
        <input className={inputClass} maxLength={255} placeholder={t.notePlaceholder} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div aria-live="polite">
        {preview.error ? (
          <p className="text-[13px] text-danger">{c.failed}</p>
        ) : !ready ? null : !preview.data ? (
          <Skeleton className="h-24 w-full rounded-xl" />
        ) : (
          <Outcome data={preview.data} type={type} stale={preview.isPlaceholderData} clash={page.leaves.find((l) => l.id === preview.data?.clashId)} onOpen={onOpen} />
        )}
      </div>
    </DeskDialog>
  );
}

/** Long leave is fine here, unlike on the day page, because here it has its dates. */
function leaveTypes(types: LeaveType[], left: { typeId: string; days: number | null }[], current?: string) {
  const can = new Set(pickable(types, left, false, current).map((x) => x.id));
  return types.filter((x) => can.has(x.id) || (x.everyDay && !x.archived));
}

function Outcome({ data, type, stale, clash, onOpen }: { data: Preview; type?: LeaveType; stale: boolean; clash?: LeaveRow; onOpen: (leave: LeaveRow) => void }) {
  if (data.problem) {
    return (
      <div className={cn("text-[13px] text-danger", stale && "opacity-60")}>
        {data.problem}
        {clash ? (
          <button type="button" className={cn(btn.secSm, "mt-2 flex text-foreground")} onClick={() => onOpen(clash)}>
            {t.openClash}
          </button>
        ) : null}
      </div>
    );
  }
  const total = data.paid + data.unpaid;
  const split = type?.kind === "unpaid" ? `, ${t.allUnpaid}` : data.unpaid ? `: ${[data.paid ? c.leave.paid(data.paid) : "", c.leave.notPaid(data.unpaid)].filter(Boolean).join(", ")}` : "";
  const warn = data.unpaid > 0 && type?.kind !== "unpaid";
  const all = [...data.days.map((d) => ({ ...d, counted: true })), ...data.skipped.map((s) => ({ date: s.date, days: 0, paid: 0, counted: false }))].sort((a, b) => (a.date < b.date ? -1 : 1));
  const months = [...new Set(data.days.map((d) => d.date.slice(0, 7)))];
  const twoYears = data.days.some((d) => d.date.slice(5) < "04-01") && data.days.some((d) => d.date.slice(5) >= "04-01" && d.date.slice(0, 4) === data.days.at(-1)!.date.slice(0, 4)) && data.days[0]!.date.slice(5) < "04-01";
  return (
    <div className={cn("rounded-xl px-3.5 py-3 text-[13px] transition-opacity", warn ? "bg-caution-tint" : "bg-sunk", stale && "opacity-60")}>
      <p className="font-semibold">
        {t.total(total)}
        {split}
      </p>
      {warn && type ? <p className="mt-0.5">{data.paid ? t.onlyLeft(data.paid, type.name.toLowerCase()) : t.noneLeft(type.name.toLowerCase())}</p> : null}
      {all.length > 1 ? (
        <div className="mt-2 flex flex-wrap gap-1">
          {all.slice(0, CHIPS).map((d) => (
            <span
              key={d.date}
              className={cn(
                "rounded-md px-1.5 py-0.5 text-xs font-medium",
                !d.counted ? "text-faint line-through" : d.paid >= d.days ? "bg-card text-area-classes shadow-[inset_0_0_0_1px_rgb(79_70_229/0.3)]" : "bg-card text-danger shadow-[inset_0_0_0_1px_rgb(180_35_24/0.35)]",
              )}
            >
              {dayName(d.date)}
            </span>
          ))}
          {all.length > CHIPS ? <span className="px-1 py-0.5 text-xs text-muted-foreground">{t.moreDays(all.length - CHIPS)}</span> : null}
        </div>
      ) : null}
      <div className="mt-1.5 grid gap-0.5 text-muted-foreground empty:hidden">
        {data.skipped.length ? (
          <p>
            {t.skipped(
              data.skipped
                .slice(0, 4)
                .map((s) => `${dayShort(s.date)} (${s.name ?? (weekdayOf(s.date) === 0 ? c.weekdays[0] : t.dayOff)})`)
                .join(", "),
              Math.max(0, data.skipped.length - 4),
            )}
          </p>
        ) : null}
        {data.replacesAbsent ? <p className="text-foreground">{t.absentToLeave(data.replacesAbsent)}</p> : null}
        {data.replacesPresent ? <p className="text-caution">{t.presentToLeave(data.replacesPresent)}</p> : null}
        {months.length > 1 ? <p>{months.map((m) => `${monthName(m)}: ${num(data.days.filter((d) => d.date.startsWith(m)).reduce((n, d) => n + d.days, 0))}`).join(" · ")}</p> : null}
        {twoYears ? <p>{t.twoYears}</p> : null}
        {data.leftAfter !== null && !warn ? <p>{t.leftAfter(data.leftAfter)}</p> : null}
        {data.unpaid ? <p>{t.unpaidNote}</p> : null}
      </div>
    </div>
  );
}

/** One person's own figures: fewer or more days than usual, or days taken before mskool. */
export function BalanceDialog({ page, person, onClose }: { page: LeavePage; person: Person; onClose: () => void }) {
  const { scope } = useAttScope();
  const b = c.balance;
  const types = page.types.filter((x) => x.kind === "normal" && x.daysPerYear !== null && !x.archived);
  const typed = (typeId: string) => page.typed.find((x) => x.staffId === person.staffId && x.typeId === typeId);
  const [rows, setRows] = useState(() =>
    Object.fromEntries(types.map((x) => [x.id, { total: typed(x.id)?.allowance != null ? String(typed(x.id)!.allowance) : "", taken: typed(x.id)?.takenBefore ? String(typed(x.id)!.takenBefore) : "" }])),
  );
  const saveBalances = trpc.staffAttendance.leave.saveBalances.useMutation();
  const { pending, save } = useSave(onClose);
  const bad = Object.values(rows).some((r) => readDays(r.total) === null || readDays(r.taken) === null);
  const set = (id: string, part: { total?: string; taken?: string }) => setRows((was) => ({ ...was, [id]: { ...was[id]!, ...part } }));
  return (
    <DeskDialog
      title={b.title(person.name)}
      body={b.sub(dayFull(`${page.year}-04-01`), dayFull(`${page.year + 1}-03-31`))}
      confirm={c.save}
      pending={pending}
      disabled={bad}
      onClose={onClose}
      onSubmit={() =>
        void save(
          () =>
            saveBalances.mutateAsync({
              ...scope,
              year: page.year,
              rows: types.map((x) => {
                const total = readDays(rows[x.id]!.total);
                return { staffId: person.staffId, typeId: x.id, takenBefore: readDays(rows[x.id]!.taken) || 0, allowance: total === "" ? null : total };
              }),
            }),
          b.saved,
        )
      }
    >
      <table className="w-full text-[13.5px]">
        <thead>
          <tr className="text-left text-xs font-semibold text-muted-foreground">
            <th className="pb-1.5 font-semibold">{b.type}</th>
            <th className="w-32 pb-1.5 font-semibold">{b.total}</th>
            <th className="w-36 pb-1.5 pl-3 font-semibold">{b.taken}</th>
          </tr>
        </thead>
        <tbody>
          {types.map((x) => (
            <tr key={x.id}>
              <td className="py-1.5">
                <b className="block font-semibold">{x.name}</b>
                <span className="text-xs text-muted-foreground">{b.usual(num(x.daysPerYear!))}</span>
              </td>
              <td className="py-1.5">
                <DaysInput label={`${x.name}, ${b.total}`} value={rows[x.id]!.total} onChange={(total) => set(x.id, { total })} />
              </td>
              <td className="py-1.5 pl-3">
                <DaysInput label={`${x.name}, ${b.taken}`} value={rows[x.id]!.taken} onChange={(taken) => set(x.id, { taken })} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-muted-foreground">{b.note}</p>
    </DeskDialog>
  );
}

export function DaysInput({ value, onChange, label, className, ...rest }: { value: string; onChange: (v: string) => void; label: string; className?: string } & Omit<React.ComponentProps<"input">, "value" | "onChange">) {
  const bad = readDays(value) === null;
  return (
    <input
      {...rest}
      inputMode="decimal"
      autoComplete="off"
      aria-label={label}
      aria-invalid={bad || undefined}
      title={bad ? c.taken.bad : undefined}
      value={value}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => onChange(e.target.value)}
      className={cn(inputClass, "tabular-nums", bad && "border-danger focus:border-danger focus:ring-danger/15", className)}
    />
  );
}
