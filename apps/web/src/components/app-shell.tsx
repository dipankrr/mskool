"use client";

import { PlusIcon } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import { englishLabel, shellCopy as t } from "@/components/shell/copy";
import { HOME, NAV, findCurrent, type NavArea, type NavGroup, type NavPermission } from "@/components/shell/nav";
import { SidebarBody } from "@/components/shell/sidebar";
import { SidebarRail } from "@/components/shell/sidebar-rail";
import { TopBar } from "@/components/shell/top-bar";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { TooltipProvider } from "@/components/ui/tooltip";
import { leaveThen } from "@/lib/leave-guard";
import { cn } from "@/lib/utils";
import { SetupGuideBar } from "@/features/setup/guide/guide-bar";
import { HomeSkeleton } from "@/features/home/home-skeleton";
import { ActiveContextGate, useActiveContextState } from "@/features/session/active-context";

/** English names as extra search words, so Ctrl K finds "fees" in Bangla too. */
const words = (...labels: string[]) => labels.flatMap((l) => englishLabel(l) ?? []);

/**
 * THE DESK SHELL (web redesign, 2026-12; mockup docs/design/web/prototype/web-desk.html).
 *
 * A dark sidebar of grouped areas, a thin top bar (where you are, which
 * session) and the page. Below 1024px the sidebar moves into a sheet opened
 * from the top bar — the web is used at a desk, so the phone layout is a
 * fallback, not a second design.
 *
 * The shell renders in every context state, including failures: it reads
 * `useActiveContextState()`, so a cold start shows the chrome with skeletons
 * while `ActiveContextGate` holds back only the page.
 *
 * One nav list (components/shell/nav.ts) feeds the sidebar AND the Ctrl K
 * palette, filtered by the same permission check, so they never disagree.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [collapsed, setCollapsed] = useCollapsed();

  const groups = useVisibleNav();
  const current = useMemo(() => findCurrent(groups, pathname), [groups, pathname]);

  /** Ctrl/Cmd+K toggles the palette, except while typing in a field. */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.metaKey || event.ctrlKey)) return;
      const target = event.target as HTMLElement | null;
      if (target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable) return;
      event.preventDefault();
      setPaletteOpen((open) => !open);
    };
    const onToggle = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "b" || !(event.metaKey || event.ctrlKey) || event.shiftKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable) return;
      event.preventDefault();
      setCollapsed((c) => !c);
    };
    document.addEventListener("keydown", onToggle);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("keydown", onToggle);
    };
  }, [setCollapsed]);

  const go = (href: string) => {
    setPaletteOpen(false);
    leaveThen(() => router.push(href));
  };

  const openFind = () => {
    setMenuOpen(false);
    setPaletteOpen(true);
  };

  return (
    <TooltipProvider>
      <div className={cn("grid min-h-svh lg:transition-[grid-template-columns] lg:duration-200 lg:ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none", collapsed ? "lg:grid-cols-[64px_minmax(0,1fr)]" : "lg:grid-cols-[260px_minmax(0,1fr)]")}>
        <aside className="sticky top-0 hidden h-svh overflow-hidden bg-sidebar text-sidebar-foreground lg:block">
          {collapsed ? (
            <SidebarRail groups={groups} current={current} onFind={openFind} />
          ) : (
            <SidebarBody groups={groups} current={current} onFind={openFind} />
          )}
        </aside>

        <div className="desk-canvas flex min-w-0 flex-col">
          <TopBar current={current} onMenu={() => setMenuOpen(true)} collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
          <main className="w-full max-w-[1400px] flex-1 px-4 pt-1.5 pb-16 md:px-8">
            <ActiveContextGate loading={pathname === "/" ? <HomeSkeleton /> : undefined}>
              <SetupGuideBar />
              {children}
            </ActiveContextGate>
          </main>
        </div>
      </div>

      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent
          side="left"
          showCloseButton={false}
          className="w-[280px] border-0 bg-sidebar p-0 text-sidebar-foreground"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>{t.mainNav}</SheetTitle>
            <SheetDescription>{t.openMenu}</SheetDescription>
          </SheetHeader>
          <SidebarBody
            groups={groups}
            current={current}
            onFind={openFind}
            onNavigate={() => setMenuOpen(false)}
          />
        </SheetContent>
      </Sheet>

      <CommandDialog open={paletteOpen} onOpenChange={setPaletteOpen} title={t.find} description={t.findPlaceholder}>
        <CommandInput placeholder={t.findPlaceholder} aria-label={t.find} />
        <CommandList>
          <CommandEmpty>{t.findEmpty}</CommandEmpty>
          <CommandGroup heading={t.today}>
            <CommandItem value={t.today} keywords={words(t.today)} onSelect={() => go(HOME.href!)}>
              <HOME.icon aria-hidden />
              {HOME.label}
            </CommandItem>
          </CommandGroup>
          {actionsOf(groups).length > 0 ? (
            <CommandGroup heading={t.findActions}>
              {actionsOf(groups).map(({ area, label, href }) => (
                <CommandItem key={href} value={`${t.findActions} ${label}`} keywords={words(label, area.label)} onSelect={() => go(href)}>
                  <PlusIcon aria-hidden />
                  {label}
                  <span className="ml-auto text-xs text-faint">{area.label}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {groups.flatMap((group) => group.areas).map((area) => {
            const pages = area.pages.filter((page) => page.href);
            if (pages.length === 0) return null;
            return (
              <CommandGroup key={area.id} heading={area.label}>
                {pages.map((page) => (
                  <CommandItem key={page.href} value={`${area.label} ${page.label}`} keywords={words(area.label, page.label)} onSelect={() => go(page.href!)}>
                    {page.icon ? <page.icon aria-hidden /> : <area.icon aria-hidden />}
                    {page.label}
                  </CommandItem>
                ))}
              </CommandGroup>
            );
          })}
        </CommandList>
      </CommandDialog>
    </TooltipProvider>
  );
}

function actionsOf(groups: readonly NavGroup[]) {
  return groups.flatMap((group) =>
    group.areas.flatMap((area) => (area.actions ?? []).map((action) => ({ area, ...action }))),
  );
}

/**
 * The nav, pruned to what the caller may open. While `me` is loading nothing
 * is dropped — a sidebar that reshuffles as it loads is worse than one that
 * waits. An area survives only with a page or an action.
 */
function useVisibleNav(): readonly NavGroup[] {
  const state = useActiveContextState();
  const ready = state.status === "ready";
  const has = ready ? state.value.has : null;

  return useMemo(() => {
    if (!has) return NAV;
    const allowed = (permission?: NavPermission) =>
      !permission || (typeof permission === "string" ? has(permission) : permission.some((p) => has(p)));

    return NAV.map((group) => ({
      ...group,
      areas: group.areas
        .map((area): NavArea | null => {
          const pages = area.pages.filter((page) => allowed(page.permission));
          const actions = (area.actions ?? []).filter((action) => allowed(action.permission));
          const live = pages.length > 0 || actions.length > 0;
          return live ? { ...area, pages, actions } : null;
        })
        .filter((area): area is NavArea => area !== null),
    })).filter((group) => group.areas.length > 0);
  }, [has]);
}


const COLLAPSED_KEY = "desk.sidebar.collapsed";

/** Sidebar collapsed to the icon rail; remembered in this browser. */
function useCollapsed() {
  const [collapsed, setCollapsedState] = useState(false);
  useEffect(() => {
    setCollapsedState(window.localStorage.getItem(COLLAPSED_KEY) === "1");
  }, []);
  const setCollapsed = useCallback((next: boolean | ((c: boolean) => boolean)) => {
    setCollapsedState((c) => {
      const value = typeof next === "function" ? next(c) : next;
      window.localStorage.setItem(COLLAPSED_KEY, value ? "1" : "0");
      return value;
    });
  }, []);
  return [collapsed, setCollapsed] as const;
}
