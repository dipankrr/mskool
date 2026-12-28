"use client";

import { PlusIcon, SearchIcon } from "lucide-react";
import Link from "@/components/link";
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
import { AreaDot, NavBadge } from "./nav-badge";
import { AccountButton, AreaTile, SchoolButton, actionIsCurrent, badgesOf } from "./sidebar";

/**
 * The collapsed sidebar: a 64px rail of area tiles. Resting on an area (or
 * clicking it) opens a menu of its pages, actions and setup pages beside the
 * rail. The school crest (switch branch) and your avatar (Profile, Sign out)
 * stay on the rail and open on click only. Toggled from the top bar or with
 * Ctrl+B; remembered.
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
    <div className="ds flex h-full flex-col items-center gap-1 px-2.5 pt-3 pb-3">
      <SchoolButton compact />

      <RailTip label={t.find}>
        <button type="button" onClick={onFind} aria-label={t.find} className="ds-rb mt-2">
          <SearchIcon className="size-[18px]" strokeWidth={1.8} aria-hidden />
        </button>
      </RailTip>

      <nav aria-label={t.mainNav} className="mt-1 flex flex-1 flex-col items-center gap-1 overflow-y-auto [scrollbar-width:none]">
        <RailTip label={HOME.label}>
          <Link href={HOME.href!} aria-label={HOME.label} aria-current={homeOn ? "page" : undefined} data-here={homeOn} className="ds-rb">
            <AreaTile hue="home" icon={HOME.icon} />
          </Link>
        </RailTip>
        {groups.filter((group) => group.areas.some((area) => !area.foot)).map((group) => (
          <div key={group.label} className="mt-1 flex flex-col items-center gap-1 border-t border-white/8 pt-2">
            {group.areas.filter((area) => !area.foot).map((area) => (
              <RailArea
                key={area.id}
                area={area}
                here={current?.area.id === area.id}
                currentPage={current?.area.id === area.id ? current.page : null}
              />
            ))}
          </div>
        ))}
      </nav>

      {groups.flatMap((group) => group.areas.filter((area) => area.foot)).map((area) => (
        <RailTip key={area.id} label={area.pages[0]?.label ?? area.label}>
          <Link href={area.pages[0]?.href ?? "/"} aria-label={area.pages[0]?.label ?? area.label} aria-current={current?.area.id === area.id ? "page" : undefined} data-here={current?.area.id === area.id} className="ds-rb">
            <AreaTile hue={area.hue} icon={area.icon} />
          </Link>
        </RailTip>
      ))}

      <AccountButton compact />
    </div>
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

function RailArea({ area, here, currentPage }: { area: NavArea; here: boolean; currentPage: NavPage | null }) {
  const pathname = usePathname();
  const daily = area.pages.filter((page) => page.href && !page.setup);
  const setup = area.pages.filter((page) => page.href && page.setup);
  const badges = badgesOf(area);
  const item = (page: NavPage) => (
    <DropdownMenuItem
      key={page.href}
      render={<Link href={page.href!} aria-current={page === currentPage ? "page" : undefined} />}
      className={cn(page === currentPage && "font-semibold text-primary-strong")}
    >
      {page.icon ? <page.icon aria-hidden /> : null}
      {page.label}
      {page.badge ? (
        <span className="ml-auto">
          <NavBadge id={page.badge} />
        </span>
      ) : null}
    </DropdownMenuItem>
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger openOnHover delay={150} aria-label={area.label} data-here={here} className="ds-rb">
        <AreaTile hue={area.hue} icon={area.icon}>
          {badges.length ? <AreaDot ids={badges} area={area.label} /> : null}
        </AreaTile>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="start" sideOffset={10} className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{area.label}</DropdownMenuLabel>
          {daily.map(item)}
        </DropdownMenuGroup>
        {area.actions?.length ? (
          <>
            <DropdownMenuSeparator />
            {area.actions.map((action) => (
              <DropdownMenuItem
                key={action.href}
                render={<Link href={action.href} aria-current={actionIsCurrent(area, action.href, pathname) ? "page" : undefined} />}
                className={cn("font-semibold text-primary-strong", actionIsCurrent(area, action.href, pathname) && "bg-primary/10")}
              >
                <PlusIcon aria-hidden />
                {action.label}
              </DropdownMenuItem>
            ))}
          </>
        ) : null}
        {setup.length ? (
          <>
            <DropdownMenuSeparator />
            {setup.map(item)}
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
