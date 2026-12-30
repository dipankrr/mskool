"use client";

import type { EnquiryStatus } from "@repo/contracts";
import { mobileDigits } from "@repo/contracts/whatsapp";
import { PhoneIcon } from "lucide-react";
import Link from "@/components/link";
import { useState } from "react";
import { toast } from "sonner";

import { Textarea } from "@/components/ui/textarea";
import { WhatsAppButton, useParentMessages } from "@/components/whatsapp";
import { PageHead } from "@/features/academics/desk/ui";
import { btn, Card, Skeleton, Tabs } from "@/features/fees/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { intlLocale } from "@/lib/i18n";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import type { AppRouter } from "@repo/trpc";
import type { inferRouterOutputs } from "@trpc/server";

import { siteCopy } from "./copy";
import { useFacts, useSiteArgs } from "./use-site";

const t = siteCopy.enq;
const STATUSES: EnquiryStatus[] = ["new", "contacted", "visited", "admitted", "closed"];
const when = new Intl.DateTimeFormat(intlLocale, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Parents who filled the website's form, newest first (ADR-101). */
export function EnquiriesPage() {
  const { has } = useActiveContext();
  const canEdit = has("public_site:edit");
  const args = useSiteArgs();
  const facts = useFacts();
  const [tab, setTab] = useState<EnquiryStatus | "all">("new");
  const counts = trpc.publicSite.enquiryCounts.useQuery(args);
  const list = trpc.publicSite.enquiries.useInfiniteQuery({ ...args, status: tab === "all" ? undefined : tab, limit: 50 }, { getNextPageParam: (last) => last.next ?? undefined });
  const all = STATUSES.reduce((n, s) => n + (counts.data?.[s] ?? 0), 0);
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  const school = facts.data?.orgName ?? "";

  return (
    <div className="max-w-[980px]">
      <PageHead title={t.title} sub={t.sub} right={<Link href="/site" className={btn.sec}>{t.openEditor}</Link>} />
      <Card>
        <Tabs value={tab} onChange={setTab} className="overflow-x-auto [scrollbar-width:none]" tabs={[...STATUSES.map((s) => ({ value: s, label: t.status[s], count: counts.data?.[s] ?? 0 })), { value: "all" as const, label: t.all, count: all }]} />
        {list.isPending ? <div className="grid gap-3 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14" />)}</div> : null}
        {list.isError ? <p className="p-5 text-sm text-danger">{errorMessage(list.error)} <button type="button" className={btn.link} onClick={() => void list.refetch()}>{siteCopy.retry}</button></p> : null}
        {list.data && rows.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="font-semibold">{all === 0 ? t.empty : t.emptyFilter}</p>
            {all === 0 ? <p className="mx-auto mt-1 max-w-[46ch] text-sm text-muted-foreground">{t.emptyBody}</p> : null}
          </div>
        ) : null}
        <ul>{rows.map((e) => <Row key={e.id} enquiry={e} school={school} canEdit={canEdit} />)}</ul>
        {list.hasNextPage ? <div className="p-3 text-center"><button type="button" className={btn.sec} disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{t.more}</button></div> : null}
      </Card>
    </div>
  );
}

function Row({ enquiry: e, school, canEdit }: { enquiry: inferRouterOutputs<AppRouter>["publicSite"]["enquiries"]["items"][number]; school: string; canEdit: boolean }) {
  const { has } = useActiveContext();
  const args = useSiteArgs();
  const utils = trpc.useUtils();
  const [note, setNote] = useState(e.note ?? "");
  const update = trpc.publicSite.updateEnquiry.useMutation({
    onSuccess: async (_, input) => {
      if (input.note !== undefined) toast.success(t.noteSaved);
      await Promise.all([utils.publicSite.enquiries.invalidate(), utils.publicSite.enquiryCounts.invalidate()]);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const { m } = useParentMessages();
  const changed = note.trim() !== (e.note ?? "");
  return (
    <li className="grid gap-3 border-b px-4 py-4 last:border-b-0 md:grid-cols-[minmax(0,1fr)_minmax(0,300px)]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2.5">
          <b className="text-[15px] font-semibold">{e.parentName}</b>
          <span className="text-[13px] text-muted-foreground tabular-nums">{when.format(new Date(e.createdAt))}</span>
        </div>
        <p className="mt-0.5 text-sm text-ink-2">{[e.childName || t.noChild, e.className ? t.forClass(e.className) : ""].filter(Boolean).join(" ")}</p>
        {e.message ? <p className="mt-2 max-w-[60ch] rounded-[10px] bg-sunk px-3 py-2 text-sm whitespace-pre-wrap">{e.message}</p> : null}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <a href={`tel:${e.phone}`} className={btn.secSm}><PhoneIcon /> <span className="tabular-nums">{e.phone}</span></a>
          <WhatsAppButton look="labelled" digits={mobileDigits(e.phone)} name={e.parentName} text={m?.enquiry({ parent: e.parentName, school })} />
          {has("student:create") && e.status !== "admitted" && e.status !== "closed" ? <Link href={`/students/new?enquiry=${e.id}`} className={btn.ghostSm}>{t.admit}</Link> : null}
        </div>
      </div>
      <div className="grid content-start gap-2">
        <select aria-label={`${t.statusHead}: ${e.parentName}`} className="h-9 w-full rounded-[10px] border border-line-strong bg-card px-2.5 text-sm font-medium" value={e.status} disabled={!canEdit || update.isPending} onChange={(ev) => update.mutate({ ...args, enquiryId: e.id, status: ev.target.value as EnquiryStatus, ...(changed ? { note: note.trim() } : {}) })}>
          {STATUSES.map((s) => <option key={s} value={s}>{t.status[s]}</option>)}
        </select>
        <Textarea aria-label={`${t.note}: ${e.parentName}`} placeholder={t.notePh} value={note} maxLength={1000} disabled={!canEdit} onChange={(ev) => setNote(ev.target.value)} className="min-h-[58px] text-sm" />
        {changed ? <button type="button" className={cn(btn.secSm, "w-fit")} disabled={update.isPending} onClick={() => update.mutate({ ...args, enquiryId: e.id, note: note.trim() })}>{t.saveNote}</button> : null}
      </div>
    </li>
  );
}
