"use client";

import { CheckIcon, PrinterIcon } from "lucide-react";
import Link from "@/components/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { feesCopy } from "../copy";
import { longDate, monthShort, monthSpan, paise, printHtml, rupeesOf } from "../format";
import { Card, Skeleton, btn } from "../ui";
import { setupCopy } from "./copy";
import { DuesPanel, LatePanel, MonthsPanel, PrevPanel, ReceiptsPanel, ServicesPanel, TypesPanel } from "./other-panels";
import { TakenPanel } from "./taken-panel";
import { PlansPanel } from "./plans-panel";
import { chargedMonthsOf, currentSchoolRule, useSetup, useSetupWrites } from "./use-setup";

const STEPS = ["months", "types", "plans", "services", "late", "taken", "prev", "dues", "receipts"] as const;
type Step = (typeof STEPS)[number];
type State = "ok" | "todo" | "plain";

/**
 * FEE SETUP — the steps down the side, one panel at a time. Mockup:
 * docs/design/web/prototype/fees-desk.html#setup (Setup v2).
 */
export function SetupPage() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const data = useSetup();
  const writes = useSetupWrites();
  const utils = trpc.useUtils();
  const [printing, setPrinting] = useState(false);
  const step = (STEPS as readonly string[]).includes(params.get("step") ?? "") ? (params.get("step") as Step) : "plans";
  const classId = params.get("class");

  const go = (next: Record<string, string | null>) => {
    const q = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) {
      if (v === null) q.delete(k);
      else q.set(k, v);
    }
    router.replace(`${pathname}?${q.toString()}`, { scroll: false });
  };

  const { status, desk, heads, settings, structures } = data;
  const s = setupCopy.steps;
  // Plans, months and dues all belong to a session: without one there's nothing to load.
  const { sessionsLoading } = useActiveContext();
  if (!data.yearId && !sessionsLoading) {
    return (
      <Card className="mt-6 max-w-[520px] px-[30px] py-7">
        <h1 className="mb-1.5 font-heading text-[24px] leading-[1.15] font-semibold">{setupCopy.noSession.title}</h1>
        <p className="mb-5 text-[14px] text-muted-foreground">{setupCopy.noSession.body}</p>
        <Link href="/sessions" className={btn.pri}>
          {setupCopy.noSession.action}
        </Link>
      </Card>
    );
  }

  // What each step says, and whether it's done.
  const liveClasses = (status?.classes ?? []).filter((c) => (desk?.classes.find((x) => x.id === c.id)?.students ?? 0) > 0);
  const missing = liveClasses.filter((c) => !c.hasStructure);
  const waiting = (status?.structures ?? []).reduce((n, x) => n + x.waitingStudents, 0);
  const typeNames = (heads ?? []).filter((h) => h.isActive && !h.isSystem);
  const rule = currentSchoolRule(data.lateRules);
  const made = (desk?.months ?? []).filter((m) => m.made).map((m) => m.month);
  const lastMade = made[made.length - 1];
  const prevLeft = (desk?.previous ?? []).reduce((sum, r) => sum + paise(r.balance), 0n);
  const charged = settings ? chargedMonthsOf(settings, data.session) : [];
  const code = (data.session?.startDate ?? "").slice(2, 7).replace("-", "");

  const items: Record<Step, { title: string; sub: string; state: State }> = {
    months: {
      title: s.months.title,
      sub: settings ? s.months.sub(monthSpan(charged) || "—", setupCopy.months.day(settings.dueDay)) : "",
      state: charged.length ? "ok" : "todo",
    },
    types: {
      title: s.types.title,
      sub: s.types.sub(typeNames.length, `${typeNames.slice(0, 2).map((h) => h.name).join(", ")}${typeNames.length > 2 ? "…" : ""}`),
      state: typeNames.length ? "ok" : "todo",
    },
    plans: {
      title: s.plans.title,
      sub: s.plans.sub(liveClasses.length - missing.length, liveClasses.length, missing.length === 1 ? missing[0]!.name : missing.length ? `${missing.length}` : null),
      state: missing.length || waiting ? "todo" : liveClasses.length ? "ok" : "plain",
    },
    services: { title: s.services.title, sub: s.services.sub(desk?.services.length ?? 0), state: desk?.services.length ? "ok" : "plain" },
    late: {
      title: s.late.title,
      sub: rule
        ? `${rule.calculationType === "percentage" ? `${Number(rule.value)}%` : rupeesOf(paise(rule.value))} ${rule.calculationType === "per_day" ? "a day" : "a month"} after ${rule.gracePeriodDays} days`
        : s.late.none,
      state: rule ? "ok" : "plain",
    },
    taken: {
      title: s.taken.title,
      sub: s.taken.sub(settings?.takenBeforeMskool.length ?? 0),
      state: settings?.takenBeforeMskool.length ? "ok" : "plain",
    },
    prev: { title: s.prev.title, sub: s.prev.sub(desk?.previous.length ?? 0, rupeesOf(prevLeft)), state: desk?.previous.length ? "ok" : "plain" },
    dues: {
      title: s.dues.title,
      sub: `${data.mode === "monthly_auto" ? s.dues.auto : s.dues.manual} · ${lastMade ? s.dues.upTo(monthShort(lastMade)) : s.dues.none}`,
      state: lastMade ? "ok" : "plain",
    },
    receipts: {
      title: s.receipts.title,
      sub: settings ? s.receipts.sub(`${settings.receiptPrefix}-${code}-${String(settings.nextReceiptNumber).padStart(5, "0")}`, data.printing ? setupCopy.receipts.layouts[data.printing.receiptLayout] ?? "" : "") : "",
      state: "ok",
    },
  };

  const firstStart = (structures ?? []).map((x) => x.billingStartedAt).filter(Boolean).map((d) => String(d).slice(0, 10)).sort()[0];
  const left = missing.map((c) => setupCopy.newPlanMissing(c.name));
  // Setup's links ask for a class by what it's missing: no plan yet, or a plan not billing.
  const find = params.get("find");
  const found =
    find === "missing"
      ? status?.classes.find((c) => !c.hasStructure)?.id
      : find === "unbilled"
        ? (structures ?? []).find((x) => !x.billingStartedAt)?.classId
        : undefined;
  const current = classId ?? found ?? status?.classes.find((c) => c.hasStructure)?.id ?? null;
  const chartPlan = (structures ?? []).find((x) => x.classId === current) ?? structures?.[0];

  const printChart = async () => {
    if (!chartPlan) return;
    setPrinting(true);
    try {
      const doc = await utils.fees.document.structureSheet.fetch({ ...writes.scope(), id: chartPlan.id });
      printHtml(doc.html, () => toast.error(feesCopy.common.popupBlocked));
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div className="pb-10">
      <div className="mt-2.5 mb-[22px] flex flex-wrap items-end gap-4">
        <div>
          <h1 className="font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">{setupCopy.title}</h1>
          <p className="mt-1.5 text-[14.5px] text-muted-foreground">
            {data.session?.name} · {firstStart ? setupCopy.billingSince(longDate(firstStart)) : setupCopy.notBilling}
            {left.length ? (
              <>
                {" · "}
                <span className="font-semibold text-caution">{setupCopy.left(left.length, left[0]!)}</span>
              </>
            ) : null}
          </p>
        </div>
        <div className="ml-auto flex gap-2">
          <button type="button" className={btn.sec} disabled={!chartPlan || printing} onClick={() => void printChart()}>
            <PrinterIcon aria-hidden />
            {setupCopy.feeChart}
          </button>
        </div>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[260px_minmax(0,1fr)] 2xl:grid-cols-[280px_minmax(0,1fr)]">
        <Card className="p-2 lg:sticky lg:top-[76px]">
          {data.loading ? (
            <div className="grid gap-2 p-2">
              {STEPS.map((x) => (
                <Skeleton key={x} className="h-11 w-full" />
              ))}
            </div>
          ) : (
            <>
              <Group>{setupCopy.groups.pay}</Group>
              {(["months", "types", "plans", "services", "late"] as const).map((x) => (
                <StepButton key={x} on={step === x} item={items[x]} onClick={() => go({ step: x })} />
              ))}
              <Group>{setupCopy.groups.before}</Group>
              {/* The sheet of fees already paid does this now: only for a school that had used it. */}
              {data.oldFees?.billFromStart || !settings?.takenBeforeMskool.length ? null : <StepButton on={step === "taken"} item={items.taken} onClick={() => go({ step: "taken" })} />}
              <StepButton on={step === "prev"} item={items.prev} onClick={() => go({ step: "prev" })} />
              <Group>{setupCopy.groups.counter}</Group>
              {(["dues", "receipts"] as const).map((x) => (
                <StepButton key={x} on={step === x} item={items[x]} onClick={() => go({ step: x })} />
              ))}
            </>
          )}
        </Card>

        <div className="min-w-0">
          {data.loading ? (
            <Card className="p-5">
              <Skeleton className="h-72 w-full" />
            </Card>
          ) : step === "plans" ? (
            <PlansPanel data={data} writes={writes} classId={current} onClass={(id) => go({ class: id })} />
          ) : step === "months" ? (
            <MonthsPanel data={data} writes={writes} />
          ) : step === "types" ? (
            <TypesPanel data={data} writes={writes} />
          ) : step === "services" ? (
            <ServicesPanel data={data} writes={writes} />
          ) : step === "late" ? (
            <LatePanel data={data} writes={writes} />
          ) : step === "taken" ? (
            <TakenPanel data={data} writes={writes} />
          ) : step === "prev" ? (
            <PrevPanel data={data} writes={writes} />
          ) : step === "dues" ? (
            <DuesPanel data={data} writes={writes} />
          ) : (
            <ReceiptsPanel data={data} writes={writes} />
          )}
        </div>
      </div>
    </div>
  );
}

function Group({ children }: { children: ReactNode }) {
  return <div className="px-2.5 pt-2.5 pb-1 text-[11.5px] font-semibold tracking-[0.06em] text-faint uppercase">{children}</div>;
}

function StepButton({ on, item, onClick }: { on: boolean; item: { title: string; sub: string; state: State }; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={on ? "step" : undefined}
      className={cn("flex w-full items-center gap-3 rounded-[10px] p-2.5 text-left hover:bg-sunk", on && "bg-primary-tint hover:bg-primary-tint")}
    >
      <span
        className={cn(
          "grid size-6 flex-none place-items-center rounded-full text-xs font-semibold text-muted-foreground shadow-[inset_0_0_0_1.5px_var(--line-strong)]",
          item.state === "ok" && "bg-primary text-white shadow-none",
          item.state === "todo" && "text-caution shadow-[inset_0_0_0_1.5px_var(--caution)]",
        )}
      >
        {item.state === "ok" ? <CheckIcon className="size-3.5" aria-hidden /> : item.state === "todo" ? "!" : "·"}
      </span>
      <span className="min-w-0">
        <b className="block text-[13.5px] font-semibold">{item.title}</b>
        <span className="block truncate text-xs text-muted-foreground">{item.sub}</span>
      </span>
    </button>
  );
}
