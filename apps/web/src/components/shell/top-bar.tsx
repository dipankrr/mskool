"use client";

import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  MenuIcon,
  PanelLeftIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { NotificationBell } from "@/features/notifications/bell";
import { locale, LOCALES, switchLocale } from "@/lib/i18n";
import { useActiveContextState } from "@/features/session/active-context";
import { formatIsoDateRange } from "@/lib/format";

import { shellCopy as t } from "./copy";
import type { NavArea, NavPage } from "./nav";

/**
 * The strip above every page: where you are (area › page) and which session
 * the screens apply to, plus the notification bell (the staff inbox). The + New
 * button was dropped (owner, 2026-12-07); each area's own "+ action" in the
 * sidebar does that job.
 */
export function TopBar({
  current,
  onMenu,
  collapsed,
  onToggle,
}: {
  current: { area: NavArea; page: NavPage | null } | null;
  onMenu: () => void;
  collapsed: boolean;
  onToggle: () => void;
}) {
  const pathname = usePathname();
  // An action that is its own page (Collect fee) still names itself after the area.
  const pageLabel =
    current?.page?.label ??
    current?.area.actions?.find((action) => pathname === action.href.split("?")[0])?.label ??
    null;
  return (
    <header className="sticky top-0 z-20 flex h-[60px] shrink-0 items-center gap-2.5 bg-background/85 text-sm px-4 backdrop-blur-md backdrop-saturate-150 md:px-8">
      <button
        type="button"
        onClick={onMenu}
        aria-label={t.openMenu}
        className="-ml-1.5 grid size-10 place-items-center rounded-lg text-ink-2 hover:bg-foreground/5 lg:hidden"
      >
        <MenuIcon className="size-5" aria-hidden />
      </button>
      <button
        type="button"
        onClick={onToggle}
        aria-label={collapsed ? t.expandSidebar : t.collapseSidebar}
        title={(collapsed ? t.expandSidebar : t.collapseSidebar) + " (Ctrl B)"}
        aria-pressed={collapsed}
        className="-ml-2.5 hidden size-9 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/5 hover:text-foreground lg:grid"
      >
        <PanelLeftIcon className="size-[18px]" strokeWidth={1.8} aria-hidden />
      </button>

      <nav
        aria-label={t.breadcrumb}
        className="flex min-w-0 items-center gap-1.5 font-medium text-muted-foreground"
      >
        {current ? (
          <>
            <AreaCrumb area={current.area} page={current.page} />
            {pageLabel ? (
              <>
                <ChevronRightIcon
                  className="size-[13px] shrink-0 text-faint"
                  strokeWidth={2.2}
                  aria-hidden
                />
                <b className="truncate font-semibold text-foreground">{pageLabel}</b>
              </>
            ) : null}
          </>
        ) : (
          <b className="font-semibold text-foreground">
            {pathname.startsWith("/setup") ? t.setup : t.today}
          </b>
        )}
      </nav>

      <div className="ml-auto flex items-center gap-2">
        <SessionChip />
        <LanguageSwitch />
        <NotificationBell />
      </div>
    </header>
  );
}

const chipClass =
  "inline-flex shrink-0 whitespace-nowrap h-[34px] items-center gap-1.5 rounded-full border border-border bg-card px-3 text-[13px] font-medium text-ink-2 transition-colors";

/** The running session, as a chip; a picker only for those who may see history. */
function SessionChip() {
  const state = useActiveContextState();
  if (state.status !== "ready") return <Skeleton className="h-[34px] w-24 rounded-full" />;

  const { sessions, activeSession, selectSession, canSeeHistory, needsBranchChoice } = state.value;
  if (needsBranchChoice || (!activeSession && sessions.length === 0)) return null;

  const label = activeSession?.name ?? "—";
  const dot = <span className="size-[7px] rounded-full bg-primary" aria-hidden />;

  if (!(canSeeHistory && sessions.length > 1)) {
    return (
      <span className={chipClass}>
        {dot}
        {label}
      </span>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={`${chipClass} hover:border-line-strong aria-expanded:border-ring`}
      >
        {dot}
        {label}
        <ChevronDownIcon className="size-3.5 text-faint" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuRadioGroup
          value={activeSession?.id ?? ""}
          onValueChange={(value) => selectSession(String(value) || null)}
        >
          {sessions.map((session) => (
            <DropdownMenuRadioItem key={session.id} value={session.id}>
              <span className="flex flex-col gap-0.5">
                <span className="flex items-center gap-1.5">
                  {session.name}
                  {session.isCurrent ? (
                    <CheckIcon className="size-3.5 opacity-60" aria-hidden />
                  ) : null}
                </span>
                <span className="text-xs text-muted-foreground">
                  {formatIsoDateRange(session.startDate, session.endDate)}
                </span>
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The area in the breadcrumb. Resting on it (or clicking) lists the area's
 * pages, so you can jump to a sibling without going back to the sidebar.
 */
function AreaCrumb({ area, page }: { area: NavArea; page: NavPage | null }) {
  const pages = area.pages.filter((p) => p.href);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        openOnHover
        delay={150}
        className="-mx-1.5 inline-flex min-w-0 items-center gap-1 rounded-lg px-1.5 py-1 hover:bg-foreground/5 hover:text-foreground aria-expanded:bg-foreground/5 aria-expanded:text-foreground"
      >
        <span className="truncate">{area.label}</span>
        <ChevronDownIcon className="size-3.5 shrink-0 text-faint" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{area.label}</DropdownMenuLabel>
          {pages.map((p) => (
            <DropdownMenuItem
              key={p.href}
              render={<Link href={p.href!} aria-current={p === page ? "page" : undefined} />}
              className={p === page ? "font-semibold text-primary-strong" : undefined}
            >
              {p.icon ? <p.icon aria-hidden /> : null}
              {p.label}
              {p === page ? <CheckIcon className="ml-auto size-3.5" aria-hidden /> : null}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const LANGUAGE_SHORT = { en: "EN", bn: "বাং" } as const;

/** English or Bangla, always one click away. Switching reloads the page (lib/i18n.ts). */
function LanguageSwitch() {
  return (
    <div role="group" aria-label={t.language} className="flex h-8 items-center rounded-full border bg-card p-0.5 text-[12px] font-semibold">
      {LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={locale === l}
          onClick={() => (locale === l ? undefined : switchLocale(l))}
          className={
            locale === l
              ? "h-full rounded-full bg-foreground px-2.5 text-background"
              : "h-full rounded-full px-2.5 text-muted-foreground hover:text-foreground"
          }
        >
          {LANGUAGE_SHORT[l]}
        </button>
      ))}
    </div>
  );
}
