"use client";

import { PlusIcon, XIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { CopyBranch } from "@/components/copy-branch";
import { useAhead } from "@/hooks/use-ahead";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { StartTimesSetting } from "./start-times";
import { CheckInSetting } from "./check-in-setting";
import { num, staffAttCopy as c } from "./copy";
import { GROUPS, dayFull, useAttScope, useSave, type Group, type LeaveType, type SettingsPage } from "./data";
import { DaysInput } from "./leave-dialogs";
import { readDays } from "./logic";
import { AttendanceReady } from "./ready";
import { AttTabs, Card, ChoiceCards, DeskDialog, Failed, Field, PageHead, RowMenu, Seg, Skeleton, Tag, WeekPicker, btn, inputClass } from "./ui";

const t = c.settings;
type Open = { kind: "person"; staffId?: string } | { kind: "type"; type?: LeaveType } | { kind: "remove"; type: LeaveType };

export function StaffAttendanceSettingsPage() {
  return <AttendanceReady>{() => <SettingsLoader />}</AttendanceReady>;
}

function SettingsLoader() {
  const { scope, can } = useAttScope();
  const page = trpc.staffAttendance.settings.page.useQuery(scope);
  if (page.error && !page.data) return <Failed onRetry={() => void page.refetch()} />;
  return (
    <div className="pb-12">
      <PageHead title={t.title} sub={can.manage ? t.sub : t.readOnly} />
      <AttTabs on="settings" />
      {page.data ? <SettingsBody data={page.data} /> : <Skeleton className="h-[640px] w-full rounded-[14px]" />}
    </div>
  );
}

function Row({ id, title, sub, children }: { id?: string; title: string; sub: string; children: ReactNode }) {
  return (
    <section id={id} className="grid scroll-mt-20 gap-x-8 gap-y-3 border-b px-[18px] py-5 last:border-b-0 lg:grid-cols-[240px_1fr]">
      <div>
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="mt-1 text-[12.5px] text-muted-foreground">{sub}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function SettingsBody({ data: stored }: { data: SettingsPage }) {
  const { shown: data, showWhile } = useAhead(stored);
  const { scope, can } = useAttScope();
  const update = trpc.staffAttendance.settings.update.useMutation();
  const setWeek = trpc.staffAttendance.settings.setGroupWeek.useMutation();
  const setProfile = trpc.staffAttendance.settings.setProfile.useMutation();
  const archive = trpc.staffAttendance.settings.archiveType.useMutation();
  const others = trpc.staffAttendance.settings.copySources.useQuery(scope, { enabled: can.manage, staleTime: 60_000 });
  const copyFrom = trpc.staffAttendance.settings.copyFrom.useMutation();
  const [open, setOpen] = useState<Open | null>(null);
  const { pending, save } = useSave(() => setOpen(null));
  const locked = !can.manage || pending;

  // A link to one part (#start-times) arrives before the settings have loaded.
  useEffect(() => {
    const part = window.location.hash.slice(1);
    if (part) document.getElementById(part)?.scrollIntoView({ block: "start" });
  }, []);

  const changeWeek = (group: Group, weekdays: boolean[], day: number) => {
    if (!weekdays.some(Boolean)) return void toast.error(t.oneDay);
    void showWhile({ weeks: { ...data.weeks, [group]: weekdays } }, save(() => setWeek.mutateAsync({ ...scope, group, weekdays }), t.weekSaved(c.group[group], c.weekdays[day]!, weekdays[day]!)));
  };
  const own = data.people.filter((p) => p.week);
  const moved = data.people.filter((p) => p.groupChosen);
  const chip = (p: SettingsPage["people"][number], text: string, clear: { group: null } | { weekdays: null }) => (
    <span key={p.staffId} className="inline-flex h-[30px] items-center gap-1 rounded-lg bg-sunk pr-1 pl-2.5 text-[12.5px] shadow-[inset_0_0_0_1px_var(--border)]">
      <button type="button" className="outline-none enabled:hover:underline focus-visible:underline" disabled={!can.manage} onClick={() => setOpen({ kind: "person", staffId: p.staffId })}>
        <b className="font-semibold">{p.name}</b>, {text}
      </button>
      {can.manage ? (
        <button type="button" className="grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-foreground/5 [&_svg]:size-3.5" aria-label={`${t.removeType}: ${p.name}`} disabled={pending} onClick={() => void save(() => setProfile.mutateAsync({ ...scope, staffId: p.staffId, ...clear }), c.personForm.saved(p.name))}>
          <XIcon />
        </button>
      ) : null}
    </span>
  );
  const addPerson = can.manage ? (
    <button type="button" className={btn.secSm} onClick={() => setOpen({ kind: "person" })}>
      <PlusIcon />
      {t.addPerson}
    </button>
  ) : null;

  return (
    <>
      <Card>
        <Row title={c.checkIn.title} sub={c.checkIn.sub}>
          <CheckInSetting saved={data.checkIn} />
        </Row>

        <Row id="start-times" title={c.times.title} sub={c.times.sub}>
          <StartTimesSetting data={stored} />
        </Row>

        <Row title={t.week} sub={t.weekSub}>
          <div className="grid justify-items-start gap-2">
            {GROUPS.map((g) => (
              <div key={g} className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="w-28 text-[13.5px] font-semibold">{c.group[g]}</span>
                <WeekPicker label={c.group[g]} days={data.weeks[g]} disabled={locked} onChange={(next, day) => changeWeek(g, next, day)} />
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-[13.5px]">
            <span className="text-muted-foreground">{t.own}</span>
            {own.length
              ? own.map((p) =>
                  chip(
                    p,
                    t.ownOff(
                      p.week!
                        .map((on, i) => (on ? "" : c.weekdays[i]))
                        .filter(Boolean)
                        .join(", "),
                    ),
                    { weekdays: null },
                  ),
                )
              : t.ownNobody}
            {addPerson}
          </div>
        </Row>

        <Row title={t.groups} sub={t.groupsSub}>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13.5px]">
            {GROUPS.map((g) => (
              <span key={g} className="flex items-center gap-1.5">
                <Tag tone="neu" className={g === "teaching" ? "bg-[#F1ECFD] text-[#6941C6]" : "bg-area-students-tint text-area-students"}>
                  {c.groupShort[g]}
                </Tag>
                {c.people(data.people.filter((p) => p.group === g).length)}
              </span>
            ))}
          </p>
          <p className="mt-2 text-[12.5px] text-muted-foreground">{t.groupsNote}</p>
          {moved.length ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[13.5px]">
              <span className="text-muted-foreground">{t.moved}</span>
              {moved.map((p) => chip(p, c.groupShort[p.group].toLowerCase(), { group: null }))}
            </div>
          ) : null}
        </Row>

        <Row id="leave-types" title={t.types} sub={t.typesSub}>
          <LeaveTypes types={data.types} canManage={can.manage} onOpen={setOpen} />
          <div className="mt-3 empty:hidden">
            <CopyBranch branches={others.data} body={c.copyBranch.body} pending={pending} onCopy={async (fromSchoolId) => Boolean(await save(() => copyFrom.mutateAsync({ ...scope, fromSchoolId }), c.copyBranch.done))} />
          </div>
        </Row>

        <Row title={t.sandwich} sub={t.sandwichSub}>
          <ChoiceCards
            label={t.sandwich}
            className="sm:grid-cols-2"
            disabled={locked}
            value={data.countDaysOffInLeave ? "yes" : "no"}
            options={[
              { value: "no", title: t.sandwichNo, sub: t.sandwichNoSub },
              { value: "yes", title: t.sandwichYes, sub: t.sandwichYesSub },
            ]}
            onChange={(v) => void showWhile({ countDaysOffInLeave: v === "yes" }, save(() => update.mutateAsync({ ...scope, countDaysOffInLeave: v === "yes" }), t.saved))}
          />
          <p className="mt-2 text-[12.5px] text-muted-foreground">{t.sandwichNote}</p>
        </Row>

        <Row title={t.worked} sub={t.workedSub}>
          <ChoiceCards
            label={t.worked}
            className="sm:grid-cols-3"
            disabled={locked}
            value={data.dayOffChoice}
            options={(["pay", "off", "note"] as const).map((v) => ({ value: v, title: c.choice[v], sub: t.choiceSub[v] }))}
            onChange={(dayOffChoice) => void showWhile({ dayOffChoice }, save(() => update.mutateAsync({ ...scope, dayOffChoice }), t.saved))}
          />
        </Row>

        <Row title={t.startsOn} sub={t.startsOnSub}>
          {can.manage ? (
            <StartsOn key={data.startsOn} data={data} pending={pending} onSave={(startsOn) => void save(() => update.mutateAsync({ ...scope, startsOn }), t.saved)} />
          ) : (
            <p className="text-[13.5px] font-semibold">{dayFull(data.startsOn)}</p>
          )}
        </Row>
      </Card>

      {open?.kind === "person" ? <PersonDialog data={data} staffId={open.staffId} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "type" ? <TypeDialog type={open.type} onClose={() => setOpen(null)} /> : null}
      {open?.kind === "remove" ? (
        <DeskDialog
          title={t.removeAsk(open.type.name)}
          body={t.removeAskSub}
          confirm={t.removeType}
          danger
          pending={pending}
          onClose={() => setOpen(null)}
          onSubmit={() => void save(() => archive.mutateAsync({ ...scope, id: open.type.id }), t.removed(open.type.name))}
        />
      ) : null}
    </>
  );
}

function StartsOn({ data, pending, onSave }: { data: SettingsPage; pending: boolean; onSave: (startsOn: string) => void }) {
  const [value, setValue] = useState(data.startsOn);
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <input type="date" aria-label={t.startsOn} className={cn(inputClass, "w-48")} max={data.canMoveStart ? undefined : data.startsOn} value={value} onChange={(e) => setValue(e.target.value)} />
        {value && value !== data.startsOn ? (
          <button type="button" className={btn.pri} disabled={pending} onClick={() => onSave(value)}>
            {c.save}
          </button>
        ) : null}
      </div>
      {data.canMoveStart ? null : <p className="mt-2 text-[12.5px] text-muted-foreground">{t.startLocked}</p>}
    </>
  );
}

function LeaveTypes({ types, canManage, onOpen }: { types: LeaveType[]; canManage: boolean; onOpen: (o: Open) => void }) {
  const head = "border-b pr-4 pb-2 text-left text-xs font-semibold whitespace-nowrap text-muted-foreground";
  const cell = "border-b py-2.5 pr-4";
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] border-separate border-spacing-0 text-[13.5px]">
          <thead>
            <tr>
              <th className={head}>{t.cols.name}</th>
              <th className={head}>{t.cols.days}</th>
              <th className={head}>{t.cols.paid}</th>
              <th className={head}>{t.cols.half}</th>
              <th className={head}>{t.cols.end}</th>
              <th className={head} />
            </tr>
          </thead>
          <tbody>
            {types.map((x) => (
              <tr key={x.id}>
                <td className={cell}>
                  <b className="block font-semibold">{x.name}</b>
                  {x.everyDay || x.kind === "earned" ? <span className="text-xs text-muted-foreground">{x.everyDay ? t.everyDay : t.earned}</span> : null}
                </td>
                <td className={cn(cell, "tabular-nums", x.daysPerYear === null && "text-faint")}>{x.daysPerYear === null ? t.noLimit : num(x.daysPerYear)}</td>
                <td className={cell}>
                  <Tag tone={x.kind === "unpaid" ? "cri" : "pos"}>{x.kind === "unpaid" ? t.unpaidTag : t.paidTag}</Tag>
                </td>
                <td className={cell}>{x.halfDays ? t.yes : t.no}</td>
                <td className={cn(cell, "text-muted-foreground")}>{x.kind === "earned" ? t.stays : x.daysPerYear === null || x.everyDay ? c.none : x.carryLimit ? t.carries(num(x.carryLimit)) : t.lapses}</td>
                <td className={cn(cell, "pr-0 text-right")}>
                  <RowMenu
                    items={
                      canManage
                        ? [{ label: t.changeType, onClick: () => onOpen({ kind: "type", type: x }) }, x.kind !== "earned" && { label: t.removeType, danger: true, onClick: () => onOpen({ kind: "remove", type: x }) }]
                        : []
                    }
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canManage ? (
        <button type="button" className={cn(btn.secSm, "mt-3")} onClick={() => onOpen({ kind: "type" })}>
          <PlusIcon />
          {t.addType}
        </button>
      ) : null}
    </>
  );
}

/** Someone in another group than "Teaches classes" says, or with working days of their own. */
function PersonDialog({ data, staffId, onClose }: { data: SettingsPage; staffId?: string; onClose: () => void }) {
  const { scope } = useAttScope();
  const p = c.personForm;
  const [id, setId] = useState(staffId ?? "");
  const person = data.people.find((x) => x.staffId === id);
  return (
    <PersonForm key={id} person={person} data={data} scope={scope} onClose={onClose}>
      {staffId ? null : (
        <Field label={p.person}>
          <select className={inputClass} autoFocus value={id} onChange={(e) => setId(e.target.value)}>
            <option value="" disabled>
              {p.pick}
            </option>
            {data.people.map((x) => (
              <option key={x.staffId} value={x.staffId}>
                {x.name}
                {x.designation ? `, ${x.designation}` : ""}
              </option>
            ))}
          </select>
        </Field>
      )}
    </PersonForm>
  );
}

function PersonForm({ person, data, scope, children, onClose }: { person?: SettingsPage["people"][number]; data: SettingsPage; scope: ReturnType<typeof useAttScope>["scope"]; children: ReactNode; onClose: () => void }) {
  const p = c.personForm;
  const setProfile = trpc.staffAttendance.settings.setProfile.useMutation();
  const { pending, save } = useSave(onClose);
  const [group, setGroup] = useState<Group>(person?.group ?? "teaching");
  const [week, setWeek] = useState<boolean[] | null>(person?.week ?? null);
  const groupMoved = person ? group !== person.group : false;
  const changed = groupMoved || JSON.stringify(week) !== JSON.stringify(person?.week ?? null);
  return (
    <DeskDialog
      title={person ? person.name : p.title}
      body={p.sub}
      confirm={c.save}
      pending={pending}
      disabled={!person || !changed || Boolean(week && !week.some(Boolean))}
      onClose={onClose}
      onSubmit={() => {
        if (!person) return;
        // Someone who was moved and goes back follows "Teaches classes" again.
        const next = groupMoved ? (person.groupChosen ? null : group) : undefined;
        void save(() => setProfile.mutateAsync({ ...scope, staffId: person.staffId, ...(next === undefined ? {} : { group: next }), weekdays: week }), p.saved(person.name));
      }}
    >
      {children}
      {person ? (
        <>
          <div className="grid justify-items-start gap-1.5">
            <span className="text-[13px] font-semibold">{p.group}</span>
            <Seg label={p.group} value={group} options={GROUPS.map((g) => ({ value: g, label: c.group[g] }))} onChange={setGroup} />
          </div>
          <div className="grid justify-items-start gap-2">
            <span className="text-[13px] font-semibold">{p.week}</span>
            <Seg
              label={p.week}
              value={week ? "own" : "same"}
              options={[
                { value: "same", label: p.same },
                { value: "own", label: p.ownWeek },
              ]}
              onChange={(v) => setWeek(v === "own" ? (person.week ?? data.weeks[group]) : null)}
            />
            <WeekPicker label={p.week} days={week ?? data.weeks[group]} disabled={!week} onChange={(next) => setWeek(next)} />
          </div>
        </>
      ) : null}
    </DeskDialog>
  );
}

function TypeDialog({ type, onClose }: { type?: LeaveType; onClose: () => void }) {
  const { scope } = useAttScope();
  const f = c.typeForm;
  const saveType = trpc.staffAttendance.settings.saveType.useMutation();
  const { pending, save } = useSave(onClose);
  const [name, setName] = useState(type?.name ?? "");
  const [paid, setPaid] = useState(type ? type.kind !== "unpaid" : true);
  const [days, setDays] = useState(type ? (type.daysPerYear === null ? "" : String(type.daysPerYear)) : "5");
  const [halfDays, setHalfDays] = useState(type?.halfDays ?? true);
  const [everyDay, setEveryDay] = useState(type?.everyDay ?? false);
  const [carry, setCarry] = useState(type?.carryLimit ? String(type.carryLimit) : "");
  const hasDays = type ? type.kind === "normal" : paid;
  const perYear = readDays(days);
  const most = readDays(carry);
  const carries = hasDays && !everyDay && typeof perYear === "number" && perYear > 0;
  const tick = (label: string, on: boolean, set: (v: boolean) => void, hint?: string) => (
    <label className="flex cursor-pointer items-start gap-2 text-[13.5px]">
      <input type="checkbox" className="mt-0.5 size-4 accent-[var(--primary)]" checked={on} onChange={(e) => set(e.target.checked)} />
      <span>
        {label}
        {hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}
      </span>
    </label>
  );
  return (
    <DeskDialog
      title={type ? f.change(type.name) : f.add}
      body={type && hasDays ? f.changeSub : undefined}
      confirm={type ? f.save : f.addGo}
      pending={pending}
      disabled={name.trim().length < 2 || (hasDays && perYear === null) || (carries && most === null)}
      onClose={onClose}
      onSubmit={() =>
        void save(
          () =>
            saveType.mutateAsync({
              ...scope,
              ...(type ? { id: type.id } : {}),
              name: name.trim(),
              paid,
              daysPerYear: hasDays && typeof perYear === "number" ? perYear : null,
              halfDays: halfDays && !everyDay,
              everyDay: hasDays && everyDay,
              carryLimit: carries && typeof most === "number" ? most : 0,
            }),
          type ? c.settings.saved : f.added(name.trim()),
        )
      }
    >
      <Field label={f.name}>
        <input className={inputClass} autoFocus maxLength={40} placeholder={f.namePlaceholder} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      {type ? null : (
        <div className="grid justify-items-start gap-1.5">
          <span className="text-[13px] font-semibold">{f.pay}</span>
          <Seg
            label={f.pay}
            value={paid ? "paid" : "unpaid"}
            options={[
              { value: "paid", label: t.paidTag },
              { value: "unpaid", label: t.unpaidTag },
            ]}
            onChange={(v) => setPaid(v === "paid")}
          />
        </div>
      )}
      {hasDays ? (
        <Field label={f.days} hint={f.daysHint} error={perYear === null ? f.badDays : null}>
          <DaysInput label={f.days} className="w-28" value={days} onChange={setDays} />
        </Field>
      ) : null}
      {hasDays ? tick(f.everyDay, everyDay, setEveryDay, f.everyDayHint) : null}
      {everyDay ? null : tick(f.half, halfDays, setHalfDays)}
      {carries ? (
        <div className="grid justify-items-start gap-1.5">
          <span className="text-[13px] font-semibold">{f.end}</span>
          <div className="flex items-center gap-3 text-[13.5px]">
            <Seg
              label={f.end}
              value={carry ? "carry" : "lapse"}
              options={[
                { value: "lapse", label: f.lapse },
                { value: "carry", label: f.carry },
              ]}
              onChange={(v) => setCarry(v === "carry" ? String(Math.min(5, Number(perYear))) : "")}
            />
            {carry ? (
              <>
                <span className="text-muted-foreground">{f.carryMost}</span>
                <DaysInput label={f.carryMost} className="w-20" value={carry} onChange={setCarry} />
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </DeskDialog>
  );
}
