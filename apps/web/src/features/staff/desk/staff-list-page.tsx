"use client";

import { branchTitle } from "@repo/contracts/branch-name";
import { DownloadIcon, PlusIcon, SearchIcon, StarIcon } from "lucide-react";
import Link from "@/components/link";
import { LoadFailed, readFailed } from "@/components/load-failed";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { useActiveContext } from "@/features/session/active-context";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { staffCopy as c } from "./copy";
import { fmtDate, fmtDay, fullName, hasLeft, inTab, matches, tabCounts, teachingTags, todayIst, type StaffRow, type StaffTab } from "./data";
import { AddedDialog, ExportDialog, InviteDialog, LeaveDialog, StaffFormDialog, StatusDialog } from "./dialogs";
import { roleLabel } from "./roles-meta";
import { AppTag, Card, NoAccess, PageHead, RowMenu, Skeleton, StaffFace, StatusTag, Tabs, btn, td, th } from "./ui";

type Dialog =
  | { kind: "add" }
  | { kind: "added"; id: string; name: string; firstName: string; lastName: string }
  | { kind: "invite"; row: Pick<StaffRow, "id" | "firstName" | "lastName"> }
  | { kind: "status"; row: StaffRow }
  | { kind: "leave"; row: StaffRow }
  | { kind: "export" };

const TABS: StaffTab[] = ["all", "teaching", "office", "notOnApp", "left"];

/**
 * STAFF — the branch's people in one table: who they are, their job, what they
 * teach this session, whether they are on the app and whether they are at
 * work. Tabs split teaching from office; "Not on the app" is the list to
 * send joining codes to. A row opens the person's page.
 */
export function StaffListPage() {
  const router = useRouter();
  const search = useSearchParams();
  const { organizationId, schoolId, schools, has } = useActiveContext();
  const [tab, setTab] = useState<StaffTab>((search.get("tab") as StaffTab) || "all");
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const list = trpc.staff.list.useQuery(
    { organizationId, schoolId: schoolId ?? "", includeInactive: true },
    { enabled: Boolean(schoolId) && has("staff:read"), staleTime: 30_000 },
  );
  const ending = trpc.role.ending.useQuery(
    { organizationId, forSchoolId: schoolId ?? "" },
    { enabled: Boolean(schoolId) && has("role_assignment:read"), staleTime: 60_000 },
  );

  // People who run every branch have one record, at their home branch: show them here too.
  const across = trpc.staff.acrossBranches.useQuery(
    { organizationId, schoolId: schoolId ?? "" },
    { enabled: Boolean(schoolId) && has("staff:read"), staleTime: 60_000 },
  );

  // The sidebar's "+ Add staff" lands here with ?create=1.
  useEffect(() => {
    if (search.get("create") && has("staff:create")) {
      setDialog({ kind: "add" });
      router.replace("/staff");
    }
  }, [search, has, router]);

  useEffect(() => {
    const asked = search.get("tab") as StaffTab | null;
    if (asked) setTab(asked);
  }, [search]);

  // "/" jumps to search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key === "/" && !(t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable))) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const rows = useMemo(() => list.data ?? [], [list.data]);
  const counts = useMemo(() => tabCounts(rows), [rows]);
  const q = query.trim();
  const visible = useMemo(
    () =>
      rows
        .filter((r) => (q ? matches(r, q) && (tab === "left" ? hasLeft(r) : true) : inTab(r, tab)))
        .sort((a, b) => Number(hasLeft(a)) - Number(hasLeft(b)) || fullName(a).localeCompare(fullName(b))),
    [rows, q, tab],
  );

  const runners = useMemo(
    () => (tab !== "all" && !q ? [] : (across.data ?? []).filter((r) => tab !== "left" && (!q || fullName(r).toLowerCase().includes(q.toLowerCase())))),
    [across.data, tab, q],
  );

  if (!has("staff:read")) return <NoAccess />;

  const branch = branchTitle(schools, schoolId);
  const today = todayIst();
  const onLeaveToday = rows.filter((r) => r.status === "on_leave").length;
  const soon = (ending.data ?? []).filter((r) => r.expiresAt >= new Date().toISOString());
  const canEdit = has("staff:update");

  return (
    <div className="pb-16">
      <PageHead
        title={c.list.title}
        sub={list.data ? c.list.sub(branch, counts.all) : " "}
        right={
          <>
            {has("staff:export") ? (
              <button type="button" className={btn.sec} onClick={() => setDialog({ kind: "export" })}>
                <DownloadIcon />
                {c.list.export}
              </button>
            ) : null}
            {has("staff:create") ? (
              <button type="button" className={btn.pri} onClick={() => setDialog({ kind: "add" })}>
                <PlusIcon />
                {c.list.add}
              </button>
            ) : null}
          </>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Figure label={c.list.figures.working} value={list.data ? counts.all : null} onClick={() => setTab("all")} />
        <Figure label={c.list.figures.teaching} value={list.data ? counts.teaching : null} onClick={() => setTab("teaching")} />
        <Figure label={c.list.figures.onLeave} value={list.data ? onLeaveToday : null} tone={onLeaveToday ? "info" : undefined} />
        <Figure
          label={c.list.figures.notOnApp}
          value={list.data ? counts.notOnApp : null}
          tone={counts.notOnApp ? "cau" : undefined}
          onClick={() => setTab("notOnApp")}
        />
        {has("role_assignment:read") ? (
          <Card className="px-4 py-3">
            <span className="text-[12.5px] font-medium text-muted-foreground">{c.list.figures.ending}</span>
            {ending.isLoading ? (
              <Skeleton className="mt-2 h-5 w-24" />
            ) : readFailed(ending) ? (
              <LoadFailed of={[ending]} className="mt-1 px-0 py-0 text-[13px]" />
            ) : soon.length ? (
              <ul className="mt-1 grid gap-0.5">
                {soon.slice(0, 2).map((r) => (
                  <li key={r.id} className="truncate text-[12.5px]">
                    <Link href={`/staff/${r.staffId}`} className="font-semibold hover:underline">
                      {r.name}
                    </Link>{" "}
                    <span className="text-muted-foreground">
                      {roleLabel(r.roleType)} · {fmtDay(r.expiresAt)}
                    </span>
                  </li>
                ))}
                {soon.length > 2 ? <li className="text-xs text-muted-foreground">+{soon.length - 2}</li> : null}
              </ul>
            ) : (
              <span className="mt-1 block text-[13px] text-faint">{c.list.figures.noneEnding}</span>
            )}
          </Card>
        ) : null}
      </div>

      <Card className="overflow-hidden">
        <Tabs
          value={tab}
          onChange={(v) => setTab(v)}
          tabs={TABS.map((t) => ({ value: t, label: c.list.tabs[t], count: counts[t] || undefined }))}
          right={
            <label className="flex h-[30px] w-[280px] items-center gap-2 rounded-[9px] bg-sunk px-2.5 text-muted-foreground focus-within:ring-[3px] focus-within:ring-primary/15">
              <SearchIcon className="size-[15px]" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && setQuery("")}
                placeholder={c.list.search}
                className="h-full flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-faint"
              />
              <kbd className="rounded bg-card px-1.5 text-[11px] text-faint shadow-[inset_0_0_0_1px_var(--line-strong)]">/</kbd>
            </label>
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-0 text-[13.5px]">
            <thead>
              <tr>
                <th className={cn(th, "pl-[18px]")}>{c.list.cols.name}</th>
                <th className={th}>{c.list.cols.job}</th>
                <th className={th}>{c.list.cols.teaches}</th>
                <th className={th}>{c.list.cols.phone}</th>
                <th className={th}>{c.list.cols.app}</th>
                <th className={th}>{c.list.cols.status}</th>
                <th className={cn(th, "w-10")} />
              </tr>
            </thead>
            <tbody>
              {list.isLoading
                ? Array.from({ length: 6 }, (_, i) => (
                    <tr key={i}>
                      <td className={cn(td, "pl-[18px]")} colSpan={7}>
                        <Skeleton className="h-6 w-full" />
                      </td>
                    </tr>
                  ))
                : visible.map((r) => {
                    const name = fullName(r);
                    const tags = teachingTags(r.teaching);
                    const left = hasLeft(r);
                    return (
                      <tr
                        key={r.id}
                        onClick={() => router.push(`/staff/${r.id}`)}
                        className={cn("group cursor-pointer hover:bg-sunk/70", left && "text-muted-foreground")}
                      >
                        <td className={cn(td, "pl-[18px]")}>
                          <div className="flex items-center gap-3">
                            <StaffFace name={name} id={r.id} photo={r.photo} size={34} className={cn(left && "opacity-60")} />
                            <span className="min-w-0">
                              <Link href={`/staff/${r.id}`} onClick={(e) => e.stopPropagation()} className="block font-semibold text-foreground hover:underline">
                                {name}
                              </Link>
                              <span className="text-xs text-muted-foreground">{r.employeeCode}</span>
                            </span>
                          </div>
                        </td>
                        <td className={td}>{r.designation ?? <span className="text-faint">{c.none}</span>}</td>
                        <td className={cn(td, "max-w-[340px] whitespace-normal")}>
                          {left ? (
                            <span className="text-faint">{r.dateOfLeaving ? c.list.leftOn(fmtDate(r.dateOfLeaving)) : c.none}</span>
                          ) : tags.all.length ? (
                            <div className="flex flex-wrap gap-1" title={tags.all.map((t) => t.label).join("\n")}>
                              {tags.shown.map((t) => (
                                <span
                                  key={t.key}
                                  className={cn(
                                    "inline-flex items-center gap-1 rounded-md bg-neutral-tint px-1.5 text-xs leading-[22px] font-medium whitespace-nowrap text-ink-2",
                                    t.classTeacher && "bg-caution-tint text-[#7A4A03]",
                                  )}
                                >
                                  {t.classTeacher ? <StarIcon className="size-3 fill-current" aria-label={c.list.classTeacher} /> : null}
                                  {t.label}
                                </span>
                              ))}
                              {tags.more ? <span className="text-xs leading-[22px] font-semibold text-muted-foreground">{c.list.moreTags(tags.more)}</span> : null}
                            </div>
                          ) : (
                            <span className="text-faint">{r.teachesClasses ? c.list.noClasses : c.list.doesntTeach}</span>
                          )}
                        </td>
                        <td className={cn(td, "tabular-nums")}>{r.phone ? `${r.phone.slice(0, 5)} ${r.phone.slice(5)}` : <span className="text-faint">{c.none}</span>}</td>
                        <td className={td}>
                          <AppTag state={r.joinState} status={r.status} />
                        </td>
                        <td className={td}>
                          <StatusTag status={r.status} until={r.statusUntil && r.statusUntil >= today ? r.statusUntil : null} />
                        </td>
                        <td className={cn(td, "pr-3")} onClick={(e) => e.stopPropagation()}>
                          <RowMenu
                            className="opacity-0 group-hover:opacity-100 data-[popup-open]:opacity-100"
                            items={[
                              !left && canEdit && r.joinState !== "joined" ? { label: c.profile.invite, onClick: () => setDialog({ kind: "invite", row: r }) } : null,
                              !left && (canEdit || has("staff:delete")) ? { label: c.profile.changeStatus, onClick: () => setDialog({ kind: "status", row: r }) } : null,
                              { label: c.list.open, onClick: () => router.push(`/staff/${r.id}`) },
                            ]}
                          />
                        </td>
                      </tr>
                    );
                  })}
              {list.isLoading
                ? null
                : runners.map((r) => {
                    const name = fullName(r);
                    // Their page lives in their own branch, so only someone who can open that branch gets a link.
                    const opens = schools.some((s) => s.id === r.homeSchoolId);
                    return (
                      <tr
                        key={r.id}
                        onClick={opens ? () => router.push(`/staff/${r.id}`) : undefined}
                        className={cn(opens && "cursor-pointer hover:bg-sunk/70")}
                      >
                        <td className={cn(td, "pl-[18px]")}>
                          <div className="flex items-center gap-3">
                            <StaffFace name={name} id={r.id} photo={r.photo} size={34} />
                            <span className="min-w-0">
                              <span className="flex items-center gap-1.5">
                                {opens ? (
                                  <Link href={`/staff/${r.id}`} onClick={(e) => e.stopPropagation()} className="font-semibold text-foreground hover:underline">
                                    {name}
                                  </Link>
                                ) : (
                                  <span className="font-semibold">{name}</span>
                                )}
                                <span className="rounded-md bg-foreground px-1.5 text-[11.5px] leading-5 font-semibold text-white">{c.list.across.tag}</span>
                              </span>
                              <span className="text-xs text-muted-foreground">{c.list.across.based(r.homeBranch)}</span>
                            </span>
                          </div>
                        </td>
                        <td className={td}>{r.designation ?? <span className="text-faint">{c.none}</span>}</td>
                        <td className={cn(td, "whitespace-normal text-muted-foreground")} colSpan={5}>
                          {c.list.across.note}
                        </td>
                      </tr>
                    );
                  })}
            </tbody>
          </table>
          {!list.isLoading && visible.length === 0 && runners.length === 0 ? (
            <p className="px-6 py-12 text-center text-[13.5px] text-muted-foreground">
              {q ? c.list.emptySearch(q) : tab === "left" ? c.list.emptyLeft : tab === "notOnApp" ? c.list.emptyNotOnApp : c.list.empty}
            </p>
          ) : null}
        </div>
      </Card>

      {dialog?.kind === "add" ? (
        <StaffFormDialog
          row={null}
          onClose={() => setDialog(null)}
          onAdded={(made) => setDialog({ kind: "added", id: made.id, name: `${made.firstName} ${made.lastName}`, firstName: made.firstName, lastName: made.lastName })}
        />
      ) : null}
      {dialog?.kind === "added" ? (
        <AddedDialog
          name={dialog.name}
          onClose={() => setDialog(null)}
          onOpen={() => router.push(`/staff/${dialog.id}`)}
          onInvite={() => setDialog({ kind: "invite", row: { id: dialog.id, firstName: dialog.firstName, lastName: dialog.lastName } })}
        />
      ) : null}
      {dialog?.kind === "invite" ? <InviteDialog person={dialog.row} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "status" ? (
        <StatusDialog person={dialog.row} onClose={() => setDialog(null)} onLeave={() => setDialog({ kind: "leave", row: dialog.row })} />
      ) : null}
      {dialog?.kind === "leave" ? <LeaveDialog person={dialog.row} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "export" ? <ExportDialog onClose={() => setDialog(null)} /> : null}
    </div>
  );
}

function Figure({ label, value, tone, onClick }: { label: string; value: number | null; tone?: "cau" | "info"; onClick?: () => void }) {
  const body = (
    <>
      <span className="text-[12.5px] font-medium text-muted-foreground">{label}</span>
      {value === null ? (
        <Skeleton className="mt-2 h-7 w-12" />
      ) : (
        <b className={cn("mt-0.5 block font-heading text-[26px] leading-tight font-semibold tabular-nums", tone === "cau" && value > 0 && "text-caution", tone === "info" && value > 0 && "text-area-fees")}>{value}</b>
      )}
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className="rounded-[14px] bg-card px-4 py-3 text-left shadow-card hover:ring-1 hover:ring-line-strong">
      {body}
    </button>
  ) : (
    <Card className="px-4 py-3">{body}</Card>
  );
}
