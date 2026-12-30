"use client";

import { BellIcon, ArrowRightIcon, ArrowUpDownIcon, CheckIcon, DownloadIcon, PhoneIcon, PrinterIcon, SearchIcon, SendIcon, XIcon } from "lucide-react";
import Link from "@/components/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import type { inferRouterOutputs } from "@trpc/server";

import type { AppRouter } from "@repo/trpc";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DeskDialog } from "@/features/academics/desk/ui";
import { useClasses } from "@/features/classes/use-classes";
import { useSections } from "@/features/sections/use-sections";
import { useActiveContext } from "@/features/session/active-context";
import { ClassPicker, SectionPicker } from "@/features/students/desk-list/class-section-pickers";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";
import { WhatsAppButton, WhatsAppIcon, WhatsAppQueue, useParentMessages } from "@/components/whatsapp";

import { feesCopy } from "../copy";
import { downloadText, initials, paise, printHtml, rupees, rupeesOf, shortDate, toCsv } from "../format";
import { Card, Seg, Skeleton, btn, td, th } from "../ui";

const t = feesCopy.dues;
type List = inferRouterOutputs<AppRouter>["fees"]["dashboard"]["list"];
type Row = List["rows"][number];
type Show = "owes" | "paid" | "not_billed" | "all";
type Late = "this_month" | "one" | "two_three" | "four_plus";
type Sort = "oldest" | "highest" | "name";

const HUES = [
  ["bg-area-students-tint", "text-area-students"],
  ["bg-area-staff-tint", "text-area-staff"],
  ["bg-area-exams-tint", "text-area-exams"],
  ["bg-area-fees-tint", "text-area-fees"],
] as const;

const AGING: { key: "all" | Late; color: string }[] = [
  { key: "all", color: "#98A2B3" },
  { key: "this_month", color: "#F0B45A" },
  { key: "one", color: "#F39A6B" },
  { key: "two_three", color: "#E0574B" },
  { key: "four_plus", color: "#912018" },
];

const PAGE_SIZE = 25;

/**
 * DUES — who owes what, and how late. Tabs split owing, paid up, not billed
 * and everyone; the aging cards narrow owing by how late it is; the Year view
 * swaps the money columns for twelve month boxes. Ticks print due notices.
 * Mockup: docs/design/web/prototype/fees-desk.html#dues.
 */
export function DuesPage() {
  const params = useSearchParams();
  const router = useRouter();
  const { scopeArgs, activeSession, has, organizationId, schoolId } = useActiveContext();
  const remindFees = trpc.deskReminders.fees.useMutation();
  const [remindIds, setRemindIds] = useState<string[] | null>(null);
  const utils = trpc.useUtils();
  const yearId = activeSession?.id ?? "";

  const show = (params.get("show") as Show | null) ?? "owes";
  const late = (params.get("late") as Late | null) ?? null;
  const view = params.get("view") === "year" ? "year" : "list";
  const sort = (params.get("sort") as Sort | null) ?? "oldest";
  const page = Math.max(1, Number(params.get("page") ?? "1") || 1);
  const classId = params.get("class");
  const sectionId = params.get("section");
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [search, setSearch] = useState(query.trim());
  const [pop, setPop] = useState<"class" | "section" | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);

  const setParams = (patch: Record<string, string | null>, keepPage = false) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    if (!keepPage) next.delete("page");
    router.replace(`/fees/dues${next.size ? `?${next}` : ""}`, { scroll: false });
  };

  useEffect(() => {
    const id = setTimeout(() => {
      const q = query.trim();
      setSearch(q);
      if ((params.get("q") ?? "") !== q) setParams({ q: q || null });
    }, 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const input = {
    ...scopeArgs(),
    academicYearId: yearId,
    show,
    sort,
    page,
    pageSize: PAGE_SIZE,
    view,
    ...(classId ? { classId } : {}),
    ...(sectionId ? { sectionId } : {}),
    ...(search ? { search } : {}),
    ...(late && show === "owes" ? { late } : {}),
  } as const;
  const list = trpc.fees.dashboard.list.useQuery(input, {
    enabled: Boolean(yearId) && has("fee_report:read"),
    staleTime: 30 * 1000,
    placeholderData: (prev) => prev,
  });

  // Classes whose earlier payments are still being typed in (ADR-113): what they
  // owe isn't known yet, so nobody asks them. The server refuses the reminder too.
  const oldFees = trpc.oldFees.board.useQuery(
    { ...scopeArgs(), academicYearId: yearId },
    { enabled: Boolean(yearId) && has("student_fee_assignment:create"), staleTime: 30 * 1000 },
  );
  const settling = useMemo(() => (oldFees.data?.classes ?? []).filter((c) => c.state === "started").map((c) => c.name), [oldFees.data]);

  const classes = useClasses();
  const sections = useSections();
  const classList = useMemo(() => classes.data ?? [], [classes.data]);
  const classSections = useMemo(() => (sections.data ?? []).filter((s) => s.classId === classId), [sections.data, classId]);

  const data = list.data;
  const rows = data?.rows ?? [];
  const tickedRows = rows.filter((r) => ticked.has(r.studentId));
  const askRows = tickedRows.filter((r) => paise(r.dueNow) > 0n && !r.held);
  const [waQueue, setWaQueue] = useState(false);
  const { m, school } = useParentMessages();
  const allTicked = rows.length > 0 && rows.every((r) => ticked.has(r.studentId));
  const owingTotal = data ? data.aging.reduce((acc, a) => acc + paise(a.amount), 0n) : 0n;
  const owingCount = data?.tabs.owes ?? 0;

  const print = async (which: "list" | "notices", ids?: string[]) => {
    setBusy(which);
    try {
      const doc =
        which === "list"
          ? await utils.fees.document.defaulters.fetch({ ...scopeArgs(), data: { academicYearId: yearId, ...(classId ? { classId } : {}), ...(sectionId ? { sectionId } : {}) } })
          : await utils.fees.document.notices.fetch({ ...scopeArgs(), data: { academicYearId: yearId, studentIds: ids!, perPage: 2 } });
      printHtml(doc.html, () => toast.error(feesCopy.common.popupBlocked));
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const exportCsv = async (only?: Row[]) => {
    setBusy("export");
    try {
      let all: Row[] = only ?? [];
      if (!only) {
        for (let p = 1; ; p++) {
          const chunk = await utils.fees.dashboard.list.fetch({ ...input, view: "list", page: p, pageSize: 100 });
          all = all.concat(chunk.rows);
          if (p >= chunk.totalPages) break;
        }
      }
      const lines = all.map((r) => [
        r.admissionNumber,
        r.studentName,
        r.className,
        r.sectionName ?? "",
        r.rollNumber ?? "",
        r.parentName ?? "",
        r.parentPhone ?? "",
        r.dueNow,
        r.overdue,
        r.thisMonth,
        r.previousDues,
        r.later,
        r.oldestDueDate ?? "",
        r.lastPaymentDate ?? "",
      ]);
      downloadText(t.csv.file(activeSession?.name ?? "session"), toCsv(t.csv.head, lines));
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const toggle = (id: string) => {
    const next = new Set(ticked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setTicked(next);
  };

  const emptyText = search ? (t.empty.search as (q: string) => string)(search) : (t.empty[show] as string);

  return (
    <div className="pb-24">
      <div className="mt-2.5 mb-[22px] flex flex-wrap items-end gap-4">
        <div>
          <h1 className="font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">{t.title}</h1>
          <p className="mt-1.5 text-[14.5px] text-muted-foreground">
            {data ? t.lede(rupeesOf(owingTotal), owingCount, activeSession?.name ?? "") : " "}
          </p>
        </div>
        <div className="ml-auto">
          <Seg
            label={t.view.list}
            value={view}
            onChange={(v) => setParams({ view: v === "year" ? "year" : null }, true)}
            options={[
              { value: "list", label: t.view.list },
              { value: "year", label: t.view.year },
            ]}
          />
        </div>
      </div>

      {settling.length ? (
        <p className="mb-3.5 rounded-[10px] bg-caution-tint px-3.5 py-2.5 text-[13px] text-ink-2">
          {t.settling.notice(settling.join(", "))}{" "}
          <Link href="/fees/old" className={btn.link}>
            {t.settling.open}
          </Link>
        </p>
      ) : null}

      <div role="tablist" className="mb-3.5 flex gap-1 border-b border-line-strong">
        {(["owes", "paid", "not_billed", "all"] as const).map((key) => {
          const count = data ? { owes: data.tabs.owes, paid: data.tabs.paid, not_billed: data.tabs.notBilled, all: data.tabs.all }[key] : null;
          const on = show === key;
          const red = key === "owes";
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => {
                setTicked(new Set());
                setParams({ show: key === "owes" ? null : key, late: null });
              }}
              className={cn(
                "relative flex h-10 items-center gap-[7px] px-3 font-semibold text-muted-foreground hover:text-foreground",
                on && "text-foreground after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-sm after:bg-foreground",
              )}
            >
              {t.tabs[key === "not_billed" ? "notBilled" : key]}
              {count !== null ? (
                <span
                  className={cn(
                    "rounded-full px-[7px] text-xs leading-[19px] font-semibold tabular-nums",
                    red ? (on ? "bg-danger text-white" : "bg-danger-tint text-danger") : on ? "bg-foreground text-white" : "bg-neutral-tint text-neutral",
                  )}
                >
                  {count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {show === "owes" ? (
        <div className="mb-4 grid grid-cols-2 gap-2.5 md:grid-cols-5">
          {AGING.map(({ key, color }) => {
            const row = key === "all" ? null : data?.aging.find((a) => a.key === key);
            const amount = key === "all" ? owingTotal : paise(row?.amount ?? "0");
            const students = key === "all" ? owingCount : (row?.students ?? 0);
            const pct = owingTotal > 0n ? Number((amount * 100n) / owingTotal) : 0;
            const on = (late ?? "all") === key;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                onClick={() => setParams({ late: key === "all" ? null : key })}
                className={cn(
                  "rounded-xl bg-card px-3.5 py-3 text-left shadow-[0_0_0_1px_var(--border)] hover:shadow-[0_0_0_1px_var(--line-strong)]",
                  on && "shadow-[0_0_0_1.5px_var(--foreground)] hover:shadow-[0_0_0_1.5px_var(--foreground)]",
                )}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                  <i className="size-2 rounded-[3px]" style={{ background: color }} aria-hidden />
                  {t.aging[key === "all" ? "all" : key]}
                </div>
                {data ? (
                  <>
                    <div className="mt-1 font-heading text-xl font-medium tabular-nums">{rupeesOf(amount)}</div>
                    <div className="text-xs text-muted-foreground">{t.aging.students(students)}</div>
                  </>
                ) : (
                  <>
                    <Skeleton className="mt-1.5 h-6 w-24" />
                    <Skeleton className="mt-1.5 h-3 w-16" />
                  </>
                )}
                <div className="mt-2 h-1 overflow-hidden rounded-full bg-neutral-tint">
                  <i className="block h-full" style={{ width: `${key === "all" ? 100 : pct}%`, background: color }} />
                </div>
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="mb-3.5 flex flex-wrap items-center gap-2">
        <ClassPicker
          open={pop === "class"}
          onOpenChange={(o) => setPop(o ? "class" : null)}
          classes={classList}
          classId={classId}
          total={undefined}
          onPick={(id) => {
            setPop(null);
            setParams({ class: id, section: null });
          }}
        />
        <SectionPicker
          open={pop === "section"}
          onOpenChange={(o) => setPop(o ? "section" : null)}
          sections={classSections}
          sectionId={sectionId}
          disabled={!classId || classSections.length === 0}
          countOf={() => undefined}
          onPick={(id) => {
            setPop(null);
            setParams({ section: id });
          }}
        />
        <label className="flex h-[38px] max-w-[420px] min-w-[200px] flex-1 cursor-text items-center gap-2 rounded-lg border border-line-strong bg-card px-3 text-muted-foreground focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/15">
          <SearchIcon className="size-[15px] flex-none" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.search}
            aria-label={t.search}
            className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-faint"
          />
          {query ? (
            <button type="button" onClick={() => setQuery("")} aria-label={feesCopy.common.cancel} className="text-faint hover:text-foreground">
              <XIcon className="size-4" aria-hidden />
            </button>
          ) : null}
        </label>
        <div className="ml-auto flex gap-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger render={<button type="button" className={btn.ghost} aria-label={t.sortLabel} />}>
              <ArrowUpDownIcon aria-hidden />
              {t.sort[sort]}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {(["oldest", "highest", "name"] as const).map((key) => (
                <DropdownMenuItem key={key} onClick={() => setParams({ sort: key === "oldest" ? null : key })}>
                  {key === sort ? <CheckIcon aria-hidden /> : <span className="size-4" />}
                  {t.sort[key]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <button type="button" className={btn.ghost} title={t.printTitle} disabled={busy !== null || owingCount === 0} onClick={() => void print("list")}>
            <PrinterIcon aria-hidden />
            {t.print}
          </button>
          <button type="button" className={btn.ghost} disabled={busy !== null || !data?.total} onClick={() => void exportCsv()}>
            <DownloadIcon aria-hidden />
            {busy === "export" ? t.exporting : t.export}
          </button>
        </div>
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-separate border-spacing-0 text-[13.5px]">
            <thead>
              <tr>
                <th className={cn(th, "w-11 pr-0")}>
                  <Tick on={allTicked} label={t.tickAll} onClick={() => setTicked(allTicked ? new Set() : new Set(rows.map((r) => r.studentId)))} />
                </th>
                <th className={th}>{t.cols.student}</th>
                <th className={th}>{t.cols.class}</th>
                <th className={th}>{t.cols.parent}</th>
                {view === "list" ? (
                  <>
                    <th className={cn(th, "text-right")}>{t.cols.dueNow}</th>
                    <th className={cn(th, "text-right")}>{t.cols.overdue}</th>
                    <th className={cn(th, "text-right")}>{t.cols.thisMonth}</th>
                    <th className={cn(th, "text-right")}>{t.cols.previous}</th>
                    <th className={th}>{t.cols.oldest}</th>
                    <th className={th}>{t.cols.lastPaid}</th>
                  </>
                ) : (
                  <>
                    <th className={th}>
                      <div className="grid grid-cols-[repeat(12,18px)] gap-[3px] text-center text-[10px] font-semibold text-faint">
                        {(data?.months ?? []).map((m) => (
                          <span key={m.key} className={cn(m.current && "text-foreground")}>
                            {m.label.charAt(0)}
                          </span>
                        ))}
                      </div>
                    </th>
                    <th className={cn(th, "text-right")}>{t.cols.dueNow}</th>
                  </>
                )}
                <th className={cn(th, "w-[150px]")} />
              </tr>
            </thead>
            <tbody>
              {list.isPending ? (
                Array.from({ length: 8 }, (_, i) => (
                  <tr key={i}>
                    <td colSpan={view === "list" ? 11 : 7} className={td}>
                      <Skeleton className="h-8 w-full" />
                    </td>
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-5 py-14 text-center text-muted-foreground">
                    {list.isError ? feesCopy.common.loadFailed : emptyText}
                  </td>
                </tr>
              ) : (
                rows.map((row, i) => (
                  <DueRow key={row.studentId} row={row} hue={HUES[i % HUES.length]!} view={view} on={ticked.has(row.studentId)} onTick={() => toggle(row.studentId)} canCollect={has("fee_payment:create")} onRemind={() => setRemindIds([row.studentId])} labels={(data?.months ?? []).map((m) => m.label)} />
                ))
              )}
            </tbody>
          </table>
        </div>
        {data && data.total > 0 ? (
          <div className="flex items-center gap-2.5 border-t px-4 py-[11px] text-[13px] text-muted-foreground">
            {t.showing((data.page - 1) * PAGE_SIZE + 1, Math.min(data.page * PAGE_SIZE, data.total), data.total)}
            <div className="ml-auto flex gap-1.5">
              <button type="button" className={btn.secSm} disabled={data.page <= 1} onClick={() => setParams({ page: String(data.page - 1) }, true)}>
                {t.prev}
              </button>
              <button type="button" className={btn.secSm} disabled={data.page >= data.totalPages} onClick={() => setParams({ page: String(data.page + 1) }, true)}>
                {t.next}
              </button>
            </div>
          </div>
        ) : null}
      </Card>

      <BulkBar
        count={tickedRows.length}
        busy={busy}
        onNotices={() => void print("notices", askRows.map((r) => r.studentId))}
        canNotices={askRows.length > 0}
        why={askRows.length === 0 && tickedRows.some((r) => r.held) ? t.settling.wait : undefined}
        onRemind={() => setRemindIds(askRows.map((r) => r.studentId))}
        onWhatsapp={() => setWaQueue(true)}
        canWhatsapp={askRows.some((r) => r.parentWhatsapp)}
        onExport={() => void exportCsv(tickedRows)}
        onClear={() => setTicked(new Set())}
      />
      <WhatsAppQueue
        open={waQueue}
        onOpenChange={setWaQueue}
        items={askRows.map((r) => ({
          key: r.studentId,
          student: r.studentName,
          parent: r.parentName ?? "",
          digits: r.parentWhatsapp,
          text: m?.dues({ parent: r.parentName, child: r.studentName, school, amount: r.dueNow, since: r.oldestDueDate }),
        }))}
      />
      {remindIds ? (
        <DeskDialog
          title={t.bulk.remindTitle(remindIds.length)}
          body={t.bulk.remindBody}
          confirm={t.bulk.remindSend}
          pending={remindFees.isPending}
          onClose={() => setRemindIds(null)}
          onSubmit={async () => {
            try {
              if (!schoolId) return;
              const out = (await remindFees.mutateAsync({ organizationId, schoolId, studentIds: remindIds })) as { sent: number; recently: number; noApp: number };
              toast.success(t.bulk.reminded(out.sent, out.recently, out.noApp));
              setRemindIds(null);
            } catch (e) {
              toast.error(errorMessage(e));
            }
          }}
        />
      ) : null}
    </div>
  );
}

function Tick({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "grid size-[17px] place-items-center rounded-[5px] border-[1.5px] border-[#C3C9D3] bg-card text-white",
        on && "border-primary bg-primary",
      )}
    >
      {on ? <CheckIcon className="size-[11px]" strokeWidth={3} aria-hidden /> : null}
    </button>
  );
}

const BOX: Record<string, string> = {
  paid: "bg-[#3BA672]",
  due: "bg-[#E0574B]",
  partial: "bg-[linear-gradient(135deg,#3BA672_50%,#E0574B_50%)]",
  upcoming: "bg-neutral-tint shadow-[inset_0_0_0_1px_#E4E7EC]",
  none: "bg-neutral-tint",
};

function DueRow({
  row,
  hue,
  view,
  on,
  onTick,
  canCollect,
  onRemind,
  labels,
}: {
  row: Row;
  hue: readonly [string, string];
  view: "list" | "year";
  on: boolean;
  onTick: () => void;
  canCollect: boolean;
  /** Its class's earlier payments are still being added, so nobody is asked for money yet. */
  onRemind: () => void;
  labels: string[];
}) {
  const owes = paise(row.dueNow) > 0n;
  const overdue = paise(row.overdue) > 0n;
  const months = row.monthStates ?? [];
  const { m, school } = useParentMessages();
  return (
    <tr className={cn("group hover:[&>td]:bg-sunk", on && "[&>td]:bg-[#F1F8F4] hover:[&>td]:bg-[#F1F8F4]")}>
      <td className={cn(td, "pr-0")}>
        <Tick on={on} label={t.tick(row.studentName)} onClick={onTick} />
      </td>
      <td className={td}>
        <div className="flex items-center gap-[11px]">
          <span className={cn("grid size-[34px] flex-none place-items-center rounded-full text-[12.5px] font-semibold", hue[0], hue[1])}>{initials(row.studentName)}</span>
          <div>
            <Link href={`/fees/students/${row.studentId}`} className="block leading-[1.25] font-semibold hover:underline">
              {row.studentName}
            </Link>
            <span className="text-[12.5px] text-muted-foreground">{row.admissionNumber}</span>
          </div>
        </div>
      </td>
      <td className={cn(td, "font-semibold")}>{[row.className, row.sectionName].filter(Boolean).join(" ")}</td>
      <td className={td}>
        {row.parentName ? (
          <>
            <b className="block leading-[1.25] font-medium">{row.parentName}</b>
            <span className="text-[12.5px] text-muted-foreground tabular-nums">{row.parentPhone}</span>
          </>
        ) : (
          <span className="text-faint">—</span>
        )}
      </td>
      {view === "list" ? (
        <>
          <td className={cn(td, "text-right font-semibold tabular-nums", owes ? (overdue || paise(row.previousDues) > 0n ? "text-danger" : "") : "font-medium text-faint")}>
            {row.billed || owes ? rupees(row.dueNow) : <span className="text-caution">{t.notBilled}</span>}
          </td>
          <td className={cn(td, "text-right tabular-nums")}>
            {overdue ? (
              <span className="font-semibold text-danger">
                {rupees(row.overdue)}
                <small className="block text-xs font-medium text-muted-foreground">{t.months(row.overdueMonths)}</small>
              </span>
            ) : (
              <span className="text-faint">—</span>
            )}
          </td>
          <td className={cn(td, "text-right tabular-nums")}>{paise(row.thisMonth) > 0n ? rupees(row.thisMonth) : <span className="text-faint">—</span>}</td>
          <td className={cn(td, "text-right tabular-nums")}>{paise(row.previousDues) > 0n ? rupees(row.previousDues) : <span className="text-faint">—</span>}</td>
          <td className={td}>{row.oldestDueDate ? shortDate(row.oldestDueDate) : <span className="text-faint">—</span>}</td>
          <td className={cn(td, "text-muted-foreground")}>{row.lastPaymentDate ? shortDate(row.lastPaymentDate) : t.never}</td>
        </>
      ) : (
        <>
          <td className={td}>
            <div className="grid grid-cols-[repeat(12,18px)] gap-[3px]">
              {months.map((state, i) => (
                <i key={i} className={cn("block size-[18px] rounded-[5px]", BOX[state] ?? BOX.none)} title={labels[i]} />
              ))}
            </div>
          </td>
          <td className={cn(td, "text-right font-semibold tabular-nums", owes ? "text-danger" : "font-medium text-faint")}>{rupees(row.dueNow)}</td>
        </>
      )}
      <td className={cn(td, "text-right")}>
        <span className="inline-flex gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          {row.parentPhone ? (
            <a href={`tel:${row.parentPhone}`} className={btn.iconSm} title={t.call(row.parentName ?? "")} aria-label={t.call(row.parentName ?? "")}>
              <PhoneIcon aria-hidden />
            </a>
          ) : null}
          {owes ? (
            // aria-disabled, not disabled: the reason must still show on hover.
            <button
              type="button"
              onClick={row.held ? undefined : onRemind}
              aria-disabled={row.held}
              className={cn(btn.iconSm, row.held && "cursor-not-allowed opacity-45")}
              title={row.held ? t.settling.wait : t.bulk.remindRow}
              aria-label={row.held ? t.settling.wait : t.bulk.remindRow}
            >
              <BellIcon aria-hidden />
            </button>
          ) : null}
          <Link href={`/fees/students/${row.studentId}`} className={btn.iconSm} title={t.feePage} aria-label={t.feePage}>
            <ArrowRightIcon aria-hidden />
          </Link>
        </span>{" "}
        {/* Always in view, unlike Call: it is how most families are reached. */}
        <WhatsAppButton
          digits={row.parentWhatsapp}
          name={row.parentName ?? ""}
          why={row.held && owes ? t.settling.wait : undefined}
          text={
            owes
              ? m?.dues({ parent: row.parentName, child: row.studentName, school, amount: row.dueNow, since: row.oldestDueDate })
              : m?.hello({ parent: row.parentName, child: row.studentName, school })
          }
          className="align-middle"
        />{" "}
        {canCollect && owes ? (
          <Link href={`/fees/collect?student=${row.studentId}`} className={btn.secSm}>
            {t.collect}
          </Link>
        ) : null}
      </td>
    </tr>
  );
}

const bulkAction =
  "flex h-[34px] items-center gap-[7px] rounded-[9px] px-3 text-[13px] font-semibold whitespace-nowrap text-white outline-none hover:bg-white/12 focus-visible:ring-2 focus-visible:ring-white/60 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent [&_svg]:size-[15px]";

function BulkBar({
  count,
  busy,
  why,
  canNotices,
  onNotices,
  onRemind,
  onWhatsapp,
  canWhatsapp,
  onExport,
  onClear,
}: {
  count: number;
  busy: string | null;
  /** Why nobody ticked can be asked yet, in place of each button's hint. */
  why: string | undefined;
  canNotices: boolean;
  onNotices: () => void;
  onRemind: () => void;
  onWhatsapp: () => void;
  canWhatsapp: boolean;
  onExport: () => void;
  onClear: () => void;
}) {
  const on = count > 0;
  const b = t.bulk;
  return (
    <div className="pointer-events-none sticky bottom-[22px] z-40 flex h-0 items-start justify-center">
      <div
        role="toolbar"
        aria-label={b.selected(count)}
        aria-hidden={!on}
        inert={!on}
        className={cn(
          "pointer-events-auto flex items-center gap-1 rounded-[14px] bg-foreground py-1.5 pr-1.5 pl-4 text-white shadow-[0_12px_32px_rgb(16_24_40/0.28)] transition-[transform,opacity] duration-200",
          on ? "-translate-y-full opacity-100" : "translate-y-0 opacity-0",
        )}
      >
        <span className="mr-2.5 font-semibold whitespace-nowrap tabular-nums">{b.selected(count)}</span>
        <button type="button" className={bulkAction} disabled={!canNotices || busy !== null} title={why} onClick={onNotices}>
          <PrinterIcon aria-hidden />
          {b.notices}
        </button>
        <button type="button" className={bulkAction} disabled={!canNotices || busy !== null} title={why ?? b.remindHint} onClick={onRemind}>
          <SendIcon aria-hidden />
          {b.remind}
        </button>
        <button type="button" className={bulkAction} disabled={!canWhatsapp || busy !== null} title={why ?? b.whatsappHint} onClick={onWhatsapp}>
          <WhatsAppIcon />
          {b.whatsapp}
        </button>
        <button type="button" className={bulkAction} disabled={busy !== null} onClick={onExport}>
          <DownloadIcon aria-hidden />
          {b.export}
        </button>
        <span className="mx-1 h-5 w-px bg-white/20" aria-hidden />
        <button type="button" aria-label={b.clear} title={b.clear} onClick={onClear} className={cn(bulkAction, "w-[34px] justify-center px-0")}>
          <XIcon aria-hidden />
        </button>
      </div>
    </div>
  );
}
