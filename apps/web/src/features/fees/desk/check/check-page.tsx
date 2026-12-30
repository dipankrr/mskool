"use client";

import { CircleCheckIcon } from "lucide-react";
import Link from "@/components/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { feesCopy } from "../copy";
import { Card, Skeleton, btn } from "../ui";
import { checkCopy as t } from "./copy";
import { IgnoredTable, ProblemTable, hrefOf, type Check, type Item, type Kind } from "./problem-table";

/** Problems that lose money now; the last two only make it harder to collect. */
export const isMoney = (kind: Kind) => kind !== "same_child" && kind !== "no_phone";

type Group = Check["groups"][number];
const IGNORED = "ignored";

/** Missing dues come as one row holding the number of them. */
const countOf = (group: Group) => (group.kind === "dues_missing" ? (group.items[0]?.count ?? 0) : group.count);

/**
 * FEES CHECK — what quietly loses money. The problems are a short list on the
 * left, worst first; the right side is the one being worked on. The choice is
 * in the address, so Back from a student returns to the same list.
 */
export function CheckPage() {
  const router = useRouter();
  const pathname = usePathname();
  const show = useSearchParams().get("show");
  const { scopeArgs, activeSession, has } = useActiveContext();
  const utils = trpc.useUtils();
  const yearId = activeSession?.id ?? "";
  const args = { ...scopeArgs(), academicYearId: yearId };
  const check = trpc.fees.check.list.useQuery(args, { enabled: Boolean(yearId) && has("fee_structure:read") });
  const refresh = () => utils.fees.check.list.invalidate();
  const onError = (error: unknown) => {
    toast.error(errorMessage(error));
    void refresh();
  };
  const intend = trpc.fees.check.intend.useMutation({ onError });
  const undo = trpc.fees.check.undo.useMutation({ onError });
  const busy = intend.isPending || undo.isPending;
  const canMark = has("fee_structure:update");
  const data = check.data;

  const putBack = async (kind: Kind, id: string) => {
    await undo.mutateAsync({ ...args, kind, id });
    await refresh();
    toast.success(t.back);
  };
  const ignore = async (kind: Kind, item: Item) => {
    if (kind === "dues_missing") return;
    await intend.mutateAsync({ ...args, data: { kind, id: item.id, fingerprint: item.fingerprint } });
    await refresh();
    toast.success(t.ignoredOne(item.name), {
      action: { label: t.putBack, onClick: () => void putBack(kind, item.id).catch(() => undefined) },
    });
  };

  const groups = data?.groups ?? [];
  const ignored = data?.intended ?? [];
  const onIgnored = ignored.length > 0 && show === IGNORED;
  const current = onIgnored ? undefined : (groups.find((g) => g.kind === show) ?? groups[0]);
  const open = (value: string) => router.replace(`${pathname}?show=${value}`, { scroll: false });

  const section = (title: string, list: Group[]) =>
    list.length > 0 ? (
      <div>
        <h2 className="px-2.5 pb-1.5 text-xs font-semibold text-muted-foreground">{title}</h2>
        {list.map((g) => (
          <Pick key={g.kind} on={g === current} count={countOf(g)} tone={isMoney(g.kind) ? "text-danger" : "text-caution"} onClick={() => open(g.kind)}>
            {t.kinds[g.kind].short}
          </Pick>
        ))}
      </div>
    ) : null;

  return (
    <div className="pb-10">
      <div className="mt-2.5 mb-[22px]">
        <h1 className="font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">{t.title}</h1>
        <p className="mt-1.5 text-[14.5px] text-muted-foreground">{t.sub}</p>
      </div>

      {check.isError ? (
        <Card className="px-[18px] py-6 text-[13.5px]">
          <p>{errorMessage(check.error)}</p>
          <button type="button" className={cn(btn.secSm, "mt-3")} onClick={() => void check.refetch()}>
            {feesCopy.common.retry}
          </button>
        </Card>
      ) : !data ? (
        <Skeleton className="h-[420px] rounded-[14px]" />
      ) : groups.length === 0 && ignored.length === 0 ? (
        <Card>
          <AllGood />
        </Card>
      ) : (
        <Card className="grid overflow-clip lg:min-h-[420px] lg:grid-cols-[264px_minmax(0,1fr)]">
          <nav aria-label={t.title} className="border-b px-2.5 py-4 lg:border-r lg:border-b-0">
            <div className="grid gap-5 lg:sticky lg:top-20">
              {section(t.losing, groups.filter((g) => isMoney(g.kind)))}
              {section(t.also, groups.filter((g) => !isMoney(g.kind)))}
              {ignored.length > 0 ? (
                <div className={cn(groups.length > 0 && "border-t pt-3")}>
                  <Pick on={onIgnored} count={ignored.length} tone="text-muted-foreground" onClick={() => open(IGNORED)}>
                    {t.ignored}
                  </Pick>
                </div>
              ) : null}
            </div>
          </nav>

          <div className="min-w-0">
            {onIgnored ? (
              <>
                <Head title={t.ignored} why={t.ignoredWhy} />
                <IgnoredTable items={ignored} canMark={canMark} busy={busy} onPutBack={(kind, id) => void putBack(kind, id).catch(() => undefined)} />
              </>
            ) : current ? (
              <>
                <Head title={t.kinds[current.kind].title(countOf(current))} why={t.kinds[current.kind].why} />
                {current.kind === "dues_missing" ? (
                  current.items[0] ? (
                    <Link href={hrefOf(current.kind, current.items[0])} className={cn(btn.pri, "mx-[22px] mb-5")}>
                      {t.kinds.dues_missing.fix}
                    </Link>
                  ) : null
                ) : (
                  <ProblemTable kind={current.kind} items={current.items} canMark={canMark} busy={busy} onIgnore={(item) => void ignore(current.kind, item).catch(() => undefined)} />
                )}
                {current.count > current.items.length ? (
                  <p className="border-t px-[22px] py-3 text-[12.5px] text-muted-foreground">{t.more(current.count - current.items.length)}</p>
                ) : null}
              </>
            ) : (
              <AllGood />
            )}
          </div>
        </Card>
      )}
    </div>
  );
}

function Pick({ on, count, tone, onClick, children }: { on: boolean; count: number; tone: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-current={on || undefined}
      onClick={onClick}
      className={cn(
        "flex min-h-9 w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left text-[13.5px] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25",
        on ? "bg-neutral-tint font-semibold" : "font-medium text-ink-2 hover:bg-sunk",
      )}
    >
      <span className="min-w-0 flex-1">{children}</span>
      <span className={cn("font-semibold tabular-nums", tone)}>{count}</span>
    </button>
  );
}

function Head({ title, why }: { title: string; why: string }) {
  return (
    <div className="px-[22px] pt-5 pb-3.5">
      <h2 className="text-[17px] font-semibold">{title}</h2>
      <p className="mt-1 max-w-[80ch] text-[13.5px] text-muted-foreground">{why}</p>
    </div>
  );
}

function AllGood() {
  return (
    <div className="flex items-center gap-3 px-[22px] py-6">
      <CircleCheckIcon className="size-6 flex-none text-primary" aria-hidden />
      <span>
        <b className="block text-[14.5px] font-semibold">{t.allGoodTitle}</b>
        <span className="text-[13.5px] text-muted-foreground">{t.allGood}</span>
      </span>
    </div>
  );
}
