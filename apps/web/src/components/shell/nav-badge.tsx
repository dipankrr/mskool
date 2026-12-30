"use client";

import { useIsFetching } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useSetupHealth } from "@/features/academics/desk/data";
import { usePayrollInfo, usePayrollWaiting } from "@/features/payroll/desk/data";
import { useNoticeCounts } from "@/features/notices/data";
import { useActiveContextState } from "@/features/session/active-context";
import { useAttInfo } from "@/features/staff-attendance/desk/data";

import { shellCopy as t } from "./copy";
import type { NavBadgeKey } from "./nav";

/**
 * Counts beside sidebar pages ("things to do"), and the amber dot on a closed
 * area's tile. Each source is read by one hook; they share the pages' own
 * cache, so the count and the page never disagree. Hovering a count or a dot
 * says what it counts.
 */
type Count = { n: number; hint: string };

const SOURCE: Record<NavBadgeKey, "setup" | "pay" | "staff" | "notices"> = {
  classSetup: "setup",
  teachingGaps: "setup",
  payWaiting: "pay",
  salaryDue: "pay",
  staffUnmarked: "staff",
  noticesWaiting: "notices",
};

/** The count beside one page. */
export function NavBadge({ id }: { id: NavBadgeKey }) {
  const state = useActiveContextState();
  if (state.status !== "ready") return null;
  const Source = COUNTS[SOURCE[id]];
  return <Source ids={[id]} render={(counts) => <Pill count={counts[0]} />} />;
}

/** The dot on a closed area's tile when any of its pages has something to do. */
export function AreaDot({ ids, area }: { ids: readonly NavBadgeKey[]; area: string }) {
  const state = useActiveContextState();
  if (state.status !== "ready" || ids.length === 0) return null;
  const Source = COUNTS[SOURCE[ids[0]!]];
  return (
    <Source
      ids={ids}
      render={(counts) => {
        const live = counts.filter((c): c is Count => Boolean(c?.n));
        if (live.length === 0) return null;
        return (
          <Tooltip>
            <TooltipTrigger render={<b className="ds-dot" aria-label={t.areaTodo(area, live.map((c) => c.hint).join(" · "))} />} />
            <TooltipContent side="right">{t.areaTodo(area, live.map((c) => c.hint).join(" · "))}</TooltipContent>
          </Tooltip>
        );
      }}
    />
  );
}

type SourceProps = { ids: readonly NavBadgeKey[]; render: (counts: (Count | null)[]) => React.ReactNode };

function SetupCounts({ ids, render }: SourceProps) {
  const health = useSetupHealth();
  return render(
    ids.map((id) => {
      const n =
        id === "classSetup"
          ? (health.noSections?.length ?? 0) + (health.noSubjects?.length ?? 0)
          : (health.noTeacher ?? 0) + (health.noClassTeacher ?? 0);
      return { n, hint: t.badgeHint(n) };
    }),
  );
}

/** True once the page has what it asked for, for a count that takes real work and can come last. */
function useAfterPage(): boolean {
  const busy = useIsFetching() > 0;
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (settled || busy) return;
    const timer = setTimeout(() => setSettled(true), 300);
    return () => clearTimeout(timer);
  }, [busy, settled]);
  return settled;
}

function PayCounts({ ids, render }: SourceProps) {
  const info = usePayrollInfo().data;
  const afterPage = useAfterPage();
  const waiting = usePayrollWaiting(afterPage && Boolean(info?.settings) && ids.includes("payWaiting")).data;
  return render(
    ids.map((id) => {
      const n = (id === "payWaiting" ? waiting : info?.duePeople) ?? 0;
      const hint =
        id === "payWaiting" ? (info?.settings?.way === "full" ? t.payFixHint(n) : t.payWaitingHint(n)) : t.salaryDueHint(n);
      return { n, hint };
    }),
  );
}

function StaffCounts({ ids, render }: SourceProps) {
  const info = useAttInfo().data;
  const [check, unmarked] = [info?.toCheck ?? 0, info?.unmarkedDays ?? 0];
  return render(ids.map(() => ({ n: check + unmarked, hint: t.staffUnmarkedHint(unmarked, check) })));
}

function NoticeCounts({ ids, render }: SourceProps) {
  const counts = useNoticeCounts().data;
  const [toApprove, needAnswer] = [counts?.toApprove ?? 0, counts?.needAnswer ?? 0];
  return render(ids.map(() => ({ n: toApprove + needAnswer, hint: t.noticesHint(toApprove, needAnswer) })));
}

const COUNTS = { setup: SetupCounts, pay: PayCounts, staff: StaffCounts, notices: NoticeCounts };

function Pill({ count }: { count: Count | null | undefined }) {
  if (!count?.n) return null;
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="ds-badge" aria-label={count.hint} />}>{count.n}</TooltipTrigger>
      <TooltipContent side="right">{count.hint}</TooltipContent>
    </Tooltip>
  );
}
