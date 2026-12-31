import { useMemo, useState } from "react";
import { ActivityIndicator, Keyboard, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import type { PossibleDuplicate } from "@repo/contracts";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { Card } from "../../components/card";
import { EmptyState } from "../../components/empty-state";
import { FormSheet } from "../../components/form-sheet";
import { LinkRow } from "../../components/link-row";
import { Notice } from "../../components/notice";
import { ScreenFrame } from "../../components/screen-frame";
import { SectionLabel } from "../../components/section-label";
import { Skeleton } from "../../components/skeleton";
import { StepProgress } from "../../components/step-progress";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { useUnsavedChanges } from "../../hooks/use-unsaved-changes";
import { useParentContacts, useParentMessages } from "../../hooks/use-parent-messages";
import { copy } from "../../lib/copy";
import { openWhatsapp, whatsappCopy } from "../../lib/whatsapp";
import { toFriendlyError } from "../../lib/errors";
import { formatReadableDate, todayIso } from "../../lib/format";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import {
  admitPayload,
  admitSteps,
  duplicatesToWarn,
  emptyFamilyForm,
  familyPayloads,
  filledMoreGroups,
  filledSlots,
  findPossibleDuplicate,
  fullFormProblems,
  findOwnEarlierSave,
  isAdmissionNumberRefusal,
  relationFor,
  sectionStrength,
  studentFullName,
  suggestAdmissionNumber,
  validateFamilyStep,
  validateFullStudent,
  validateStudentStep,
  type AdmitStep,
  type FamilyForm,
  type FamilySlot,
} from "./admit-logic";
import { ClassStep, FamilyStep, ReviewStep, StudentStep } from "./admit-steps";
import { guardianRelationLabel } from "./people-logic";
import {
  emptyStudentForm,
  isStudentFormDirty,
  studentCreatePayload,
  type StudentForm,
  type StudentFormField,
} from "./student-form";
import { AdmissionSlipCard } from "./admission-slip-card";
import { StudentMoreFields } from "./student-more-fields";
import { StudentPhotoView, useStudentPhotoUploader, type PickedImage } from "./student-photo";

/**
 * Admit a student (plan `.kilo/plans/2026-11-01-admit-flow.md`): who, which
 * class, which family, check, done. One route with in-screen steps, because the
 * typed work belongs to one admission and nothing reaches the server until Check.
 *
 * Address, health and background aren't in the steps, so a counter admission
 * asks only what the desk needs today. "Full form" shows every field on one
 * screen for the desk holding a filled-in paper form; both are views of the same
 * typed work, so switching loses nothing.
 */
export function AdmitStudentScreen() {
  const { organizationId, schoolId, ready } = useActiveContext();
  const { has } = usePermissions();
  // Bumped by "Admit another": a fresh mount is what clears the flow.
  const [run, setRun] = useState(0);

  const frame = (body: React.ReactNode) => (
    <ScreenFrame
      title={copy.admit.title}
      backAccessibilityLabel={copy.common.back}
      backTestID="admit-back"
    >
      {body}
    </ScreenFrame>
  );

  if (!ready) return frame(<Skeleton height={220} />);
  if (!organizationId || !schoolId) {
    return frame(
      <EmptyState
        icon="students"
        title={copy.students.noOrgTitle}
        message={copy.students.noOrgBody}
      />,
    );
  }
  if (!has("student:read") || !has("student:create")) {
    return frame(
      <EmptyState
        icon="shield"
        title={copy.denied.studentsWriteTitle}
        message={copy.denied.studentsWriteBody}
        testID="admit-denied"
      />,
    );
  }

  return (
    <AdmitFlow
      key={run}
      organizationId={organizationId}
      schoolId={schoolId}
      onAdmitAnother={() => setRun((current) => current + 1)}
    />
  );
}

/**
 * What follows the one save, with what Done needs to show and retry it. The
 * student, their class and their family are one save (`student.admit`); only
 * the photo uploads afterwards, because it is a file.
 */
type AdmitTask = { kind: "photo"; photo: PickedImage; error: unknown };

type Admitted = {
  id: string;
  name: string;
  firstName: string;
  admissionNumber: string;
  admissionDate: string | null;
  photoUri: string | null;
  /** The class and section saved with the student, when one was chosen. */
  placement: string | null;
  family: { slot: FamilySlot; who: string; firstName: string }[];
  tasks: AdmitTask[];
};

function AdmitFlow({
  organizationId,
  schoolId,
  onAdmitAnother,
}: {
  organizationId: string;
  schoolId: string;
  onAdmitAnother: () => void;
}) {
  const { academicYear } = useActiveContext();
  const { has } = usePermissions();
  const canEnroll = has("enrollment:create");
  const canReadEnrollments = has("enrollment:read");
  const canAddFamily = has("student:update");
  const canGoToFees = has("fee_payment:create");
  const canSeeFees = has("fee_report:read");

  const steps = useMemo(
    () => admitSteps({ enroll: canEnroll, addFamily: canAddFamily }),
    [canEnroll, canAddFamily],
  );

  const [initial, setInitial] = useState<StudentForm>(() => ({
    ...emptyStudentForm(),
    admissionDate: todayIso(),
  }));
  const [form, setForm] = useState<StudentForm>(initial);
  const [family, setFamily] = useState<FamilyForm>(emptyFamilyForm);
  const [classId, setClassId] = useState<string | null>(null);
  const [newAdmission, setNewAdmission] = useState<boolean | null>(null);
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [photo, setPhoto] = useState<PickedImage | null>(null);

  const [fullForm, setFullForm] = useState(false);
  const [step, setStep] = useState<AdmitStep>("student");
  // Arrived from Check's Edit: Continue goes straight back there.
  const [returnToCheck, setReturnToCheck] = useState(false);
  const [touched, setTouched] = useState<Set<StudentFormField>>(new Set());
  const [attempted, setAttempted] = useState<Set<AdmitStep>>(new Set());
  const [numberRefusal, setNumberRefusal] = useState<{ value: string; message: string } | null>(
    null,
  );

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [admitted, setAdmitted] = useState<Admitted | null>(null);
  const [retrying, setRetrying] = useState<number | null>(null);
  // Same name and birth date as someone on the register: asked before saving.
  const [duplicates, setDuplicates] = useState<PossibleDuplicate[] | null>(null);
  const [duplicateOk, setDuplicateOk] = useState<string | null>(null);

  const register = trpc.student.list.useQuery({ organizationId, schoolId });
  const nextNumber = trpc.student.nextAdmissionNumber.useQuery({ organizationId, schoolId });
  const classes = trpc.academic.class.list.useQuery(
    { organizationId, schoolId },
    { enabled: canEnroll },
  );
  const sections = trpc.academic.section.list.useQuery(
    { organizationId, schoolId, academicYearId: academicYear?.id ?? "" },
    { enabled: canEnroll && Boolean(academicYear?.id) },
  );
  const enrollments = trpc.enrollment.list.useQuery(
    { organizationId, schoolId, academicYearId: academicYear?.id ?? "" },
    { enabled: canEnroll && canReadEnrollments && Boolean(academicYear?.id) },
  );

  const utils = trpc.useUtils();
  const admitStudent = trpc.student.admit.useMutation();
  const photoUploader = useStudentPhotoUploader();

  // The number field starts with the school's next number, once, if the desk
  // hasn't typed one yet. It stays editable; the server checks it again.
  // Adjusted while rendering (React's "storing information from previous
  // renders"), not in an effect, so the field never shows empty first.
  const prefill = nextNumber.data?.admissionNumber;
  const [prefilled, setPrefilled] = useState(false);
  if (prefill && !prefilled) {
    setPrefilled(true);
    if (!form.admissionNumber) {
      setForm({ ...form, admissionNumber: prefill });
      // Part of the starting form, so it alone doesn't count as typed work.
      setInitial({ ...initial, admissionNumber: prefill });
    }
  }

  const rows = useMemo(() => register.data ?? [], [register.data]);
  const studentErrors = useMemo(() => {
    const errors = fullForm ? validateFullStudent(form, rows) : validateStudentStep(form, rows);
    if (numberRefusal && numberRefusal.value === form.admissionNumber) {
      errors.admissionNumber = numberRefusal.message;
    }
    return errors;
  }, [form, rows, numberRefusal, fullForm]);
  const familyErrors = useMemo(() => validateFamilyStep(family), [family]);

  const strength = useMemo(
    () => (enrollments.data ? sectionStrength(enrollments.data) : null),
    [enrollments.data],
  );
  const classOptions = (classes.data ?? []).map(({ id, name }) => ({ id, name }));
  const sectionsOf = (id: string | null) =>
    (sections.data ?? [])
      .filter((section) => section.classId === id)
      .map((section) => ({
        id: section.id,
        name: section.name,
        strength: strength ? (strength.get(section.id) ?? 0) : null,
      }));

  const className = classOptions.find((option) => option.id === classId)?.name ?? null;
  const sectionName = sectionsOf(classId).find((option) => option.id === sectionId)?.name ?? null;
  const placement = className
    ? [className, sectionName ? copy.admit.class.sectionName(sectionName) : null]
        .filter(Boolean)
        .join(" · ")
    : null;

  const stepIndex = steps.indexOf(step);
  const dirty =
    isStudentFormDirty(form, initial) ||
    filledSlots(family).length > 0 ||
    classId !== null ||
    photo !== null;

  // Back walks the steps, from any control: header, hardware or swipe. On the
  // first step it's a real exit, which guards typed work. Once the student is
  // saved there's nothing left to protect, and back returns to the roster.
  const exitsFlow = fullForm || (stepIndex === 0 && !returnToCheck);
  usePreventRemove(!admitted && (saving || !exitsFlow), () => {
    if (saving) return;
    if (returnToCheck) {
      setReturnToCheck(false);
      setStep("review");
      return;
    }
    const previous = steps[stepIndex - 1];
    if (previous) setStep(previous);
  });
  useUnsavedChanges(!admitted && !saving && exitsFlow && dirty, {
    title: copy.admit.discardTitle,
    body: copy.admit.discardBody,
    keepEditing: copy.forms.keepEditing,
    discard: copy.forms.discard,
  });

  const setField = (field: StudentFormField, value: string | null) => {
    setForm((current) => ({ ...current, [field]: value }));
    setSaveError(null);
  };
  // Passing through an empty field isn't a mistake (the photo sits above the
  // name), so a blank one waits for Continue before it turns red.
  const touch = (field: StudentFormField) => {
    if (form[field]) setTouched((current) => new Set(current).add(field));
  };
  const studentFieldError = (field: StudentFormField) =>
    touched.has(field) || attempted.has("student") ? studentErrors[field] : undefined;

  const chooseClass = (id: string) => {
    // Tapping the chosen class clears it, the only way back to "no class".
    const next = id === classId ? null : id;
    setClassId(next);
    const options = sectionsOf(next);
    setSectionId(options.length === 1 ? (options[0]?.id ?? null) : null);
  };

  const continueFrom = () => {
    // Otherwise the keyboard covers the very fields a refusal points at.
    Keyboard.dismiss();
    setAttempted((current) => new Set(current).add(step));
    if (step === "student" && Object.keys(studentErrors).length > 0) return;
    if (step === "family" && Object.keys(familyErrors).length > 0) return;
    if (returnToCheck) {
      setReturnToCheck(false);
      setStep("review");
      return;
    }
    const next = steps[stepIndex + 1];
    if (next) setStep(next);
  };

  const runTask = async (studentId: string, task: AdmitTask): Promise<AdmitTask> => {
    try {
      await photoUploader.upload(organizationId, studentId, task.photo);
      return { ...task, error: null };
    } catch (error) {
      return { ...task, error };
    }
  };

  const refreshReads = () =>
    Promise.all([
      utils.student.list.invalidate(),
      utils.enrollment.list.invalidate(),
      utils.guardian.list.invalidate(),
      utils.student.nextAdmissionNumber.invalidate(),
    ]);

  const switchMode = () => {
    Keyboard.dismiss();
    setFullForm((current) => !current);
    setReturnToCheck(false);
    setSaveError(null);
  };

  // Pushed over the flow, so back returns here with everything still typed.
  const openDuplicate = (studentId: string) =>
    router.push({ pathname: "/students/[studentId]", params: { studentId } });

  const duplicateKey = [form.firstName, form.lastName]
    .map((part) => part.trim().toLowerCase())
    .concat(form.dateOfBirth ?? "")
    .join("|");

  const admit = async (skipDuplicateCheck = false) => {
    Keyboard.dismiss();
    setSaveError(null);
    // The steps only check their own fields, and the full form can leave a bad
    // value behind in one the steps don't show. Nothing invalid reaches the server.
    if (
      Object.keys(validateFullStudent(form, rows)).length > 0 ||
      Object.keys(familyErrors).length > 0
    ) {
      setFullForm(true);
      setAttempted((current) => new Set(current).add("student").add("family"));
      return;
    }
    setSaving(true);

    // Someone with the same name and birth date: the desk decides, before
    // anything is saved. A failed check doesn't hold up the admission.
    if (!skipDuplicateCheck && duplicateOk !== duplicateKey && form.dateOfBirth) {
      const matches = await utils.student.possibleDuplicates
        .fetch({
          organizationId,
          schoolId,
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          dateOfBirth: form.dateOfBirth,
          ...(form.aadhaarNumber.trim() ? { aadhaarNumber: form.aadhaarNumber.trim() } : {}),
        })
        .catch(() => []);
      const warn = duplicatesToWarn(form, matches);
      if (warn.length > 0) {
        setDuplicates(warn);
        setSaving(false);
        return;
      }
    }

    // The student, their class and their family are one save: it all lands,
    // or nothing does and the desk can simply try again.
    let student: { id: string };
    try {
      const saved = await admitStudent.mutateAsync({
        organizationId,
        schoolId,
        ...admitPayload({
          student: studentCreatePayload(form),
          academicYearId: academicYear?.id ?? null,
          classId,
          sectionId,
          newAdmission,
          family: canAddFamily ? family : null,
        }),
      });
      student = saved.student;
    } catch (error) {
      const friendly = toFriendlyError(error);
      const numberTaken =
        friendly.kind === "conflict" && isAdmissionNumberRefusal(friendly.message);
      // A lost reply on a weak network: the first tap saved this child, and
      // with them their class and family, since it is all one save.
      const earlier = numberTaken
        ? findOwnEarlierSave(form, (await register.refetch()).data ?? [])
        : null;
      if (earlier) {
        student = { id: earlier.id };
      } else {
        if (numberTaken) {
          // Offer the number the school is up to now.
          void nextNumber.refetch();
          setNumberRefusal({ value: form.admissionNumber, message: friendly.message });
          setAttempted((current) => new Set(current).add("student"));
          if (!fullForm) {
            setReturnToCheck(true);
            setStep("student");
          }
        } else {
          setSaveError(error);
        }
        setSaving(false);
        return;
      }
    }

    // The student is on the register with their class and family. Only the
    // photo follows, and Done reports it on its own if it fails.
    const tasks: AdmitTask[] = [];
    if (photo) tasks.push(await runTask(student.id, { kind: "photo", photo, error: null }));
    await refreshReads();
    setAdmitted({
      id: student.id,
      name: studentFullName(form),
      firstName: form.firstName.trim(),
      admissionNumber: form.admissionNumber.trim(),
      admissionDate: form.admissionDate,
      photoUri: photo?.uri ?? null,
      placement: classId && academicYear?.id ? (placement ?? "") : null,
      family: canAddFamily
        ? familyPayloads(family).map(({ slot, payload }) => ({
            slot,
            who: guardianRelationLabel(relationFor(slot, family)),
            firstName: payload.firstName,
          }))
        : [],
      tasks,
    });
    setSaving(false);
  };

  const retryTask = async (index: number) => {
    const task = admitted?.tasks[index];
    if (!admitted || !task) return;
    setRetrying(index);
    const result = await runTask(admitted.id, task);
    await refreshReads();
    setAdmitted((current) =>
      current
        ? {
            ...current,
            tasks: current.tasks.map((existing, at) => (at === index ? result : existing)),
          }
        : current,
    );
    setRetrying(null);
  };

  if (admitted) {
    return (
      <DoneScreen
        admitted={admitted}
        organizationId={organizationId}
        schoolId={schoolId}
        canSeeFees={canSeeFees}
        canEnroll={canEnroll}
        canAddFamily={canAddFamily}
        canGoToFees={canGoToFees}
        retrying={retrying}
        onRetry={(index) => void retryTask(index)}
        onAdmitAnother={onAdmitAnother}
      />
    );
  }

  const stepTitle = {
    student: copy.admit.student.title,
    class: copy.admit.class.title,
    family: copy.admit.family.title,
    review: copy.admit.review.title,
  }[step];
  const stepLine = copy.admit.stepOf(stepIndex + 1, steps.length);
  const meta =
    step === "class" && academicYear
      ? `${stepLine} · ${copy.admit.class.session(academicYear.name)}`
      : `${copy.admit.title} · ${stepLine}`;

  const problems = fullForm ? fullFormProblems(studentErrors, familyErrors) : [];
  const fullFormAttempted = attempted.has("student") || attempted.has("family");

  const hasStepErrors =
    !fullForm &&
    attempted.has(step) &&
    ((step === "student" && Object.keys(studentErrors).length > 0) ||
      (step === "family" && Object.keys(familyErrors).length > 0));

  const skippingClass = step === "class" && !classId;
  const skippingFamily = step === "family" && filledSlots(family).length === 0;
  const continueLabel = returnToCheck
    ? copy.admit.backToCheck
    : skippingClass
      ? copy.admit.class.skip
      : skippingFamily
        ? copy.admit.family.skip
        : copy.admit.continue;

  const studentStep = (
    <StudentStep
      form={form}
      set={setField}
      touch={touch}
      fieldError={studentFieldError}
      suggestion={
        // The school types its numbers by hand: nothing is offered.
        nextNumber.data && !nextNumber.data.auto
          ? null
          : nextNumber.data?.admissionNumber && nextNumber.data.admissionNumber !== numberRefusal?.value
            ? nextNumber.data.admissionNumber
            : suggestAdmissionNumber(rows, numberRefusal?.value)
      }
      duplicate={findPossibleDuplicate(form, rows)}
      photo={photo}
      onPhoto={canAddFamily ? setPhoto : undefined}
      focusName={!fullForm}
    />
  );
  const classStep = (
    <ClassStep
      sessionName={academicYear?.name ?? null}
      classes={classOptions}
      sections={sectionsOf(classId)}
      classId={classId}
      sectionId={sectionId}
      loading={classes.isPending || sections.isPending}
      error={classes.error ?? sections.error}
      onRetry={() => {
        void classes.refetch();
        void sections.refetch();
      }}
      onClass={chooseClass}
      onSection={setSectionId}
      newAdmission={newAdmission}
      onNewAdmission={setNewAdmission}
    />
  );
  const familyStep = (
    <FamilyStep
      family={family}
      errors={familyErrors}
      showAll={attempted.has("family")}
      onChange={(slot, part, value) =>
        setFamily((current) => ({
          ...current,
          [slot]: { ...current[slot], [part]: value },
        }))
      }
      onRelation={(otherRelation) => setFamily((current) => ({ ...current, otherRelation }))}
      onPrimary={(primary) => setFamily((current) => ({ ...current, primary }))}
    />
  );

  const duplicateSheet = duplicates ? (
    <FormSheet
      title={copy.admit.duplicate.title}
      onClose={() => setDuplicates(null)}
      testIDPrefix="admit-duplicate-sheet"
      footer={
        <>
          <CapsuleButton
            title={copy.admit.duplicate.anyway}
            onPress={() => {
              setDuplicates(null);
              setDuplicateOk(duplicateKey);
              // The next tap's check is skipped; this is that tap.
              void admit(true);
            }}
            testID="admit-duplicate-anyway"
          />
          <CapsuleButton
            title={copy.admit.duplicate.open}
            variant="secondary"
            onPress={() => {
              const first = duplicates[0];
              setDuplicates(null);
              if (first) openDuplicate(first.id);
            }}
            testID="admit-duplicate-open"
          />
        </>
      }
    >
      <ThemedText variant="body">{duplicates.some((match) => match.sameAadhaar)
          ? copy.admit.duplicate.bodyAadhaar
          : copy.admit.duplicate.body(duplicates.length)}</ThemedText>
      <Card padless style={styles.next}>
        {duplicates.map((match, index) => (
          <LinkRow
            key={match.id}
            first={index === 0}
            title={[match.firstName, match.middleName, match.lastName].filter(Boolean).join(" ")}
            detail={copy.admit.duplicate.row(match.admissionNumber)}
            accessibilityHint={copy.admit.duplicate.rowHint}
            onPress={() => {
              setDuplicates(null);
              openDuplicate(match.id);
            }}
            testID={`admit-duplicate-${index}`}
          />
        ))}
      </Card>
    </FormSheet>
  ) : null;

  if (fullForm) {
    return (
      <ScreenFrame
        key="full"
        title={copy.admit.fullForm.title}
        meta={copy.admit.fullForm.meta}
        backAccessibilityLabel={copy.common.back}
        backTestID="admit-back"
        action={{
          label: copy.admit.fullForm.close,
          accessibilityHint: copy.admit.fullForm.closeHint,
          onPress: switchMode,
          testID: "admit-mode",
        }}
        footer={
          <>
            {saveError ? (
              <Notice
                tone="critical"
                message={toFriendlyError(saveError).message}
                testID="admit-save-error"
              />
            ) : fullFormAttempted && problems.length > 0 ? (
              <Notice
                tone="critical"
                message={copy.admit.fullForm.fix(
                  problems.map((group) => copy.admit.fullForm.groups[group]).join(", "),
                )}
                testID="admit-invalid"
              />
            ) : null}
            <CapsuleButton
              title={copy.admit.review.admit(form.firstName.trim() || copy.admit.fullForm.student)}
              icon="check"
              onPress={() => void admit()}
              loading={saving}
              disabled={saving}
              testID="admit-submit"
              style={styles.action}
            />
          </>
        }
      >
        {studentStep}
        {canEnroll ? (
          <>
            <SectionLabel>{copy.admit.review.class}</SectionLabel>
            {classStep}
          </>
        ) : null}
        {canAddFamily ? (
          <>
            <SectionLabel>{copy.admit.review.family}</SectionLabel>
            {familyStep}
          </>
        ) : null}
        <StudentMoreFields
          form={form}
          set={setField}
          touch={touch}
          fieldError={studentFieldError}
        />
        {duplicateSheet}
      </ScreenFrame>
    );
  }

  return (
    <ScreenFrame
      // A fresh scroll for each step: opening one partway down is disorienting.
      key={step}
      title={stepTitle}
      meta={meta}
      backAccessibilityLabel={copy.common.back}
      backTestID="admit-back"
      action={{
        label: copy.admit.fullForm.open,
        accessibilityHint: copy.admit.fullForm.openHint,
        onPress: switchMode,
        testID: "admit-mode",
      }}
      stickyHeader={
        <StepProgress
          current={stepIndex}
          total={steps.length}
          label={stepLine}
          testID="admit-progress"
        />
      }
      footer={
        <>
          {saveError ? (
            <Notice
              tone="critical"
              message={toFriendlyError(saveError).message}
              testID="admit-save-error"
            />
          ) : hasStepErrors ? (
            <Notice
              tone="critical"
              message={copy.admit.invalidSummary}
              testID="admit-invalid"
            />
          ) : null}
          {step === "review" ? (
            <CapsuleButton
              title={copy.admit.review.admit(form.firstName.trim())}
              icon="check"
              onPress={() => void admit()}
              loading={saving}
              disabled={saving}
              testID="admit-submit"
              style={styles.action}
            />
          ) : (
            <CapsuleButton
              title={continueLabel}
              // A skip is allowed, not recommended, so it doesn't wear the accent.
              variant={skippingClass || skippingFamily ? "secondary" : "primary"}
              onPress={continueFrom}
              testID="admit-continue"
              style={styles.action}
            />
          )}
        </>
      }
    >
      {step === "student" ? studentStep : null}
      {step === "class" ? classStep : null}
      {step === "family" ? familyStep : null}
      {step === "review" ? (
        <ReviewStep
          form={form}
          family={family}
          placement={placement}
          showClass={canEnroll}
          showFamily={canAddFamily}
          photo={photo}
          moreGroups={filledMoreGroups(form)}
          onEdit={(target) => {
            setReturnToCheck(true);
            setStep(target);
          }}
          onEditMore={switchMode}
        />
      ) : null}
      {duplicateSheet}
    </ScreenFrame>
  );
}

function ResultRow({
  state,
  title,
  detail,
  onRetry,
  retrying,
  testID,
}: {
  state: "saved" | "failed" | "skipped";
  title: string;
  detail?: string;
  onRetry?: () => void;
  retrying?: boolean;
  testID: string;
}) {
  const icon =
    state === "saved"
      ? { name: "checkCircle" as const, color: colors.accent }
      : state === "failed"
        ? { name: "warningCircle" as const, color: colors.tone.critical.fg }
        : { name: "info" as const, color: colors.muted };
  return (
    <View style={styles.result} testID={testID}>
      {retrying ? (
        <ActivityIndicator size="small" color={colors.accent} style={styles.resultIcon} />
      ) : (
        <AppIcon name={icon.name} size={20} color={icon.color} />
      )}
      <View style={styles.resultBody}>
        <ThemedText variant="body">{title}</ThemedText>
        {detail ? (
          <ThemedText
            variant="meta"
            color={state === "failed" ? colors.tone.critical.fg : undefined}
          >
            {detail}
          </ThemedText>
        ) : null}
      </View>
      {onRetry ? (
        <CapsuleButton
          title={copy.admit.done.retry}
          variant="secondary"
          size="mini"
          onPress={onRetry}
          disabled={retrying}
          testID={`${testID}-retry`}
        />
      ) : null}
    </View>
  );
}

function DoneScreen({
  admitted,
  organizationId,
  schoolId,
  canSeeFees,
  canEnroll,
  canAddFamily,
  canGoToFees,
  retrying,
  onRetry,
  onAdmitAnother,
}: {
  admitted: Admitted;
  organizationId: string;
  schoolId: string;
  canSeeFees: boolean;
  canEnroll: boolean;
  canAddFamily: boolean;
  canGoToFees: boolean;
  retrying: number | null;
  onRetry: (index: number) => void;
  onAdmitAnother: () => void;
}) {
  const enrolled = admitted.placement !== null;
  const { m, school } = useParentMessages();
  const parent = useParentContacts([admitted.id], admitted.family.length > 0).get(admitted.id);
  const digits = parent?.whatsapp;
  const photoSaved = admitted.tasks.some((task) => task.kind === "photo" && !task.error);

  // A failed retry should read as a refusal to act on, not a bare "failed".
  const reason = (error: unknown) => toFriendlyError(error).message;

  const openRecord = () =>
    router.replace({
      pathname: "/students/[studentId]",
      params: { studentId: admitted.id },
    });

  return (
    <ScreenFrame
      title={copy.admit.done.title}
      backAccessibilityLabel={copy.common.back}
      backTestID="admit-back"
      titleTestID="admit-done-title"
      footer={
        <>
          <CapsuleButton
            title={copy.admit.done.another}
            icon="add"
            onPress={onAdmitAnother}
            testID="admit-another"
            style={styles.action}
          />
          <CapsuleButton
            title={copy.admit.done.openRecord}
            variant="secondary"
            onPress={openRecord}
            testID="admit-open-record"
            style={styles.action}
          />
        </>
      }
    >
      <Card style={styles.hero}>
        <StudentPhotoView
          uri={photoSaved ? admitted.photoUri : null}
          name={admitted.name}
          size={64}
        />
        <View style={styles.heroBody}>
          <ThemedText variant="name" testID="admit-done-name">
            {admitted.name}
          </ThemedText>
          <ThemedText variant="meta">
            {copy.admit.done.summary(
              admitted.admissionNumber,
              formatReadableDate(admitted.admissionDate),
            )}
          </ThemedText>
        </View>
      </Card>

      <AdmissionSlipCard
        organizationId={organizationId}
        schoolId={schoolId}
        studentId={admitted.id}
        canSeeFees={canSeeFees}
        canCollect={canGoToFees && enrolled}
      />

      <SectionLabel>{copy.admit.done.resultsLabel}</SectionLabel>
      <Card style={styles.results}>
        <ResultRow state="saved" title={copy.admit.done.register} testID="admit-result-register" />
        {admitted.placement !== null ? (
          <ResultRow
            state="saved"
            title={copy.admit.done.classRow(admitted.placement)}
            testID="admit-result-class"
          />
        ) : canEnroll ? (
          <ResultRow state="skipped" title={copy.admit.done.classSkipped} testID="admit-result-class" />
        ) : null}
        {admitted.family.map((member) => (
          <ResultRow
            key={member.slot}
            state="saved"
            title={copy.admit.done.familyRow(member.who, member.firstName)}
            detail={copy.admit.done.familyLinked}
            testID={`admit-result-${member.slot}`}
          />
        ))}
        {admitted.tasks.map((task, index) => (
          <ResultRow
            key="photo"
            state={task.error ? "failed" : "saved"}
            title={task.error ? copy.admit.done.photoFailed : copy.admit.done.photoRow}
            detail={task.error ? reason(task.error) : undefined}
            onRetry={task.error ? () => onRetry(index) : undefined}
            retrying={retrying === index}
            testID="admit-result-photo"
          />
        ))}
        {canAddFamily && admitted.family.length === 0 ? (
          <ResultRow state="skipped" title={copy.admit.done.familySkipped} testID="admit-result-family" />
        ) : null}
      </Card>

      <SectionLabel>{copy.admit.done.nextLabel}</SectionLabel>
      <Card padless style={styles.next}>
        {digits ? (
          <LinkRow
            first
            title={whatsappCopy.tellFamily}
            detail={parent.name}
            icon="whatsapp"
            onPress={() =>
              openWhatsapp(
                digits,
                m?.admission({
                  parent: parent.name,
                  child: admitted.name,
                  school,
                  admissionNumber: admitted.admissionNumber,
                  className: admitted.placement,
                }),
              )
            }
            testID="admit-whatsapp"
          />
        ) : null}
        <LinkRow
          first={!digits}
          title={copy.admit.done.moreDetails}
          icon="edit"
          accessibilityHint={copy.admit.done.moreDetailsHint}
          onPress={() =>
            router.replace({ pathname: "/student-form", params: { id: admitted.id } })
          }
          testID="admit-more-details"
        />
        {canGoToFees && enrolled ? (
          <LinkRow
            title={copy.admit.done.fees}
            icon="collect"
            accessibilityHint={copy.admit.done.feesHint}
            onPress={() =>
              router.replace({
                pathname: "/fees/student/[studentId]",
                params: { studentId: admitted.id },
              })
            }
            testID="admit-go-to-fees"
          />
        ) : null}
      </Card>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  action: {
    alignSelf: "stretch",
  },
  hero: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  heroBody: {
    flex: 1,
    gap: spacing.xxs,
  },
  results: {
    marginTop: spacing.sm,
    gap: spacing.md,
  },
  result: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  resultIcon: {
    width: 20,
    height: 20,
  },
  resultBody: {
    flex: 1,
    gap: spacing.xxs,
  },
  next: {
    marginTop: spacing.sm,
  },
});
