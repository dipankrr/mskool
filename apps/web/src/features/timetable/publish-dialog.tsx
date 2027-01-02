"use client";

import { AlertTriangleIcon, CalendarClockIcon, CheckIcon, CircleDashedIcon, ClockIcon, UserMinusIcon, UserPlusIcon, UserXIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Spinner } from "@/components/ui/spinner";
import { useAcademicsBase } from "@/features/academics/desk/data";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { publishCopy as c } from "./copy/publish";
import { clockAp, dayNames, useDesk } from "./desk";
import { dueRuns } from "./views-logic";
import { DeskDialog, Seg, btn, fmtDay, inputClass } from "./page-parts";
import { todayLocal, useTimetable } from "./use-timetable";

type Fact = { sectionId: string; subjectId: string; staffId: string };

/**
 * PUBLISH: what the timetable will do on the day it starts. Clashes stop it;
 * empty periods don't. Teaching is brought in step here, so new classes are
 * named and a teacher left without periods is asked about, never dropped.
 */
export function PublishDialog({ onClose }: { onClose: () => void }) {
  const model = useTimetable();
  const { bundle, save } = model;
  const { setDialog } = useDesk();
  const { yearArgs } = useAcademicsBase();
  const utils = trpc.useUtils();
  const { startDate, endDate } = bundle.session;
  const today = todayLocal();
  const [from, setFrom] = useState(today < startDate ? startDate : today > endDate ? endDate : today);
  const [saved, setSaved] = useState<boolean | null>(null);
  const [ending, setEnding] = useState<ReadonlySet<string>>(new Set());
  const [discarding, setDiscarding] = useState(false);

  // The server checks what it has, so it must have what is on screen.
  const [flush] = useState(() => save.flush);
  useEffect(() => void flush().then(setSaved), [flush]);

  const validDate = from >= startDate && from <= endDate;
  const query = trpc.timetable.publishCheck.useQuery({ ...yearArgs, effectiveFrom: from }, { enabled: saved === true && validDate, staleTime: 0, gcTime: 0 });
  const publish = trpc.timetable.publish.useMutation();
  const discard = trpc.timetable.discardDraft.useMutation();
  const cancel = trpc.timetable.cancelUpcoming.useMutation();
  const pending = publish.isPending || discard.isPending || cancel.isPending;
  const check = query.data;
  const upcoming = bundle.upcoming[0];
  const unstaffed = model.board.placed(model.board.dates.filter((d) => d <= from).at(-1) ?? model.board.dates[0]!).filter((l) => l.subjectId && !l.staffId).length;

  const run = async (work: () => Promise<unknown>, done: string) => {
    try {
      await work();
      onClose();
      await model.reload();
      toast.success(done);
    } catch (e) {
      toast.error(errorMessage(e));
      void query.refetch();
    }
  };
  const submit = () =>
    run(async () => {
      await publish.mutateAsync({ ...yearArgs, revision: save.revision, effectiveFrom: from, endAssignmentIds: (check?.left ?? []).filter((x) => ending.has(x.assignmentId)).map((x) => x.assignmentId) });
      // Publishing can assign and end teachers.
      void utils.assignment.invalidate();
    }, from <= today ? c.publishedNow : c.published(fmtDay(from)));

  const say = (f: Fact) => c.teaches(model.teacher(f.staffId)?.name ?? "", model.subject(f.subjectId)?.name ?? "", model.ownerName(f.sectionId));

  if (discarding) {
    return (
      <DeskDialog title={c.discard} body={c.discardAsk} confirm={c.discardYes} dismiss={c.discardNo} danger pending={pending} onClose={() => setDiscarding(false)} onSubmit={() => void run(() => discard.mutateAsync({ ...yearArgs, revision: save.revision }), c.discarded)} />
    );
  }

  return (
    <DeskDialog
      title={c.title}
      body={c.body}
      confirm={c.confirm}
      dismiss={c.notYet}
      wide
      pending={pending}
      disabled={!check || query.isFetching || check.clashes > 0 || check.blockers.length > 0}
      aside={bundle.live ? <button type="button" className={cn(btn.ghost, "text-danger")} disabled={pending || !saved} onClick={() => setDiscarding(true)}>{c.discard}</button> : null}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <label className="flex items-center justify-between gap-4 rounded-[12px] bg-sunk px-3.5 py-2.5">
        <span className="font-semibold">{c.startsOn}</span>
        <input type="date" className={cn(inputClass, "w-[170px]")} value={from} min={startDate} max={endDate} onChange={(e) => setFrom(e.target.value)} />
      </label>

      <div className="grid max-h-[46vh] overflow-y-auto" aria-live="polite">
        {saved === false ? <Line icon={<AlertTriangleIcon className="text-danger" />} title={c.saveFirst} /> : null}
        {query.error ? <Line icon={<AlertTriangleIcon className="text-danger" />} title={errorMessage(query.error)} /> : null}
        {saved !== false && !check && !query.error && validDate ? <div className="flex items-center gap-2.5 py-3 text-muted-foreground"><Spinner className="size-4" />{c.checking}</div> : null}
        {check ? (
          <>
            {check.clashes ? (
              <Line icon={<AlertTriangleIcon className="text-danger" />} title={c.clashes(check.clashes)} body={c.clashesBody} right={<button type="button" className={btn.secSm} onClick={() => setDialog({ kind: "clashes" })}>{c.showClashes}</button>} />
            ) : (
              <Line icon={<CheckIcon className="text-primary" />} title={c.noClashes} body={c.noClashesBody} />
            )}
            {check.blockers.map((b) => <Line key={b} icon={<AlertTriangleIcon className="text-danger" />} title={b} />)}
            {check.left.length ? (
              <Line icon={<UserMinusIcon className="text-caution" />} title={c.left} body={c.leftBody}>
                <More items={check.left} show={6}>
                  {(x) => (
                    <div key={x.assignmentId} className="flex items-center gap-3 py-1">
                      <span className="min-w-0 flex-1">{say(x)}</span>
                      <Seg
                        label={say(x)}
                        value={ending.has(x.assignmentId) ? "end" : "keep"}
                        options={[{ value: "keep", label: c.keep }, { value: "end", label: c.end }]}
                        onChange={(v) => setEnding((old) => new Set(v === "end" ? [...old, x.assignmentId] : [...old].filter((id) => id !== x.assignmentId)))}
                      />
                    </div>
                  )}
                </More>
              </Line>
            ) : null}
            {check.add.length ? (
              <Line icon={<UserPlusIcon className="text-primary" />} title={c.adds(check.add.length)} body={c.addsBody}>
                <More items={check.add} show={3}>{(x) => <div key={say(x)} className="py-0.5">{say(x)}</div>}</More>
              </Line>
            ) : null}
            {check.dueChanges.length ? (
              <Line icon={<ClockIcon className="text-caution" />} title={c.due(check.dueChanges.length)} body={c.dueBody}>
                <More items={check.dueChanges} show={4}>
                  {(x) => <div key={x.staffId} className="py-0.5">{c.dueLine(x.name, dueRuns(x.days).map((r) => c.dueWas(dayNames(r.weekdays), clockAp(minutes(r.after)), clockAp(minutes(r.before)))).join("; "))}</div>}
                </More>
              </Line>
            ) : null}
            {unstaffed ? <Line icon={<UserXIcon className="text-caution" />} title={c.unstaffed(unstaffed)} body={c.unstaffedBody} /> : null}
            {check.emptyPeriods || check.blankSectionIds.length ? (
              <Line
                icon={<CircleDashedIcon className="text-muted-foreground" />}
                title={check.emptyPeriods ? c.empty(check.emptyPeriods) : c.blank(names(check.blankSectionIds, model.ownerName), Math.max(0, check.blankSectionIds.length - 4))}
                body={check.emptyPeriods && check.blankSectionIds.length ? c.blank(names(check.blankSectionIds, model.ownerName), Math.max(0, check.blankSectionIds.length - 4)) : c.emptyBody}
              />
            ) : null}
            {check.idle.length ? (
              <Line icon={<UserMinusIcon className="text-muted-foreground" />} title={c.idle(check.idle.length)}>
                <More items={check.idle} show={3}>{(x) => <div key={x.assignmentId} className="py-0.5">{say(x)}</div>}</More>
              </Line>
            ) : null}
          </>
        ) : null}
        {upcoming ? (
          <Line
            icon={<CalendarClockIcon className="text-area-fees" />}
            title={c.waiting(fmtDay(upcoming.effectiveFrom))}
            body={c.replaces}
            right={<button type="button" className={btn.secSm} disabled={pending} onClick={() => void run(() => cancel.mutateAsync({ organizationId: yearArgs.organizationId, schoolId: yearArgs.schoolId, versionId: upcoming.id }), c.cancelled)}>{c.cancelIt}</button>}
          />
        ) : null}
      </div>
    </DeskDialog>
  );
}

const minutes = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const names = (ids: readonly string[], of: (id: string) => string) => ids.slice(0, 4).map(of).join(", ");

function Line({ icon, title, body, right, children }: { icon: ReactNode; title: string; body?: string; right?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex gap-3 border-b py-3 last:border-0 [&>svg]:mt-0.5 [&>svg]:size-[18px] [&>svg]:shrink-0">
      {icon}
      <div className="min-w-0 flex-1 text-[13.5px]">
        <b className="block font-semibold">{title}</b>
        {body ? <span className="text-muted-foreground">{body}</span> : null}
        {children ? <div className="mt-1.5">{children}</div> : null}
      </div>
      {right}
    </div>
  );
}

function More<T>({ items, show, children }: { items: readonly T[]; show: number; children: (item: T) => ReactNode }) {
  const [all, setAll] = useState(false);
  return (
    <>
      {(all ? items : items.slice(0, show)).map(children)}
      {items.length > show ? <button type="button" className={cn(btn.link, "mt-1")} onClick={() => setAll(!all)}>{all ? c.less : c.more(items.length - show)}</button> : null}
    </>
  );
}
