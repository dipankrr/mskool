"use client";

import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  CameraIcon,
  CornerDownLeftIcon,
  HomeIcon,
  IdCardIcon,
  PhoneIcon,
  UsersIcon,
} from "lucide-react";
import Link from "@/components/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { GuardianRelation, PossibleDuplicate } from "@repo/contracts";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useClasses } from "@/features/classes/use-classes";
import { useSections } from "@/features/sections/use-sections";
import { useActiveContext } from "@/features/session/active-context";
import { useStudentPhotoUploader } from "@/features/students/photo-card";
import { SeatsNote } from "@/features/students/seats-note";
import { toFriendlyError } from "@/lib/errors";
import { formatIsoDate, todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { admissionCopy as t } from "./copy";
import { AdmissionDone, type Admitted } from "./done";
import {
  BLOOD_GROUPS,
  admitBody,
  emptyAdmissionForm,
  fromEnquiry,
  fullName,
  isNumberRefusal,
  normaliseParentPhone,
  validateAll,
  validateTop,
  type AdmissionForm,
  type FormErrors,
  type FormField,
  type Person,
} from "./logic";

/**
 * ADMIT A STUDENT (web desk, /students/new). One page: the top card is the short
 * version a save needs; the optional cards below sit side by side on a wide
 * screen and can all be skipped. One save through `student.admit`, so the class
 * and family land with the child or nothing does.
 */
export function AdmissionPage({ enquiryId }: { enquiryId?: string }) {
  const { has, writeScopeArgs, scopeArgs, activeSession, organizationId } = useActiveContext();
  const write = writeScopeArgs();
  const can = {
    create: has("student:create"),
    enroll: has("enrollment:create"),
    family: has("student:update"),
    photo: has("student:update"),
  };

  if (!can.create) return <Notice>{t.noPermission}</Notice>;
  if (!write) return <Notice>{t.needsBranch}</Notice>;

  return (
    <AdmissionDesk
      key={write.schoolId}
      can={can}
      organizationId={organizationId}
      scope={scopeArgs()}
      academicYearId={activeSession?.id ?? null}
      enquiryId={enquiryId && has("public_site:read") ? enquiryId : undefined}
      closeEnquiry={has("public_site:edit")}
    />
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto mt-10 max-w-[480px] rounded-[14px] bg-card px-8 py-10 text-center text-sm shadow-card">
      <p className="m-0 text-muted-foreground">{children}</p>
      <Link href="/students" className="mt-3 inline-block font-semibold text-primary-strong">
        {t.back}
      </Link>
    </div>
  );
}

type Can = { create: boolean; enroll: boolean; family: boolean; photo: boolean };

function AdmissionDesk({
  can,
  organizationId,
  scope,
  academicYearId,
  enquiryId,
  closeEnquiry,
}: {
  can: Can;
  organizationId: string;
  scope: { organizationId: string; schoolId: string };
  academicYearId: string | null;
  /** The website enquiry this admission starts from (ADR-101). */
  enquiryId?: string;
  closeEnquiry: boolean;
}) {
  const today = todayIso();
  const utils = trpc.useUtils();
  const [form, setForm] = useState<AdmissionForm>(() => emptyAdmissionForm(today));
  const [attempted, setAttempted] = useState(false);
  const [refusal, setRefusal] = useState<{ value: string; message: string } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [duplicates, setDuplicates] = useState<PossibleDuplicate[] | null>(null);
  // The question opens in the top card; a save from further down must still see it.
  const duplicatesRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (duplicates) duplicatesRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [duplicates]);
  const [admitted, setAdmitted] = useState<Admitted | null>(null);
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const firstNameRef = useRef<HTMLInputElement>(null);
  /**
   * The number of a save that went out and got no answer (network drop or a
   * server failure). Only a retry of that very save may treat "number taken"
   * as its own earlier success; any other refusal is a real clash.
   */
  const lostReply = useRef<string | null>(null);

  const classes = useClasses();
  const sections = useSections(undefined, { enabled: can.enroll });
  const coverage = trpc.student.photoCoverage.useQuery(
    { ...scope, academicYearId: academicYearId ?? "" },
    { enabled: Boolean(academicYearId) && can.enroll },
  );
  const nextNumber = trpc.student.nextAdmissionNumber.useQuery(scope, { staleTime: 0 });
  const admit = trpc.student.admit.useMutation();
  const uploadPhoto = useStudentPhotoUploader();
  const enquiry = trpc.publicSite.enquiry.useQuery(
    { organizationId, enquiryId: enquiryId ?? "" },
    { enabled: Boolean(enquiryId), retry: false },
  );
  const updateEnquiry = trpc.publicSite.updateEnquiry.useMutation();

  // The enquiry's words go in once, when the classes are known too.
  const [enquiryState, setEnquiryState] = useState<"waiting" | "filled" | "done">("waiting");
  if (enquiry.data && enquiryState === "waiting" && !classes.isPending) {
    setEnquiryState("filled");
    setForm((f) => fromEnquiry(f, enquiry.data, classes.data ?? []));
  }

  // The number field starts with the school's next number, once, while blank.
  const suggested = nextNumber.data?.admissionNumber ?? null;
  const [prefilled, setPrefilled] = useState<string | null>(null);
  if (suggested && prefilled !== suggested && !form.admissionNumber && !refusal) {
    setPrefilled(suggested);
    setForm((f) => ({ ...f, admissionNumber: suggested }));
  }

  const strength = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of coverage.data ?? []) map.set(row.sectionId, row.total);
    return map;
  }, [coverage.data]);
  const classSections = (sections.data ?? []).filter((s) => s.classId === form.classId);

  const set = <K extends keyof AdmissionForm>(key: K, value: AdmissionForm[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const setPerson = <K extends keyof Person>(slot: "parent" | "otherParent" | "guardian", key: K, value: Person[K]) =>
    setForm((f) => ({
      ...f,
      [slot]: {
        ...f[slot],
        [key]: typeof value === "string" && (key === "phone" || key === "whatsapp") ? normaliseParentPhone(value).slice(0, 10) : value,
      },
    }));
  const whatsappOf = (slot: "parent" | "otherParent" | "guardian") => (
    <WhatsappTick
      person={form[slot]}
      error={shown(`${slot}.whatsapp`)}
      onTick={(v) => setPerson(slot, "otherWhatsapp", !v)}
      onNumber={(v) => setPerson(slot, "whatsapp", v)}
    />
  );

  // A school that types its numbers by hand (auto off) gives none on a blank save.
  const needsNumber = nextNumber.data?.auto === false;
  const needsClass = can.enroll && Boolean(academicYearId) && (classes.data ?? []).length > 0;
  const topErrors = validateTop(form, today, needsNumber, needsClass);
  const errors: FormErrors = validateAll(form, today, can.family, needsNumber, needsClass);
  if (refusal && refusal.value === form.admissionNumber) errors.admissionNumber = refusal.message;
  const shown = (field: FormField) => (attempted ? errors[field] : undefined);
  const topValid = Object.keys(topErrors).length === 0;

  const dupKey = `${form.firstName.trim().toLowerCase()}|${form.lastName.trim().toLowerCase()}|${form.dateOfBirth}|${form.aadhaarNumber.trim()}`;
  const [dupCleared, setDupCleared] = useState<string | null>(null);

  const refresh = () =>
    Promise.all([
      utils.student.roster.invalidate(),
      utils.student.rosterSummary.invalidate(),
      utils.student.photoCoverage.invalidate(),
      utils.student.list.invalidate(),
      utils.student.nextAdmissionNumber.invalidate(),
    ]);

  /** A save whose reply was lost: is a child with this name, birth date and number on the register now? */
  const findEarlierSave = async (): Promise<string | null> => {
    const number = form.admissionNumber.trim().toLowerCase();
    if (!number) return null;
    const matches = await utils.student.possibleDuplicates
      .fetch({ ...scope, firstName: form.firstName.trim(), lastName: form.lastName.trim(), dateOfBirth: form.dateOfBirth }, { staleTime: 0 })
      .catch(() => []);
    return matches.find((m) => m.admissionNumber.trim().toLowerCase() === number)?.id ?? null;
  };

  const save = async (skipDuplicateCheck = false) => {
    if (saving) return;
    setAttempted(true);
    setSaveError(null);
    if (Object.keys(errors).length > 0) return;
    setSaving(true);

    if (!skipDuplicateCheck && dupCleared !== dupKey) {
      const matches = await utils.student.possibleDuplicates
        .fetch(
          {
            ...scope,
            firstName: form.firstName.trim(),
            lastName: form.lastName.trim(),
            dateOfBirth: form.dateOfBirth,
            ...(form.aadhaarNumber.trim() ? { aadhaarNumber: form.aadhaarNumber.trim() } : {}),
          },
          { staleTime: 0 },
        )
        .catch(() => []);
      // A match holding this very number is this form's own earlier save, which the save recovers.
      const number = form.admissionNumber.trim().toLowerCase();
      const warn = matches.filter((m) => !number || m.admissionNumber.trim().toLowerCase() !== number);
      if (warn.length > 0) {
        setDuplicates(warn);
        setSaving(false);
        return;
      }
    }
    setDuplicates(null);

    const body = admitBody(form, {
      academicYearId: can.enroll ? academicYearId : null,
      withFamily: can.family,
    });
    let student: { id: string; admissionNumber: string; admissionDate: string | null };
    let enrolled = Boolean(body.enrollment);
    let familyCount = body.guardians?.length ?? 0;
    try {
      const saved = await admit.mutateAsync({ ...scope, ...body });
      student = saved.student;
      enrolled = Boolean(saved.enrollment);
      familyCount = saved.guardians.length;
    } catch (error) {
      const friendly = toFriendlyError(error);
      // A lost reply: the first try saved the child (and with them, class and
      // family, being one save). The retry then meets its own number.
      const number = form.admissionNumber.trim().toLowerCase();
      const wasLost = Boolean(number) && lostReply.current === number;
      if (friendly.kind === "network" || friendly.kind === "server") lostReply.current = number || null;
      const earlierId = wasLost ? await findEarlierSave() : null;
      if (earlierId) {
        student = { id: earlierId, admissionNumber: form.admissionNumber.trim(), admissionDate: form.admissionDate };
      } else {
        if (isNumberRefusal(friendly.message)) {
          void nextNumber.refetch();
          setRefusal({ value: form.admissionNumber, message: friendly.message });
        } else {
          setSaveError(friendly.message || t.errors.saveFailed);
        }
        setSaving(false);
        return;
      }
    }

    if (enquiryId && enquiryState === "filled" && closeEnquiry) {
      // The child is saved either way; the enquiry can still be marked by hand.
      await updateEnquiry
        .mutateAsync({ organizationId, enquiryId, status: "admitted" })
        .then(() => Promise.all([utils.publicSite.enquiries.invalidate(), utils.publicSite.enquiryCounts.invalidate()]))
        .catch(() => undefined);
    }

    let photoState: Admitted["photo"] = "none";
    if (photo && can.photo) {
      try {
        await uploadPhoto(organizationId, student.id, photo.file);
        photoState = "saved";
      } catch {
        photoState = "failed";
      }
    }
    await refresh();

    const cls = classes.data?.find((c) => c.id === form.classId);
    const sec = classSections.find((s) => s.id === form.sectionId);
    setAdmitted({
      id: student.id,
      name: fullName(form),
      admissionNumber: student.admissionNumber,
      admissionDate: student.admissionDate,
      placement: enrolled && cls ? [cls.name, sec?.name].filter(Boolean).join(" ") : null,
      familyCount,
      photo: photoState,
    });
    setSaving(false);
    window.scrollTo({ top: 0 });
  };

  const another = () => {
    // Batch admissions usually go to one class: keep the class, section and kind.
    setForm((f) => ({
      ...emptyAdmissionForm(today),
      classId: f.classId,
      sectionId: f.sectionId,
      isNewAdmission: f.isNewAdmission,
      admissionDate: f.admissionDate,
    }));
    setPrefilled(null);
    setEnquiryState("done");
    setAttempted(false);
    setRefusal(null);
    setDupCleared(null);
    setDuplicates(null);
    lostReply.current = null;
    if (photo) URL.revokeObjectURL(photo.url);
    setPhoto(null);
    setAdmitted(null);
    void nextNumber.refetch();
    setTimeout(() => firstNameRef.current?.focus(), 0);
  };

  useEffect(() => {
    firstNameRef.current?.focus();
  }, []);

  if (admitted) return <AdmissionDone admitted={admitted} onAnother={another} />;

  const onKeyDown = (e: React.KeyboardEvent) => {
    const target = e.target as HTMLElement;
    const isText = target instanceof HTMLTextAreaElement;
    const isButton = target instanceof HTMLButtonElement || target instanceof HTMLSelectElement;
    if (e.key !== "Enter" || isButton || (isText && !(e.ctrlKey || e.metaKey))) return;
    e.preventDefault();
    if (topValid) void save();
    else setAttempted(true);
  };

  const hasSession = Boolean(academicYearId);
  const otherWho = t.more.otherParent[form.parentWho];

  return (
    <form
      noValidate
      className="w-full pb-16 text-sm"
      onKeyDown={onKeyDown}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <header className="mt-2.5 mb-4 flex items-end gap-4">
        <div className="min-w-0">
          <Link
            href="/students"
            className="mb-1.5 inline-flex items-center gap-1 text-[13px] font-semibold text-muted-foreground hover:text-foreground"
          >
            <ArrowLeftIcon aria-hidden className="size-3.5" />
            {t.back}
          </Link>
          <h1 className="m-0 font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">{t.title}</h1>
          <p className="mt-1.5 mb-0 text-[14.5px] text-muted-foreground">
            {enquiry.data && enquiryState === "filled" ? t.fromEnquiry(enquiry.data.parentName) : t.subtitle}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <SaveButton saving={saving} ready={topValid} />
        </div>
      </header>

      {/* ------------------------------------------------------------ top card */}
      <section className="rounded-[14px] bg-card shadow-card" aria-labelledby="adm-top">
        <div className="flex items-baseline gap-2 px-5 pt-4">
          <h2 id="adm-top" className="m-0 text-[15px] font-semibold">{t.top.heading}</h2>
          <span className="text-[12.5px] text-muted-foreground">{t.top.meta}</span>
        </div>

        <div className="grid gap-x-4 gap-y-3.5 px-5 pt-3.5 pb-4 md:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,0.9fr)_auto]">
          <Text label={t.top.firstName} value={form.firstName} onChange={(v) => set("firstName", v)} error={shown("firstName")} inputRef={firstNameRef} autoComplete="off" required />
          <Text label={t.top.middleName} value={form.middleName} onChange={(v) => set("middleName", v)} autoComplete="off" />
          <Text label={t.top.lastName} value={form.lastName} onChange={(v) => set("lastName", v)} error={shown("lastName")} autoComplete="off" required />
          <Text label={t.top.dob} type="date" max={today} value={form.dateOfBirth} onChange={(v) => set("dateOfBirth", v)} error={shown("dateOfBirth")} required />
          <Labelled label={t.top.gender} error={shown("gender")} required>
            <Segmented
              value={form.gender}
              onChange={(v) => set("gender", v)}
              options={(["male", "female", "other"] as const).map((g) => [g, t.top.genders[g]])}
              invalid={Boolean(shown("gender"))}
            />
          </Labelled>
        </div>

        {can.enroll ? (
          <div className="grid gap-x-6 gap-y-3.5 border-t px-5 py-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <Labelled label={t.top.klass} error={shown("classId")} required>
              {!hasSession ? (
                <p className="m-0 text-muted-foreground">{t.top.noSession}</p>
              ) : (classes.data ?? []).length === 0 && !classes.isLoading ? (
                <p className="m-0 text-muted-foreground">{t.top.noClasses}</p>
              ) : (
                <Select
                  value={form.classId}
                  onValueChange={(v) => setForm((f) => ({ ...f, classId: (v as string | null) ?? null, sectionId: null }))}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue>
                      {(v: string | null) => (classes.data ?? []).find((c) => c.id === v)?.name ?? t.top.classPick}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {(classes.data ?? []).map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Labelled>
            <Labelled label={t.top.section}>
              <Select
                value={form.sectionId ?? "later"}
                disabled={!form.classId}
                onValueChange={(v) => set("sectionId", v === "later" || !v ? null : (v as string))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {(v: string | null) => classSections.find((s) => s.id === v)?.name ?? t.top.sectionLater}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="later">{t.top.sectionLater}</SelectItem>
                  {classSections.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                      {strength.has(s.id) ? (
                        <span className="ml-auto pl-3 text-xs text-faint tabular-nums">{t.top.strength(strength.get(s.id) ?? 0)}</span>
                      ) : null}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <SeatsNote sectionId={form.sectionId} />
            </Labelled>
            <Labelled label={t.top.kind}>
              <Segmented
                value={form.isNewAdmission ? "new" : "existing"}
                onChange={(v) => set("isNewAdmission", v === "new")}
                options={[
                  ["new", t.top.kindNew],
                  ["existing", t.top.kindExisting],
                ]}
              />
            </Labelled>
          </div>
        ) : null}

        <div className="grid gap-x-4 gap-y-3.5 border-t px-5 pt-4 pb-5 md:grid-cols-[auto_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_minmax(0,0.7fr)]">
          {can.family ? (
            <>
              <Labelled label={t.top.parent}>
                <Segmented
                  value={form.parentWho}
                  onChange={(v) => set("parentWho", v)}
                  options={[
                    ["father", t.top.parentWho.father],
                    ["mother", t.top.parentWho.mother],
                  ]}
                />
              </Labelled>
              <Text label={`${t.top.parentWho[form.parentWho]} · ${t.top.parentName}`} value={form.parent.name} onChange={(v) => setPerson("parent", "name", v)} error={shown("parent.name")} autoComplete="off" />
              <div className="flex min-w-0 flex-col gap-1.5">
                <Text label={t.top.parentPhone} value={form.parent.phone} onChange={(v) => setPerson("parent", "phone", v)} error={shown("parent.phone")} inputMode="numeric" hint={t.top.parentPhoneHint} prefix="+91" />
                {whatsappOf("parent")}
              </div>
            </>
          ) : (
            <div className="md:col-span-3" />
          )}
          <Text
            label={t.top.admissionNumber}
            value={form.admissionNumber}
            onChange={(v) => {
              set("admissionNumber", v);
            }}
            error={refusal || attempted ? errors.admissionNumber : undefined}
            required={needsNumber}
            hint={nextNumber.data && !nextNumber.data.auto ? t.top.admissionNumberManual : !form.admissionNumber ? t.top.admissionNumberBlankHint : undefined}
            after={
              suggested && suggested !== form.admissionNumber ? (
                <button
                  type="button"
                  className="mt-1 text-[12.5px] font-semibold text-primary-strong hover:underline"
                  onClick={() => {
                    set("admissionNumber", suggested);
                    setRefusal(null);
                  }}
                >
                  {t.top.use(suggested)}
                </button>
              ) : null
            }
            autoComplete="off"
          />
          <Text label={t.top.admittedOn} type="date" max={today} value={form.admissionDate} onChange={(v) => set("admissionDate", v)} error={shown("admissionDate")} required />
        </div>

        {duplicates ? (
          <div ref={duplicatesRef} role="alert" className="mx-5 mb-5 rounded-xl bg-caution-tint px-4 py-3.5">
            <div className="flex gap-2.5">
              <AlertTriangleIcon aria-hidden className="mt-0.5 size-4 flex-none text-caution" />
              <div className="min-w-0 flex-1">
                <b className="font-semibold">{duplicates.some((d) => d.sameAadhaar) ? t.duplicate.titleAadhaar : t.duplicate.title}</b>
                <p className="mt-0.5 mb-2 text-muted-foreground">
                  {duplicates.some((d) => d.sameAadhaar) ? t.duplicate.bodyAadhaar : t.duplicate.body}
                </p>
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {duplicates.map((d) => (
                    <li key={d.id} className="flex items-center gap-3 rounded-lg bg-card px-3 py-2 shadow-card">
                      <span className="min-w-0 flex-1">
                        <b className="font-semibold">{[d.firstName, d.middleName, d.lastName].filter(Boolean).join(" ")}</b>
                        <span className="ml-2 text-muted-foreground tabular-nums">
                          {t.duplicate.row(d.admissionNumber, formatIsoDate(d.dateOfBirth))}
                        </span>
                      </span>
                      <Link href={`/students/${d.id}`} target="_blank" className="font-semibold text-primary-strong hover:underline">
                        {t.duplicate.open}
                      </Link>
                    </li>
                  ))}
                </ul>
                <div className="mt-3 flex justify-end gap-2">
                  <Button type="button" variant="outline" onClick={() => setDuplicates(null)}>
                    {t.duplicate.cancel}
                  </Button>
                  <Button
                    type="button"
                    onClick={() => {
                      setDupCleared(dupKey);
                      void save(true);
                    }}
                    disabled={saving}
                  >
                    {t.duplicate.anyway}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {saveError || (attempted && Object.keys(errors).length > 0) ? (
          <p role="alert" className="mx-5 mt-0 mb-4 text-[13px] font-medium text-destructive">
            {saveError ?? t.errors.fixFirst}
          </p>
        ) : null}
      </section>

      {/* -------------------------------------------------------- optional cards */}
      <div className="mt-6 mb-2.5 flex items-baseline gap-2">
        <h2 className="m-0 font-heading text-[19px] font-semibold">{t.more.heading}</h2>
        <span className="text-[13px] text-muted-foreground">{t.more.meta}</span>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {can.family ? (
          <Card icon={<UsersIcon />} title={t.more.family} meta={t.more.familyMeta}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Text
                label={`${form.parent.name.trim() || t.top.parentWho[form.parentWho]} · ${t.more.parentEmail}`}
                value={form.parent.email}
                onChange={(v) => setPerson("parent", "email", v)}
                error={shown("parent.email")}
                type="email"
                inputMode="email"
                autoComplete="off"
              />
            </div>
            <PersonRow
              who={otherWho}
              person={form.otherParent}
              onName={(v) => setPerson("otherParent", "name", v)}
              onPhone={(v) => setPerson("otherParent", "phone", v)}
              onEmail={(v) => setPerson("otherParent", "email", v)}
              whatsapp={whatsappOf("otherParent")}
              errors={[shown("otherParent.name"), shown("otherParent.phone"), shown("otherParent.email")]}
            />
            <div className="grid gap-3 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1fr)]">
              <Labelled label={t.more.relation} error={shown("guardianRelation")}>
                <NativeSelect
                  value={form.guardianRelation ?? ""}
                  onChange={(v) => set("guardianRelation", (v || null) as GuardianRelation | null)}
                  invalid={Boolean(shown("guardianRelation"))}
                >
                  <option value="">{t.more.relationPick}</option>
                  {(Object.keys(t.more.relations) as GuardianRelation[])
                    .filter((r) => r !== "father" && r !== "mother")
                    .map((r) => (
                      <option key={r} value={r}>
                        {t.more.relations[r]}
                      </option>
                    ))}
                </NativeSelect>
              </Labelled>
              <Text label={`${t.more.guardian} · ${t.top.parentName}`} value={form.guardian.name} onChange={(v) => setPerson("guardian", "name", v)} error={shown("guardian.name")} autoComplete="off" />
              <div className="flex min-w-0 flex-col gap-1.5">
                <Text label={t.top.parentPhone} value={form.guardian.phone} onChange={(v) => setPerson("guardian", "phone", v)} error={shown("guardian.phone")} inputMode="numeric" prefix="+91" />
                {whatsappOf("guardian")}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Text
                label={`${form.guardian.name.trim() || t.more.guardian} · ${t.more.parentEmail}`}
                value={form.guardian.email}
                onChange={(v) => setPerson("guardian", "email", v)}
                error={shown("guardian.email")}
                type="email"
                inputMode="email"
                autoComplete="off"
              />
            </div>
            <Labelled label={t.more.callFirst}>
              <Segmented
                value={form.primary}
                onChange={(v) => set("primary", v)}
                options={[
                  ["parent", form.parent.name.trim() || t.top.parentWho[form.parentWho]],
                  ["otherParent", form.otherParent.name.trim() || otherWho],
                  ["guardian", form.guardian.name.trim() || t.more.guardian],
                ]}
              />
            </Labelled>
          </Card>
        ) : null}

        <Card icon={<CameraIcon />} title={`${t.more.photo} · ${t.more.health}`}>
          {can.photo ? (
            <PhotoPicker photo={photo} onPick={(file) => {
              if (photo) URL.revokeObjectURL(photo.url);
              setPhoto(file ? { file, url: URL.createObjectURL(file) } : null);
            }} />
          ) : null}
          <div className="grid gap-3 sm:grid-cols-[minmax(0,0.6fr)_minmax(0,1.4fr)]">
            <Labelled label={t.more.bloodGroup}>
              <NativeSelect value={form.bloodGroup} onChange={(v) => set("bloodGroup", v)}>
                <option value="">{t.more.bloodGroupPick}</option>
                {BLOOD_GROUPS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </NativeSelect>
            </Labelled>
            <Labelled label={t.more.medical}>
              <Textarea rows={2} value={form.medicalConditions} onChange={(e) => set("medicalConditions", e.target.value)} />
            </Labelled>
          </div>
        </Card>

        <Card icon={<PhoneIcon />} title={t.more.contact}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Text label={t.more.studentPhone} value={form.phone} onChange={(v) => set("phone", normaliseParentPhone(v).slice(0, 10))} error={shown("phone")} inputMode="numeric" prefix="+91" />
            <Text label={t.more.email} type="email" value={form.email} onChange={(v) => set("email", v)} error={shown("email")} />
            <Text label={t.more.emergencyName} value={form.emergencyContactName} onChange={(v) => set("emergencyContactName", v)} />
            <Text label={t.more.emergencyPhone} value={form.emergencyContactPhone} onChange={(v) => set("emergencyContactPhone", normaliseParentPhone(v).slice(0, 10))} error={shown("emergencyContactPhone")} inputMode="numeric" prefix="+91" />
          </div>
        </Card>

        <Card icon={<HomeIcon />} title={t.more.address}>
          <div className="grid gap-3 sm:grid-cols-[repeat(3,minmax(0,1fr))]">
            <div className="sm:col-span-3">
              <Text label={t.more.line1} value={form.addressLine1} onChange={(v) => set("addressLine1", v)} />
            </div>
            <div className="sm:col-span-3">
              <Text label={t.more.line2} value={form.addressLine2} onChange={(v) => set("addressLine2", v)} />
            </div>
            <Text label={t.more.city} value={form.city} onChange={(v) => set("city", v)} />
            <Text label={t.more.state} value={form.state} onChange={(v) => set("state", v)} />
            <Text label={t.more.pincode} value={form.pincode} onChange={(v) => set("pincode", v.replace(/\D/g, "").slice(0, 6))} error={shown("pincode")} inputMode="numeric" />
          </div>
        </Card>

        <Card icon={<IdCardIcon />} title={t.more.background}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Text label={t.more.aadhaar} value={form.aadhaarNumber} onChange={(v) => set("aadhaarNumber", v.replace(/\D/g, "").slice(0, 12))} error={shown("aadhaarNumber")} inputMode="numeric" autoComplete="off" />
            </div>
            <Text label={t.more.nationality} value={form.nationality} onChange={(v) => set("nationality", v)} />
            <Text label={t.more.religion} value={form.religion} onChange={(v) => set("religion", v)} />
            <Text label={t.more.category} value={form.category} onChange={(v) => set("category", v)} />
            <Text label={t.more.motherTongue} value={form.motherTongue} onChange={(v) => set("motherTongue", v)} />
          </div>
        </Card>
      </div>

      <div className="mt-6 flex justify-end">
        <SaveButton saving={saving} ready={topValid} />
      </div>
    </form>
  );
}

// ----------------------------------------------------------------- pieces

function SaveButton({ saving, ready }: { saving: boolean; ready: boolean }) {
  return (
    <Button type="submit" disabled={saving} aria-disabled={!ready}>
      {saving ? t.saving : t.save}
      <kbd className="ml-1 inline-flex items-center gap-0.5 rounded-[5px] bg-white/15 px-1.5 font-sans text-[11px] leading-[18px] font-medium">
        <CornerDownLeftIcon aria-hidden className="size-3" />
        <span className="sr-only">{t.saveKeys}</span>
      </kbd>
    </Button>
  );
}

function Card({ icon, title, meta, children }: { icon: ReactNode; title: string; meta?: string; children: ReactNode }) {
  return (
    <section className="rounded-[14px] bg-card shadow-card">
      <div className="flex items-center gap-2 px-[18px] pt-4 [&_svg]:size-4 [&_svg]:text-muted-foreground">
        {icon}
        <h3 className="m-0 text-[14px] font-semibold">{title}</h3>
        {meta ? <span className="ml-auto text-[12.5px] text-muted-foreground">{meta}</span> : null}
      </div>
      <div className="flex flex-col gap-3.5 px-[18px] pt-3 pb-[18px]">{children}</div>
    </section>
  );
}

function Labelled({
  label,
  error,
  hint,
  required,
  children,
  after,
}: {
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  children: ReactNode;
  after?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-[12.5px] font-semibold text-ink-2">
        {label}
        {required ? <span aria-hidden className="ml-0.5 text-faint">*</span> : null}
      </span>
      {children}
      {error ? (
        <span className="text-[12px] font-medium text-destructive">{error}</span>
      ) : hint ? (
        <span className="text-[12px] text-muted-foreground">{hint}</span>
      ) : null}
      {after}
    </div>
  );
}

function Text({
  label,
  value,
  onChange,
  error,
  hint,
  required,
  prefix,
  after,
  inputRef,
  ...rest
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  required?: boolean;
  prefix?: string;
  after?: ReactNode;
  inputRef?: React.Ref<HTMLInputElement>;
} & Omit<React.ComponentProps<"input">, "value" | "onChange" | "prefix" | "ref">) {
  const input = (
    <Input
      {...rest}
      ref={inputRef}
      aria-label={label}
      aria-invalid={error ? true : undefined}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn(prefix && "rounded-l-none")}
    />
  );
  return (
    <label className="contents">
      <Labelled label={label} error={error} hint={hint} required={required} after={after}>
        {prefix ? (
          <div className="flex">
            <span className="inline-flex h-9 items-center rounded-l-lg border border-r-0 border-input bg-sunk px-2.5 text-[13px] text-muted-foreground">
              {prefix}
            </span>
            {input}
          </div>
        ) : (
          input
        )}
      </Labelled>
    </label>
  );
}

function Segmented<V extends string>({
  value,
  onChange,
  options,
  invalid,
}: {
  value: V | null;
  onChange: (value: V) => void;
  options: readonly (readonly [V, string])[];
  invalid?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      className={cn(
        "inline-flex h-9 w-fit max-w-full rounded-lg bg-sunk p-[3px]",
        invalid && "ring-[3px] ring-destructive/15 shadow-[inset_0_0_0_1px_var(--destructive)]",
      )}
    >
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className="min-w-0 truncate rounded-md px-3 text-[13px] font-semibold whitespace-nowrap text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-primary/25 aria-checked:bg-card aria-checked:text-foreground aria-checked:shadow-card"
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function NativeSelect({
  value,
  onChange,
  invalid,
  children,
}: {
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  children: ReactNode;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-invalid={invalid ? true : undefined}
      className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/20 aria-invalid:border-destructive"
    >
      {children}
    </select>
  );
}

function PersonRow({
  who,
  person,
  onName,
  onPhone,
  onEmail,
  whatsapp,
  errors,
}: {
  who: string;
  person: Person;
  onName: (v: string) => void;
  onPhone: (v: string) => void;
  onEmail: (v: string) => void;
  whatsapp: ReactNode;
  errors: [string | undefined, string | undefined, string | undefined];
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Text label={`${who} · ${t.top.parentName}`} value={person.name} onChange={onName} error={errors[0]} autoComplete="off" />
      <div className="flex min-w-0 flex-col gap-1.5">
        <Text label={t.top.parentPhone} value={person.phone} onChange={onPhone} error={errors[1]} inputMode="numeric" prefix="+91" />
        {whatsapp}
      </div>
      <Text label={`${who} · ${t.more.parentEmail}`} value={person.email} onChange={onEmail} error={errors[2]} type="email" inputMode="email" autoComplete="off" />
    </div>
  );
}

/** Under a parent's phone: WhatsApp is on it unless ticked off (ADR-096). */
function WhatsappTick({
  person,
  error,
  onTick,
  onNumber,
}: {
  person: Person;
  error?: string;
  onTick: (same: boolean) => void;
  onNumber: (v: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="flex items-center gap-2 text-[12.5px] text-ink-2">
        <input
          type="checkbox"
          checked={!person.otherWhatsapp}
          onChange={(e) => onTick(e.target.checked)}
          className="size-3.5 accent-[var(--primary)]"
        />
        {t.top.sameWhatsapp}
      </label>
      {person.otherWhatsapp ? (
        <div className="flex">
          <span className="inline-flex h-9 items-center rounded-l-lg border border-r-0 border-input bg-sunk px-2.5 text-[13px] text-muted-foreground">
            +91
          </span>
          <Input
            aria-label={t.top.whatsapp}
            aria-invalid={error ? true : undefined}
            placeholder={t.top.whatsapp}
            inputMode="numeric"
            value={person.whatsapp}
            onChange={(e) => onNumber(e.target.value)}
            className="rounded-l-none"
          />
        </div>
      ) : null}
      {error ? <span className="text-[12px] font-medium text-destructive">{error}</span> : null}
    </div>
  );
}

function PhotoPicker({ photo, onPick }: { photo: { url: string } | null; onPick: (file: File | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="flex items-center gap-3.5">
      <div className="grid size-16 flex-none place-items-center overflow-hidden rounded-xl bg-sunk text-faint">
        {photo ? (
          <img src={photo.url} alt="" className="size-full object-cover" />
        ) : (
          <CameraIcon aria-hidden className="size-5" />
        )}
      </div>
      <div className="flex flex-col gap-1">
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => ref.current?.click()}>
            {photo ? t.more.photoChange : t.more.photoPick}
          </Button>
          {photo ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => onPick(null)}>
              {t.more.photoRemove}
            </Button>
          ) : null}
        </div>
        <span className="text-[12px] text-muted-foreground">{t.more.photoHint}</span>
      </div>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          onPick(e.target.files?.[0] ?? null);
          e.target.value = "";
        }}
      />
    </div>
  );
}
