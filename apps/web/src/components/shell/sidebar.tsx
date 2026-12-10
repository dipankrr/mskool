"use client";

import {
  ChevronRightIcon,
  ChevronsUpDownIcon,
  LogOutIcon,
  PlusIcon,
  SearchIcon,
  UserIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/features/auth/hooks/use-auth";
import { useActiveContextState } from "@/features/session/active-context";
import { copy } from "@/lib/copy";
import { useSessionBoundary } from "@/lib/session-boundary";
import { cn } from "@/lib/utils";

import { shellCopy as t } from "./copy";
import { SetupNavEntry } from "@/features/setup/hub/setup-nav-entry";

import { HOME, type NavArea, type NavGroup, type NavPage } from "./nav";
import { NavBadge } from "./nav-badge";

/**
 * THE DARK SIDEBAR (owner pick, 2026-12-07). Today, then Daily / Academics /
 * Office. The area holding the current page is open; clicking another area
 * goes to its first page and opens it. Each open area ends with its green
 * "+ action". Pages not on the web yet say Soon and are not links.
 *
 * `groups` arrives already filtered by permission (see useVisibleNav).
 */
export function SidebarBody({
  groups,
  current,
  onFind,
  onNavigate,
}: {
  groups: readonly NavGroup[];
  /** The area and page the route belongs to (longest match), from findCurrent. */
  current: { area: NavArea; page: NavPage | null } | null;
  onFind: () => void;
  /** Called after a link is followed (closes the phone sheet). */
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  /**
   * Which area is open. Follows the route; a click on another area opens it
   * (and goes to its first page). Kept per pathname so arriving somewhere new
   * always opens the area you landed in.
   */
  const [picked, setPicked] = useState<{ path: string; area: string } | null>(null);
  const openArea = picked && picked.path === pathname ? picked.area : (current?.area.id ?? null);

  const homeOn = pathname === "/";

  return (
    <div className="flex h-full min-h-0 flex-col gap-1 px-3 pt-3.5 pb-3 text-sm">
      <SchoolButton />

      <SetupNavEntry onNavigate={onNavigate} />

      <button
        type="button"
        onClick={onFind}
        className="mb-2.5 flex h-9 w-full items-center gap-2 rounded-[10px] border border-white/8 bg-white/6 px-2.5 text-left text-white/55 transition-colors hover:border-white/18 hover:text-white/75 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sidebar-ring"
      >
        <SearchIcon className="size-[15px]" strokeWidth={1.8} aria-hidden />
        <span className="truncate">{t.find}</span>
        <kbd className="ml-auto rounded-[5px] border border-b-2 border-white/10 bg-white/8 px-1.5 font-sans text-[11px] leading-[17px] font-medium text-white/70">
          {t.findShortcut}
        </kbd>
      </button>

      <nav
        aria-label={t.mainNav}
        className="-mx-1.5 flex min-h-0 flex-1 flex-col overflow-y-auto px-1.5 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <Link
          href={HOME.href!}
          onClick={onNavigate}
          aria-current={homeOn ? "page" : undefined}
          className={areaLinkClass(homeOn, false)}
        >
          <HOME.icon className={cn("size-[18px]", homeOn ? "text-sidebar-primary" : "text-white/50")} strokeWidth={1.8} aria-hidden />
          {HOME.label}
        </Link>

        {groups.map((group) => (
          <div key={group.label}>
            <div className="px-2.5 pt-4 pb-1.5 text-[11.5px] font-semibold tracking-[0.06em] text-white/40 uppercase">
              {group.label}
            </div>
            <div className="flex flex-col gap-px">
              {group.areas.map((area) => (
                <AreaBlock
                  key={area.id}
                  area={area}
                  open={openArea === area.id}
                  pathname={pathname}
                  currentPage={current?.area.id === area.id ? current.page : null}
                  onOpen={() => setPicked({ path: pathname, area: area.id })}
                  onNavigate={onNavigate}
                />
              ))}
            </div>
          </div>
        ))}
      </nav>

      <AccountButton />
    </div>
  );
}

function areaLinkClass(on: boolean, open: boolean) {
  return cn(
    "flex h-9 items-center gap-[11px] rounded-[10px] px-2.5 font-medium transition-colors",
    "focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sidebar-ring",
    on
      ? "bg-white/10 text-white"
      : open
        ? "text-white hover:bg-white/6"
        : "text-white/78 hover:bg-white/6 hover:text-white",
  );
}

function AreaBlock({
  area,
  open,
  pathname,
  currentPage,
  onOpen,
  onNavigate,
}: {
  area: NavArea;
  open: boolean;
  pathname: string;
  currentPage: NavPage | null;
  onOpen: () => void;
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const first = area.pages.find((page) => page.href && !page.soon)?.href ?? area.action?.href;
  const Icon = area.icon;
  const actionPath = area.action?.href.split("?")[0];
  /** An action that opens a dialog on a page (Add student → /students?create=1) is never "current". */
  const actionOn =
    Boolean(actionPath) && pathname === actionPath && !area.pages.some((page) => page.href?.split("?")[0] === actionPath);

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          onOpen();
          if (first && !open) {
            router.push(first);
            onNavigate?.();
          }
        }}
        className={cn(areaLinkClass(false, open), "w-full text-left")}
      >
        <Icon className={cn("size-[18px]", open ? "text-sidebar-primary" : "text-white/50")} strokeWidth={1.8} aria-hidden />
        <span className="truncate">{area.label}</span>
        <ChevronRightIcon
          className={cn(
            "ml-auto size-3.5 text-white/35 transition-transform duration-200 ease-[cubic-bezier(.2,.8,.2,1)]",
            open && "rotate-90",
          )}
          aria-hidden
        />
      </button>

      {open ? (
        <div className="motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-1 my-0.5 mb-1.5 ml-[19px] flex flex-col border-l-[1.5px] border-white/10 pl-3 duration-200">
          {area.pages.map((page) => (
            <SubLink key={page.label} page={page} on={page === currentPage} onNavigate={onNavigate} />
          ))}
          {area.action ? (
            <Link
              href={area.action.href}
              onClick={onNavigate}
              aria-current={actionOn ? "page" : undefined}
              className={cn(
                subClass(actionOn),
                "mt-0.5 gap-1.5 font-semibold",
                actionOn ? "text-white" : "text-sidebar-primary hover:text-[#7FE0AF]",
              )}
            >
              <PlusIcon className="size-[13px]" strokeWidth={2.2} aria-hidden />
              {area.action.label}
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function subClass(on: boolean) {
  return cn(
    "relative flex h-8 items-center rounded-[9px] px-2.5 text-[13.5px] font-medium transition-colors",
    "focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sidebar-ring",
    on
      ? "bg-white/10 text-white before:absolute before:top-2 before:bottom-2 before:-left-[13.5px] before:w-0.5 before:rounded-full before:bg-sidebar-primary"
      : "text-white/60 hover:bg-white/6 hover:text-white",
  );
}

function SubLink({ page, on, onNavigate }: { page: NavPage; on: boolean; onNavigate?: () => void }) {
  if (page.soon || !page.href) {
    return (
      <span className={cn(subClass(false), "cursor-default text-white/45 hover:bg-transparent hover:text-white/45")} title={t.soonHint}>
        {page.label}
        <span className="ml-auto rounded-full bg-white/8 px-[7px] text-[11px] leading-[18px] font-medium text-white/45">
          {t.soon}
        </span>
      </span>
    );
  }
  return (
    <Link href={page.href} onClick={onNavigate} aria-current={on ? "page" : undefined} className={subClass(on)}>
      {page.label}
      {page.badge ? <NavBadge id={page.badge} on={on} /> : null}
    </Link>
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

/** The school this desk is working in. A switcher only when there is a choice. */
function SchoolButton() {
  const state = useActiveContextState();

  if (state.status !== "ready") {
    return (
      <div className="mb-1.5 flex items-center gap-2.5 p-2">
        <Skeleton className="size-[34px] rounded-[10px] bg-white/10" />
        <div className="flex flex-1 flex-col gap-1.5">
          <Skeleton className="h-3.5 w-28 bg-white/10" />
          <Skeleton className="h-3 w-20 bg-white/10" />
        </div>
      </div>
    );
  }

  const { memberships, membership, schools, schoolId, selectSchool, organizationId, selectOrganization } =
    state.value;
  const school = schools.find((s) => s.id === schoolId);
  const title = school?.name ?? membership.organization.name;
  const subtitle = schools.length > 1
    ? `${membership.organization.name} · ${t.branchCount(schools.length)}`
    : membership.organization.name;
  const canSwitch = schools.length > 1 || memberships.length > 1;

  const body = (
    <>
      <span className="grid size-[34px] shrink-0 place-items-center rounded-[10px] bg-primary font-heading text-[15px] font-semibold tracking-[0.02em] text-white">
        {initials(title)}
      </span>
      <span className="min-w-0 text-left">
        <b className="block truncate text-sm leading-tight font-semibold text-white">{title}</b>
        <small className="block truncate text-xs text-white/50">{subtitle}</small>
      </span>
      {canSwitch ? <ChevronsUpDownIcon className="ml-auto size-[15px] shrink-0 text-white/50" aria-hidden /> : null}
    </>
  );

  if (!canSwitch) {
    return <div className="mb-1.5 flex items-center gap-2.5 p-2">{body}</div>;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="mb-1.5 flex w-full items-center gap-2.5 rounded-xl p-2 transition-colors hover:bg-white/6 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sidebar-ring aria-expanded:bg-white/6"
        aria-label={t.switchBranch}
      >
        {body}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        {schools.length > 1 ? (
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t.switchBranch}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={schoolId ?? ""} onValueChange={(value) => selectSchool(String(value) || null)}>
              {schools.map((s) => (
                <DropdownMenuRadioItem key={s.id} value={s.id}>
                  {s.name}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
        ) : null}
        {memberships.length > 1 ? (
          <>
            {schools.length > 1 ? <DropdownMenuSeparator /> : null}
            <DropdownMenuGroup>
              <DropdownMenuLabel>{t.switchTrust}</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={organizationId} onValueChange={(value) => selectOrganization(String(value))}>
                {memberships.map((m) => (
                  <DropdownMenuRadioItem key={m.organization.id} value={m.organization.id}>
                    {m.organization.name}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The signed-in person; opens Profile and Sign out. */
function AccountButton() {
  const state = useActiveContextState();
  const router = useRouter();
  const { logout } = useAuth();
  const clearSessionState = useSessionBoundary();

  if (state.status !== "ready") {
    return (
      <div className="flex items-center gap-2.5 p-2">
        <Skeleton className="size-8 rounded-full bg-white/10" />
        <Skeleton className="h-3.5 w-24 bg-white/10" />
      </div>
    );
  }

  const { me, membership } = state.value;
  const name = me.user.name;
  const roleKey = membership.roleTypes[0];
  const roleNames = copy.staff.roles as Record<string, string>;
  const role = roleKey ? (roleNames[roleKey] ?? roleKey.replaceAll("_", " ")) : t.staffMember;

  const signOut = async () => {
    await logout();
    await clearSessionState();
    router.replace("/login");
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t.account(name)}
        className="flex w-full items-center gap-2.5 rounded-xl p-2 text-left transition-colors hover:bg-white/6 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sidebar-ring aria-expanded:bg-white/6"
      >
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/12 text-xs font-semibold text-white">
          {initials(name)}
        </span>
        <span className="min-w-0">
          <b className="block truncate text-[13.5px] leading-tight font-semibold text-white">{name}</b>
          <small className="block truncate text-xs text-white/50">{role}</small>
        </span>
        <ChevronsUpDownIcon className="ml-auto size-[15px] shrink-0 text-white/50" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-56">
        <DropdownMenuItem render={<Link href="/profile" />}>
          <UserIcon aria-hidden />
          {t.profile}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => void signOut()}>
          <LogOutIcon aria-hidden />
          {t.signOut}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
