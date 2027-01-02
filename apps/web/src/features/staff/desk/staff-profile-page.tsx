"use client";

import { branchTitle } from "@repo/contracts/branch-name";
import { ArrowLeftIcon, CameraIcon, KeyRoundIcon, PencilIcon, PlusIcon, StarIcon } from "lucide-react";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { prepareImage, putToUploadLink } from "@/lib/image-upload";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { staffCopy as c } from "./copy";
import { dayOf, fmtDate, fmtDay, fmtMonth, fmtTime, fullName, hasLeft, sectionLabel, todayIst, type HistoryEntry, type StaffOne, type StaffRole } from "./data";
import {
  BringBackDialog,
  ExtendRoleDialog,
  GiveRoleDialog,
  InviteDialog,
  LeaveDialog,
  MoveDialog,
  StaffFormDialog,
  StatusDialog,
  TakeRoleDialog,
} from "./dialogs";
import { isAdminRole, roleLabel, roleMeta } from "./roles-meta";
import { AppTag, Card, CardHead, NoAccess, RowMenu, Skeleton, StaffFace, StatusTag, Tag, btn } from "./ui";

type Dialog =
  | { kind: "edit" }
  | { kind: "invite" }
  | { kind: "status" }
  | { kind: "leave" }
  | { kind: "back" }
  | { kind: "move" }
  | { kind: "give" }
  | { kind: "take"; role: StaffRole }
  | { kind: "extend"; role: StaffRole };

/**
 * ONE PERSON — who they are and their status at the top, then what they teach
 * and their details on the left; the app, office roles and history on the
 * right. Every change is a dialog on this page.
 */
export function StaffProfilePage({ staffId }: { staffId: string }) {
  const router = useRouter();
  const { organizationId, schoolId, schools, has, activeSession, membership, me } = useActiveContext();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const person = trpc.staff.byId.useQuery({ organizationId, schoolId: schoolId ?? undefined, id: staffId }, { staleTime: 30_000, retry: false });
  const canRoles = has("role_assignment:read");
  const roles = trpc.role.forStaff.useQuery({ organizationId, staffId }, { enabled: canRoles, staleTime: 30_000 });
  const history = trpc.role.history.useQuery({ organizationId, staffId }, { enabled: canRoles, staleTime: 60_000 });
  const overview = trpc.assignment.overview.useQuery(
    { organizationId, schoolId: schoolId ?? "", academicYearId: activeSession?.id ?? "" },
    { enabled: Boolean(schoolId && activeSession) && has("teacher_assignment:read"), staleTime: 60_000 },
  );

  if (!has("staff:read") && !canRoles) return <NoAccess />;
  if (person.isLoading) {
    return (
      <div className="grid gap-4 pt-4">
        <Skeleton className="h-28 w-full rounded-[14px]" />
        <div className="grid grid-cols-[1.4fr_1fr] gap-4">
          <Skeleton className="h-64 rounded-[14px]" />
          <Skeleton className="h-64 rounded-[14px]" />
        </div>
      </div>
    );
  }
  if (!person.data) {
    return (
      <div className="pt-4">
        <BackLink />
        <Card className="mt-3 px-6 py-10 text-center text-muted-foreground">{person.error ? errorMessage(person.error) : c.profile.notFound}</Card>
      </div>
    );
  }

  const p = person.data;
  const name = fullName(p);
  const left = hasLeft(p);
  const branch = branchTitle(schools, p.schoolId);
  const canEdit = has("staff:update");
  const canDelete = has("staff:delete");
  // An admin's sign-in and roles are changed by an Org admin only; the server
  // refuses it too (ADR-136). Their own sign-in is theirs.
  const orgWide = membership.orgWidePermissions.includes("role_assignment:assign");
  const isAdmin = (roles.data ?? []).some((r) => isAdminRole(r.roleType) && (!r.expiresAt || r.expiresAt > new Date().toISOString()));
  const signInLocked = isAdmin && !orgWide && p.userId !== me.user.id;
  const mayChangeRole = (r: StaffRole) => orgWide || !isAdminRole(r.roleType);

  return (
    <div className="pb-16">
      <BackLink />
      <Card className="mt-3 flex flex-wrap items-center gap-5 px-6 py-5">
        <PhotoButton person={p} name={name} canEdit={canEdit && !left} />
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-2.5 font-heading text-[28px] leading-tight font-semibold">
            {name}
            <StatusTag status={p.status} until={p.status === "on_leave" ? p.statusUntil : null} />
          </h1>
          <p className="mt-1 text-[14px] text-muted-foreground">{[p.designation, p.employeeCode, branch].filter(Boolean).join(" · ")}</p>
          <div className="mt-2 flex items-center gap-2">
            {left ? null : <AppTag state={p.joinState} status={p.status} />}
            {p.teachesClasses ? <Tag tone="neu">{c.profile.teachesClasses}</Tag> : null}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {left ? (
            canDelete ? (
              <button type="button" className={btn.sec} onClick={() => setDialog({ kind: "back" })}>
                {c.profile.bringBack(p.firstName)}
              </button>
            ) : null
          ) : (
            <>
              {canEdit ? (
                <button type="button" className={btn.sec} onClick={() => setDialog({ kind: "edit" })}>
                  <PencilIcon />
                  {c.profile.edit}
                </button>
              ) : null}
              {(canEdit || canDelete) && !signInLocked ? (
                <button type="button" className={btn.sec} onClick={() => setDialog({ kind: "status" })}>
                  {c.profile.changeStatus}
                </button>
              ) : null}
              {canEdit && !signInLocked && p.joinState !== "joined" ? (
                <button type="button" className={btn.pri} onClick={() => setDialog({ kind: "invite" })}>
                  <KeyRoundIcon />
                  {c.profile.invite}
                </button>
              ) : null}
              <RowMenu
                items={[
                  canEdit && !signInLocked && p.joinState === "joined" ? { label: c.profile.newCode, onClick: () => setDialog({ kind: "invite" }) } : null,
                  canEdit && !signInLocked && schools.length > 1 ? { label: c.profile.move, onClick: () => setDialog({ kind: "move" }) } : null,
                  canDelete && !signInLocked ? "sep" : null,
                  canDelete && !signInLocked ? { label: c.profile.markLeft, danger: true, onClick: () => setDialog({ kind: "leave" }) } : null,
                ]}
              />
            </>
          )}
        </div>
      </Card>

      <Banner person={p} />

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[1.45fr_1fr]">
        <div className="grid gap-4">
          {left ? null : <TeachingCard person={p} overview={overview.data} loading={overview.isLoading && has("teacher_assignment:read")} />}
          <DetailsCard person={p} />
        </div>
        <div className="grid gap-4">
          {left ? null : <AppCard person={p} canEdit={canEdit && !signInLocked} onInvite={() => setDialog({ kind: "invite" })} />}
          {canRoles ? (
            <RolesCard
              roles={roles.data}
              loading={roles.isLoading}
              left={left}
              onGive={has("role_assignment:assign") ? () => setDialog({ kind: "give" }) : undefined}
              onTake={has("role_assignment:revoke") ? (role) => setDialog({ kind: "take", role }) : undefined}
              mayChange={mayChangeRole}
              onExtend={has("role_assignment:assign") ? (role) => setDialog({ kind: "extend", role }) : undefined}
            />
          ) : null}
          {canRoles ? <HistoryCard entries={history.data} loading={history.isLoading} /> : null}
        </div>
      </div>

      {dialog?.kind === "edit" ? <StaffFormDialog row={p} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "invite" ? <InviteDialog person={p} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "status" ? <StatusDialog person={p} onClose={() => setDialog(null)} onLeave={() => setDialog({ kind: "leave" })} /> : null}
      {dialog?.kind === "leave" ? <LeaveDialog person={p} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "back" ? <BringBackDialog person={p} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "move" ? <MoveDialog person={p} onClose={() => { setDialog(null); router.refresh(); }} /> : null}
      {dialog?.kind === "give" ? <GiveRoleDialog person={p} held={roles.data ?? []} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "take" ? <TakeRoleDialog person={p} role={dialog.role} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "extend" ? <ExtendRoleDialog role={dialog.role} onClose={() => setDialog(null)} /> : null}
    </div>
  );
}

function BackLink() {
  return (
    <Link href="/staff" className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted-foreground hover:text-foreground">
      <ArrowLeftIcon className="size-3.5" />
      {c.profile.back}
    </Link>
  );
}

function Banner({ person: p }: { person: StaffOne }) {
  if (p.status === "on_leave") {
    return (
      <div className="mt-3 rounded-[12px] bg-area-fees-tint px-4 py-3 text-[13.5px] text-area-fees">
        <b className="font-semibold">{c.profile.leaveBanner(p.statusUntil ? fmtDate(p.statusUntil) : null)}</b>{" "}
        <Link href="/teaching" className="font-semibold underline-offset-2 hover:underline">
          {c.profile.leaveCover}
        </Link>
        {p.statusNote ? <span className="mt-0.5 block text-ink-2">{p.statusNote}</span> : null}
      </div>
    );
  }
  if (p.status === "suspended") {
    return (
      <div className="mt-3 rounded-[12px] bg-caution-tint px-4 py-3 text-[13.5px] text-[#7A4A03]">
        <b className="font-semibold">{c.profile.suspendedBanner}</b>
        {p.statusNote ? <span className="mt-0.5 block">{p.statusNote}</span> : null}
      </div>
    );
  }
  if (hasLeft(p)) {
    return <div className="mt-3 rounded-[12px] bg-neutral-tint px-4 py-3 text-[13.5px] text-ink-2">{c.profile.leftBanner(p.dateOfLeaving ? fmtDate(p.dateOfLeaving) : null)}</div>;
  }
  return null;
}

function PhotoButton({ person, name, canEdit }: { person: StaffOne; name: string; canEdit: boolean }) {
  const { organizationId, schoolId } = useActiveContext();
  const utils = trpc.useUtils();
  const link = trpc.staff.photoUpload.useMutation();
  const save = trpc.staff.setPhoto.useMutation();
  const remove = trpc.staff.removePhoto.useMutation();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const args = { organizationId, schoolId: schoolId ?? undefined, id: person.id };

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      const image = await prepareImage(file, 1200);
      if (!image) throw new Error(c.form.photoBad);
      const ticket = await link.mutateAsync({ ...args, file: { contentType: image.contentType, sizeBytes: image.sizeBytes } });
      await putToUploadLink(ticket, image);
      await save.mutateAsync({ ...args, objectId: ticket.objectId });
      await Promise.all([utils.staff.byId.invalidate(), utils.staff.list.invalidate()]);
      toast.success(c.profile.photoSaved);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const face = <StaffFace name={name} id={person.id} photo={person.photo} size={76} className={cn(busy && "opacity-50")} />;
  if (!canEdit) return face;
  return (
    <div className="group relative">
      <button type="button" onClick={() => input.current?.click()} className="relative block rounded-full" aria-label={person.photo ? c.profile.changePhoto : c.profile.addPhoto} disabled={busy}>
        {face}
        <span className="absolute inset-0 grid place-items-center rounded-full bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100">
          <CameraIcon className="size-5" />
        </span>
      </button>
      {person.photo ? (
        <button
          type="button"
          className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-card px-2 text-[11px] leading-5 font-semibold whitespace-nowrap text-muted-foreground opacity-0 shadow-card group-hover:opacity-100 hover:text-danger"
          onClick={async () => {
            setBusy(true);
            try {
              await remove.mutateAsync(args);
              await Promise.all([utils.staff.byId.invalidate(), utils.staff.list.invalidate()]);
              toast.success(c.profile.photoRemoved);
            } catch (e) {
              toast.error(errorMessage(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {c.profile.removePhoto}
        </button>
      ) : null}
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}

type Overview = import("@/features/academics/desk/data").Overview;

function TeachingCard({ person, overview, loading }: { person: StaffOne; overview: Overview | undefined; loading: boolean }) {
  const lines = useMemo(() => {
    const ct: string[] = [];
    const subjects = new Map<string, string[]>();
    for (const s of overview?.sections ?? []) {
      const label = sectionLabel(s.className, s.sectionName);
      if (s.classTeacher?.staffId === person.id) ct.push(label);
      for (const sub of s.subjects) {
        if (sub.teachers.some((t) => t.staffId === person.id)) subjects.set(sub.subjectName, [...(subjects.get(sub.subjectName) ?? []), label]);
      }
    }
    return { ct, subjects: [...subjects.entries()].sort((a, b) => a[0].localeCompare(b[0])) };
  }, [overview, person.id]);
  const total = lines.ct.length + lines.subjects.reduce((n, [, l]) => n + l.length, 0);

  return (
    <Card className="pb-4">
      <CardHead
        title={c.profile.teaching}
        meta={total ? String(total) : undefined}
        right={
          <Link href="/teaching" className={btn.ghostSm}>
            {c.profile.teachingOpen} →
          </Link>
        }
      />
      <div className="px-[18px] pt-3">
        {loading ? (
          <Skeleton className="h-16 w-full" />
        ) : total === 0 ? (
          <p className="text-[13.5px] text-muted-foreground">{person.teachesClasses ? c.profile.teachingNone : c.profile.teachingNotTeacher}</p>
        ) : (
          <div className="grid gap-2">
            {lines.ct.length ? (
              <TeachRow
                icon={<StarIcon className="size-3.5 fill-caution text-caution" />}
                title={c.profile.classTeacherOf}
                chips={lines.ct}
              />
            ) : null}
            {lines.subjects.map(([subject, sections]) => (
              <TeachRow key={subject} icon={<span className="size-2 rounded-full bg-area-classes" />} title={subject} chips={sections} />
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}

function TeachRow({ icon, title, chips }: { icon: ReactNode; title: string; chips: string[] }) {
  return (
    <div className="flex items-start gap-3 rounded-[10px] bg-sunk px-3 py-2.5">
      <span className="mt-1 grid size-4 place-items-center">{icon}</span>
      <b className="w-[150px] shrink-0 text-[13.5px] font-semibold">{title}</b>
      <div className="flex flex-wrap gap-1">
        {chips.map((x) => (
          <span key={x} className="rounded-md bg-card px-1.5 text-xs leading-[22px] font-semibold text-ink-2 shadow-[inset_0_0_0_1px_var(--line-strong)]">
            {x}
          </span>
        ))}
      </div>
    </div>
  );
}

function DetailsCard({ person: p }: { person: StaffOne }) {
  const address = [p.addressLine1, p.addressLine2, p.city, p.state, p.pincode].filter(Boolean).join(", ");
  const rows: [string, ReactNode][] = [
    [c.profile.phone, p.phone ? `${p.phone.slice(0, 5)} ${p.phone.slice(5)}` : null],
    [c.profile.email, p.email],
    [c.profile.code, p.employeeCode],
    [c.profile.department, p.department],
    [c.profile.qualification, p.qualification],
    [c.profile.joined, p.dateOfJoining ? fmtDate(p.dateOfJoining) : null],
    ...(p.dateOfLeaving ? ([[c.profile.leftOn, fmtDate(p.dateOfLeaving)]] as [string, ReactNode][]) : []),
    [c.profile.dob, p.dateOfBirth ? fmtDate(p.dateOfBirth) : null],
    [c.profile.gender, p.gender ? (c.form.genders[p.gender] ?? p.gender) : null],
    [c.profile.address, address || null],
    [c.profile.publicProfile, p.isPublicProfile ? c.profile.yes : c.profile.no],
  ];
  return (
    <Card className="pb-2">
      <CardHead title={c.profile.details} />
      <dl className="grid grid-cols-2 gap-x-6 px-[18px] pt-2">
        {rows.map(([label, value]) => (
          <div key={label} className={cn("border-b py-2.5", label === c.profile.address && "col-span-2")}>
            <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 text-[13.5px]">{value ?? <span className="text-faint">{c.none}</span>}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function AppCard({ person: p, canEdit, onInvite }: { person: StaffOne; canEdit: boolean; onInvite: () => void }) {
  return (
    <Card className="pb-4">
      <CardHead title={c.profile.app} right={<AppTag state={p.joinState} status={p.status} />} />
      <div className="px-[18px] pt-2 text-[13.5px] text-muted-foreground">
        {p.joinState === "joined" ? c.profile.appJoined : p.joinState === "invited" ? c.profile.appInvited : c.profile.appNot}
        {canEdit ? (
          <button type="button" className={cn(btn.secSm, "mt-3 flex")} onClick={onInvite}>
            <KeyRoundIcon />
            {p.joinState === "joined" ? c.profile.newCode : c.profile.invite}
          </button>
        ) : null}
      </div>
    </Card>
  );
}

function RolesCard({
  roles,
  loading,
  left,
  onGive,
  onTake,
  onExtend,
  mayChange,
}: {
  roles: StaffRole[] | undefined;
  loading: boolean;
  left: boolean;
  onGive?: () => void;
  onTake?: (role: StaffRole) => void;
  onExtend?: (role: StaffRole) => void;
  mayChange: (role: StaffRole) => boolean;
}) {
  const now = new Date().toISOString();
  return (
    <Card className="pb-3">
      <CardHead
        title={c.profile.roles}
        right={
          onGive && !left ? (
            <button type="button" className={btn.ghostSm} onClick={onGive}>
              <PlusIcon />
              {c.profile.giveRole}
            </button>
          ) : null
        }
      />
      <div className="grid gap-1.5 px-3 pt-2.5">
        {loading ? (
          <Skeleton className="mx-1.5 h-12" />
        ) : !roles?.length ? (
          <p className="px-1.5 text-[13px] text-muted-foreground">{c.profile.rolesNone}</p>
        ) : (
          roles.map((r) => {
            const meta = roleMeta(r.roleType);
            const ended = r.expiresAt && r.expiresAt < now;
            return (
              <div key={r.id} className={cn("group flex items-center gap-3 rounded-[10px] px-1.5 py-1.5 hover:bg-sunk", ended && "opacity-60")}>
                <span className="grid size-8 shrink-0 place-items-center rounded-[9px] text-[11px] font-bold" style={{ background: meta?.bg ?? "#EEF0F4", color: meta?.fg ?? "#475467" }}>
                  {roleLabel(r.roleType).slice(0, 2)}
                </span>
                <span className="min-w-0 flex-1">
                  <b className="block text-[13.5px] font-semibold">{roleLabel(r.roleType)}</b>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[r.scopeLabel, r.waiting ? c.profile.waiting : null, r.expiresAt ? (ended ? c.profile.endedOn(fmtDay(r.expiresAt)) : c.profile.till(fmtDay(r.expiresAt))) : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <RowMenu
                  className="opacity-0 group-hover:opacity-100 data-[popup-open]:opacity-100"
                  items={[
                    onExtend && !r.waiting && mayChange(r) ? { label: c.profile.changeEnd, onClick: () => onExtend(r) } : null,
                    onTake && mayChange(r) ? { label: r.waiting ? c.profile.cancelWaiting : c.profile.takeAway, danger: true, onClick: () => onTake(r) } : null,
                  ]}
                />
              </div>
            );
          })
        )}
      </div>
    </Card>
  );
}

function describe(e: HistoryEntry): string {
  const role = e.roleType ? roleLabel(e.roleType) : "";
  const where = e.scopeLabel ? ` · ${e.scopeLabel}` : "";
  const h = c.history;
  switch (e.action) {
    case "role_granted":
      return h.role_granted(role, where);
    case "role_revoked":
      return h.role_revoked(role, where);
    case "role_extended":
      return h.role_extended(role, e.until ? fmtDay(e.until) : null);
    case "role_expired":
      return h.role_expired(role);
    default: {
      const text = (h as Record<string, unknown>)[e.action];
      return typeof text === "string" ? text : e.action.replace(/_/g, " ");
    }
  }
}

function HistoryCard({ entries, loading }: { entries: HistoryEntry[] | undefined; loading: boolean }) {
  const [all, setAll] = useState(false);
  const list = entries ?? [];
  const shown = all ? list : list.slice(0, 8);
  let lastMonth = "";
  return (
    <Card className="pb-3">
      <CardHead title={c.profile.history} />
      <div className="px-[18px] pt-2">
        {loading ? (
          <Skeleton className="h-16 w-full" />
        ) : list.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">{c.profile.historyNone}</p>
        ) : (
          <ol className="grid">
            {shown.map((e) => {
              const month = fmtMonth(e.at);
              const head = month !== lastMonth ? month : null;
              lastMonth = month;
              return (
                <li key={e.id}>
                  {head ? <div className="pt-2 pb-1 text-[11.5px] font-semibold tracking-wide text-faint uppercase">{head}</div> : null}
                  <div className="flex gap-3 border-l-2 border-line py-1.5 pl-3">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium">{describe(e)}</span>
                      <span className="block text-xs text-muted-foreground">
                        {[
                          `${fmtDay(e.at)}${dayOf(e.at) === todayIst() ? ` · ${fmtTime(e.at)}` : ""}`,
                          e.self ? c.profile.historySelf : e.by ? c.profile.historyBy(e.by) : null,
                          e.reason,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {list.length > 8 ? (
          <button type="button" className={cn(btn.link, "mt-2 text-[13px]")} onClick={() => setAll((v) => !v)}>
            {all ? c.profile.showLess : c.profile.showAll(list.length)}
          </button>
        ) : null}
      </div>
    </Card>
  );
}
