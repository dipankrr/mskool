"use client";

import { CheckIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { metres, staffAttCopy as c } from "./copy";
import { clock, jobLine, timeOf, useAttScope, useSave, type CheckIn, type DayPerson, type LeaveType } from "./data";
import { describe } from "./logic";
import { Card, DeskDialog, Field, PersonCell, Tag, btn, inputClass } from "./ui";

/** The parts of a day when staff check in on their own phones (ADR-090): what waits, and who is in. */
const t = c.phones;

const oddOf = (x: CheckIn) => x.reasons.map((r) => t.reason[r](metres(x.distance), x.phoneOwner));

export function Section({ title, meta, action, children }: { title: string; meta?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Card className="mb-3.5 overflow-hidden">
      <div className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 border-b px-[18px] py-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {meta ? <span className="text-[12.5px] text-muted-foreground">{meta}</span> : null}
        {action ? <span className="ml-auto flex gap-1.5">{action}</span> : null}
      </div>
      <div className="divide-y">{children}</div>
    </Card>
  );
}

const line = "grid min-h-14 items-center gap-x-3.5 gap-y-1.5 px-[18px] py-2 lg:grid-cols-[214px_168px_1fr_auto]";

function When({ checkIn }: { checkIn: CheckIn | null }) {
  if (!checkIn || checkIn.state === "refused") return <span className="text-[12.5px] text-muted-foreground">{t.byOffice}</span>;
  return (
    <span className="text-[13.5px]">
      <b className="mr-2 font-semibold tabular-nums">{timeOf(checkIn.at)}</b>
      <span className="text-[12.5px] text-muted-foreground">{[metres(checkIn.distance), checkIn.state === "waiting" && checkIn.lateMinutes ? t.late(checkIn.lateMinutes) : null, checkIn.lateMinutes && checkIn.due ? t.due(clock(checkIn.due.at)) : null].filter(Boolean).join(", ")}</span>
    </span>
  );
}

/** Check-ins waiting for an answer, the odd ones first. Nothing counts until it has one (K4, K14). */
export function ToCheck({ people, auto, worked }: { people: readonly DayPerson[]; auto: boolean; worked: string }) {
  const { scope, can } = useAttScope();
  const approve = trpc.staffAttendance.checkIns.approve.useMutation();
  const { pending, save } = useSave();
  const [refusing, setRefusing] = useState<DayPerson | null>(null);
  if (!people.length) return null;
  const odd = people.filter((p) => p.checkIn!.reasons.length);
  const right = people.filter((p) => !p.checkIn!.reasons.length);
  const yes = (who: readonly DayPerson[]) =>
    void save(
      () => approve.mutateAsync({ ...scope, ids: who.map((p) => p.checkIn!.id) }),
      (r) => t.approved(r.approved, who.length === 1 ? who[0]!.name : null),
    );
  const noteOf = (x: CheckIn) => {
    const has = (r: CheckIn["reasons"][number]) => x.reasons.includes(r);
    if (has("new_phone")) return t.newPhoneNote;
    if (has("shared_phone")) return t.sharedNote;
    if (has("day_off")) return t.offNote(worked);
    if (has("on_leave")) return t.leaveNote;
    return null;
  };
  return (
    <>
      <Section
        title={t.toCheck}
        meta={auto ? t.toCheckAuto : t.toCheckOffice}
        action={
          can.mark && right.length > 1 ? (
            <button type="button" className={cn(btn.pri, "h-[30px] px-2.5 text-[12.5px]")} disabled={pending} onClick={() => yes(right)}>
              <CheckIcon />
              {t.approveRight(right.length)}
            </button>
          ) : null
        }
      >
        {[...odd, ...right].map((p) => {
          const x = p.checkIn!;
          return (
            <div key={p.staffId} className={cn(line, x.reasons.length && "bg-[#FFFDF6]")}>
              <PersonCell person={p} sub={jobLine(p)} />
              <When checkIn={x} />
              <div className="flex min-w-0 flex-wrap items-center gap-2 text-[12.5px] text-muted-foreground">
                {oddOf(x).map((r) => (
                  <Tag key={r} tone="cau">
                    {r}
                  </Tag>
                ))}
                {x.note ? <span className="text-ink-2">{`"${x.note}"`}</span> : null}
                {noteOf(x) ? <span>{noteOf(x)}</span> : null}
              </div>
              {can.mark ? (
                <span className="flex gap-1.5">
                  <button type="button" className={btn.ghostSm} disabled={pending} aria-label={`${t.no}: ${p.name}`} onClick={() => setRefusing(p)}>
                    {t.no}
                  </button>
                  <button type="button" className={btn.secSm} disabled={pending} aria-label={`${t.yes}: ${p.name}`} onClick={() => yes([p])}>
                    <CheckIcon />
                    {t.yes}
                  </button>
                </span>
              ) : null}
            </div>
          );
        })}
      </Section>
      {refusing ? <RefuseDialog person={refusing} onClose={() => setRefusing(null)} /> : null}
    </>
  );
}

/** Saying no needs a reason, because the person reads it (K14). */
function RefuseDialog({ person, onClose }: { person: DayPerson; onClose: () => void }) {
  const { scope } = useAttScope();
  const refuse = trpc.staffAttendance.checkIns.refuse.useMutation();
  const { pending, save } = useSave(onClose);
  const x = person.checkIn!;
  const [why, setWhy] = useState<string>(x.reasons.includes("new_phone") || x.reasons.includes("shared_phone") ? t.whys[0] : x.reasons.includes("far") ? t.whys[1] : "");
  return (
    <DeskDialog
      title={t.refuseTitle(person.name)}
      body={t.refuseSub}
      confirm={t.no}
      pending={pending}
      disabled={why.trim().length < 2}
      onClose={onClose}
      onSubmit={() => void save(() => refuse.mutateAsync({ ...scope, id: x.id, reason: why.trim() }), t.refused(person.name))}
    >
      <Field label={t.why}>
        <input className={inputClass} autoFocus maxLength={255} value={why} onChange={(e) => setWhy(e.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-1.5">
        {t.whys.map((w) => (
          <button key={w} type="button" className={btn.secSm} onClick={() => setWhy(w)}>
            {w}
          </button>
        ))}
      </div>
    </DeskDialog>
  );
}

const TONE: Partial<Record<DayPerson["state"]["kind"], "pos" | "cau" | "cri" | "info">> = { present: "pos", on_duty: "pos", late: "cau", half: "cau", absent: "cri", worked_off: "info" };

/** Someone already marked: when they came, what it counts as, and a way to correct it. */
export function MarkedLine({ person: p, types, onChange }: { person: DayPerson; types: LeaveType[]; onChange: (() => void) | null }) {
  return (
    <div className={line}>
      <PersonCell person={p} sub={jobLine(p)} />
      {p.state.kind === "leave" ? <span /> : <When checkIn={p.checkIn} />}
      <span>
        {p.state.kind === "leave" ? (
          <Tag tone="neu" className="bg-area-classes-tint text-area-classes">
            {describe(p.state, types)}
          </Tag>
        ) : (
          <Tag tone={TONE[p.state.kind] ?? "neu"}>{describe(p.state, types)}</Tag>
        )}
      </span>
      {onChange ? (
        <button type="button" className={btn.ghostSm} aria-label={`${t.change}: ${p.name}`} onClick={onChange}>
          {t.change}
        </button>
      ) : null}
    </div>
  );
}
