"use client";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterInputs } from "@trpc/server";
import Link from "@/components/link";
import { useState, type ReactNode } from "react";

import { CopyBranch } from "@/components/copy-branch";
import { useActiveContext } from "@/features/session/active-context";
import { roleLabel } from "@/features/staff/desk/roles-meta";
import { useAhead } from "@/hooks/use-ahead";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { longDate, monthLong, monthLongYear, rupees, usePayrollScope, useSave, type PayWay } from "./data";
import { dueDate, shiftMonth } from "./logic";
import { PayrollReady, type ReadyInfo } from "./ready";
import { Card, Choice, DeskDialog, Face, PageHead, Skeleton, btn, inputClass } from "./ui";

const t = c.settings;

export function PaySettingsPage() {
  return <PayrollReady>{(info) => <SettingsBody info={info} />}</PayrollReady>;
}

function Row({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <section className="grid gap-x-8 gap-y-3 border-b px-[18px] py-5 last:border-b-0 lg:grid-cols-[230px_1fr]">
      <div>
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="mt-1 text-[12.5px] text-muted-foreground">{sub}</p>
      </div>
      <div>{children}</div>
    </section>
  );
}

function SettingsBody({ info }: { info: ReadyInfo }) {
  const { scope, branchLabel, can } = usePayrollScope();
  const { has } = useActiveContext();
  const access = trpc.payroll.access.useQuery(scope);
  const update = trpc.payroll.updateSettings.useMutation();
  const others = trpc.payroll.copySources.useQuery(scope, { enabled: can.manage, staleTime: 60_000 });
  const copyFrom = trpc.payroll.copySettingsFrom.useMutation();
  const { pending, save } = useSave(() => undefined);
  const { firstMonth, dueDay, way, nextWay } = info.settings;
  const [to, setTo] = useState<PayWay | null>(null);
  const full = way === "full" || nextWay?.way === "full";
  /** The first month whose pay would be added by itself. */
  const tracked = nextWay?.way === "track" ? nextWay.month : info.nextMonth.month;
  const locked = !can.manage || pending;
  const change = (part: SettingsChange) => save(() => update.mutateAsync({ ...scope, ...part }), t.saved);
  const [day, setDay] = useState(dueDay);
  const thisMonth = info.today.slice(0, 7);

  return (
    <div className="pb-12">
      <PageHead title={t.title} sub={branchLabel || t.sub} />
      <Card>
        <Row title={t.how} sub={t.howSub}>
          <div role="radiogroup" aria-label={t.how} className="grid gap-3 sm:grid-cols-2">
            {(["track", "full"] as const).map((v) => (
              <Choice key={v} on={v === way} title={t[v]} sub={t[`${v}Sub`]} disabled={locked || Boolean(nextWay)} onPick={() => setTo(v)} />
            ))}
          </div>
          {nextWay ? (
            <p className="mt-3 flex flex-wrap items-center gap-2 rounded-[10px] bg-area-classes-tint px-4 py-2 text-[13px]">
              {t.nextWay(t[nextWay.way], monthLongYear(nextWay.month))}
              {can.manage ? (
                <button type="button" className={btn.link} disabled={pending} onClick={() => void change({ way })}>
                  {t.undoWay}
                </button>
              ) : null}
            </p>
          ) : null}
        </Row>

        {full ? <FullRows info={info} locked={locked} change={change} /> : null}

        {way === "full" && !nextWay ? null : (
        <Row title={t.day} sub={t.daySub}>
          <div className="flex flex-wrap items-center gap-3">
            <select className={cn(inputClass, "w-20")} aria-label={t.dayLabel} value={day} disabled={!can.manage} onChange={(e) => setDay(Number(e.target.value))}>
              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <span className="text-[13.5px]">{t.dayOf}</span>
            {day !== dueDay ? (
              <button type="button" className={btn.pri} disabled={pending} onClick={() => void save(() => update.mutateAsync({ ...scope, dueDay: day }), t.saved)}>
                {c.save}
              </button>
            ) : null}
          </div>
          <p className="mt-2 text-[12.5px] text-muted-foreground">
            {t.dayExample(monthLong(tracked), longDate(dueDate(tracked, day)))} {info.latestMonth ? t.dayNote : null}
          </p>
        </Row>
        )}

        <Row title={t.first} sub={t.firstSub}>
          {info.latestMonth || !can.manage ? (
            <p className="text-[13.5px]">{t.firstLocked(monthLongYear(firstMonth))}</p>
          ) : (
            <select className={cn(inputClass, "w-56")} aria-label={t.first} value={firstMonth} disabled={pending} onChange={(e) => void save(() => update.mutateAsync({ ...scope, firstMonth: e.target.value }), t.saved)}>
              {[...new Set([firstMonth, shiftMonth(thisMonth, -1), thisMonth, shiftMonth(thisMonth, 1)])].sort().map((m) => (
                <option key={m} value={m}>
                  {monthLongYear(m)}
                </option>
              ))}
            </select>
          )}
        </Row>

        {others.data?.length ? (
          <Row title={c.copyBranch.title} sub={c.copyBranch.sub}>
            <CopyBranch
              branches={others.data}
              body={c.copyBranch.body}
              pending={pending}
              onCopy={async (fromSchoolId) => {
                let done = false;
                await save(async () => {
                  await copyFrom.mutateAsync({ ...scope, fromSchoolId });
                  done = true;
                }, c.copyBranch.done);
                return done;
              }}
            />
          </Row>
        ) : null}

        <Row title={t.cuts} sub={t.cutsSub}>
          <p className="max-w-[68ch] text-[13.5px] text-ink-2">{t.cutsBody}</p>
        </Row>

        <Row title={t.who} sub={t.whoSub}>
          {access.data ? (
            <ul>
              {access.data.map((a) => (
                <li key={`${a.name}|${a.role}`} className="flex items-center gap-3 border-b py-2.5 first:pt-0">
                  <Face name={a.name} seed={a.name} size={30} />
                  <span className="w-52 min-w-0">
                    <b className="block truncate text-[13.5px] font-semibold">{a.name}</b>
                    <span className="block truncate text-xs text-muted-foreground">{roleLabel(a.role)}</span>
                  </span>
                  <span className="text-[13px] text-muted-foreground">
                    {a.role === "org_admin" ? t.everything : (["read", "manage", "pay"] as const).filter((k) => a[k]).map((k) => t.can[k]).join(", ")}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Skeleton className="h-20 w-full" />
          )}
          <p className="mt-3 text-[12.5px] text-muted-foreground">
            {t.whoNote}{" "}
            {has("role_permission:read") ? (
              <Link href="/roles" className={btn.link}>
                {t.whoLink}
              </Link>
            ) : null}
          </p>
        </Row>
      </Card>
      {to ? <SwitchDialog to={to} from={info.settings.wayChangesFrom} onClose={() => setTo(null)} /> : null}
    </div>
  );
}

type SettingsChange = Omit<inferRouterInputs<AppRouter>["payroll"]["updateSettings"], "organizationId" | "schoolId">;

/** Changing the way is a decision about the coming months, so it says which ones first. */
function SwitchDialog({ to, from, onClose }: { to: PayWay; from: string; onClose: () => void }) {
  const { scope } = usePayrollScope();
  const update = trpc.payroll.updateSettings.useMutation();
  const { pending, save } = useSave(onClose);
  return (
    <DeskDialog
      title={t.switchTitle[to](monthLong(from))}
      body={t.switchBody[to]}
      confirm={t.switchSave}
      pending={pending}
      onClose={onClose}
      onSubmit={() => void save(() => update.mutateAsync({ ...scope, way: to }), t.switched(monthLongYear(from)))}
    />
  );
}

const EXAMPLE = 30_000;
const each = (days: number) => rupees(`${Math.round(EXAMPLE / days)}.00`);

/** What only matters once unpaid days change the pay. */
function FullRows({ info, locked, change: save }: { info: ReadyInfo; locked: boolean; change: (part: SettingsChange) => Promise<unknown> }) {
  const { shown, showWhile } = useAhead(info.settings);
  const { dayBasis, unpaidFrom, unusedLeaveTypeId } = shown;
  const change = (part: Pick<SettingsChange, "dayBasis" | "unpaidFrom" | "unusedLeaveTypeId">) => void showWhile(part, save(part));
  const types = info.payOutTypes;
  const basis = [
    ["month", t.basisMonth, t.basisMonthSub(each(30))],
    ["fixed_30", t.basis30, t.basis30Sub(each(30))],
    ["fixed_26", t.basis26, t.basis26Sub(each(26))],
  ] as const;
  return (
    <>
      <Row title={t.from} sub={t.fromSub}>
        <div role="radiogroup" aria-label={t.from} className="grid gap-3 sm:grid-cols-2">
          <Choice on={unpaidFrom === "attendance"} title={t.fromAttendance} sub={info.attendanceOn ? t.fromAttendanceSub : t.fromNotStarted} disabled={locked || !info.attendanceOn} onPick={() => change({ unpaidFrom: "attendance" })}>
            {info.attendanceOn ? null : (
              <Link href="/staff/attendance" className={cn(btn.link, "mb-3 ml-11 inline-block text-[12.5px]")}>
                {t.fromStart}
              </Link>
            )}
          </Choice>
          <Choice on={unpaidFrom === "typed"} title={t.fromTyped} sub={t.fromTypedSub} disabled={locked} onPick={() => change({ unpaidFrom: "typed" })} />
        </div>
      </Row>
      <Row title={t.basis} sub={t.basisSub}>
        <div role="radiogroup" aria-label={t.basis} className="grid gap-3 lg:grid-cols-3">
          {basis.map(([value, title, sub]) => (
            <Choice key={value} on={value === dayBasis} title={title} sub={sub} disabled={locked} onPick={() => change({ dayBasis: value })} />
          ))}
        </div>
        <p className="mt-3 max-w-[72ch] text-[12.5px] text-muted-foreground">{t.basisNote}</p>
        {info.settings.way === "full" ? <p className="mt-1 text-[12.5px] text-muted-foreground">{t.draftMoves(monthLong(info.nextMonth.month))}</p> : null}
      </Row>
      {types.length && unpaidFrom === "attendance" ? (
        <Row title={t.unused} sub={t.unusedSub}>
          <div role="radiogroup" aria-label={t.unused} className="grid gap-3 sm:grid-cols-2">
            <Choice on={!unusedLeaveTypeId} title={t.unusedNo} sub={t.unusedNoSub} disabled={locked} onPick={() => change({ unusedLeaveTypeId: null })} />
            <Choice on={Boolean(unusedLeaveTypeId)} title={t.unusedYes} sub={t.unusedYesSub} disabled={locked} onPick={() => change({ unusedLeaveTypeId: types[0]!.id })}>
              {unusedLeaveTypeId && types.length > 1 ? (
                <label className="mb-3 ml-11 flex items-center gap-2 text-[12.5px]">
                  {t.unusedWhich}
                  <select className={cn(inputClass, "h-8 w-44")} value={unusedLeaveTypeId} disabled={locked} onChange={(e) => change({ unusedLeaveTypeId: e.target.value })}>
                    {types.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </Choice>
          </div>
        </Row>
      ) : null}
    </>
  );
}
