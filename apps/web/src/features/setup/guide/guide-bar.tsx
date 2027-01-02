"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, XIcon } from "lucide-react";
import Link from "@/components/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

import { btn } from "@/features/fees/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { CONFIRMED_HERE, STEPS, setupCopy as t } from "../hub/copy";
import { LooksRight } from "../hub/looks-right";
import { useSetupStatus } from "../hub/use-setup-status";

import { endGuide, startGuide, useGuideStep } from "./guide-state";
import { nextAfter } from "./logic";

/**
 * The strip above a page that setup opened: which step this is, whether it's
 * done yet, and the way back or on to the next one. It re-reads setup after
 * every save, so finishing the step flips it to "Done" by itself.
 */
export function SetupGuideBar() {
  const { schoolId } = useActiveContext();
  const pathname = usePathname();
  const key = useGuideStep(schoolId);
  if (!key || !STEPS[key] || !inArea(key, pathname)) return null;
  return <Bar stepKey={key} />;
}

/** Only where the step is done: wandering off to Students shouldn't drag the bar along. */
function inArea(key: string, pathname: string): boolean {
  const area = (path: string) => path.split(/[/?#]/)[1] ?? "";
  const step = STEPS[key]!;
  const here = area(pathname);
  if (here === "setup") return false;
  // A report card design is picked in Print and drawn in Exams.
  if (key === "exams.reportCard" && pathname.startsWith("/exams/report-cards")) return true;
  return here === area(step.act({ warn: false })) || here === area(step.act({ warn: true })) || here === area(step.href);
}

function Bar({ stepKey }: { stepKey: string }) {
  const { schoolId } = useActiveContext();
  const { data } = useSetupStatus();
  const client = useQueryClient();
  const utils = trpc.useUtils();

  // Opened from low down the setup list, the page would keep that scroll and hide this bar.
  useEffect(() => {
    if (!window.location.hash) window.scrollTo(0, 0);
  }, [stepKey]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = client.getMutationCache().subscribe((event) => {
      if (event.type !== "updated" || event.action.type !== "success") return;
      clearTimeout(timer);
      timer = setTimeout(() => void utils.setup.status.invalidate(), 500);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [client, utils]);

  const step = data?.steps.find((s) => s.key === stepKey);
  const done = step?.state === "done";
  const next = nextAfter(data?.steps ?? [], stepKey);

  return (
    <div
      role="status"
      className={cn(
        "mt-1 mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[12px] bg-card px-3 py-2.5 text-[13.5px] shadow-card",
        done && "bg-primary-tint",
      )}
    >
      <span className={cn("grid size-6 shrink-0 place-items-center rounded-full", done ? "bg-primary text-white" : "border-2 border-primary")}>
        {done ? <CheckIcon className="size-3.5" strokeWidth={2.5} aria-hidden /> : <span className="size-2 rounded-full bg-primary" aria-hidden />}
      </span>
      <span className="min-w-0 flex-1 basis-44">
        <span className="text-muted-foreground">{t.guide.lead}</span> <b className="font-semibold">{STEPS[stepKey]!.title}</b>
        {step ? <span className={cn("block truncate text-[12.5px]", done ? "text-primary-strong" : "text-muted-foreground")}>{step.fact}</span> : null}
      </span>
      <span className="ml-auto flex items-center gap-1.5">
        {step && !done && !step.locked && CONFIRMED_HERE.has(stepKey) ? <LooksRight step={stepKey} /> : null}
        <Link href="/setup" className={done && next ? btn.ghostSm : btn.secSm} onClick={endGuide}>
          <ArrowLeftIcon aria-hidden />
          {t.guide.back}
        </Link>
        {done && next && STEPS[next.key] ? (
          <Link href={STEPS[next.key]!.act(next)} className={cn(btn.pri, "h-[30px] rounded-lg px-2.5 text-[12.5px]")} onClick={() => startGuide(schoolId, next.key)}>
            {t.guide.next(STEPS[next.key]!.title)}
            <ArrowRightIcon aria-hidden />
          </Link>
        ) : null}
        <button type="button" className={btn.iconSm} onClick={endGuide} aria-label={t.guide.close}>
          <XIcon aria-hidden />
        </button>
      </span>
    </div>
  );
}
