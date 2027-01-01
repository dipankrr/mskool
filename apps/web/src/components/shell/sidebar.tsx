"use client";

import { branchPlace, branchTitle } from "@repo/contracts/branch-name";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronsUpDownIcon,
  LogOutIcon,
  PinIcon,
  PlusIcon,
  SearchIcon,
  UserIcon,
  XIcon,
} from "lucide-react";
import Link from "@/components/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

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
import { SchoolLogo } from "@/components/school-logo";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/features/auth/hooks/use-auth";
import { useActiveContextState } from "@/features/session/active-context";
import { SetupNavEntry } from "@/features/setup/hub/setup-nav-entry";
import { copy } from "@/lib/copy";
import { useSessionBoundary } from "@/lib/session-boundary";

import { shellCopy as t } from "./copy";
import { HOME, type NavArea, type NavBadgeKey, type NavGroup, type NavPage } from "./nav";
import { AreaDot, NavBadge } from "./nav-badge";
import { useSidebarMemory } from "./sidebar-memory";

/**
 * THE DESK SIDEBAR, v2 (owner 2026-12-20; mockup
 * docs/design/web/prototype/sidebar-d1-polished.html). Charcoal, one colour
 * tile per area, page icons, plain "+ actions", setup pages last and quieter,
 * pinned pages under Today.
 *
 * Clicking an area only opens or closes it; several can be open. Arriving on a
 * page opens its area and folds the one you came from. Open areas and pins are
 * remembered per person (sidebar-memory.ts).
 *
 * `groups` arrives already filtered by permission (see useVisibleNav).
 */

/** Tile colours on the dark sidebar, one per area. */
export const TILE_HUE: Record<NavArea["hue"] | "home", string> = {
  home: "#F2C46D",
  students: "#5CCBE0",
  attendance: "#5FD39A",
  fees: "#79ABFF",
  notices: "#FF9C93",
  exams: "#FFA066",
  classes: "#A29BFF",
  print: "#CDA0F5",
  staff: "#F59AB5",
  settings: "#AEBBCB",
};

export function AreaTile({ hue, icon: Icon, children }: { hue: keyof typeof TILE_HUE; icon: NavArea["icon"]; children?: ReactNode }) {
  return (
    <span className="ds-tile" style={{ "--h": TILE_HUE[hue] } as CSSProperties}>
      <Icon aria-hidden />
      {children}
    </span>
  );
}

/**
 * An action that is its own page (Collect fee, Mark attendance, Add many) is
 * lit like a page while you are on it. One that only opens a dialog on a page
 * (Add class → /classes?create=1) never is; the page itself is lit instead.
 */
export function actionIsCurrent(area: NavArea, href: string, pathname: string): boolean {
  const path = href.split("?")[0]!;
  if (href.includes("?")) return false;
  if (area.pages.some((page) => page.href?.split("?")[0] === path)) return false;
  return pathname === path || pathname.startsWith(path + "/");
}

export const badgesOf = (area: NavArea): NavBadgeKey[] => area.pages.flatMap((page) => (page.badge ? [page.badge] : []));

/** Every visible page by href, for pins. */
function pageIndex(groups: readonly NavGroup[]) {
  const map = new Map<string, { area: NavArea; page: NavPage }>();
  for (const group of groups) for (const area of group.areas) for (const page of area.pages) if (page.href) map.set(page.href, { area, page });
  return map;
}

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
  const { saved, loaded, update } = useSidebarMemory();
  const currentId = current?.area.id ?? null;
  const homeOn = pathname === "/";

  /* Arriving somewhere opens its area and folds the one you came from. */
  const prev = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!loaded || prev.current === currentId) return;
    const from = prev.current;
    prev.current = currentId;
    update((s) => ({
      ...s,
      open: [...new Set([...s.open.filter((id) => id !== from), ...(currentId ? [currentId] : [])])],
    }));
  }, [currentId, loaded, update]);

  const open = useMemo(() => new Set(loaded ? saved.open : currentId ? [currentId] : []), [loaded, saved.open, currentId]);
  const toggle = (id: string) =>
    update((s) => ({ ...s, open: s.open.includes(id) ? s.open.filter((x) => x !== id) : [...s.open, id] }));
  const togglePin = (href: string) =>
    update((s) => ({ ...s, pins: s.pins.includes(href) ? s.pins.filter((x) => x !== href) : [...s.pins, href] }));

  const index = useMemo(() => pageIndex(groups), [groups]);
  const footAreas = useMemo(() => groups.flatMap((group) => group.areas.filter((area) => area.foot)), [groups]);
  const pins = saved.pins.flatMap((href) => {
    const hit = index.get(href);
    return hit ? [hit] : [];
  });

  const scroll = useRef<HTMLElement>(null);
  const more = useMoreBelow(scroll, [open.size, pins.length]);

  return (
    <div className="ds flex h-full min-h-0 flex-col px-2.5 pt-2.5 text-sm">
      <SchoolButton />

      <div className="mt-2 empty:hidden">
        <SetupNavEntry onNavigate={onNavigate} />
      </div>

      <button type="button" onClick={onFind} className="ds-find mt-1.5 mb-1.5">
        <SearchIcon className="size-[15px]" strokeWidth={1.8} aria-hidden />
        <span className="truncate">{t.find}</span>
        <kbd className="ds-kbd">{t.findShortcut}</kbd>
      </button>

      <div className="relative -mx-2.5 min-h-0 flex-1">
        <nav ref={scroll} aria-label={t.mainNav} className="ds-scroll">
          <Link
            href={HOME.href!}
            onClick={onNavigate}
            aria-current={homeOn ? "page" : undefined}
            className="ds-row"
            style={{ "--h": TILE_HUE.home } as CSSProperties}
          >
            <AreaTile hue="home" icon={HOME.icon} />
            <span className="ds-lbl">{HOME.label}</span>
          </Link>

          {pins.length > 0 ? (
            <>
              <div className="ds-glabel">{t.pinned}</div>
              {pins.map(({ area, page }) => (
                <PageLink
                  key={page.href}
                  page={page}
                  hue={TILE_HUE[area.hue]}
                  on={page === current?.page}
                  onNavigate={onNavigate}
                  pinned={area.label.split(" ")[0]}
                  onPin={() => togglePin(page.href!)}
                />
              ))}
            </>
          ) : null}

          {groups.filter((group) => group.areas.some((area) => !area.foot)).map((group) => (
            <div key={group.label}>
              <div className="ds-glabel">{group.label}</div>
              {group.areas.filter((area) => !area.foot).map((area) => (
                <AreaBlock
                  key={area.id}
                  area={area}
                  open={open.has(area.id)}
                  here={currentId === area.id}
                  currentPage={currentId === area.id ? (current?.page ?? null) : null}
                  pins={saved.pins}
                  onToggle={() => toggle(area.id)}
                  onPin={togglePin}
                  onNavigate={onNavigate}
                />
              ))}
            </div>
          ))}
        </nav>
        <div className="ds-shade" data-on={more.below} aria-hidden />
        <button type="button" className="ds-more" data-on={more.below} onClick={more.scrollDown} tabIndex={more.below ? 0 : -1} aria-hidden={!more.below}>
          {t.moreBelow}
          <ChevronDownIcon className="size-3" strokeWidth={2.3} aria-hidden />
        </button>
      </div>

      <div className="ds-foot">
        {footAreas.map((area) => (
          <Link
            key={area.id}
            href={area.pages[0]?.href ?? "/"}
            onClick={onNavigate}
            aria-current={currentId === area.id ? "page" : undefined}
            className="ds-row mb-1"
            style={{ "--h": TILE_HUE[area.hue] } as CSSProperties}
          >
            <AreaTile hue={area.hue} icon={area.icon} />
            <span className="ds-lbl">{area.pages[0]?.label ?? area.label}</span>
          </Link>
        ))}
        <AccountButton />
      </div>
    </div>
  );
}

/** Whether the nav has more below the fold, kept current as it scrolls or changes. */
function useMoreBelow(ref: React.RefObject<HTMLElement | null>, deps: readonly unknown[]) {
  const [below, setBelow] = useState(false);
  const check = useCallback(() => {
    const el = ref.current;
    if (el) setBelow(el.scrollTop + el.clientHeight < el.scrollHeight - 4);
  }, [ref]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    check();
    el.addEventListener("scroll", check, { passive: true });
    const ro = new ResizeObserver(check);
    ro.observe(el);
    for (const child of Array.from(el.children)) ro.observe(child);
    return () => {
      el.removeEventListener("scroll", check);
      ro.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [check, ...deps]);
  return { below, scrollDown: () => ref.current?.scrollBy({ top: 180, behavior: "smooth" }) };
}

function AreaBlock({
  area,
  open,
  here,
  currentPage,
  pins,
  onToggle,
  onPin,
  onNavigate,
}: {
  area: NavArea;
  open: boolean;
  here: boolean;
  currentPage: NavPage | null;
  pins: readonly string[];
  onToggle: () => void;
  onPin: (href: string) => void;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const daily = area.pages.filter((page) => !page.setup);
  const setup = area.pages.filter((page) => page.setup);
  const badges = badgesOf(area);
  const row = (page: NavPage) => (
    <PageLink
      key={page.href}
      page={page}
      on={page === currentPage}
      onNavigate={onNavigate}
      onPin={pins.includes(page.href!) ? undefined : () => onPin(page.href!)}
    />
  );

  return (
    <div style={{ "--h": TILE_HUE[area.hue] } as CSSProperties}>
      <button type="button" aria-expanded={open} onClick={onToggle} data-open={open} data-here={here} className="ds-row">
        <AreaTile hue={area.hue} icon={area.icon}>
          {!open && badges.length ? <AreaDot ids={badges} area={area.label} /> : null}
        </AreaTile>
        <span className="ds-lbl">{area.label}</span>
        <ChevronRightIcon className="ds-chev" strokeWidth={2.2} aria-hidden />
      </button>

      {/* Always rendered so it can slide open and shut; inert while shut. */}
      <div className="ds-fold" data-open={open} inert={!open}>
        <div className="ds-subs">
          {daily.map(row)}
          {area.actions?.map((action) => (
            <Link
              key={action.href}
              href={action.href}
              onClick={onNavigate}
              aria-current={actionIsCurrent(area, action.href, pathname) ? "page" : undefined}
              className="ds-sub ds-act"
            >
              <PlusIcon strokeWidth={2.4} aria-hidden />
              <span className="ds-lbl">{action.label}</span>
            </Link>
          ))}
          {setup.length ? <div className="ds-setup-gap" /> : null}
          {setup.map(row)}
        </div>
      </div>
    </div>
  );
}

/** A page row. With `pinned` it is a row in the Pinned group (its area named, × to unpin). */
function PageLink({
  page,
  on,
  onNavigate,
  onPin,
  pinned,
  hue,
}: {
  page: NavPage;
  /** Area colour for a pinned row (rows inside an area take it from the area). */
  hue?: string;
  on: boolean;
  onNavigate?: () => void;
  onPin?: () => void;
  pinned?: string;
}) {
  const Icon = page.icon ?? HOME.icon;
  const pinLabel = pinned ? t.unpin(page.label) : t.pin(page.label);
  const act = (event: React.SyntheticEvent) => {
    event.preventDefault();
    event.stopPropagation();
    onPin?.();
  };
  return (
    <Link
      href={page.href!}
      onClick={onNavigate}
      aria-current={on ? "page" : undefined}
      data-setup={page.setup ? true : undefined}
      data-pinned={pinned ? true : undefined}
      className="ds-sub"
      style={hue ? ({ "--h": hue } as CSSProperties) : undefined}
    >
      <Icon strokeWidth={1.8} aria-hidden />
      <span className="ds-lbl">{page.label}</span>
      {pinned ? <span className="ds-pin-area">{pinned}</span> : null}
      {page.badge ? <NavBadge id={page.badge} /> : null}
      {onPin ? (
        <span
          role="button"
          tabIndex={0}
          className="ds-pin"
          aria-label={pinLabel}
          title={pinLabel}
          onClick={act}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") act(event);
          }}
        >
          {pinned ? <XIcon strokeWidth={2} aria-hidden /> : <PinIcon strokeWidth={2} aria-hidden />}
        </span>
      ) : null}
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

/** The school this desk is working in; a switcher only when there is a choice. `compact` is the rail's crest. */
export function SchoolButton({ compact = false }: { compact?: boolean }) {
  const state = useActiveContextState();

  if (state.status !== "ready") {
    return compact ? (
      <Skeleton className="size-8 rounded-[9px] bg-white/10" />
    ) : (
      <div className="flex items-center gap-2.5 p-2">
        <Skeleton className="size-8 rounded-[9px] bg-white/10" />
        <div className="flex flex-1 flex-col gap-1.5">
          <Skeleton className="h-3.5 w-28 bg-white/10" />
          <Skeleton className="h-3 w-20 bg-white/10" />
        </div>
      </div>
    );
  }

  const { memberships, membership, schools, schoolId, selectSchool, organizationId, selectOrganization } = state.value;
  const school = schools.find((s) => s.id === schoolId);
  const title = school?.name ?? membership.organization.name;
  const subtitle = schools.length > 1 ? `${membership.organization.name} · ${t.branchCount(schools.length)}` : membership.organization.name;
  const place = branchPlace(schools, schoolId);
  const canSwitch = schools.length > 1 || memberships.length > 1;

  const crest = <SchoolLogo url={school?.logo?.url} className="size-8 rounded-[9px]" fallback={<span className="ds-crest">{initials(title)}</span>} />;
  const body = compact ? (
    crest
  ) : (
    <>
      {crest}
      <span className="min-w-0 flex-1 text-left">
        <b className="line-clamp-2 block text-[13.5px] leading-tight font-semibold text-[var(--ds-t1)]">{title}</b>
        <small className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--ds-t3)]">
          <span className="ds-branch-dot" aria-hidden />
          <span className="truncate">{place ? `${place} · ${membership.organization.name}` : subtitle}</span>
        </small>
      </span>
      {canSwitch ? <ChevronsUpDownIcon className="size-[15px] shrink-0 text-[var(--ds-t4)]" aria-hidden /> : null}
    </>
  );

  if (!canSwitch) {
    return compact ? <span title={title}>{body}</span> : <div className="flex items-center gap-2.5 px-2 py-1.5">{body}</div>;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={compact ? "rounded-[10px]" : "ds-menu-btn py-1.5"} aria-label={t.switchBranch} title={compact ? branchTitle(schools, schoolId) || title : undefined}>
        {body}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side={compact ? "right" : "bottom"} className="w-64">
        {schools.length > 1 ? (
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t.switchBranch}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={schoolId ?? ""} onValueChange={(value) => selectSchool(String(value) || null)}>
              {schools.map((s) => (
                <DropdownMenuRadioItem key={s.id} value={s.id}>
                  <SchoolLogo url={s.logo?.url} className="size-5 rounded-[5px] p-px" fallback={null} />
                  <span className="min-w-0">
                    <span className="block">{s.name}</span>
                    {branchPlace(schools, s.id) ? <span className="block text-xs font-normal text-muted-foreground">{branchPlace(schools, s.id)}</span> : null}
                  </span>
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

/** The signed-in person; opens Profile and Sign out. `compact` is the rail's avatar. */
export function AccountButton({ compact = false }: { compact?: boolean }) {
  const state = useActiveContextState();
  const router = useRouter();
  const { logout } = useAuth();
  const clearSessionState = useSessionBoundary();

  if (state.status !== "ready") {
    return (
      <div className="flex items-center gap-2.5 p-1.5">
        <Skeleton className="size-[30px] rounded-full bg-white/10" />
        {compact ? null : <Skeleton className="h-3.5 w-24 bg-white/10" />}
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
      <DropdownMenuTrigger aria-label={t.account(name)} title={compact ? name : undefined} className={compact ? "rounded-full" : "ds-menu-btn"}>
        <span className="ds-av">{initials(name)}</span>
        {compact ? null : (
          <>
            <span className="min-w-0 flex-1">
              <b className="block truncate text-[13px] leading-tight font-semibold text-[var(--ds-t1)]">{name}</b>
              <small className="block truncate text-[11.5px] text-[var(--ds-t3)]">{role}</small>
            </span>
            <ChevronsUpDownIcon className="size-[15px] shrink-0 text-[var(--ds-t4)]" aria-hidden />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent side={compact ? "right" : "top"} align={compact ? "end" : "start"} className="w-56">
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
