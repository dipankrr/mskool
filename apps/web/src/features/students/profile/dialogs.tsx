"use client";

import type { FamilyCodeIssued, ThermalPaper, UpdateStudentInput } from "@repo/contracts";
import { parentMessages } from "@repo/contracts/parent-messages";
import { whatsappLink } from "@repo/contracts/whatsapp";

import { WhatsAppIcon, useParentMessages } from "@/components/whatsapp";
import { CheckIcon, CopyIcon, PrinterIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { DeskDialog, btn } from "@/features/academics/desk/ui";
import { useAskFirst, useBeforeEdit } from "@/features/fees/desk/corrections/ask-first";
import { correctionsCopy } from "@/features/fees/desk/corrections/copy";
import { PlaceFeeStep, usePlaceFees } from "@/features/fees/desk/corrections/place-fee-step";
import { useRefreshFees } from "@/features/fees/desk/corrections/refresh";
import { printHtml, rupees } from "@/features/fees/desk/format";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { intlLocale } from "@/lib/i18n";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";

import { SeatsNote } from "../seats-note";
import { profileCopy as c } from "./copy";
import { Check, GroupTitle, Pick, Text, type Option } from "./fields";
import type { EnrollmentRow, Guardian, ProfileData, StudentRecord } from "./use-profile";

/** Every write the profile makes, in dialogs. Each refreshes the reads it touched. */

function useRefresh() {
  const utils = trpc.useUtils();
  return async () => {
    await Promise.all([
      utils.student.invalidate(),
      utils.enrollment.list.invalidate(),
      utils.guardian.list.invalidate(),
      utils.portalAccess.status.invalidate(),
      utils.fees.dashboard.student.invalidate(),
    ]);
  };
}

function Footer({ pending, label, disabled, onCancel }: { pending: boolean; label: string; disabled?: boolean; onCancel: () => void }) {
  return (
    <DialogFooter>
      <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
        {c.edit.cancel}
      </Button>
      <Button type="submit" disabled={pending || disabled}>
        {pending ? <Spinner /> : null}
        {label}
      </Button>
    </DialogFooter>
  );
}

// ── Edit ─────────────────────────────────────────────────────────────────────

const BLOOD_OPTIONS: Option[] = [
  ["a_positive", "A+"],
  ["a_negative", "A−"],
  ["b_positive", "B+"],
  ["b_negative", "B−"],
  ["ab_positive", "AB+"],
  ["ab_negative", "AB−"],
  ["o_positive", "O+"],
  ["o_negative", "O−"],
].map(([value, label]) => ({ value: value!, label: label! }));

const TEXT_KEYS = [
  "firstName",
  "middleName",
  "lastName",
  "admissionDate",
  "dateOfBirth",
  "aadhaarNumber",
  "phone",
  "email",
  "addressLine1",
  "addressLine2",
  "city",
  "state",
  "pincode",
  "medicalConditions",
  "emergencyContactName",
  "emergencyContactPhone",
  "nationality",
  "religion",
  "category",
  "motherTongue",
] as const;
type TextKey = (typeof TEXT_KEYS)[number];
type Form = Record<TextKey, string> & { gender: string; bloodGroup: string; admissionNumber: string };

function toForm(s: StudentRecord): Form {
  const form = {} as Form;
  for (const key of TEXT_KEYS) form[key] = (s[key] as string | null) ?? "";
  form.gender = s.gender;
  form.bloodGroup = s.bloodGroup ?? "";
  form.admissionNumber = s.admissionNumber;
  return form;
}

export function EditStudentDialog({
  student,
  open,
  onOpenChange,
  onDeactivated,
}: {
  student: StudentRecord;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeactivated: () => void;
}) {
  const { scopeArgs, has } = useActiveContext();
  const refresh = useRefresh();
  const [form, setForm] = useState<Form>(() => toForm(student));
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const utils = trpc.useUtils();
  const update = trpc.student.update.useMutation();
  const changeNo = trpc.student.changeAdmissionNumber.useMutation();
  const deactivate = trpc.student.deactivate.useMutation();
  const first = useAskFirst();
  const before = useBeforeEdit();
  const pending = first.checking || update.isPending || changeNo.isPending;

  const set = (key: keyof Form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));
  const valid = form.firstName.trim() && form.lastName.trim() && form.dateOfBirth;

  // A corrected admission date can make them a newcomer, who pays fees others don't.
  async function addedFees() {
    const date = form.admissionDate.trim();
    if (date === toForm(student).admissionDate) return null;
    const would = await before.admissionDate(student.id, date || null);
    const ask = correctionsCopy.ask.admission;
    return would.students > 0 ? { title: ask.title, body: ask.body(would.names.join(", "), rupees(would.amount)), confirm: ask.confirm } : null;
  }

  // Two children can't share an Aadhaar number, but which one is wrong is the office's to say.
  async function warnSameAadhaar(aadhaarNumber: string) {
    const matches = await utils.student.possibleDuplicates
      .fetch(
        { ...scopeArgs(), schoolId: student.schoolId, firstName: form.firstName.trim(), lastName: form.lastName.trim(), dateOfBirth: form.dateOfBirth, aadhaarNumber },
        { staleTime: 0 },
      )
      .catch(() => []);
    const other = matches.find((m) => m.sameAadhaar && m.id !== student.id);
    if (other) toast.warning(c.sameAadhaar([other.firstName, other.lastName].join(" ")), { duration: 10_000 });
  }

  async function save() {
    const original = toForm(student);
    const data: Record<string, string | null> = {};
    for (const key of TEXT_KEYS) {
      const next = form[key].trim();
      if (next !== original[key]) data[key] = next === "" ? null : next;
    }
    if (form.gender !== original.gender) data.gender = form.gender;
    if (form.bloodGroup !== original.bloodGroup) data.bloodGroup = form.bloodGroup || null;
    try {
      const newNo = form.admissionNumber.trim();
      if (newNo && newNo !== student.admissionNumber) {
        await changeNo.mutateAsync({ ...scopeArgs(), id: student.id, admissionNumber: newNo });
      }
      if (Object.keys(data).length > 0) {
        await update.mutateAsync({ ...scopeArgs(), id: student.id, data: data as UpdateStudentInput });
      }
      toast.success(c.edit.saved);
      if (data.aadhaarNumber) void warnSameAadhaar(data.aadhaarNumber);
      // Close at once: the refetch takes a moment, and a second Save meanwhile
      // would send the old record's changes again.
      onOpenChange(false);
      void refresh();
    } catch (error) {
      toast.error(errorMessage(error));
      // The number may have changed before the rest failed: show what was kept.
      void refresh();
    }
  }

  const L = c.edit.labels;
  const t = (key: TextKey, extra?: Partial<Parameters<typeof Text>[0]>) => (
    <Text id={`edit-${key}`} label={L[key]} value={form[key]} onChange={set(key)} {...extra} />
  );

  return (
    <>
      {first.dialog}
      <Dialog open={open && !first.asking} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[calc(100vh-48px)] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{c.edit.title}</DialogTitle>
            <DialogDescription>{c.edit.description}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (valid) void first.start(addedFees, save);
            }}
            className="grid gap-5"
          >
            <div className="grid grid-cols-3 gap-3">
              <GroupTitle>{c.edit.sections.name}</GroupTitle>
              {t("firstName")}
              {t("middleName")}
              {t("lastName")}
            </div>
            <div className="grid grid-cols-3 gap-3">
              <GroupTitle>{c.edit.sections.school}</GroupTitle>
              <Text id="edit-adm" label={L.admissionNumber} value={form.admissionNumber} onChange={set("admissionNumber")} hint={L.admissionNumberHint} />
              {t("admissionDate", { type: "date" })}
              {t("dateOfBirth", { type: "date" })}
              <Pick
                id="edit-gender"
                label={L.gender}
                value={form.gender}
                placeholder={c.edit.none}
                onChange={set("gender")}
                options={Object.entries(c.details.genders).map(([value, label]) => ({ value, label }))}
              />
              {t("aadhaarNumber", { maxLength: 12, inputMode: "numeric" })}
            </div>
            <div className="grid grid-cols-3 gap-3">
              <GroupTitle>{c.edit.sections.contact}</GroupTitle>
              {t("phone", { inputMode: "tel" })}
              {t("email", { type: "email" })}
              <span />
              {t("addressLine1")}
              {t("addressLine2")}
              {t("city")}
              {t("state")}
              {t("pincode", { maxLength: 10, inputMode: "numeric" })}
            </div>
            <div className="grid grid-cols-3 gap-3">
              <GroupTitle>{c.edit.sections.health}</GroupTitle>
              <Pick
                id="edit-blood"
                label={L.bloodGroup}
                value={form.bloodGroup}
                placeholder={c.edit.none}
                onChange={set("bloodGroup")}
                options={BLOOD_OPTIONS}
              />
              {t("emergencyContactName")}
              {t("emergencyContactPhone", { inputMode: "tel" })}
              <Field className="col-span-full">
                <FieldLabel htmlFor="edit-medical">{L.medicalConditions}</FieldLabel>
                <Textarea id="edit-medical" value={form.medicalConditions} onChange={(e) => set("medicalConditions")(e.target.value)} />
              </Field>
            </div>
            <div className="grid grid-cols-4 gap-3">
              <GroupTitle>{c.edit.sections.background}</GroupTitle>
              {t("nationality")}
              {t("religion")}
              {t("category")}
              {t("motherTongue")}
            </div>
            {!valid ? <p className="text-[13px] text-danger">{c.edit.required}</p> : null}
            <DialogFooter className="sm:justify-between">
              {has("student:delete") && student.status === "active" ? (
                <Button type="button" variant="destructive" onClick={() => setConfirmDeactivate(true)} disabled={pending}>
                  {c.edit.deactivate}
                </Button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
                  {c.edit.cancel}
                </Button>
                <Button type="submit" disabled={pending || !valid}>
                  {pending ? <Spinner /> : null}
                  {pending ? c.edit.saving : c.edit.save}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={confirmDeactivate}
        onOpenChange={setConfirmDeactivate}
        title={c.edit.deactivateTitle}
        consequence={c.edit.deactivateBody}
        confirmLabel={c.edit.deactivateConfirm}
        destructive
        pending={deactivate.isPending}
        onConfirm={() =>
          deactivate.mutate(
            { ...scopeArgs(), id: student.id },
            {
              onSuccess: () => {
                toast.success(c.edit.deactivated);
                setConfirmDeactivate(false);
                onOpenChange(false);
                // Leave first: the record drops out of every list, and waiting
                // on the refetch kept the clerk on a stale page for seconds.
                onDeactivated();
                void refresh();
              },
              onError: (error) => toast.error(errorMessage(error)),
            },
          )
        }
      />
    </>
  );
}

// ── Leaving ──────────────────────────────────────────────────────────────────

export function LeaveDialog({ enrollment, open, onOpenChange }: { enrollment: EnrollmentRow; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { scopeArgs } = useActiveContext();
  const refresh = useRefresh();
  const [to, setTo] = useState("transferred_out");
  const [leftOn, setLeftOn] = useState(todayIso());
  const [reason, setReason] = useState("");
  const leave = trpc.enrollment.leave.useMutation({
    onSuccess: async () => {
      toast.success(c.leave.done);
      onOpenChange(false);
      await refresh();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{c.leave.title}</DialogTitle>
          <DialogDescription>{c.leave.description}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            leave.mutate({
              ...scopeArgs(),
              id: enrollment.id,
              data: {
                to: to as "transferred_out" | "withdrawn" | "expelled",
                leftOn: leftOn || undefined,
                reason: reason.trim() || undefined,
              },
            });
          }}
        >
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-[13.5px] font-medium">{c.leave.how}</legend>
            {Object.entries(c.leave.kinds).map(([value, label]) => (
              <label key={value} className="flex items-center gap-2.5 rounded-lg border px-3 py-2 text-[13.5px] has-checked:border-primary has-checked:bg-primary-tint">
                <input type="radio" name="leave-kind" value={value} checked={to === value} onChange={() => setTo(value)} className="accent-[var(--primary)]" />
                {label}
              </label>
            ))}
          </fieldset>
          <Text id="leave-date" label={c.leave.lastDay} type="date" value={leftOn} onChange={setLeftOn} />
          <Text id="leave-reason" label={c.leave.reason} placeholder={c.leave.reasonPlaceholder} value={reason} onChange={setReason} maxLength={200} />
          <Footer pending={leave.isPending} label={leave.isPending ? c.leave.saving : c.leave.confirm} onCancel={() => onOpenChange(false)} />
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Rejoin ───────────────────────────────────────────────────────────────────

export function RejoinDialog({
  studentId,
  classes,
  open,
  onOpenChange,
}: {
  studentId: string;
  classes: ProfileData["classes"];
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { scopeArgs } = useActiveContext();
  const refresh = useRefresh();
  const [classId, setClassId] = useState("");
  const rejoin = trpc.student.rejoin.useMutation({
    onSuccess: async () => {
      toast.success(c.rejoin.done);
      onOpenChange(false);
      await refresh();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{c.rejoin.title}</DialogTitle>
          <DialogDescription>{c.rejoin.body}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            rejoin.mutate({ ...scopeArgs(), id: studentId, ...(classId ? { toClassId: classId } : {}) });
          }}
        >
          <Pick
            id="rejoin-class"
            label={c.rejoin.pickClass}
            value={classId}
            placeholder={c.rejoin.keep}
            onChange={setClassId}
            options={[{ value: "", label: c.rejoin.keep }, ...classes.map((k) => ({ value: k.id, label: k.name }))]}
          />
          <Footer pending={rejoin.isPending} label={c.rejoin.confirm} onCancel={() => onOpenChange(false)} />
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Class, section, roll ─────────────────────────────────────────────────────

export type PlaceMode = "enrol" | "place" | "move" | "roll";

export function PlaceDialog({
  mode,
  studentId,
  enrollment,
  data,
  open,
  onOpenChange,
}: {
  mode: PlaceMode;
  studentId: string;
  enrollment: EnrollmentRow | null;
  data: ProfileData;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { scopeArgs, writeScopeArgs } = useActiveContext();
  const refresh = useRefresh();
  const [classId, setClassId] = useState(enrollment?.classId ?? "");
  const [sectionId, setSectionId] = useState(enrollment?.sectionId ?? "");
  const [roll, setRoll] = useState(enrollment?.rollNumber ?? "");
  const done = {
    onSuccess: async () => {
      toast.success(c.place.done);
      onOpenChange(false);
      await refresh();
    },
    onError: (error: unknown) => toast.error(errorMessage(error)),
  };
  const create = trpc.enrollment.create.useMutation(done);
  const assign = trpc.enrollment.assignSection.useMutation(done);
  const refreshFees = useRefreshFees();
  const fees = usePlaceFees({
    studentId,
    yearId: data.yearId,
    from: enrollment,
    classId,
    sectionId,
    enabled: open && (mode === "move" || mode === "place"),
  });
  const move = trpc.enrollment.move.useMutation({
    onSuccess: async () => {
      refreshFees();
      await done.onSuccess();
    },
    onError: (error: unknown) => {
      done.onError(error);
      // The amounts may have moved on, or the save landed and its reply was lost.
      if (fees.planId) fees.move.refetch();
      void refresh();
    },
  });
  const update = trpc.enrollment.update.useMutation(done);
  const pending = create.isPending || assign.isPending || move.isPending || update.isPending;

  const sectionOptions = data.sections.filter((s) => s.classId === classId).map((s) => ({ value: s.id, label: s.name }));
  const title = { enrol: c.place.titleEnrol, place: c.place.titlePlace, move: c.place.titleMove, roll: c.place.titleRoll }[mode];
  const rollValue = roll.trim() || undefined;

  function submit() {
    if (mode === "enrol") {
      const scope = writeScopeArgs();
      if (!scope || !classId) return;
      create.mutate({
        ...scope,
        data: { studentId, academicYearId: data.yearId, classId, sectionId: sectionId || null, rollNumber: rollValue ?? null },
      });
    } else if (!enrollment) {
      return;
    } else if (mode === "roll") {
      update.mutate({ ...scopeArgs(), id: enrollment.id, data: { rollNumber: rollValue ?? null } });
    } else if (mode === "place" && !fees.feePlan && !enrollment.sectionId && classId === enrollment.classId) {
      if (!sectionId) return;
      assign.mutate({ ...scopeArgs(), id: enrollment.id, sectionId, rollNumber: rollValue });
    } else {
      move.mutate({ ...scopeArgs(), id: enrollment.id, toClassId: classId, toSectionId: sectionId || undefined, rollNumber: rollValue, feePlan: fees.feePlan });
    }
  }

  const canSubmit = mode === "roll" || (Boolean(classId) && (mode !== "place" || Boolean(sectionId)) && (mode === "enrol" || fees.ready));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={fees.wide ? "sm:max-w-xl" : undefined}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{mode === "move" ? c.place.classLocked : c.place.description}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit) submit();
          }}
        >
          {mode !== "roll" ? (
            <>
              <Pick
                id="place-class"
                label={c.place.cls}
                value={classId}
                placeholder={c.place.pick}
                disabled={mode === "place"}
                onChange={(v) => {
                  setClassId(v);
                  setSectionId("");
                }}
                options={data.classes.map((k) => ({ value: k.id, label: k.name }))}
              />
              <Pick
                id="place-section"
                label={c.place.section}
                value={sectionId}
                placeholder={mode === "place" ? c.place.pick : c.place.noSection}
                onChange={setSectionId}
                options={mode === "place" ? sectionOptions : [{ value: "", label: c.place.noSection }, ...sectionOptions]}
              />
              <SeatsNote sectionId={sectionId || null} currentSectionId={enrollment?.sectionId ?? null} />
            </>
          ) : null}
          <Text id="place-roll" label={c.place.roll} placeholder={c.place.rollPlaceholder} value={roll} onChange={setRoll} maxLength={20} />
          {fees.shown ? (
            <div className="-mx-1 grid max-h-[42vh] gap-4 overflow-y-auto px-1">
              <PlaceFeeStep
                fees={fees}
                className={data.classes.find((k) => k.id === classId)?.name ?? ""}
                sectionName={sectionOptions.find((s) => s.value === sectionId)?.label ?? null}
              />
            </div>
          ) : null}
          <Footer pending={pending} disabled={!canSubmit} label={pending ? c.place.saving : c.place.save} onCancel={() => onOpenChange(false)} />
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Guardians ────────────────────────────────────────────────────────────────

export function GuardianDialog({
  studentId,
  guardian,
  firstGuardian = false,
  open,
  onOpenChange,
}: {
  studentId: string;
  guardian: Guardian | null;
  /** No guardian on record yet: the first one starts as the primary contact. */
  firstGuardian?: boolean;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { scopeArgs } = useActiveContext();
  const refresh = useRefresh();
  const [firstName, setFirstName] = useState(guardian?.firstName ?? "");
  const [lastName, setLastName] = useState(guardian?.lastName ?? "");
  const [relation, setRelation] = useState<string>(guardian?.relation ?? "father");
  const [phone, setPhone] = useState(guardian?.phone ?? "");
  // ADR-096: most parents use WhatsApp on the same number; untick for another.
  const [sameWhatsapp, setSameWhatsapp] = useState(!guardian?.whatsappPhone);
  const [whatsapp, setWhatsapp] = useState(guardian?.whatsappPhone ?? "");
  const [email, setEmail] = useState(guardian?.email ?? "");
  const [isPrimary, setPrimary] = useState(guardian?.isPrimary ?? firstGuardian);
  const [isEmergencyContact, setEmergency] = useState(guardian?.isEmergencyContact ?? false);
  const [canAccessPortal, setPortal] = useState(guardian?.canAccessPortal ?? true);
  const done = {
    onSuccess: async () => {
      toast.success(c.guardian.saved);
      onOpenChange(false);
      await refresh();
    },
    onError: (error: unknown) => toast.error(errorMessage(error)),
  };
  const add = trpc.guardian.add.useMutation(done);
  const update = trpc.guardian.update.useMutation(done);
  const pending = add.isPending || update.isPending;
  const phoneOk = /^\d{10}$/.test(phone);
  const whatsappOk = sameWhatsapp || /^\d{10}$/.test(whatsapp);
  const emailOk = !email.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const ok = firstName.trim().length > 0 && phoneOk && whatsappOk && emailOk;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{guardian ? c.guardian.editTitle : c.guardian.addTitle}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!ok) return;
            const body = {
              firstName: firstName.trim(),
              lastName: lastName.trim() || null,
              relation: relation as Guardian["relation"],
              phone,
              whatsappPhone: sameWhatsapp ? null : whatsapp,
              email: email.trim() || null,
              isPrimary,
              isEmergencyContact,
              canAccessPortal,
            };
            if (guardian) update.mutate({ ...scopeArgs(), id: studentId, guardianId: guardian.id, ...body });
            else add.mutate({ ...scopeArgs(), id: studentId, ...body });
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <Text id="g-first" label={c.guardian.firstName} value={firstName} onChange={setFirstName} />
            <Text id="g-last" label={c.guardian.lastName} value={lastName} onChange={setLastName} />
            <Pick
              id="g-relation"
              label={c.guardian.relation}
              value={relation}
              placeholder={c.place.pick}
              onChange={setRelation}
              options={Object.entries(c.guardian.relations).map(([value, label]) => ({ value, label }))}
            />
            <Text
              id="g-phone"
              label={c.guardian.phone}
              value={phone}
              inputMode="tel"
              maxLength={10}
              onChange={(v) => setPhone(v.replace(/\D/g, ""))}
              hint={phone && !phoneOk ? c.guardian.phoneInvalid : undefined}
            />
          </div>
          <div className="grid gap-3">
            <Check id="g-same-whatsapp" label={c.guardian.sameWhatsapp} checked={sameWhatsapp} onChange={setSameWhatsapp} />
            {sameWhatsapp ? null : (
              <Text
                id="g-whatsapp"
                label={c.guardian.whatsapp}
                value={whatsapp}
                inputMode="tel"
                maxLength={10}
                onChange={(v) => setWhatsapp(v.replace(/\D/g, ""))}
                hint={whatsapp && !/^\d{10}$/.test(whatsapp) ? c.guardian.phoneInvalid : c.guardian.whatsappHint}
              />
            )}
            <Text
              id="g-email"
              label={c.guardian.email}
              value={email}
              type="email"
              inputMode="email"
              maxLength={255}
              onChange={setEmail}
              hint={emailOk ? undefined : c.guardian.emailInvalid}
            />
          </div>
          <div className="grid gap-2">
            <Check id="g-primary" label={c.guardian.primary} checked={isPrimary} onChange={setPrimary} />
            <Check id="g-emergency" label={c.guardian.emergency} checked={isEmergencyContact} onChange={setEmergency} />
            <Check id="g-portal" label={c.guardian.portal} checked={canAccessPortal} onChange={setPortal} />
          </div>
          <Footer pending={pending} disabled={!ok} label={c.guardian.save} onCancel={() => onOpenChange(false)} />
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Remove a guardian, or revoke one login: both ask why, and the reason is recorded. */
export function ReasonDialog({
  title,
  body,
  confirm,
  pending,
  open,
  onOpenChange,
  onConfirm,
}: {
  title: string;
  body: string;
  confirm: string;
  pending: boolean;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onConfirm: (reason: string | undefined) => void;
}) {
  const [reason, setReason] = useState("");
  const trimmed = reason.trim();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{body}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            onConfirm(trimmed.length >= 3 ? trimmed : undefined);
          }}
        >
          <Text id="reason" label={c.guardian.detachReason} value={reason} onChange={setReason} maxLength={500} />
          <Footer pending={pending} label={confirm} onCancel={() => onOpenChange(false)} />
        </form>
      </DialogContent>
    </Dialog>
  );
}

export { useRefresh };

// ── Family joining code (ADR-097) ───────────────────────────────────────────

/**
 * Makes a joining code as it opens and shows it once, with the message to
 * send on WhatsApp (ADR-096). A new code revokes the parent's older one.
 */
export function FamilyCodeDialog({
  studentId,
  guardianId,
  name,
  onClose,
}: {
  studentId: string;
  guardianId: string;
  name: string;
  onClose: () => void;
}) {
  const { scopeArgs } = useActiveContext();
  const refresh = useRefresh();
  const issue = trpc.portalAccess.issueCode.useMutation();
  const strip = trpc.portalAccess.printCodeStrip.useMutation();
  const asked = useRef(false);
  const [copied, setCopied] = useState(false);
  // Local state: React's dev double-mount drops a mutation observer's result,
  // and the guard below must not make a second code.
  const [data, setData] = useState<FamilyCodeIssued | null>(null);
  const [failed, setFailed] = useState<unknown>(null);

  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    issue
      .mutateAsync({ ...scopeArgs(), studentId, guardianId })
      .then((out) => {
        setData(out);
        void refresh();
      })
      .catch(setFailed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const phone = data ? `${data.phone.slice(0, 5)} ${data.phone.slice(5)}` : "";
  const until = data
    ? new Date(data.expiresAt).toLocaleDateString(intlLocale, { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })
    : "";
  // Never empty: the code is on screen once. Without the branch's text, the built-in English.
  const { m } = useParentMessages();
  const message = data
    ? (m ?? parentMessages({ language: "en", own: [] })).familyCode({
        parent: data.parentName,
        child: data.studentName,
        school: data.schoolName,
        phone: data.phone,
        code: data.code,
        expiresAt: data.expiresAt,
        resetsPassword: data.resetsPassword,
      })
    : "";
  const copy = async () => {
    await navigator.clipboard.writeText(message);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const print = async (paper: ThermalPaper) => {
    if (!data) return;
    try {
      const doc = await strip.mutateAsync({ ...scopeArgs(), studentId, guardianId, code: data.code, paper });
      printHtml(doc.html, () => toast.error(c.actions.popupBlocked));
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  return (
    <DeskDialog
      title={c.family.code.title(name)}
      body={data ? c.family.code.body(phone) : undefined}
      confirm={c.family.code.done}
      pending={false}
      onClose={onClose}
      onSubmit={onClose}
    >
      {!data && !failed ? (
        <div className="grid h-[96px] place-items-center rounded-[12px] bg-sunk text-muted-foreground">
          <Spinner />
        </div>
      ) : failed ? (
        <p className="rounded-[10px] bg-danger-tint px-3 py-2.5 text-[13px] text-danger">
          {c.family.code.fail}: {errorMessage(failed)}
        </p>
      ) : data ? (
        <>
          <div className="grid place-items-center gap-1 rounded-[12px] bg-sunk py-5" data-testid="family-code">
            <span className="font-heading text-[38px] leading-none font-semibold tracking-[0.18em] tabular-nums">{data.code}</span>
            <span className="text-xs text-muted-foreground">{c.family.code.expires(until)}</span>
          </div>
          {data.resetsPassword ? <p className="text-[13px] text-muted-foreground">{c.family.code.resets}</p> : null}
          <p className="rounded-[12px] rounded-bl-[4px] bg-[#E7F8EC] px-3 py-2.5 text-[13px] leading-snug whitespace-pre-line text-[#1E3A2A]">
            {message}
          </p>
          {!data.whatsapp ? <p className="text-[13px] text-muted-foreground">{c.family.code.noWhatsapp}</p> : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btn.secSm} onClick={() => void copy()}>
              {copied ? <CheckIcon /> : <CopyIcon />}
              {copied ? c.family.code.copied : c.family.code.copy}
            </button>
            {data.whatsapp ? (
              <a className={btn.secSm} href={whatsappLink(data.whatsapp, message)} target="_blank" rel="noreferrer">
                <WhatsAppIcon className="text-[#128C4A]" />
                {c.family.code.whatsapp}
              </a>
            ) : null}
            {(["thermal_58", "thermal_80"] as const).map((paper) => (
              <button key={paper} type="button" className={btn.secSm} disabled={strip.isPending} onClick={() => void print(paper)}>
                <PrinterIcon aria-hidden />
                {c.family.code.printRoll(paper === "thermal_58" ? 58 : 80)}
              </button>
            ))}
          </div>
        </>
      ) : null}
    </DeskDialog>
  );
}
