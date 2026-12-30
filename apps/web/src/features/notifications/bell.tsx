"use client";

import { Popover } from "@base-ui/react/popover";
import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";
import { BellIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { leaveThen } from "@/lib/leave-guard";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { notificationsCopy as t } from "./copy";
import { badgeText, deskHref, titleWithCount, when } from "./lib";

type Page = inferRouterOutputs<AppRouter>["notifications"]["list"];
type Item = Page["items"][number];
type Cursor = NonNullable<Page["next"]>;

const PAGE = 20;

/**
 * THE BELL (plan: .kilo/plans/2026-11-09-notifications.md, decision 2).
 *
 * The signed-in staff member's own inbox — the same rows the phone app shows,
 * so reading on one clears the other. The count polls every minute, but only
 * while the tab is in front (TanStack pauses intervals for hidden tabs), and
 * refetches when the window regains focus. The list loads only while the panel
 * is open.
 *
 * Stored links are phone app paths; `deskHref` maps them to a desk page when one
 * exists. Without one, a click just marks the row read and the panel stays.
 */
export function NotificationBell() {
  const router = useRouter();
  const utils = trpc.useUtils();
  const [open, setOpen] = useState(false);

  const count = trpc.notifications.unreadCount.useQuery(undefined, {
    refetchInterval: 180_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    staleTime: 30_000,
  });
  const unread = count.data ?? 0;
  useTitleCount(unread);

  const first = trpc.notifications.list.useQuery({ limit: PAGE }, { enabled: open, staleTime: 0 });
  const [more, setMore] = useState<Item[]>([]);
  const [cursor, setCursor] = useState<Cursor | null | undefined>(undefined);
  const [loadingMore, setLoadingMore] = useState(false);
  const [readNow, setReadNow] = useState<ReadonlySet<string>>(new Set());
  const [allRead, setAllRead] = useState(false);

  const refresh = () => {
    void utils.notifications.unreadCount.invalidate();
  };
  const markRead = trpc.notifications.markRead.useMutation({ onSettled: refresh });
  const markAll = trpc.notifications.markAllRead.useMutation({
    onSettled: () => {
      refresh();
      void utils.notifications.list.invalidate();
    },
  });

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      // A fresh look each time: page one again, no stale extra pages.
      setMore([]);
      setCursor(undefined);
      setReadNow(new Set());
      setAllRead(false);
      refresh();
    }
  };

  const items = [...(first.data?.items ?? []), ...more];
  const next = cursor === undefined ? (first.data?.next ?? null) : cursor;
  const isRead = (item: Item) =>
    Boolean(item.readAt) ||
    readNow.has(item.id) ||
    allRead;
  const anyUnread = !allRead && (unread > 0 || items.some((i) => !isRead(i)));

  const loadMore = async () => {
    if (!next || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await utils.client.notifications.list.query({ before: next, limit: PAGE });
      setMore((prev) => [...prev, ...page.items]);
      setCursor(page.next);
    } catch {
      // The button stays; another click tries again.
    } finally {
      setLoadingMore(false);
    }
  };

  const onRow = (item: Item) => {
    if (!isRead(item)) {
      setReadNow((prev) => new Set(prev).add(item.id));
      markRead.mutate({ ids: [item.id] });
    }
    const href = deskHref(item.link);
    if (href) {
      setOpen(false);
      leaveThen(() => router.push(href));
    }
  };

  const onMarkAll = () => {
    setAllRead(true);
    markAll.mutate();
  };

  const badge = badgeText(unread);

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger
        aria-label={t.open(unread)}
        title={t.title}
        className="relative grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none hover:bg-foreground/5 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-primary/25 data-[popup-open]:bg-foreground/5 data-[popup-open]:text-foreground"
      >
        <BellIcon className="size-[18px]" strokeWidth={1.8} aria-hidden />
        {badge ? (
          <span
            aria-hidden
            className="absolute top-0.5 right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-danger px-1 text-[10.5px] leading-none font-semibold text-white tabular-nums ring-2 ring-background"
          >
            {badge}
          </span>
        ) : null}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={6} className="z-50">
          <Popover.Popup
            className={cn(
              "flex max-h-[min(560px,var(--available-height))] w-[380px] max-w-[calc(100vw-24px)] flex-col rounded-[14px] bg-popover text-sm text-popover-foreground shadow-pop outline-none",
              "origin-(--transform-origin) transition-[opacity,transform] duration-150 ease-out data-[ending-style]:-translate-y-1 data-[ending-style]:opacity-0 data-[starting-style]:-translate-y-1 data-[starting-style]:opacity-0",
            )}
          >
            <div className="flex items-center gap-2 border-b border-border px-4 py-3">
              <Popover.Title className="text-[14px] font-semibold text-foreground">{t.title}</Popover.Title>
              {anyUnread && items.length > 0 ? (
                <button
                  type="button"
                  onClick={onMarkAll}
                  disabled={markAll.isPending}
                  className="ml-auto rounded-md px-1.5 py-0.5 text-[13px] font-semibold text-primary-strong outline-none hover:bg-primary-tint focus-visible:ring-[3px] focus-visible:ring-primary/25 disabled:opacity-50"
                >
                  {t.markAllRead}
                </button>
              ) : null}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
              {first.isPending ? (
                <ListSkeleton />
              ) : first.isError ? (
                <div className="flex flex-col items-center gap-2 px-4 py-8 text-center text-muted-foreground">
                  <p>{t.failed}</p>
                  <button
                    type="button"
                    onClick={() => void first.refetch()}
                    className="rounded-md px-2 py-1 text-[13px] font-semibold text-primary-strong hover:bg-primary-tint"
                  >
                    {t.retry}
                  </button>
                </div>
              ) : items.length === 0 ? (
                <p className="px-4 py-10 text-center text-muted-foreground">{t.empty}</p>
              ) : (
                <ul className="flex flex-col">
                  {items.map((item) => (
                    <li key={item.id}>
                      <Row item={item} read={isRead(item)} onClick={() => onRow(item)} />
                    </li>
                  ))}
                </ul>
              )}
              {next && !first.isPending && !first.isError ? (
                <div className="px-2 pt-1 pb-1.5">
                  <button
                    type="button"
                    onClick={() => void loadMore()}
                    disabled={loadingMore}
                    className="inline-flex h-[34px] w-full items-center justify-center gap-2 rounded-lg text-[13px] font-semibold text-ink-2 hover:bg-sunk disabled:opacity-60"
                  >
                    {loadingMore ? <Spinner className="size-3.5" /> : null}
                    {t.loadMore}
                  </button>
                </div>
              ) : null}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Row({ item, read, onClick }: { item: Item; read: boolean; onClick: () => void }) {
  const opens = deskHref(item.link) !== null;
  return (
    <button
      type="button"
      onClick={onClick}
      title={!opens && item.link ? t.phoneOnly : undefined}
      className="flex w-full items-start gap-2.5 rounded-[10px] px-2.5 py-2.5 text-left outline-none hover:bg-sunk focus-visible:bg-sunk"
    >
      <span className="mt-[7px] flex size-1.5 shrink-0 justify-center">
        {read ? null : <span className="size-1.5 rounded-full bg-primary" role="img" aria-label={t.unread} />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-baseline gap-2">
          <b className={cn("min-w-0 flex-1 truncate text-[13.5px] leading-snug", read ? "font-medium text-ink-2" : "font-semibold text-foreground")}>
            {item.title}
          </b>
          <span className="shrink-0 text-xs text-faint">{when(item.updatedAt)}</span>
        </span>
        <span className="line-clamp-2 text-[13px] leading-snug text-muted-foreground">{item.body}</span>
      </span>
    </button>
  );
}

function ListSkeleton() {
  return (
    <div className="flex flex-col gap-3 px-2.5 py-2.5">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex flex-col gap-1.5 pl-4">
          <Skeleton className="h-3.5 w-3/5" />
          <Skeleton className="h-3 w-4/5" />
        </div>
      ))}
    </div>
  );
}

/**
 * "(3) <title>" in the tab. Page titles come from Next's metadata, which
 * rewrites <title> on navigation; an observer re-applies the prefix after each
 * rewrite. `titleWithCount` is idempotent, so its own write settles the loop.
 */
function useTitleCount(n: number) {
  useEffect(() => {
    const apply = () => {
      const want = titleWithCount(document.title, n);
      if (document.title !== want) document.title = want;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => {
      observer.disconnect();
      const bare = titleWithCount(document.title, 0);
      if (document.title !== bare) document.title = bare;
    };
  }, [n]);
}
