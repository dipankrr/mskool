"use client";

import { PlusIcon, SearchIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import { shellCopy as t } from "./copy";
import { HOME, type NavArea, type NavGroup, type NavPage } from "./nav";

/**
 * The collapsed sidebar: a 64px rail of area icons. Clicking an area opens a
 * menu of its pages and its "+ action" beside the rail, so every page is still
 * two clicks away. Toggled from the top bar or with Ctrl+B; remembered.
 */
export function SidebarRail({
  groups,
  current,
  onFind,
}: {
  groups: readonly NavGroup[];
  current: { area: NavArea; page: NavPage | null } | null;
  onFind: () => void;
}) {
  const pathname = usePathname();
  const homeOn = pathname === "/";

  return (
    <div className="flex h-full flex-col items-center gap-1 px-2.5 pt-3.5 pb-3">
      <RailTip label={t.find}>
        <button type="button" onClick={onFind} aria-label={t.find} className={railClass(false)}>
          <SearchIcon className="size-[18px]" strokeWidth={1.8} aria-hidden />
        </button>
      </RailTip>

      <nav aria-label={t.mainNav} className="mt-1.5 flex flex-1 flex-col items-center gap-1 overflow-y-auto [scrollbar-width:none]">
        <RailTip label={HOME.label}>
          <Link href={HOME.href!} aria-label={HOME.label} aria-current={homeOn ? "page" : undefined} className={railClass(homeOn)}>
            <HOME.icon className="size-[18px]" strokeWidth={1.8} aria-hidden />
          </Link>
        </RailTip>
        {groups.map((group) => (
          <div key={group.label} className="flex flex-col items-center gap-1 border-t border-white/8 pt-2 mt-1">
            {group.areas.map((area) => (
              <RailArea key={area.id} area={area} on={current?.area.id === area.id} currentPage={current?.area.id === area.id ? current.page : null} />
            ))}
          </div>
        ))}
      </nav>
    </div>
  );
}

function railClass(on: boolean) {
  return cn(
    "grid size-10 place-items-center rounded-[10px] transition-colors",
    "focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sidebar-ring",
    on ? "bg-white/10 text-sidebar-primary" : "text-white/55 hover:bg-white/6 hover:text-white",
  );
}

function RailTip({ label, children }: { label: string; children: React.ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

function RailArea({ area, on, currentPage }: { area: NavArea; on: boolean; currentPage: NavPage | null }) {
  const Icon = area.icon;
  const pages = area.pages.filter((page) => page.href && !page.soon);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={area.label} title={area.label} className={railClass(on)}>
        <Icon className="size-[18px]" strokeWidth={1.8} aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="start" sideOffset={10} className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{area.label}</DropdownMenuLabel>
          {pages.map((page) => (
            <DropdownMenuItem
              key={page.href}
              render={<Link href={page.href!} aria-current={page === currentPage ? "page" : undefined} />}
              className={cn(page === currentPage && "font-semibold text-primary-strong")}
            >
              {page.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        {area.action ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem render={<Link href={area.action.href} />} className="font-semibold text-primary-strong">
              <PlusIcon aria-hidden />
              {area.action.label}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
