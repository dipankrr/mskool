"use client";

import { ExternalLinkIcon } from "lucide-react";
import { useState } from "react";

import { useAhead } from "@/hooks/use-ahead";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { staffAttCopy as c } from "./copy";
import { GROUPS, clock, useAttScope, useSave, type SettingsPage } from "./data";
import { addMinutes, parsePlace } from "./logic";
import { ChoiceCards, Field, Switch, btn, inputClass } from "./ui";

type Saved = SettingsPage["checkIn"];
const t = c.checkIn;
const RADII = [100, 150, 200, 300];
const SPARE = [0, 5, 10, 15, 20, 30];

/** Phone check-in: on or off, what a tap does, how near, and from when it is late (K1 to K13). */
export function CheckInSetting({ saved: stored }: { saved: Saved }) {
  const { shown: saved, showWhile } = useAhead(stored);
  const { scope, can } = useAttScope();
  const update = trpc.staffAttendance.settings.updateCheckIn.useMutation();
  const { pending, save } = useSave();
  /** Switched on, but the school's place comes first (K1). */
  const [turningOn, setTurningOn] = useState(false);
  const [moving, setMoving] = useState(false);
  const on = saved.way !== "off" || turningOn;
  const locked = !can.manage || pending;
  const set = (change: Partial<Omit<Saved, "place">> & { place?: { lat: number; lng: number } }, said: string = c.settings.saved) => showWhile(change, save(() => update.mutateAsync({ ...scope, ...change }), said));

  const toggle = (next: boolean) => {
    if (!next) {
      setTurningOn(false);
      if (saved.way !== "off") void set({ way: "off" }, t.offSaid);
    } else if (saved.place) void set({ way: "auto" }, t.onSaid);
    else setTurningOn(true);
  };
  const place = async (at: { lat: number; lng: number }) => {
    const done = await set({ place: at, ...(turningOn ? { way: "auto" as const } : {}) }, turningOn ? t.onSaid : t.placeSaid);
    if (!done) return;
    setTurningOn(false);
    setMoving(false);
  };

  return (
    <>
      <div className="flex items-center gap-3 text-[13.5px]">
        <Switch on={on} disabled={locked} onChange={toggle} label={t.title} />
        <span>
          <b className="font-semibold">{on ? t.on : t.off}</b> <span className="text-muted-foreground">{on ? t.onSub : t.offSub}</span>
        </span>
      </div>
      {!on ? null : !saved.place ? (
        <PlaceForm pending={pending} first disabled={!can.manage} onSave={(at) => void place(at)} />
      ) : (
        <div className="mt-5 grid gap-5">
          <div>
            <p className="mb-1.5 text-[13px] font-semibold">{t.after}</p>
            <ChoiceCards
              label={t.after}
              className="sm:grid-cols-2"
              disabled={locked}
              value={saved.way}
              options={[
                { value: "auto", title: t.auto, sub: t.autoSub },
                { value: "office", title: t.office, sub: t.officeSub },
              ]}
              onChange={(way) => void set({ way }, way === "auto" ? t.autoSaid : t.officeSaid)}
            />
          </div>
          <div className="grid items-center gap-5 sm:grid-cols-[200px_1fr]">
            <AreaPicture radius={saved.radius} />
            <div className="grid gap-3">
              <Field label={t.near} hint={t.nearHint} className="max-w-[280px]">
                <select className={inputClass} disabled={locked} value={saved.radius} onChange={(e) => void set({ radius: Number(e.target.value) }, t.nearSaid(Number(e.target.value)))}>
                  {[...new Set([...RADII, saved.radius])]
                    .sort((a, b) => a - b)
                    .map((n) => (
                      <option key={n} value={n}>
                        {t.metres(n)}
                      </option>
                    ))}
                </select>
              </Field>
              <div className="flex flex-wrap gap-1.5">
                <a className={btn.secSm} href={`https://www.google.com/maps/search/?api=1&query=${saved.place.lat},${saved.place.lng}`} target="_blank" rel="noreferrer">
                  <ExternalLinkIcon />
                  {t.seeMap}
                </a>
                {can.manage && !moving ? (
                  <button type="button" className={btn.ghostSm} onClick={() => setMoving(true)}>
                    {t.move}
                  </button>
                ) : null}
              </div>
            </div>
          </div>
          {moving ? <PlaceForm pending={pending} disabled={false} onSave={(at) => void place(at)} onCancel={() => setMoving(false)} /> : null}
          <div className="grid items-start gap-3 sm:grid-cols-3">
            {GROUPS.map((g) => (
              <Field key={g} label={t.starts[g]}>
                <TimeBox key={saved.startsAt[g]} value={saved.startsAt[g]} disabled={locked} onSave={(v) => void set({ startsAt: { ...saved.startsAt, [g]: v } })} />
              </Field>
            ))}
            <Field label={t.spare} hint={t.lateAfter(clock(addMinutes(saved.startsAt.teaching, saved.spareMinutes)))}>
              <select className={inputClass} disabled={locked} value={saved.spareMinutes} onChange={(e) => void set({ spareMinutes: Number(e.target.value) })}>
                {[...new Set([...SPARE, saved.spareMinutes])]
                  .sort((a, b) => a - b)
                  .map((n) => (
                    <option key={n} value={n}>
                      {t.minutes(n)}
                    </option>
                  ))}
              </select>
            </Field>
          </div>
          <p className="text-[12.5px] text-muted-foreground">{t.foot}</p>
        </div>
      )}
    </>
  );
}

/** A time is saved when the box is left, so typing "8" doesn't move the day to 8 in the morning. */
function TimeBox({ value, disabled, onSave }: { value: string; disabled: boolean; onSave: (v: string) => void }) {
  const [text, setText] = useState(value);
  return (
    <input
      type="time"
      className={inputClass}
      disabled={disabled}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => (text ? text !== value && onSave(text) : setText(value))}
    />
  );
}

/** The school's place, from a Google Maps link. A computer doesn't know where it stands well enough. */
function PlaceForm({ first, pending, disabled, onSave, onCancel }: { first?: boolean; pending: boolean; disabled: boolean; onSave: (at: { lat: number; lng: number }) => void; onCancel?: () => void }) {
  const [text, setText] = useState("");
  const [bad, setBad] = useState<string | null>(null);
  const found = parsePlace(text);
  return (
    <form
      className="mt-4 grid max-w-[560px] gap-3 rounded-xl bg-sunk p-4 shadow-[inset_0_0_0_1px_var(--border)]"
      onSubmit={(e) => {
        e.preventDefault();
        if (found === "short") return setBad(t.shortLink);
        if (!found) return setBad(t.badPlace);
        onSave(found);
      }}
    >
      <div>
        <h3 className="text-sm font-semibold">{first ? t.where : t.move}</h3>
        <p className="mt-0.5 text-[12.5px] text-muted-foreground">{t.whereSub}</p>
      </div>
      <Field label={t.link} error={bad}>
        <input
          className={inputClass}
          disabled={disabled}
          value={text}
          placeholder={t.linkPlaceholder}
          onChange={(e) => {
            setText(e.target.value);
            setBad(null);
          }}
        />
      </Field>
      <div className="flex flex-wrap gap-1.5">
        <button type="submit" className={cn(btn.pri, "h-[30px] px-2.5 text-[12.5px]")} disabled={disabled || pending || !text.trim()}>
          {t.savePlace}
        </button>
        <a className={btn.secSm} href="https://www.google.com/maps" target="_blank" rel="noreferrer">
          <ExternalLinkIcon />
          {t.openMaps}
        </a>
        {onCancel ? (
          <button type="button" className={btn.ghostSm} onClick={onCancel}>
            {c.cancel}
          </button>
        ) : null}
      </div>
    </form>
  );
}

/** Not a map: a picture of how big the area is beside a school, so 100 and 300 look different. */
function AreaPicture({ radius }: { radius: number }) {
  return (
    <svg viewBox="0 0 200 150" className="block w-[200px] rounded-xl" aria-hidden>
      <rect width="200" height="150" fill="#EEF1F5" />
      <path d="M0 108h200M138 0v150M0 42h138" stroke="#fff" strokeWidth="9" />
      <circle cx="82" cy="76" r={16 + Math.min(radius, 400) / 6} fill="rgba(15,122,68,.14)" stroke="var(--primary)" strokeWidth="1.5" strokeDasharray="4 3" />
      <rect x="69" y="66" width="26" height="20" rx="3" fill="var(--primary)" />
      <path d="M66 67l16-11 16 11z" fill="var(--primary-strong)" />
    </svg>
  );
}
