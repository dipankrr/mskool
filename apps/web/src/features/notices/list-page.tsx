"use client";

import { PenLineIcon, PaperclipIcon, SearchIcon } from "lucide-react";
import Link from "@/components/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { NoAccess, PageHead, inputClass } from "@/features/academics/desk/ui";
import { Tabs } from "@/features/fees/desk/ui";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { noticesCopy as t } from "./copy";
import { fmtWhen, useNoticeCounts, useNoticeScope, whoParts, type Row, type Tag as NoticeTag, type View } from "./data";
import { TAGS } from "./lib";
import { Blank, Card, OpenFailed, Skeleton, StateTag, TAG_ICON, Tag, btn } from "./ui";

const VIEWS = ["all", "mine", "to_approve", "scheduled", "need_answer"] as const satisfies readonly View[];

export function NoticesPage() {
  const { can } = useNoticeScope();
  if (!can.read) return <NoAccess />;
  return <List />;
}

function List() {
  const { scope, enabled, can } = useNoticeScope();
  const router = useRouter();
  const params = useSearchParams();
  const views = VIEWS.filter((v) => (v === "to_approve" ? can.approve : v === "all" || v === "need_answer" || can.write));
  const view = views.find((v) => v === params.get("view")) ?? "all";
  const tag = TAGS.find((x) => x === params.get("tag"));
  const q = params.get("q") ?? "";
  const [typed, setTyped] = useState(q);
  const [pages, setPages] = useState(1);
  const counts = useNoticeCounts().data;

  /** Filters live in the address, so Back from a notice returns to the same list. */
  const go = (next: { view?: View; tag?: NoticeTag | ""; q?: string }) => {
    const to = new URLSearchParams();
    const now = { view, tag: tag ?? "", q, ...next };
    if (now.view !== "all") to.set("view", now.view);
    if (now.tag) to.set("tag", now.tag);
    if (now.q) to.set("q", now.q);
    setPages(1);
    router.replace(to.size ? `/notices?${to}` : "/notices", { scroll: false });
  };
  useEffect(() => {
    if (typed.trim() === q) return;
    const timer = setTimeout(() => go({ q: typed.trim() }), 300);
    return () => clearTimeout(timer);
  });

  const lists = trpc.useQueries((x) =>
    Array.from({ length: pages }, (_, i) => x.notice.list({ ...scope, view, tag, q: q || undefined, page: i + 1 }, { enabled, staleTime: 15_000 })),
  );
  // A notice sent meanwhile pushes one row onto the next page, so it can come twice.
  const rows = [...new Map(lists.flatMap((l) => l.data?.rows ?? []).map((r) => [r.id, r])).values()];
  const failed = lists.find((l) => l.isError);
  const loading = lists.some((l) => l.isPending);
  const filtered = Boolean(q || tag);

  return (
    <div className="max-w-[1140px]">
      <PageHead
        title={t.title}
        sub={t.sub}
        right={
          can.write ? (
            <Link href="/notices/new" className={btn.pri}>
              <PenLineIcon />
              {t.write}
            </Link>
          ) : null
        }
      />
      <Card>
        <Tabs
          value={view}
          onChange={(v) => go({ view: v })}
          className="overflow-x-auto [scrollbar-width:none]"
          tabs={views.map((v) => ({ value: v, label: t.views[v], count: v === "to_approve" ? counts?.toApprove : v === "need_answer" ? counts?.needAnswer : undefined }))}
        />
        <div className="flex flex-wrap items-center gap-2 border-b px-[18px] py-3">
          <label className="relative block w-[300px] max-w-full">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" aria-hidden />
            <input value={typed} maxLength={80} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setTyped("")} placeholder={t.list.search} aria-label={t.list.search} className={cn(inputClass, "pl-9")} />
          </label>
          <select aria-label={t.list.tagLabel} value={tag ?? ""} onChange={(e) => go({ tag: TAGS.find((x) => x === e.target.value) ?? "" })} className={cn(inputClass, "w-auto min-w-[150px] font-medium")}>
            <option value="">{t.list.allTags}</option>
            {TAGS.map((x) => (
              <option key={x} value={x}>
                {t.tag[x]}
              </option>
            ))}
          </select>
        </div>

        {rows.length ? (
          <ul>
            {rows.map((row) => (
              <NoticeLine key={row.id} row={row} />
            ))}
          </ul>
        ) : null}
        {loading ? (
          <div className="grid gap-4 p-[18px]" aria-busy>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex gap-3.5">
                <Skeleton className="size-9 rounded-[10px]" />
                <div className="grid flex-1 content-start gap-2">
                  <Skeleton className="h-4 w-56" />
                  <Skeleton className="h-3.5 w-[70%]" />
                </div>
              </div>
            ))}
          </div>
        ) : failed ? (
          rows.length ? (
            <p className="p-[18px] text-[13.5px] text-danger">
              {errorMessage(failed.error)}{" "}
              <button type="button" className={btn.link} onClick={() => void failed.refetch()}>
                {t.retry}
              </button>
            </p>
          ) : (
            <OpenFailed title={errorMessage(failed.error)} onRetry={() => void failed.refetch()} />
          )
        ) : rows.length === 0 ? (
          filtered ? (
            <Blank title={t.list.empty.filtered} sub={t.list.emptySub.filtered}>
              <button
                type="button"
                className={btn.sec}
                onClick={() => {
                  setTyped("");
                  go({ q: "", tag: "" });
                }}
              >
                {t.list.clear}
              </button>
            </Blank>
          ) : (
            <Blank title={t.list.empty[view]} sub={view !== "all" ? undefined : can.write ? t.list.emptySub.all : t.list.emptySub.allRead} />
          )
        ) : null}
        {!loading && !failed && lists.at(-1)?.data?.hasMore ? (
          <div className="border-t p-3 text-center">
            <button type="button" className={btn.ghostSm} onClick={() => setPages((n) => n + 1)}>
              {t.list.more}
            </button>
          </div>
        ) : null}
      </Card>
    </div>
  );
}

function NoticeLine({ row }: { row: Row }) {
  const Icon = TAG_ICON[row.tag];
  const waiting = row.replies?.needAnswer ?? 0;
  return (
    <li className="border-b last:border-b-0">
      <Link href={`/notices/${row.id}${waiting ? "?tab=replies" : ""}`} className="flex gap-3.5 px-[18px] py-3.5 outline-none hover:bg-sunk focus-visible:bg-sunk">
        <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-[10px] bg-neutral-tint text-neutral" title={t.tag[row.tag]}>
          <Icon className="size-[18px]" strokeWidth={1.8} aria-label={t.tag[row.tag]} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <b className={cn("line-clamp-2 min-w-0 text-[14.5px] font-semibold min-[1180px]:line-clamp-1", row.state === "taken_back" && "text-muted-foreground line-through")}>{row.title}</b>
            {row.fileCount ? <PaperclipIcon className="size-3.5 shrink-0 text-faint" aria-label={t.list.files(row.fileCount)} /> : null}
            <StateTag state={row.state} />
            {waiting ? <Tag tone="cau">{t.list.toAnswer(waiting)}</Tag> : null}
          </span>
          <span className="mt-0.5 block truncate text-[13.5px] text-muted-foreground">{row.excerpt}</span>
        </span>
        <span className="hidden w-[130px] shrink-0 self-center truncate min-[1180px]:w-[180px] text-[13px] text-ink-2 md:block" title={whoParts(row.audience, row.audience.labels, 99).join(", ")}>
          {whoParts(row.audience, row.audience.labels, 3).join(", ")}
        </span>
        <span className="hidden w-[112px] shrink-0 self-center text-right min-[1180px]:w-[150px] text-[13px] sm:block">
          <span className="block truncate text-ink-2">{row.mine ? t.list.you : row.authorName}</span>
          <span className="block text-muted-foreground tabular-nums">{fmtWhen(row.publishAt ?? row.createdAt)}</span>
        </span>
      </Link>
    </li>
  );
}
