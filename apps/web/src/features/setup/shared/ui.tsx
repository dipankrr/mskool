"use client";

import { branchTitle } from "@repo/contracts/branch-name";
import { ArrowRightIcon, CheckIcon, MessageSquareIcon } from "lucide-react";
import Link from "@/components/link";
import type { ReactNode } from "react";

import { LanguageSwitch } from "@/components/shell/language-switch";
import { Card, btn } from "@/features/fees/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { copy } from "@/lib/copy";
import { cn } from "@/lib/utils";

import { finishLater } from "../guide/guide-state";

import { setupFlowCopy as t } from "./copy";

/**
 * Pieces shared by the full-screen setup steps (ADR-087; mockup
 * docs/design/web/prototype/setup-v4.html, frames "start", "school", "draft"):
 * the layer that covers the desk shell, the brand row, the steps aside and the
 * question-sized segmented switch.
 */

/**
 * Covers the desk shell: one job and nothing else to click. `width` sets the brand
 * row's max width. `fit` keeps a wide screen to one window tall, so what's inside
 * scrolls instead of the page; a phone still scrolls the page.
 */
export function SetupLayer({ width, fit, children }: { width: string; fit?: boolean; children: ReactNode }) {
  return (
    <div data-setup-layer className="fixed inset-0 z-40 overflow-y-auto bg-background">
      <div className={cn("flex min-h-full flex-col items-center px-4 pt-5 pb-8 sm:px-6 sm:pt-9 sm:pb-10", fit && "sm:pt-5 lg:h-full lg:pt-4 lg:pb-4")}>
        <Brand className={cn(width, fit && "sm:mb-4")} />
        {children}
      </div>
    </div>
  );
}

function Brand({ className }: { className: string }) {
  const { schools, schoolId, me, membership } = useActiveContext();
  const school = schools.find((s) => s.id === schoolId)?.name ?? "";
  const roleKey = membership.roleTypes[0];
  const roleNames = copy.staff.roles as Record<string, string>;
  const role = roleKey ? (roleNames[roleKey] ?? roleKey.replaceAll("_", " ")) : "";
  return (
    <div className={cn("mb-5 flex w-full items-center gap-2.5 sm:mb-7", className)}>
      <span className="grid size-[34px] shrink-0 place-items-center rounded-[10px] bg-primary font-heading text-[15px] font-semibold tracking-[.02em] text-white">
        {initials(school)}
      </span>
      <b className="min-w-0 truncate font-semibold">{branchTitle(schools, schoolId)}</b>
      <span className="ml-auto flex shrink-0 items-center gap-1 sm:gap-3.5">
        <a className={cn(btn.ghostSm, "max-sm:hidden")} href={t.messageUsHref}>
          <MessageSquareIcon aria-hidden />
          {t.messageUs}
        </a>
        <span className="text-[13px] text-muted-foreground max-lg:hidden">
          {me.user.name}
          {role ? ` · ${role}` : ""}
        </span>
        {/* This layer covers the top bar, which is where the switch normally is. */}
        <LanguageSwitch />
        <Link href="/setup" className={btn.secSm} onClick={() => finishLater(schoolId)}>
          {t.leave}
        </Link>
      </span>
    </div>
  );
}

/** The three steps on the left. Steps before `current` show as done. */
export function SetupSteps({ current, lead, note, after }: { current: 1 | 2 | 3; lead?: string; /** What to do on this step, under its name. */ note?: string; after: ReactNode }) {
  return (
    <aside className="lg:sticky lg:top-6">
      <h2 className="mb-1.5 font-heading max-lg:hidden text-[22px] leading-[1.2] font-semibold">{t.steps.title}</h2>
      <p className="mb-5 text-[13.5px] text-muted-foreground max-lg:hidden">{lead ?? t.steps.lead}</p>
      <ol className="flex gap-1 text-sm lg:flex-col">
        {t.steps.labels.map((label, i) => {
          const n = i + 1;
          const on = n === current;
          const done = n < current;
          return (
            <li
              key={label}
              aria-current={on ? "step" : undefined}
              className={cn(
                "flex items-center gap-2.5 rounded-[10px] px-2.5 py-2 font-medium text-muted-foreground",
                on && "bg-card text-foreground shadow-card",
                on && note && "lg:items-start lg:pb-3",
              )}
            >
              <span
                className={cn(
                  "grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold",
                  on
                    ? "bg-primary text-white"
                    : done
                      ? "bg-primary-tint text-primary-strong"
                      : "shadow-[inset_0_0_0_1.5px_var(--line-strong)]",
                )}
              >
                {done ? <CheckIcon className="size-[13px]" strokeWidth={2.4} aria-label={t.steps.done} /> : n}
              </span>
              <span className={cn(!on && "max-sm:hidden", on && note && "lg:pt-0.5")}>
                <span className={cn(on && note && "lg:font-semibold")}>{label}</span>
                {on && note ? <span className="mt-1 block text-[12.5px] leading-[1.45] font-normal text-muted-foreground max-lg:hidden">{note}</span> : null}
              </span>
            </li>
          );
        })}
      </ol>
      <div className="mt-[18px] rounded-xl max-lg:hidden bg-sunk p-3 text-[12.5px] text-muted-foreground">{after}</div>
    </aside>
  );
}

/** The mockup's segmented switch (`.seg`): a little larger than the Fees desk's. */
export function Seg<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T | undefined;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex max-w-full flex-wrap gap-0.5 justify-self-start rounded-[11px] bg-[#ECEEF3] p-[3px] md:justify-self-auto">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            "h-8 rounded-lg px-[13px] text-[13.5px] font-medium whitespace-nowrap text-ink-2",
            o.value === value && "bg-card font-semibold text-foreground shadow-[0_1px_2px_rgb(16_24_40/0.1)]",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function SetupNoSession() {
  return (
    <Card className="w-full max-w-[520px] px-[30px] py-7">
      <h1 className="mb-1.5 font-heading text-[24px] leading-[1.15] font-semibold">{t.noSession.title}</h1>
      <p className="mb-5 text-[14px] text-muted-foreground">{t.noSession.body}</p>
      <Link href="/sessions" className={btn.pri}>
        {t.noSession.action}
        <ArrowRightIcon aria-hidden />
      </Link>
    </Card>
  );
}

export function SetupLoadError({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  return (
    <Card className="w-full max-w-[520px] px-[30px] py-7">
      <h1 className="mb-1.5 font-heading text-[22px] font-semibold">{t.loadError}</h1>
      {message ? <p className="mb-5 text-[14px] text-muted-foreground">{message}</p> : null}
      <button type="button" className={btn.sec} onClick={onRetry}>
        {t.retry}
      </button>
    </Card>
  );
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join("");
}
