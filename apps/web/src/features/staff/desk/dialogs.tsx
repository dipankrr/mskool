"use client";

import { branchTitle } from "@repo/contracts/branch-name";
import { CheckIcon, CopyIcon, StarIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { WhatsAppIcon } from "@/components/whatsapp";
import { LoadFailed, readFailed } from "@/components/load-failed";

import { ConfirmDialog } from "@/features/academics/desk/classes/dialogs";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { staffCopy as c } from "./copy";
import {
  endOfDayIst,
  fmtDate,
  fullName,
  looksLikeTeacher,
  sectionLabel,
  todayIst,
  type StaffOne,
  type StaffRole,
} from "./data";
import { givableRoles, holdsHere, isBranchOnly, isOrgOnly, roleLabel, type OfficeRole } from "./roles-meta";
import { DeskDialog, Field, StaffFace, Switch, Tick, btn, downloadText, inputClass } from "./ui";

export { ConfirmDialog };

type Person = Pick<StaffOne, "id" | "firstName" | "lastName" | "middleName" | "photo" | "designation" | "employeeCode" | "status" | "statusUntil" | "statusNote" | "phone" | "joinState" | "schoolId">;

/** Every staff read that a change can touch. */
export function useRefreshStaff() {
  const utils = trpc.useUtils();
  // Two rounds, because reads fired together travel in one batched request:
  // the person's own reads come back first, then the slow teaching overview.
  return async () => {
    await Promise.all([
      utils.staff.list.invalidate(),
      utils.staff.byId.invalidate(),
      utils.role.forStaff.invalidate(),
      utils.role.history.invalidate(),
      utils.role.ending.invalidate(),
      utils.role.holders.invalidate(),
    ]);
    await Promise.all([utils.assignment.overview.invalidate(), utils.assignment.teacherDirectory.invalidate()]);
  };
}

// ── Add and edit ───────────────────────────────────────────────────────────

type FormState = {
  firstName: string;
  middleName: string;
  lastName: string;
  phone: string;
  employeeCode: string;
  designation: string;
  department: string;
  teachesClasses: boolean;
  gender: "" | "male" | "female" | "other";
  dateOfBirth: string;
  dateOfJoining: string;
  email: string;
  qualification: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  pincode: string;
  isPublicProfile: boolean;
};

function initialForm(row: StaffOne | null): FormState {
  return {
    firstName: row?.firstName ?? "",
    middleName: row?.middleName ?? "",
    lastName: row?.lastName ?? "",
    phone: row?.phone ?? "",
    employeeCode: row?.employeeCode ?? "",
    designation: row?.designation ?? "",
    department: row?.department ?? "",
    teachesClasses: row?.teachesClasses ?? false,
    gender: row?.gender ?? "",
    dateOfBirth: row?.dateOfBirth ?? "",
    // Never today by itself: pay and attendance count from this day, and most
    // people being added have worked here for years.
    dateOfJoining: row?.dateOfJoining ?? "",
    email: row?.email ?? "",
    qualification: row?.qualification ?? "",
    addressLine1: row?.addressLine1 ?? "",
    addressLine2: row?.addressLine2 ?? "",
    city: row?.city ?? "",
    state: row?.state ?? "",
    pincode: row?.pincode ?? "",
    isPublicProfile: row?.isPublicProfile ?? false,
  };
}

const opt = (v: string) => (v.trim() ? v.trim() : null);
const digitsOf = (v: string) => v.replace(/\D/g, "").slice(-10);

/**
 * Add a member of staff, or edit one. Name and phone are enough to start;
 * the rest folds under "More details". A new person can be given office roles
 * in the same step; they start when the person joins the app.
 */
export function StaffFormDialog({
  row,
  onClose,
  onAdded,
}: {
  row: StaffOne | null;
  onClose: () => void;
  onAdded?: (row: { id: string; firstName: string; lastName: string }) => void;
}) {
  const { organizationId, schoolId, has, membership, schools } = useActiveContext();
  const refresh = useRefreshStaff();
  const create = trpc.staff.create.useMutation();
  const update = trpc.staff.update.useMutation();
  const assign = trpc.role.assignStaff.useMutation();
  const hints = trpc.staff.formHints.useQuery({ organizationId, schoolId: schoolId ?? "" }, { enabled: !row && Boolean(schoolId), staleTime: 60_000 });
  const [f, setF] = useState<FormState>(() => initialForm(row));
  const [more, setMore] = useState(Boolean(row));
  const [picks, setPicks] = useState<OfficeRole[]>([]);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [busy, setBusy] = useState(false);
  const touchedTeaches = useRef(Boolean(row));
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setF((prev) => ({ ...prev, [key]: value }));

  // The next code, once, for a new person.
  useEffect(() => {
    if (!row && hints.data && !f.employeeCode) set("employeeCode", hints.data.nextEmployeeCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hints.data]);

  // "TGT Maths" switches Teaches classes on until the user touches it.
  useEffect(() => {
    if (!touchedTeaches.current) set("teachesClasses", looksLikeTeacher(f.designation));
  }, [f.designation]);

  const phone = digitsOf(f.phone);
  const phoneChanged = phone !== digitsOf(row?.phone ?? "");
  const [debounced, setDebounced] = useState(phone);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(phone), 300);
    return () => clearTimeout(t);
  }, [phone]);
  const check = trpc.staff.checkPhone.useQuery(
    { organizationId, schoolId: schoolId ?? "", phone: debounced, ...(row ? { exceptId: row.id } : {}) },
    { enabled: debounced.length === 10 && phoneChanged && Boolean(schoolId), staleTime: 30_000 },
  );
  const phoneState = phone.length === 10 && phoneChanged && debounced === phone ? check.data?.state : undefined;
  const phoneBlocked = phoneState === "here" || phoneState === "elsewhere" || phoneState === "invalid";

  const canAssign = has("role_assignment:assign");
  const orgWide = membership.orgWidePermissions.includes("role_assignment:assign");
  const roleOptions = row ? [] : givableRoles({ canAssign, canAssignOrgWide: orgWide });
  const branchName = branchTitle(schools, schoolId);

  function validate(): boolean {
    const e: typeof errors = {};
    if (!f.firstName.trim()) e.firstName = c.form.required;
    if (!f.lastName.trim()) e.lastName = c.form.required;
    if (phone.length !== 10 && (!row || f.phone.trim())) e.phone = c.form.phoneInvalid;
    if (f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = c.form.emailInvalid;
    if (f.pincode.trim() && !/^\d{6}$/.test(f.pincode.trim())) e.pincode = c.form.pincodeInvalid;
    setErrors(e);
    if (Object.keys(e).length) setMore((m) => m || Boolean(e.email || e.pincode));
    return Object.keys(e).length === 0;
  }

  async function submit() {
    if (!validate() || phoneBlocked) return;
    setBusy(true);
    const data = {
      firstName: f.firstName.trim(),
      middleName: opt(f.middleName),
      lastName: f.lastName.trim(),
      designation: opt(f.designation),
      department: opt(f.department),
      teachesClasses: f.teachesClasses,
      gender: f.gender || null,
      ...(f.dateOfBirth ? { dateOfBirth: f.dateOfBirth } : {}),
      email: opt(f.email),
      qualification: opt(f.qualification),
      addressLine1: opt(f.addressLine1),
      addressLine2: opt(f.addressLine2),
      city: opt(f.city),
      state: opt(f.state),
      pincode: opt(f.pincode),
      isPublicProfile: f.isPublicProfile,
    };
    try {
      if (row) {
        await update.mutateAsync({
          organizationId,
          schoolId: schoolId ?? undefined,
          id: row.id,
          data: {
            ...data,
            // Only when changed, and null takes a wrong date off again.
            ...(f.dateOfJoining !== (row.dateOfJoining ?? "") ? { dateOfJoining: f.dateOfJoining || null } : {}),
            ...(phoneChanged ? { phone: phone || null } : {}),
          },
        });
        void refresh();
        toast.success(c.form.saved);
        onClose();
      } else {
        if (!schoolId) return;
        const made = await create.mutateAsync({
          organizationId,
          schoolId,
          data: { ...data, phone, ...(f.dateOfJoining ? { dateOfJoining: f.dateOfJoining } : {}), ...(f.employeeCode.trim() ? { employeeCode: f.employeeCode.trim() } : {}) },
        });
        for (const role of picks) {
          try {
            await assign.mutateAsync({
              organizationId,
              schoolId,
              id: isOrgOnly(role) ? organizationId : schoolId,
              staffId: made.id,
              roleType: role,
              scopeType: isOrgOnly(role) ? "org" : "school",
              expiresAt: null,
            });
          } catch (e) {
            toast.error(`${roleLabel(role)}: ${errorMessage(e)}`);
          }
        }
        void refresh();
        toast.success(c.form.added(`${made.firstName} ${made.lastName}`));
        if (onAdded) onAdded(made);
        else onClose();
      }
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const phoneHint =
    phoneState === "free" ? (
      <span className="text-primary-strong">{c.form.phoneFree}</span>
    ) : phoneState === "here" ? (
      <span className="text-danger">{c.form.phoneHere(check.data?.name ?? null)}</span>
    ) : phoneState === "elsewhere" ? (
      <span className="text-danger">{c.form.phoneElsewhere}</span>
    ) : phoneState === "invalid" ? (
      <span className="text-danger">{c.form.phoneInvalid}</span>
    ) : (
      c.form.phoneHint
    );

  return (
    <DeskDialog
      title={row ? c.form.editTitle(row.firstName) : c.form.addTitle}
      body={row ? undefined : c.form.addBody}
      confirm={row ? c.save : c.form.add}
      pending={busy}
      disabled={phoneBlocked}
      wide
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <div className="-mx-1 grid max-h-[62vh] gap-4 overflow-y-auto px-1 pb-1">
        <div className="grid grid-cols-3 gap-3">
          <Field label={c.form.firstName} error={errors.firstName}>
            <input autoFocus className={inputClass} value={f.firstName} onChange={(e) => set("firstName", e.target.value)} maxLength={100} />
          </Field>
          <Field label={c.form.middleName}>
            <input className={inputClass} value={f.middleName} onChange={(e) => set("middleName", e.target.value)} maxLength={100} />
          </Field>
          <Field label={c.form.lastName} error={errors.lastName}>
            <input className={inputClass} value={f.lastName} onChange={(e) => set("lastName", e.target.value)} maxLength={100} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={c.form.phone} error={errors.phone} hint={phoneHint}>
            <input className={cn(inputClass, "tabular-nums")} inputMode="numeric" value={f.phone} onChange={(e) => set("phone", e.target.value)} maxLength={14} placeholder="98765 43210" />
          </Field>
          <Field label={c.form.code} hint={row ? c.form.codeHint : c.form.codeHint}>
            <input className={inputClass} value={f.employeeCode} disabled={Boolean(row)} onChange={(e) => set("employeeCode", e.target.value)} maxLength={50} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={c.form.job}>
            <input className={inputClass} list="staff-jobs" value={f.designation} onChange={(e) => set("designation", e.target.value)} maxLength={100} placeholder={c.form.jobPlaceholder} />
            <datalist id="staff-jobs">
              {(hints.data?.designations ?? []).map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
          </Field>
          <Field label={c.form.department}>
            <input className={inputClass} value={f.department} onChange={(e) => set("department", e.target.value)} maxLength={100} />
          </Field>
        </div>
        <div className="flex items-start gap-3 rounded-[10px] bg-sunk px-3 py-2.5">
          <Switch
            on={f.teachesClasses}
            label={c.form.teaches}
            onChange={(v) => {
              touchedTeaches.current = true;
              set("teachesClasses", v);
            }}
          />
          <div className="-mt-0.5">
            <b className="block text-[13px] font-semibold">{c.form.teaches}</b>
            <span className="text-xs text-muted-foreground">{c.form.teachesHint}</span>
          </div>
        </div>

        {roleOptions.length ? (
          <div className="grid gap-2">
            <div>
              <b className="block text-[13px] font-semibold">{c.form.sectionRoles}</b>
              <span className="text-xs text-muted-foreground">{c.form.rolesHint}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {roleOptions.map((r) => {
                const on = picks.includes(r.type);
                return (
                  <button
                    key={r.type}
                    type="button"
                    onClick={() => setPicks((p) => (on ? p.filter((x) => x !== r.type) : [...p, r.type]))}
                    className={cn(
                      "inline-flex h-8 items-center gap-2 rounded-full border border-line-strong bg-card px-3 text-[12.5px] font-semibold hover:bg-sunk",
                      on && "border-primary bg-primary-tint text-primary-strong hover:bg-primary-tint",
                    )}
                    title={isOrgOnly(r.type) ? c.give.allBranches : branchName}
                  >
                    {on ? <CheckIcon className="size-3.5" strokeWidth={2.6} /> : null}
                    {r.label}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {more ? (
          <>
            <div className="grid grid-cols-3 gap-3">
              <Field label={c.form.gender}>
                <select className={inputClass} value={f.gender} onChange={(e) => set("gender", e.target.value as FormState["gender"])}>
                  <option value="">{c.none}</option>
                  {Object.entries(c.form.genders).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={c.form.dob}>
                <input type="date" className={inputClass} value={f.dateOfBirth} max={todayIst()} onChange={(e) => set("dateOfBirth", e.target.value)} />
              </Field>
              <Field label={c.form.joined}>
                <input type="date" className={inputClass} value={f.dateOfJoining} onChange={(e) => set("dateOfJoining", e.target.value)} />
              </Field>
            </div>
            <p className="-mt-1 text-xs text-muted-foreground">{c.form.joinedHint}</p>
            <div className="grid grid-cols-2 gap-3">
              <Field label={c.form.email} error={errors.email}>
                <input type="email" className={inputClass} value={f.email} onChange={(e) => set("email", e.target.value)} maxLength={255} />
              </Field>
              <Field label={c.form.qualification}>
                <input className={inputClass} value={f.qualification} onChange={(e) => set("qualification", e.target.value)} placeholder={c.form.qualificationPlaceholder} />
              </Field>
            </div>
            <Field label={c.form.address1}>
              <input className={inputClass} value={f.addressLine1} onChange={(e) => set("addressLine1", e.target.value)} maxLength={255} />
            </Field>
            <input className={inputClass} aria-label={c.form.address2} placeholder={c.form.address2} value={f.addressLine2} onChange={(e) => set("addressLine2", e.target.value)} maxLength={255} />
            <div className="grid grid-cols-3 gap-3">
              <Field label={c.form.city}>
                <input className={inputClass} value={f.city} onChange={(e) => set("city", e.target.value)} maxLength={100} />
              </Field>
              <Field label={c.form.state}>
                <input className={inputClass} value={f.state} onChange={(e) => set("state", e.target.value)} maxLength={100} />
              </Field>
              <Field label={c.form.pincode} error={errors.pincode}>
                <input className={inputClass} inputMode="numeric" value={f.pincode} onChange={(e) => set("pincode", e.target.value)} maxLength={6} />
              </Field>
            </div>
            <div className="flex items-start gap-3 rounded-[10px] bg-sunk px-3 py-2.5">
              <Switch on={f.isPublicProfile} label={c.form.publicProfile} onChange={(v) => set("isPublicProfile", v)} />
              <div className="-mt-0.5">
                <b className="block text-[13px] font-semibold">{c.form.publicProfile}</b>
                <span className="text-xs text-muted-foreground">{c.form.publicProfileHint}</span>
              </div>
            </div>
          </>
        ) : (
          <button type="button" className={cn(btn.link, "justify-self-start text-[13px]")} onClick={() => setMore(true)}>
            + {c.form.more}
          </button>
        )}
      </div>
    </DeskDialog>
  );
}

// ── After adding ───────────────────────────────────────────────────────────

export function AddedDialog({ name, onInvite, onOpen, onClose }: { name: string; onInvite: () => void; onOpen: () => void; onClose: () => void }) {
  return (
    <DeskDialog title={c.added.title(name)} body={c.added.body} confirm={c.added.send} pending={false} onClose={onClose} onSubmit={onInvite}>
      <button type="button" className={cn(btn.link, "-mb-1 justify-self-start text-[13px]")} onClick={onOpen}>
        {c.added.open} →
      </button>
    </DeskDialog>
  );
}

// ── Joining code ───────────────────────────────────────────────────────────

/** Makes a joining code as it opens and shows it once, with a message to send. */
export function InviteDialog({ person, onClose }: { person: Pick<Person, "id" | "firstName" | "lastName">; onClose: () => void }) {
  const { organizationId, schoolId } = useActiveContext();
  const refresh = useRefreshStaff();
  const invite = trpc.staff.invite.useMutation();
  const asked = useRef(false);
  const [copied, setCopied] = useState(false);
  // Kept in local state: React's dev double-mount drops a mutation observer's
  // result, and the guard below must not make a second code.
  const [data, setData] = useState<Awaited<ReturnType<typeof invite.mutateAsync>> | null>(null);
  const [failed, setFailed] = useState<unknown>(null);

  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    invite
      .mutateAsync({ organizationId, schoolId: schoolId ?? undefined, id: person.id })
      .then((out) => {
        setData(out);
        void refresh();
      })
      .catch(setFailed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const phone = data ? `${data.phone.slice(0, 5)} ${data.phone.slice(5)}` : "";
  const message = data ? c.invite.message(data.firstName, data.organizationName, phone, data.code) : "";
  const copy = async () => {
    await navigator.clipboard.writeText(message);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <DeskDialog title={c.invite.title(person.firstName)} body={data ? c.invite.body(phone) : undefined} confirm={c.invite.done} pending={false} onClose={onClose} onSubmit={onClose}>
      {!data && !failed ? (
        <div className="grid h-[96px] place-items-center rounded-[12px] bg-sunk text-muted-foreground">…</div>
      ) : failed ? (
        <p className="rounded-[10px] bg-danger-tint px-3 py-2.5 text-[13px] text-danger">
          {c.invite.fail}: {errorMessage(failed)}
        </p>
      ) : data ? (
        <>
          <div className="grid place-items-center gap-1 rounded-[12px] bg-sunk py-5">
            <span className="font-heading text-[38px] leading-none font-semibold tracking-[0.18em] tabular-nums">{data.code}</span>
            <span className="text-xs text-muted-foreground">{c.invite.expires(fmtDate(data.expiresAt))}</span>
          </div>
          {data.resetsPassword ? <p className="text-[13px] text-muted-foreground">{c.invite.resets}</p> : null}
          <div className="flex gap-2">
            <button type="button" className={btn.secSm} onClick={() => void copy()}>
              {copied ? <CheckIcon /> : <CopyIcon />}
              {copied ? c.copied : c.invite.copy}
            </button>
            <a className={btn.secSm} href={`https://wa.me/91${data.phone}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">
              <WhatsAppIcon className="text-[#128C4A]" />
              {c.invite.whatsapp}
            </a>
          </div>
        </>
      ) : null}
    </DeskDialog>
  );
}

// ── Status ─────────────────────────────────────────────────────────────────

type Pick4 = "active" | "on_leave" | "suspended" | "left";

/**
 * One place for status. On leave needs staff:update; suspending, lifting it
 * and leaving need staff:delete. "Left" goes on to the handover.
 */
export function StatusDialog({ person, onClose, onLeave }: { person: Person; onClose: () => void; onLeave: () => void }) {
  const { organizationId, schoolId, has } = useActiveContext();
  const refresh = useRefreshStaff();
  const setLeave = trpc.staff.setLeave.useMutation();
  const deactivate = trpc.staff.deactivate.useMutation();
  const reactivate = trpc.staff.reactivate.useMutation();
  const now = (["active", "on_leave", "suspended"].includes(person.status) ? person.status : "active") as Pick4;
  const [pick, setPick] = useState<Pick4>(now);
  const [until, setUntil] = useState(person.status === "on_leave" ? (person.statusUntil ?? "") : "");
  const [note, setNote] = useState(person.status === now ? (person.statusNote ?? "") : "");
  const [from, setFrom] = useState(todayIst());
  const suspending = pick === "suspended" && now !== "suspended";
  const lifting = pick === "active" && now === "suspended";
  const [busy, setBusy] = useState(false);
  const args = { organizationId, schoolId: schoolId ?? undefined, id: person.id } as const;

  const allowed = (p: Pick4) => {
    if (p === "on_leave") return has("staff:update") && now !== "suspended";
    if (p === "active") return now === "on_leave" ? has("staff:update") : now === "suspended" ? has("staff:delete") : true;
    return has("staff:delete");
  };

  async function save() {
    if (pick === "left") {
      onLeave();
      return;
    }
    setBusy(true);
    try {
      if (pick === "on_leave") {
        await setLeave.mutateAsync({ ...args, data: { onLeave: true, until: until || null, note: note.trim() || null } });
      } else if (pick === "suspended") {
        if (now === "on_leave") await setLeave.mutateAsync({ ...args, data: { onLeave: false } });
        await deactivate.mutateAsync({ ...args, data: { status: "suspended", note: note.trim() || null, ...(suspending ? { from } : {}) } });
      } else if (now === "on_leave") {
        await setLeave.mutateAsync({ ...args, data: { onLeave: false } });
      } else if (now === "suspended") {
        await reactivate.mutateAsync({ ...args, data: { backOn: from } });
      }
      void refresh();
      toast.success(c.statusDialog.saved);
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const options = (Object.keys(c.statusDialog.options) as Pick4[]).filter((p) => p === now || allowed(p));
  return (
    <DeskDialog
      title={c.statusDialog.title(person.firstName)}
      confirm={pick === "left" ? c.statusDialog.next : c.statusDialog.save}
      pending={busy}
      danger={pick === "left"}
      disabled={(pick === now && pick === "active") || ((suspending || lifting) && (!from || from > todayIst()))}
      onClose={onClose}
      onSubmit={() => void save()}
    >
      <div role="radiogroup" className="grid gap-1.5">
        {options.map((p) => {
          const o = c.statusDialog.options[p];
          return (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={pick === p}
              onClick={() => setPick(p)}
              className={cn(
                "flex items-center gap-3 rounded-[11px] border border-line-strong px-3 py-2.5 text-left hover:bg-sunk",
                pick === p && "border-primary bg-primary-tint/60 hover:bg-primary-tint/60",
                pick === p && p === "left" && "border-danger bg-danger-tint/60 hover:bg-danger-tint/60",
              )}
            >
              <span className={cn("grid size-4 place-items-center rounded-full shadow-[inset_0_0_0_1.5px_#C3C9D3]", pick === p && "shadow-[inset_0_0_0_5px_var(--primary)]", pick === p && p === "left" && "shadow-[inset_0_0_0_5px_var(--danger)]")} />
              <span>
                <b className="block text-[13.5px] font-semibold">{o.title}</b>
                <span className="text-xs text-muted-foreground">{o.line}</span>
              </span>
            </button>
          );
        })}
      </div>
      {pick === "on_leave" ? (
        <Field label={c.statusDialog.until} hint={c.statusDialog.untilHint}>
          <input type="date" className={inputClass} value={until} min={todayIst()} onChange={(e) => setUntil(e.target.value)} />
        </Field>
      ) : null}
      {suspending || lifting ? (
        <Field label={suspending ? c.statusDialog.from : c.statusDialog.lifted} hint={suspending ? c.statusDialog.fromHint : c.statusDialog.liftedHint}>
          <input type="date" className={cn(inputClass, "w-[190px]")} value={from} max={todayIst()} onChange={(e) => setFrom(e.target.value)} />
        </Field>
      ) : null}
      {pick === "on_leave" || pick === "suspended" ? (
        <Field label={c.statusDialog.note}>
          <textarea className={cn(inputClass, "h-16 py-2")} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder={c.statusDialog.notePlaceholder} />
        </Field>
      ) : null}
    </DeskDialog>
  );
}

// ── Leaving, with handover ─────────────────────────────────────────────────

type Slot = { key: string; sectionId: string; role: "class_teacher" | "subject_teacher"; subjectId: string | null; label: string; subjectName: string | null };

/**
 * Mark as left: why, then everything they teach with who takes it over. Lines
 * can stay empty and then show up as gaps in Teaching.
 */
export function LeaveDialog({ person, onClose, onDone }: { person: Person; onClose: () => void; onDone?: () => void }) {
  const { organizationId, schoolId, activeSession } = useActiveContext();
  const refresh = useRefreshStaff();
  const yearId = activeSession?.id ?? "";
  const overview = trpc.assignment.overview.useQuery(
    { organizationId, schoolId: schoolId ?? "", academicYearId: yearId },
    { enabled: Boolean(schoolId && yearId) },
  );
  const dir = trpc.assignment.teacherDirectory.useQuery({ organizationId, schoolId: schoolId ?? "" }, { enabled: Boolean(schoolId), staleTime: 60_000 });
  const deactivate = trpc.staff.deactivate.useMutation();
  const assign = trpc.assignment.teacherAssignment.createMany.useMutation();
  const [reason, setReason] = useState<"resigned" | "retired" | "terminated">("resigned");
  const [lastDay, setLastDay] = useState(todayIst());
  const [handover, setHandover] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const slots: Slot[] = useMemo(
    () =>
      (overview.data?.sections ?? []).flatMap((section) => {
        const label = sectionLabel(section.className, section.sectionName);
        const out: Slot[] = [];
        if (section.classTeacher?.staffId === person.id) {
          out.push({ key: `ct:${section.sectionId}`, sectionId: section.sectionId, role: "class_teacher", subjectId: null, label, subjectName: null });
        }
        for (const s of section.subjects) {
          if (s.teachers.some((t) => t.staffId === person.id)) {
            out.push({ key: `${s.subjectId}:${section.sectionId}`, sectionId: section.sectionId, role: "subject_teacher", subjectId: s.subjectId, label, subjectName: s.subjectName });
          }
        }
        return out;
      }),
    [overview.data, person.id],
  );
  const teachers = (dir.data ?? []).filter((r) => r.staffId !== person.id && r.teachesClasses).sort((a, b) => a.name.localeCompare(b.name));

  async function confirm() {
    setBusy(true);
    try {
      await deactivate.mutateAsync({ organizationId, schoolId: schoolId ?? undefined, id: person.id, data: { status: reason, lastDay } });
      const given = slots.filter((slot) => handover[slot.key]);
      if (given.length && schoolId) {
        try {
          const out = await assign.mutateAsync({
            organizationId,
            schoolId,
            academicYearId: yearId,
            seats: given.map((slot) => ({ sectionId: slot.sectionId, staffId: handover[slot.key]!, role: slot.role, subjectId: slot.subjectId })),
          });
          for (const f of out.failed) {
            const slot = given[f.index]!;
            toast.error(`${slot.subjectName ?? c.leave.classTeacher} ${slot.label}: ${f.message}`);
          }
        } catch (e) {
          toast.error(errorMessage(e));
        }
      }
      void refresh();
      toast.success(c.leave.done(person.firstName));
      onClose();
      onDone?.();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <DeskDialog title={c.leave.title(person.firstName)} body={c.leave.body} confirm={c.leave.confirm(person.firstName)} danger pending={busy} disabled={!lastDay || lastDay > todayIst()} wide onClose={onClose} onSubmit={() => void confirm()}>
      <Field label={c.leave.reason}>
        <div className="flex gap-1.5">
          {(Object.keys(c.leave.reasons) as (keyof typeof c.leave.reasons)[]).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setReason(r)}
              className={cn("h-8 rounded-full border border-line-strong px-3 text-[12.5px] font-semibold hover:bg-sunk", reason === r && "border-foreground bg-foreground text-white hover:bg-foreground")}
            >
              {c.leave.reasons[r]}
            </button>
          ))}
        </div>
      </Field>
      <Field label={c.leave.lastDay} hint={c.leave.lastDayHint}>
        <input type="date" className={cn(inputClass, "w-[190px]")} value={lastDay} max={todayIst()} onChange={(e) => setLastDay(e.target.value)} />
      </Field>
      <div className="grid gap-2">
        <div>
          <b className="block text-[13px] font-semibold">{c.leave.handover}</b>
          {slots.length ? <span className="text-xs text-muted-foreground">{c.leave.handoverHint}</span> : null}
        </div>
        {overview.isLoading ? (
          <div className="h-16 animate-pulse rounded-[10px] bg-neutral-tint" />
        ) : readFailed(overview) ? (
          <LoadFailed of={[overview]} className="rounded-[10px] bg-sunk px-3 py-2.5 text-[13px]" />
        ) : slots.length === 0 ? (
          <p className="rounded-[10px] bg-sunk px-3 py-2.5 text-[13px] text-muted-foreground">{c.leave.nothing}</p>
        ) : (
          <div className="max-h-[38vh] divide-y overflow-y-auto rounded-[11px] border">
            {slots.map((slot) => (
              <div key={slot.key} className="flex items-center gap-3 px-3 py-2">
                <span className="min-w-0 flex-1">
                  <b className="flex items-center gap-1.5 text-[13px] font-semibold">
                    {slot.role === "class_teacher" ? <StarIcon className="size-3.5 fill-caution text-caution" /> : null}
                    {slot.subjectName ?? c.leave.classTeacher}
                  </b>
                  <span className="text-xs text-muted-foreground">{slot.label}</span>
                </span>
                <select
                  className={cn(inputClass, "h-8 w-[210px] text-[13px]")}
                  value={handover[slot.key] ?? ""}
                  onChange={(e) => setHandover((h) => ({ ...h, [slot.key]: e.target.value }))}
                  aria-label={`${c.leave.pick}: ${slot.subjectName ?? c.leave.classTeacher} ${slot.label}`}
                >
                  <option value="">{c.leave.nobody}</option>
                  {teachers.map((t) => (
                    <option key={t.staffId} value={t.staffId}>
                      {t.name}
                      {t.slots ? ` (${t.slots})` : ""}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        )}
      </div>
    </DeskDialog>
  );
}

export function BringBackDialog({ person, onClose }: { person: Person & Pick<StaffOne, "dateOfLeaving">; onClose: () => void }) {
  const { organizationId, schoolId } = useActiveContext();
  const refresh = useRefreshStaff();
  const reactivate = trpc.staff.reactivate.useMutation();
  const today = todayIst();
  const left = person.dateOfLeaving;
  // Marked as left today, the only way back is that it was a mistake.
  const [mistake, setMistake] = useState(Boolean(left && left >= today));
  const [backOn, setBackOn] = useState(today);
  return (
    <DeskDialog
      title={c.back.title(person.firstName)}
      body={c.back.body}
      confirm={c.back.confirm}
      pending={reactivate.isPending}
      disabled={!mistake && (!backOn || backOn > today || Boolean(left && backOn <= left))}
      onClose={onClose}
      onSubmit={async () => {
        try {
          await reactivate.mutateAsync({ organizationId, schoolId: schoolId ?? undefined, id: person.id, data: mistake ? { mistake } : { backOn } });
          void refresh();
          toast.success(c.back.done(person.firstName));
          onClose();
        } catch (e) {
          toast.error(errorMessage(e));
        }
      }}
    >
      {mistake ? null : (
        <Field label={c.back.on} hint={c.back.onHint}>
          <input type="date" className={cn(inputClass, "w-[190px]")} value={backOn} max={today} onChange={(e) => setBackOn(e.target.value)} />
        </Field>
      )}
      <label className="flex items-start gap-2.5 text-[13.5px]">
        <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={mistake} onChange={(e) => setMistake(e.target.checked)} />
        <span>
          {c.back.mistake}
          <span className="block text-xs text-muted-foreground">{c.back.mistakeHint}</span>
        </span>
      </label>
    </DeskDialog>
  );
}

// ── Move branch ────────────────────────────────────────────────────────────

export function MoveDialog({ person, onClose }: { person: Person; onClose: () => void }) {
  const { organizationId, schoolId, schools } = useActiveContext();
  const refresh = useRefreshStaff();
  const move = trpc.staff.move.useMutation();
  const others = schools.filter((s) => s.id !== person.schoolId);
  const [to, setTo] = useState(others[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  return (
    <DeskDialog
      title={c.move.title(person.firstName)}
      body={others.length ? c.move.body : c.move.noOther}
      confirm={c.move.confirm}
      pending={busy}
      disabled={!to}
      onClose={onClose}
      onSubmit={async () => {
        setBusy(true);
        try {
          await move.mutateAsync({ organizationId, schoolId: schoolId ?? undefined, id: person.id, data: { toSchoolId: to } });
          void refresh();
          toast.success(c.move.done(branchTitle(schools, to)));
          onClose();
        } catch (e) {
          toast.error(errorMessage(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      {others.length ? (
        <Field label={c.move.to}>
          <select className={inputClass} value={to} onChange={(e) => setTo(e.target.value)}>
            {others.map((s) => (
              <option key={s.id} value={s.id}>
                {branchTitle(schools, s.id)}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
    </DeskDialog>
  );
}

// ── Roles ──────────────────────────────────────────────────────────────────

export function GiveRoleDialog({ person, held, onClose }: { person: Person; held: readonly StaffRole[]; onClose: () => void }) {
  const { organizationId, schoolId, has, membership, schools } = useActiveContext();
  const refresh = useRefreshStaff();
  const give = trpc.role.assignStaff.useMutation();
  const orgWide = membership.orgWidePermissions.includes("role_assignment:assign");
  const options = givableRoles({ canAssign: has("role_assignment:assign"), canAssignOrgWide: orgWide });
  const branchId = schoolId ?? person.schoolId;
  const [pick, setPick] = useState<OfficeRole | null>(options.find((o) => !holdsHere(held, o.type, branchId))?.type ?? null);
  const [where, setWhere] = useState<"school" | "org">("school");
  const [until, setUntil] = useState("");
  const [busy, setBusy] = useState(false);
  const branch = branchTitle(schools, branchId);
  const scope = pick && isOrgOnly(pick) ? "org" : pick && isBranchOnly(pick) ? "school" : where;

  return (
    <DeskDialog
      title={c.give.title(person.firstName)}
      body={person.joinState !== "joined" ? c.give.waitingNote : undefined}
      confirm={c.give.confirm}
      pending={busy}
      disabled={!pick}
      onClose={onClose}
      onSubmit={async () => {
        if (!pick) return;
        setBusy(true);
        try {
          await give.mutateAsync({
            organizationId,
            schoolId: schoolId ?? undefined,
            id: scope === "org" ? organizationId : branchId,
            staffId: person.id,
            roleType: pick,
            scopeType: scope,
            expiresAt: until ? endOfDayIst(until) : null,
          });
          void refresh();
          toast.success(c.give.done(roleLabel(pick)));
          onClose();
        } catch (e) {
          toast.error(errorMessage(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      {options.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">{c.give.noRoles}</p>
      ) : (
        <Field label={c.give.role}>
          <div className="grid grid-cols-2 gap-1.5">
            {options.map((r) => {
              const has = holdsHere(held, r.type, branchId);
              return (
                <button
                  key={r.type}
                  type="button"
                  disabled={has}
                  onClick={() => setPick(r.type)}
                  className={cn(
                    "flex items-center gap-2.5 rounded-[11px] border border-line-strong px-3 py-2 text-left hover:bg-sunk disabled:opacity-50 disabled:hover:bg-transparent",
                    pick === r.type && "border-primary bg-primary-tint/60 hover:bg-primary-tint/60",
                  )}
                >
                  <span className="grid size-7 place-items-center rounded-[8px] text-[11px] font-bold" style={{ background: r.bg, color: r.fg }}>
                    {r.label.slice(0, 2)}
                  </span>
                  <span className="min-w-0">
                    <b className="block truncate text-[13px] font-semibold">{r.label}</b>
                    <span className="block truncate text-[11.5px] text-muted-foreground">{has ? c.give.held : r.short}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </Field>
      )}
      {pick && !isOrgOnly(pick) && !isBranchOnly(pick) && orgWide ? (
        <Field label={c.give.where}>
          <select className={inputClass} value={where} onChange={(e) => setWhere(e.target.value as "school" | "org")}>
            <option value="school">{branch}</option>
            <option value="org">{c.give.allBranches}</option>
          </select>
        </Field>
      ) : null}
      {pick && isBranchOnly(pick) && schools.length > 1 ? (
        <Field label={c.give.where}>
          <p className="text-[13.5px]">{branch}</p>
        </Field>
      ) : null}
      <Field label={c.give.until} hint={c.give.untilHint}>
        <input type="date" className={inputClass} value={until} min={todayIst()} onChange={(e) => setUntil(e.target.value)} />
      </Field>
    </DeskDialog>
  );
}

export function TakeRoleDialog({ person, role, onClose }: { person: Person; role: StaffRole; onClose: () => void }) {
  const { organizationId, schoolId } = useActiveContext();
  const refresh = useRefreshStaff();
  const revoke = trpc.role.revoke.useMutation();
  const cancel = trpc.role.cancelPending.useMutation();
  const [reason, setReason] = useState<string>(c.take.reasons[0]!);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const why = reason === c.take.other ? typed.trim() : reason;

  return (
    <DeskDialog
      title={c.take.title(roleLabel(role.roleType), person.firstName)}
      body={role.waiting ? c.take.bodyWaiting : c.take.body}
      confirm={c.take.confirm}
      danger
      pending={busy}
      disabled={!role.waiting && why.length < 3}
      onClose={onClose}
      onSubmit={async () => {
        setBusy(true);
        try {
          if (role.waiting) await cancel.mutateAsync({ organizationId, schoolId: schoolId ?? undefined, id: role.id });
          else await revoke.mutateAsync({ organizationId, schoolId: schoolId ?? undefined, id: role.id, reason: why });
          void refresh();
          toast.success(c.take.done);
          onClose();
        } catch (e) {
          toast.error(errorMessage(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      {role.waiting ? null : (
        <Field label={c.take.reason}>
          <div className="flex flex-wrap gap-1.5">
            {[...c.take.reasons, c.take.other].map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setReason(r)}
                className={cn("h-8 rounded-full border border-line-strong px-3 text-[12.5px] font-semibold hover:bg-sunk", reason === r && "border-foreground bg-foreground text-white hover:bg-foreground")}
              >
                {r}
              </button>
            ))}
          </div>
          {reason === c.take.other ? (
            <input autoFocus className={cn(inputClass, "mt-1.5")} value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={500} />
          ) : null}
        </Field>
      )}
    </DeskDialog>
  );
}

export function ExtendRoleDialog({ role, onClose }: { role: StaffRole; onClose: () => void }) {
  const { organizationId, schoolId } = useActiveContext();
  const refresh = useRefreshStaff();
  const extend = trpc.role.extend.useMutation();
  const [noEnd, setNoEnd] = useState(!role.expiresAt);
  const [until, setUntil] = useState(role.expiresAt ? todayIst(new Date(role.expiresAt)) : "");
  const [busy, setBusy] = useState(false);
  return (
    <DeskDialog
      title={c.extend.title(roleLabel(role.roleType))}
      confirm={c.extend.confirm}
      pending={busy}
      disabled={!noEnd && !until}
      onClose={onClose}
      onSubmit={async () => {
        setBusy(true);
        try {
          await extend.mutateAsync({ organizationId, schoolId: schoolId ?? undefined, id: role.id, expiresAt: noEnd ? null : endOfDayIst(until) });
          void refresh();
          toast.success(c.extend.done);
          onClose();
        } catch (e) {
          toast.error(errorMessage(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="flex items-center gap-2.5 text-[13.5px] font-medium">
        <button type="button" onClick={() => setNoEnd((v) => !v)} aria-pressed={noEnd}>
          <Tick on={noEnd} />
        </button>
        {c.extend.noEnd}
      </label>
      {noEnd ? null : (
        <Field label={c.extend.until}>
          <input type="date" className={inputClass} value={until} min={todayIst()} onChange={(e) => setUntil(e.target.value)} />
        </Field>
      )}
    </DeskDialog>
  );
}

// ── Export ─────────────────────────────────────────────────────────────────

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const { organizationId, schoolId } = useActiveContext();
  const run = trpc.staff.export.useMutation();
  const [o, setO] = useState({ teaching: true, roles: true, personal: false, includeLeft: false });
  const rows: { key: keyof typeof o; label: string }[] = [
    { key: "teaching", label: c.export.teaching },
    { key: "roles", label: c.export.roles },
    { key: "personal", label: c.export.personal },
    { key: "includeLeft", label: c.export.includeLeft },
  ];
  return (
    <DeskDialog
      title={c.export.title}
      body={c.export.body}
      confirm={c.export.confirm}
      pending={run.isPending}
      onClose={onClose}
      onSubmit={async () => {
        try {
          const out = await run.mutateAsync({ organizationId, schoolId: schoolId ?? "", ...o });
          downloadText(out.fileName, out.csv);
          toast.success(c.export.done(out.count));
          onClose();
        } catch (e) {
          toast.error(errorMessage(e));
        }
      }}
    >
      <div className="grid gap-1">
        {rows.map((r) => (
          <button key={r.key} type="button" onClick={() => setO((p) => ({ ...p, [r.key]: !p[r.key] }))} className="flex items-center gap-2.5 rounded-[9px] px-1.5 py-1.5 text-left text-[13.5px] hover:bg-sunk">
            <Tick on={o[r.key]} />
            {r.label}
          </button>
        ))}
      </div>
    </DeskDialog>
  );
}

/** A person's name with their face, for dialog headers and pickers. */
export function PersonLine({ person }: { person: Pick<Person, "id" | "firstName" | "lastName" | "middleName" | "photo" | "designation" | "employeeCode"> }) {
  const name = fullName(person);
  return (
    <div className="flex items-center gap-3">
      <StaffFace name={name} id={person.id} photo={person.photo} size={36} />
      <span>
        <b className="block text-[13.5px] font-semibold">{name}</b>
        <span className="text-xs text-muted-foreground">{person.designation ?? person.employeeCode}</span>
      </span>
    </div>
  );
}
