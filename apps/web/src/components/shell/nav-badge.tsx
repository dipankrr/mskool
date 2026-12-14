"use client";

import { useSetupHealth } from "@/features/academics/desk/data";
import { usePayrollInfo } from "@/features/payroll/desk/data";
import { useActiveContextState } from "@/features/session/active-context";
import { useAttInfo } from "@/features/staff-attendance/desk/data";

import { shellCopy as t } from "./copy";
import type { NavBadgeKey } from "./nav";

/**
 * The amber count beside a sidebar page. Mounted only while its area is open,
 * so the reads run only then; they share the page's own cache, so the count
 * and the page never disagree.
 */
export function NavBadge({ id, on }: { id: NavBadgeKey; on: boolean }) {
  // The sidebar draws before the session context resolves; count only once it has.
  const state = useActiveContextState();
  if (state.status !== "ready") return null;
  if (id === "staffUnmarked") return <StaffUnmarked on={on} />;
  return id === "payWaiting" || id === "salaryDue" ? <PayrollCount id={id} on={on} /> : <SetupCount id={id} on={on} />;
}

function StaffUnmarked({ on }: { on: boolean }) {
  const info = useAttInfo().data;
  const [check, unmarked] = [info?.toCheck ?? 0, info?.unmarkedDays ?? 0];
  return <Pill n={check + unmarked} on={on} hint={t.staffUnmarkedHint(unmarked, check)} />;
}

function PayrollCount({ id, on }: { id: "payWaiting" | "salaryDue"; on: boolean }) {
  const info = usePayrollInfo().data;
  const n = (id === "payWaiting" ? info?.waiting : info?.duePeople) ?? 0;
  return <Pill n={n} on={on} hint={id === "payWaiting" ? (info?.settings?.way === "full" ? t.payFixHint(n) : t.payWaitingHint(n)) : t.salaryDueHint(n)} />;
}

function SetupCount({ id, on }: { id: "classSetup" | "teachingGaps"; on: boolean }) {
  const health = useSetupHealth();
  const n =
    id === "classSetup"
      ? (health.noSections?.length ?? 0) + (health.noSubjects?.length ?? 0)
      : (health.noTeacher ?? 0) + (health.noClassTeacher ?? 0);
  return <Pill n={n} on={on} hint={t.badgeHint(n)} />;
}

function Pill({ n, on, hint }: { n: number; on: boolean; hint: string }) {
  if (!n) return null;
  return (
    <span
      title={hint}
      className={
        on
          ? "ml-auto rounded-full bg-[#F5B544]/25 px-[7px] text-[11px] leading-[18px] font-semibold text-[#FFD48A]"
          : "ml-auto rounded-full bg-[#F5B544]/15 px-[7px] text-[11px] leading-[18px] font-semibold text-[#F5C46A]"
      }
    >
      {n}
    </span>
  );
}
