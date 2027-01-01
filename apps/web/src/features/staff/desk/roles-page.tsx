"use client";

import type { RoleType } from "@repo/contracts";
import { LockIcon, RotateCcwIcon, ShieldAlertIcon } from "lucide-react";
import Link from "@/components/link";
import { LoadFailed, readFailed } from "@/components/load-failed";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { staffCopy as c } from "./copy";
import { fmtDay } from "./data";
import { ConfirmDialog } from "./dialogs";
import {
  GROUP_LABELS,
  GROUP_ORDER,
  OFFICE_ROLES,
  actionLabel,
  diffPermissions,
  editLock,
  isBranchOnly,
  orderedActions,
  permissionLabel,
  resourceLabel,
  roleLabel,
  roleInitials,
  roleMeta,
} from "./roles-meta";
import { Card, CardHead, DeskDialog, Face, NoAccess, PageHead, Skeleton, btn } from "./ui";

const TEACHING_ROLES = ["class_teacher", "subject_teacher"] as const;
const ORDER: readonly string[] = [...OFFICE_ROLES.map((r) => r.type).filter((t) => t !== "org_admin"), "org_admin", ...TEACHING_ROLES];

/**
 * ROLES & ACCESS — the roles down the left with how many hold each; the open
 * role on the right with what it can do, grouped like the phone app, and who
 * holds it. Ticking changes collects in a bar at the bottom; saving shows the
 * changes first, because they reach everyone holding the role at once.
 */
export function RolesPage({ roleType }: { roleType?: string }) {
  const { has, membership, orgScopeArgs } = useActiveContext();
  const canRead = has("role_permission:read");
  // The matrix is shared by every branch, so a branch grant is not enough (ADR-136).
  const canEdit = membership.orgWidePermissions.includes("role_permission:update");
  const args = orgScopeArgs();
  const matrix = trpc.role.permissions.useQuery(args, { enabled: canRead, staleTime: 5 * 60_000 });
  const holders = trpc.role.holders.useQuery(args, { enabled: canRead, staleTime: 60_000 });
  const defaults = trpc.role.permissionDefaults.useQuery(args, { enabled: canRead, staleTime: 30 * 60_000 });
  const ending = trpc.role.ending.useQuery(
    { ...args, forSchoolId: membership.schools[0]?.id ?? "" },
    { enabled: has("role_assignment:read") && membership.schools.length > 0, staleTime: 60_000 },
  );
  const utils = trpc.useUtils();
  const update = trpc.role.permissionUpdate.useMutation();
  const reset = trpc.role.permissionReset.useMutation();

  const open = roleType && ORDER.includes(roleType) ? roleType : "principal";
  const held = useMemo(() => new Set((matrix.data ?? []).filter((r) => r.roleType === open).map((r) => r.permission)), [matrix.data, open]);
  const standard = useMemo(() => new Set((defaults.data?.defaults ?? []).filter((r) => r.roleType === open).map((r) => r.permission)), [defaults.data, open]);
  const sensitive = useMemo(() => new Set(defaults.data?.sensitive ?? []), [defaults.data]);
  const [draft, setDraft] = useState<Set<string> | null>(null);
  const [review, setReview] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  // A new role starts from what it has now.
  useEffect(() => setDraft(null), [open]);
  const current = draft ?? held;
  const diff = diffPermissions(held, current);

  const lock = editLock(open, membership.roleTypes);
  const editable = canEdit && !lock;
  const toggle = (perm: string) => {
    if (!editable) return;
    const next = new Set(current);
    if (next.has(perm)) next.delete(perm);
    else next.add(perm);
    setDraft(next);
  };
  const setMany = (perms: string[], on: boolean) => {
    if (!editable) return;
    const next = new Set(current);
    for (const p of perms) if (on) next.add(p);
    else next.delete(p);
    setDraft(next);
  };

  // Leaving with unsaved ticks asks first.
  useEffect(() => {
    if (!diff.count) return;
    const onLeave = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [diff.count]);

  if (!canRead) return <NoAccess />;

  const counts = new Map<string, number>();
  for (const h of holders.data ?? []) counts.set(h.roleType, (counts.get(h.roleType) ?? 0) + 1);
  const people = (holders.data ?? []).filter((h) => h.roleType === open);
  // A one-branch role is never offered what changes every branch.
  const tooWide = new Set(isBranchOnly(open) ? (defaults.data?.orgOnly ?? []) : []);
  const offered = (defaults.data?.catalog ?? []).map((g) => ({
    ...g,
    resources: g.resources
      .map((r) => ({ ...r, actions: r.actions.filter((a) => !tooWide.has(`${r.resource}:${a}`)) }))
      .filter((r) => r.actions.length > 0),
  }));
  const catalog = [...offered].sort((a, b) => GROUP_ORDER.indexOf(a.category) - GROUP_ORDER.indexOf(b.category));
  const allPerms = catalog.flatMap((g) => g.resources.flatMap((r) => r.actions.map((a) => `${r.resource}:${a}`)));
  const changedFromStandard = defaults.data ? allPerms.filter((p) => held.has(p) !== standard.has(p)).length : 0;
  const meta = roleMeta(open);
  const soon = (ending.data ?? []).filter((r) => r.expiresAt >= new Date().toISOString());

  return (
    <div className="pb-24">
      <PageHead title={c.roles.title} sub={c.roles.sub} />
      <div className="grid items-start gap-4 lg:grid-cols-[260px_1fr]">
        <div className="grid gap-4 lg:sticky lg:top-4">
          <Card className="p-1.5">
            {ORDER.map((type, i) => {
              const m = roleMeta(type);
              const n = counts.get(type) ?? 0;
              return (
                <div key={type}>
                  {i === ORDER.length - TEACHING_ROLES.length ? <div className="mx-2.5 mt-2 mb-1 border-t pt-2 text-[11px] font-semibold tracking-wide text-faint uppercase">{c.roles.teachingHead}</div> : null}
                  <Link
                    href={`/roles/${type}`}
                    onClick={(e) => {
                      if (diff.count && !window.confirm(c.roles.leaveUnsaved)) e.preventDefault();
                    }}
                    className={cn("flex items-center gap-2.5 rounded-[10px] px-2.5 py-2 hover:bg-sunk", open === type && "bg-sunk")}
                  >
                    <span className="grid size-7 shrink-0 place-items-center rounded-[8px] text-[11px] font-bold" style={{ background: m?.bg ?? "#EEF0F4", color: m?.fg ?? "#475467" }}>
                      {roleInitials(type)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <b className={cn("block truncate text-[13.5px] font-semibold", open !== type && "font-medium")}>{roleLabel(type)}</b>
                      <span className="block truncate text-[11.5px] text-muted-foreground">{holders.data ? c.roles.holders(n) : " "}</span>
                    </span>
                    {type === "org_admin" ? <LockIcon className="size-3.5 text-faint" /> : null}
                  </Link>
                </div>
              );
            })}
          </Card>
          {has("role_assignment:read") ? (
            <Card className="pb-3">
              <CardHead title={c.roles.ending} />
              <div className="px-[18px] pt-2 text-[13px]">
                {soon.length === 0 ? (
                  <p className="text-muted-foreground">{c.roles.endingNone}</p>
                ) : (
                  <ul className="grid gap-1.5">
                    {soon.map((r) => (
                      <li key={r.id}>
                        <Link href={`/staff/${r.staffId}`} className="font-semibold hover:underline">
                          {r.name}
                        </Link>
                        <span className="block text-xs text-muted-foreground">
                          {roleLabel(r.roleType)} · {c.roles.endsOn(fmtDay(r.expiresAt))}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Card>
          ) : null}
        </div>

        <div className="grid gap-4">
          <Card className="px-5 py-4">
            <div className="flex flex-wrap items-start gap-4">
              <span className="grid size-11 place-items-center rounded-[12px] text-[15px] font-bold" style={{ background: meta?.bg ?? "#EEF0F4", color: meta?.fg ?? "#475467" }}>
                {roleLabel(open).slice(0, 2)}
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="font-heading text-[22px] font-semibold">{roleLabel(open)}</h2>
                <p className="text-[13.5px] text-muted-foreground">
                  {meta?.short ?? c.roles.teacherNote}
                  {changedFromStandard && open !== "org_admin" ? <span className="ml-2 rounded-full bg-caution-tint px-2 text-xs leading-5 font-semibold text-caution">{c.roles.custom} · {changedFromStandard}</span> : null}
                </p>
              </div>
              {editable && changedFromStandard ? (
                <button type="button" className={btn.secSm} onClick={() => setConfirmReset(true)}>
                  <RotateCcwIcon />
                  {c.roles.reset}
                </button>
              ) : null}
            </div>
            <div className="mt-4 border-t pt-3">
              <span className="text-xs font-semibold text-muted-foreground">{c.roles.who}</span>
              {holders.isLoading ? (
                <Skeleton className="mt-2 h-7 w-48" />
              ) : readFailed(holders) ? (
                <LoadFailed of={[holders]} className="px-0 py-1 text-[13px]" />
              ) : people.length === 0 ? (
                <p className="mt-1 text-[13px] text-muted-foreground">
                  {c.roles.noHolders} {TEACHING_ROLES.includes(open as never) ? c.roles.teacherNote : c.roles.giveFromStaff}
                </p>
              ) : (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {people.map((h) => (
                    <Link key={`${h.staffId}-${h.userId}`} href={`/staff/${h.staffId}`} className="inline-flex h-8 items-center gap-2 rounded-full bg-sunk pr-3 pl-1 text-[13px] font-medium hover:bg-neutral-tint">
                      <Face name={h.name} seed={h.staffId} size={24} />
                      {h.name}
                    </Link>
                  ))}
                </div>
              )}
            </div>
            {lock || !canEdit ? (
              <p className="mt-3 flex items-center gap-2 rounded-[10px] bg-sunk px-3 py-2 text-[13px] text-muted-foreground">
                <LockIcon className="size-3.5" />
                {lock === "org_admin" ? c.roles.lockOrgAdmin : lock === "self" ? c.roles.lockSelf : c.roles.readOnly}
              </p>
            ) : null}
          </Card>

          {matrix.isLoading || defaults.isLoading ? (
            <Skeleton className="h-80 w-full rounded-[14px]" />
          ) : readFailed(matrix, defaults) ? (
            <Card><LoadFailed of={[matrix, defaults]} /></Card>
          ) : (
            catalog.map((group) => {
              const perms = group.resources.flatMap((r) => orderedActions(r.resource, r.actions));
              const on = perms.filter((p) => current.has(p)).length;
              return (
                <Card key={group.category} className="overflow-hidden">
                  <CardHead
                    title={GROUP_LABELS[group.category] ?? group.category}
                    meta={c.roles.perms(on, perms.length)}
                    right={
                      editable ? (
                        <button type="button" className={btn.ghostSm} onClick={() => setMany(perms, on < perms.length)}>
                          {on < perms.length ? c.roles.selectAll : c.roles.selectNone}
                        </button>
                      ) : null
                    }
                  />
                  <div className="mt-2 divide-y border-t">
                    {group.resources.map((res) => {
                      const list = orderedActions(res.resource, res.actions);
                      return (
                        <div key={res.resource} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-[18px] py-2.5">
                          <b className="w-[170px] shrink-0 text-[13.5px] font-semibold">{resourceLabel(res.resource)}</b>
                          <div className="flex flex-1 flex-wrap gap-1.5">
                            {list.map((perm) => {
                              const isOn = current.has(perm);
                              const changed = isOn !== held.has(perm);
                              return (
                                <button
                                  key={perm}
                                  type="button"
                                  role="checkbox"
                                  aria-checked={isOn}
                                  aria-label={permissionLabel(perm)}
                                  disabled={!editable}
                                  onClick={() => toggle(perm)}
                                  title={sensitive.has(perm) ? c.roles.sensitive : undefined}
                                  className={cn(
                                    "inline-flex h-7 items-center gap-1.5 rounded-full border border-line-strong bg-card px-2.5 text-[12.5px] font-medium text-muted-foreground transition-colors enabled:hover:bg-sunk disabled:cursor-default",
                                    isOn && "border-primary/40 bg-primary-tint text-primary-strong enabled:hover:bg-primary-tint",
                                    changed && "ring-2 ring-caution/60",
                                  )}
                                >
                                  {actionLabel(perm)}
                                  {sensitive.has(perm) ? <ShieldAlertIcon className="size-3 opacity-60" /> : null}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </Card>
              );
            })
          )}
        </div>
      </div>

      {diff.count ? (
        <div className="fixed inset-x-0 bottom-5 z-30 flex justify-center px-4">
          <div className="flex items-center gap-3 rounded-[14px] bg-foreground py-2 pr-2 pl-4 text-white shadow-lg">
            <span className="text-[13.5px] font-semibold">{c.roles.changes(diff.count)}</span>
            <button type="button" className="h-8 rounded-[9px] px-3 text-[13px] font-semibold text-white/80 hover:bg-white/10" onClick={() => setDraft(null)}>
              {c.roles.discard}
            </button>
            <button type="button" className={cn(btn.pri, "h-8")} onClick={() => setReview(true)}>
              {c.roles.saveChanges}
            </button>
          </div>
        </div>
      ) : null}

      {review ? (
        <DeskDialog
          title={c.roles.reviewTitle(roleLabel(open))}
          body={c.roles.reviewBody}
          confirm={c.roles.saveChanges}
          pending={update.isPending}
          wide
          onClose={() => setReview(false)}
          onSubmit={async () => {
            try {
              const out = await update.mutateAsync({ ...args, roleType: open as RoleType, add: diff.add, remove: diff.remove });
              await utils.role.permissions.invalidate();
              setDraft(null);
              setReview(false);
              toast.success(c.roles.saved(out.added, out.removed));
            } catch (e) {
              toast.error(errorMessage(e));
            }
          }}
        >
          <div className="grid max-h-[46vh] gap-3 overflow-y-auto">
            {diff.add.length ? <ChangeList title={c.roles.adding} items={diff.add} tone="pos" /> : null}
            {diff.remove.length ? <ChangeList title={c.roles.removing} items={diff.remove} tone="cri" /> : null}
          </div>
        </DeskDialog>
      ) : null}

      {confirmReset ? (
        <ConfirmDialog
          title={c.roles.resetTitle(roleLabel(open))}
          body={c.roles.resetBody}
          confirm={c.roles.resetConfirm}
          danger
          onClose={() => setConfirmReset(false)}
          onConfirm={async () => {
            await reset.mutateAsync({ ...args, roleType: open as RoleType });
            await utils.role.permissions.invalidate();
            setDraft(null);
            toast.success(c.roles.resetDone);
          }}
        />
      ) : null}
    </div>
  );
}

function ChangeList({ title, items, tone }: { title: string; items: string[]; tone: "pos" | "cri" }) {
  return (
    <div>
      <b className={cn("text-xs font-semibold tracking-wide uppercase", tone === "pos" ? "text-primary-strong" : "text-danger")}>
        {title} · {items.length}
      </b>
      <ul className="mt-1 grid gap-0.5 text-[13.5px]">
        {items.map((p) => (
          <li key={p} className="flex items-center gap-2">
            <span className={cn("size-1.5 rounded-full", tone === "pos" ? "bg-primary" : "bg-danger")} />
            {permissionLabel(p)}
          </li>
        ))}
      </ul>
    </div>
  );
}
