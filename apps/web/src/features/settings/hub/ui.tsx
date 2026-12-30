"use client";

import { ArrowUpRightIcon, CheckIcon, ChevronRightIcon, LockIcon, MapPinIcon, MinusIcon, PlusIcon, type LucideIcon } from "lucide-react";
import Link from "@/components/link";
import { useState, type ReactNode } from "react";

import { Switch, btn } from "@/features/academics/desk/ui";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

import { hubCopy as t } from "./copy";

/** Area colours, the phone's (brand-admin area hues), so a section looks the same on both. */
export const HUE = {
  school: { fg: "#5B3E86", bg: "#EFE9F7" },
  sessions: { fg: "#4F46E5", bg: "#EEEDFD" },
  students: { fg: "#0E7490", bg: "#E3F5F8" },
  attendance: { fg: "#0B6B3A", bg: "#E8F5EE" },
  fees: { fg: "#1D63C7", bg: "#E8F1FD" },
  exams: { fg: "#C4520A", bg: "#FFF0E3" },
  print: { fg: "#475467", bg: "#F2F4F7" },
  staff: { fg: "#9E3C8E", bg: "#FBEAF7" },
  payroll: { fg: "#6E5306", bg: "#F5EBC8" },
  notif: { fg: "#1B5689", bg: "#DAEBF8" },
} as const;
export type Hue = keyof typeof HUE;

export function Tile({ icon: Icon, hue, size = "md" }: { icon: LucideIcon; hue: Hue; size?: "sm" | "md" | "lg" }) {
  const h = HUE[hue];
  return (
    <span
      className={cn("grid shrink-0 place-items-center", size === "sm" ? "size-[30px] rounded-[9px] [&_svg]:size-[15px]" : size === "lg" ? "size-11 rounded-[13px] [&_svg]:size-5" : "size-9 rounded-[11px] [&_svg]:size-[18px]")}
      style={{ color: h.fg, background: h.bg }}
    >
      <Icon />
    </span>
  );
}

export function GroupHead({ children }: { children: ReactNode }) {
  return <div className="px-1 pt-[18px] pb-2 text-[11.5px] font-semibold tracking-[0.08em] text-muted-foreground uppercase first:pt-0">{children}</div>;
}

export function Group({ title, foot, branch, children }: { title?: string; foot?: string; branch?: string | null; children: ReactNode }) {
  return (
    <section>
      {title ? <GroupHead>{title}</GroupHead> : <div className="h-1" />}
      <div className="overflow-hidden rounded-2xl bg-card shadow-[0_0_0_1px_var(--color-border),0_1px_2px_rgb(16_24_40/0.04)]">{children}</div>
      {branch || foot ? (
        <p className="flex gap-1.5 px-1.5 pt-2 text-[12.5px] leading-snug text-muted-foreground">
          {branch ? <MapPinIcon className="mt-px size-3.5 shrink-0 text-faint" /> : null}
          <span>
            {branch ? t.branchOnly(branch) : null}
            {branch && foot ? " " : null}
            {foot}
          </span>
        </p>
      ) : null}
    </section>
  );
}

type RowBase = { id: string; icon?: LucideIcon; label: string; sub?: string | null; value?: string | null; warn?: boolean };
export type RowProps =
  | (RowBase & { kind: "toggle"; on: boolean; onToggle?: (next: boolean) => Promise<unknown> | void })
  | (RowBase & { kind: "edit"; onOpen?: () => void })
  | (RowBase & { kind: "page"; href: string })
  | (RowBase & { kind: "area"; href: string; area: string; hue: Hue })
  | (RowBase & { kind: "fixed" });

const rowClass = "relative flex min-h-[58px] w-full items-center gap-3.5 px-[18px] py-2.5 text-left transition-colors [&+&]:border-t [&+&]:border-border";

/** One setting: name on the left, its value and what you can do on the right. */
export function Row(props: RowProps) {
  const { id, icon: Icon, label, sub, value, warn } = props;
  const [busy, setBusy] = useState(false);
  const [wanted, setWanted] = useState<boolean | null>(null);
  const head = (
    <>
      {Icon ? <Icon className="size-[18px] shrink-0 text-muted-foreground" /> : null}
      <div className="min-w-0 flex-1">
        <div className="text-[14.5px] font-semibold">{label}</div>
        {sub ? <div className="mt-px text-[13px] text-muted-foreground">{sub}</div> : null}
      </div>
      {value && props.kind !== "toggle" ? (
        <span className={cn("max-w-[44%] shrink-0 text-right text-[14px] text-muted-foreground", warn && "flex items-center gap-[7px] font-semibold text-caution before:size-[7px] before:rounded-full before:bg-[#F5B54A]")}>
          {value}
        </span>
      ) : null}
    </>
  );
  const rid = `row-${id}`;

  if (props.kind === "toggle") {
    const toggle = props.onToggle;
    return (
      <div id={rid} className={rowClass}>
        {head}
        {busy ? <Spinner className="size-4 text-muted-foreground" /> : null}
        <Switch
          on={wanted ?? props.on}
          label={label}
          disabled={!toggle || busy}
          onChange={async (next) => {
            if (!toggle) return;
            // Shows the new position at once; it falls back to the server's if the save fails.
            setWanted(next);
            setBusy(true);
            try {
              await toggle(next);
            } catch {
              // The toast already said why.
            } finally {
              setBusy(false);
              setWanted(null);
            }
          }}
        />
      </div>
    );
  }
  if (props.kind === "edit") {
    return props.onOpen ? (
      <button type="button" id={rid} className={cn(rowClass, "hover:bg-[#F8FAF9]")} onClick={props.onOpen}>
        {head}
        <ChevronRightIcon className="size-4 shrink-0 text-faint" />
      </button>
    ) : (
      <div id={rid} className={rowClass}>
        {head}
        <LockIcon className="size-3.5 shrink-0 text-faint" aria-label={t.fixed} />
      </div>
    );
  }
  if (props.kind === "page") {
    return (
      <Link id={rid} href={props.href} className={cn(rowClass, "hover:bg-[#F8FAF9]")}>
        {head}
        <ChevronRightIcon className="size-4 shrink-0 text-faint" />
      </Link>
    );
  }
  if (props.kind === "area") {
    const h = HUE[props.hue];
    return (
      <Link id={rid} href={props.href} className={cn(rowClass, "hover:bg-[#F8FAF9]")}>
        {head}
        <span className="inline-flex h-7 shrink-0 items-center gap-[5px] rounded-full pr-2.5 pl-[11px] text-[12.5px] font-semibold" style={{ color: h.fg, background: h.bg }}>
          {t.openIn(props.area)}
          <ArrowUpRightIcon className="size-3" />
        </span>
      </Link>
    );
  }
  return (
    <div id={rid} className={rowClass}>
      {head}
      <LockIcon className="size-3.5 shrink-0 text-faint" aria-label={t.fixed} />
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * Dialogs. A choice saves as soon as it is picked; a number or a day saves on
 * Save. Each says in one sentence what the choice will do.
 * ------------------------------------------------------------------------- */

function Frame({ title, body, children, onClose, wide }: { title: string; body?: string | null; children: ReactNode; onClose: () => void; wide?: boolean }) {
  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent className={cn(wide ? "sm:max-w-[760px]" : "sm:max-w-[520px]")}>
        <DialogHeader>
          <DialogTitle className="font-heading text-xl font-semibold">{title}</DialogTitle>
          {body ? <DialogDescription>{body}</DialogDescription> : null}
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export type Choice<V extends string> = { value: V; label: string; sub?: string };

export function ChoiceDialog<V extends string>({
  title,
  body,
  choices,
  current,
  onPick,
  onClose,
}: {
  title: string;
  body?: string | null;
  choices: readonly Choice<V>[];
  current: V | null;
  onPick: (v: V) => Promise<unknown>;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<V | null>(current);
  const [busy, setBusy] = useState(false);
  return (
    <Frame title={title} body={body} onClose={() => (!busy ? onClose() : undefined)}>
      <div className="grid gap-2">
        {choices.map((c) => {
          const on = c.value === picked;
          return (
            <button
              key={c.value}
              type="button"
              disabled={busy}
              className={cn(
                "flex min-h-14 w-full items-center gap-3 rounded-[13px] px-3.5 py-2.5 text-left shadow-[inset_0_0_0_1px_var(--color-line-strong)] hover:shadow-[inset_0_0_0_1px_rgb(16_24_40/0.26)]",
                on && "bg-primary-tint shadow-[inset_0_0_0_1.5px_var(--color-primary)] hover:shadow-[inset_0_0_0_1.5px_var(--color-primary)]",
              )}
              onClick={async () => {
                if (c.value === current) return onClose();
                setPicked(c.value);
                setBusy(true);
                try {
                  await onPick(c.value);
                  onClose();
                } catch {
                  setPicked(current);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <div className="min-w-0 flex-1">
                <b className="block text-[14.5px] font-semibold">{c.label}</b>
                {c.sub ? <small className="block text-[13px] text-muted-foreground">{c.sub}</small> : null}
              </div>
              <span className={cn("grid size-5 shrink-0 place-items-center rounded-full text-white shadow-[inset_0_0_0_2px_#C8CED8]", on && "bg-primary shadow-none")}>
                {on ? busy ? <Spinner className="size-3" /> : <CheckIcon className="size-3" strokeWidth={3} /> : null}
              </span>
            </button>
          );
        })}
      </div>
    </Frame>
  );
}

function Buttons({ busy, disabled, onClose, onSave }: { busy: boolean; disabled?: boolean; onClose: () => void; onSave: () => void }) {
  return (
    <div className="mt-1 flex justify-end gap-2">
      <button type="button" className={btn.ghost} onClick={onClose} disabled={busy}>
        {t.cancel}
      </button>
      <button type="button" className={btn.pri} onClick={onSave} disabled={busy || disabled}>
        {busy ? <Spinner /> : null}
        {t.save}
      </button>
    </div>
  );
}

const Say = ({ children }: { children: ReactNode }) => <p className="rounded-xl bg-sunk px-3.5 py-3 text-[14px] leading-relaxed text-ink-2">{children}</p>;

export function NumberDialog({
  title,
  body,
  value,
  min,
  max,
  step,
  quick,
  unit,
  say,
  onSave,
  onClose,
}: {
  title: string;
  body?: string | null;
  value: number;
  min: number;
  max: number;
  step: number;
  quick: readonly number[];
  unit: string;
  say: (n: number) => string;
  onSave: (n: number) => Promise<unknown>;
  onClose: () => void;
}) {
  const [n, setN] = useState(value);
  const [busy, setBusy] = useState(false);
  const clamp = (x: number) => Math.max(min, Math.min(max, x));
  const round = "grid size-12 place-items-center rounded-full bg-sunk shadow-[inset_0_0_0_1px_var(--color-border)] hover:bg-muted disabled:opacity-40";
  return (
    <Frame title={title} body={body} onClose={() => (!busy ? onClose() : undefined)}>
      <div className="grid gap-4">
        <div className="flex items-center justify-center gap-6 pt-1">
          <button type="button" className={round} disabled={n <= min} onClick={() => setN(clamp(n - step))} aria-label="−">
            <MinusIcon className="size-5" />
          </button>
          <div className="min-w-[120px] text-center font-heading text-[42px] leading-none font-semibold tabular-nums">
            {n}
            <small className="mt-1 block font-sans text-[13px] font-medium text-muted-foreground">{unit}</small>
          </div>
          <button type="button" className={round} disabled={n >= max} onClick={() => setN(clamp(n + step))} aria-label="+">
            <PlusIcon className="size-5" />
          </button>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          {quick.map((q) => (
            <button key={q} type="button" onClick={() => setN(q)} className={cn("h-[38px] rounded-[10px] bg-sunk px-3.5 text-[14px] font-semibold text-ink-2 shadow-[inset_0_0_0_1px_var(--color-border)]", q === n && "bg-primary text-white shadow-none")}>
              {q}
            </button>
          ))}
        </div>
        <Say>{say(n)}</Say>
        <Buttons
          busy={busy}
          disabled={n === value}
          onClose={onClose}
          onSave={async () => {
            setBusy(true);
            try {
              await onSave(n);
              onClose();
            } finally {
              setBusy(false);
            }
          }}
        />
      </div>
    </Frame>
  );
}

export function DayDialog({
  title,
  body,
  value,
  max,
  say,
  onSave,
  onClose,
}: {
  title: string;
  body?: string | null;
  value: number;
  max: number;
  say: (n: number) => string;
  onSave: (n: number) => Promise<unknown>;
  onClose: () => void;
}) {
  const [n, setN] = useState(value);
  const [busy, setBusy] = useState(false);
  return (
    <Frame title={title} body={body} onClose={() => (!busy ? onClose() : undefined)}>
      <div className="grid gap-4">
        <div className="grid grid-cols-7 gap-1.5">
          {Array.from({ length: max }, (_, i) => i + 1).map((d) => (
            <button key={d} type="button" onClick={() => setN(d)} className={cn("h-[38px] rounded-[10px] bg-sunk text-[14px] font-semibold text-ink-2 tabular-nums shadow-[inset_0_0_0_1px_var(--color-border)] hover:shadow-[inset_0_0_0_1px_rgb(16_24_40/0.26)]", d === n && "bg-primary text-white shadow-none hover:shadow-none")}>
              {d}
            </button>
          ))}
        </div>
        <Say>{say(n)}</Say>
        <Buttons
          busy={busy}
          disabled={n === value}
          onClose={onClose}
          onSave={async () => {
            setBusy(true);
            try {
              await onSave(n);
              onClose();
            } finally {
              setBusy(false);
            }
          }}
        />
      </div>
    </Frame>
  );
}

/** An editor that already exists elsewhere, shown as it is inside a dialog. */
export function PanelDialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  return (
    <Frame title={title} onClose={onClose} wide>
      <div className="max-h-[70vh] overflow-y-auto">{children}</div>
    </Frame>
  );
}
