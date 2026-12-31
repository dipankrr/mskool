import { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { CapsuleButton } from "../../components/capsule-button";
import { Card } from "../../components/card";
import { DateField } from "../../components/date-field";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { FormField } from "../../components/form-field";
import { Notice } from "../../components/notice";
import { ScreenFrame } from "../../components/screen-frame";
import { SectionLabel } from "../../components/section-label";
import { SelectField } from "../../components/select-field";
import { Skeleton } from "../../components/skeleton";
import { useActiveContext } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { useUnsavedChanges } from "../../hooks/use-unsaved-changes";
import { Alert } from "../../lib/alert";
import { copy } from "../../lib/copy";
import { todayIso } from "../../lib/format";
import { toFriendlyError } from "../../lib/errors";
import { feesWarningCopy } from "../../lib/fees-warning-copy";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import {
  isStudentFormDirty,
  studentFormFrom,
  studentFormHasErrors,
  studentUpdatePayload,
  validateStudentForm,
  type StudentForm,
  type StudentFormField,
} from "./student-form";
import { StudentMoreFields } from "./student-more-fields";

type Student = inferRouterOutputs<AppRouter>["student"]["byId"];

/**
 * Edit a student (Step 2 chunk A); admitting one is `/admit-student`. Loads
 * `student.byId` with `gcTime: 0` so a cold deep link is the server's truth and
 * a reopened form never mounts from a stale cache (the chunk B walk lesson).
 *
 * The admission number is permanent — the contract refuses it on update — so
 * in edit mode it renders locked with the reason written out. Deactivation
 * lives here, at the bottom, behind a consequence notice and a confirm: it
 * needs the student named and the cost read before anyone reaches it.
 */
export function StudentFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { organizationId, ready } = useActiveContext();
  const { has } = usePermissions();

  const canUpdate = has("student:update");
  const canDelete = has("student:delete");
  const canRead = has("student:read");
  const allowed = canRead && canUpdate;

  const studentQuery = trpc.student.byId.useQuery(
    { organizationId: organizationId ?? "", id: id ?? "" },
    {
      enabled: ready && Boolean(organizationId) && Boolean(id) && canRead,
      gcTime: 0,
    },
  );

  const title = copy.studentForm.editTitle;

  if (!ready) {
    return (
      <ScreenFrame
        title={title}
        backAccessibilityLabel={copy.common.back}
        backTestID="student-form-back"
      >
        <Skeleton height={220} />
      </ScreenFrame>
    );
  }

  if (!organizationId) {
    return (
      <ScreenFrame
        title={title}
        backAccessibilityLabel={copy.common.back}
        backTestID="student-form-back"
      >
        <EmptyState
          icon="students"
          title={copy.students.noOrgTitle}
          message={copy.students.noOrgBody}
        />
      </ScreenFrame>
    );
  }

  if (!allowed) {
    return (
      <ScreenFrame
        title={title}
        backAccessibilityLabel={copy.common.back}
        backTestID="student-form-back"
      >
        <EmptyState
          icon="shield"
          title={copy.denied.studentsWriteTitle}
          message={copy.denied.studentsWriteBody}
          testID="student-form-denied"
        />
      </ScreenFrame>
    );
  }

  if (id && studentQuery.isPending) {
    return (
      <ScreenFrame
        title={title}
        backAccessibilityLabel={copy.common.back}
        backTestID="student-form-back"
      >
        <View
          style={styles.skeleton}
          accessibilityLabel={copy.studentForm.loading}
        >
          <Skeleton height={28} width="56%" />
          <Skeleton height={180} />
          <Skeleton height={180} />
        </View>
      </ScreenFrame>
    );
  }

  if (studentQuery.isError) {
    return (
      <ScreenFrame
        title={title}
        backAccessibilityLabel={copy.common.back}
        backTestID="student-form-back"
      >
        <ErrorCard
          cause={studentQuery.error}
          onRetry={() => void studentQuery.refetch()}
          testID="student-form-error"
        />
      </ScreenFrame>
    );
  }

  if (!studentQuery.data) {
    return (
      <ScreenFrame
        title={title}
        backAccessibilityLabel={copy.common.back}
        backTestID="student-form-back"
      >
        <ErrorCard
          cause={new Error(copy.errors.notFound)}
          onRetry={() => void studentQuery.refetch()}
          testID="student-form-missing"
        />
      </ScreenFrame>
    );
  }

  return (
    <StudentFormBody
      organizationId={organizationId}
      student={studentQuery.data}
      canWrite={canUpdate}
      canDelete={canDelete}
    />
  );
}

function StudentFormBody({
  organizationId,
  student,
  canWrite,
  canDelete,
}: {
  organizationId: string;
  student: Student;
  canWrite: boolean;
  canDelete: boolean;
}) {
  const [initial] = useState<StudentForm>(() => studentFormFrom(student));
  const [form, setForm] = useState<StudentForm>(initial);
  const [touched, setTouched] = useState<Set<StudentFormField>>(new Set());
  const [submitted, setSubmitted] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [deactivateError, setDeactivateError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const [checking, setChecking] = useState(false);
  const [deactivated, setDeactivated] = useState(false);
  const [deactivating, setDeactivating] = useState(false);

  const errors = useMemo(() => validateStudentForm(form), [form]);
  const hasErrors = studentFormHasErrors(errors);
  const dirty = isStudentFormDirty(form, initial);
  useUnsavedChanges(dirty && !saved && !deactivated);

  // The guard must see `saved` first; navigating in the same tick as the state
  // change would still meet `dirty` and prompt after a successful write.
  useEffect(() => {
    if (saved) router.back();
  }, [saved]);
  // Deactivation leaves the record off the roster: landing back on its detail
  // would be a dead end, so the whole student stack dismisses to the roster.
  useEffect(() => {
    if (deactivated) router.dismissTo("/students");
  }, [deactivated]);

  const utils = trpc.useUtils();
  const update = trpc.student.update.useMutation();
  const changeNumber = trpc.student.changeAdmissionNumber.useMutation();
  const deactivate = trpc.student.deactivate.useMutation();
  const pending = update.isPending || changeNumber.isPending || deactivate.isPending;

  const set = (field: StudentFormField, value: string | null) => {
    setForm((current) => ({ ...current, [field]: value }));
    setSaveError(null);
  };

  const touch = (field: StudentFormField) => {
    setTouched((current) => new Set(current).add(field));
  };

  const fieldError = (field: StudentFormField) =>
    touched.has(field) || submitted ? errors[field] : undefined;

  const submit = async () => {
    setSubmitted(true);
    setSaveError(null);
    if (hasErrors) return;

    // A corrected admission date can make the student owe fees they didn't.
    if (form.admissionDate !== initial.admissionDate) {
      setChecking(true);
      try {
        const warning = await utils.fees.beforeAdmissionDate.fetch(
          {
            organizationId,
            schoolId: student.schoolId,
            studentId: student.id,
            admissionDate: form.admissionDate || null,
          },
          { staleTime: 0 },
        );
        if (warning.students > 0) {
          Alert.alert(feesWarningCopy.admissionTitle, feesWarningCopy.admission(warning), [
            { text: copy.common.cancel, style: "cancel" },
            { text: feesWarningCopy.saveAnyway, onPress: () => void save() },
          ]);
          return;
        }
      } catch (error) {
        setSaveError(error);
        return;
      } finally {
        setChecking(false);
      }
    }
    await save();
  };

  const save = async () => {
    try {
      // A corrected number goes first, on its own audited route: if it is
      // taken, nothing else is saved and the field shows why.
      if (form.admissionNumber.trim() !== student.admissionNumber) {
        await changeNumber.mutateAsync({
          organizationId,
          id: student.id,
          admissionNumber: form.admissionNumber.trim(),
        });
      }
      await update.mutateAsync({
        organizationId,
        id: student.id,
        data: studentUpdatePayload(form),
      });
      await Promise.all([
        utils.student.list.invalidate(),
        utils.student.byId.invalidate({ id: student.id }),
      ]);
      const aadhaarNumber = form.aadhaarNumber.trim();
      if (aadhaarNumber && aadhaarNumber !== initial.aadhaarNumber) void warnSameAadhaar(aadhaarNumber);
      setSaved(true);
    } catch (error) {
      setSaveError(error);
    }
  };

  // Two children can't share an Aadhaar number, but which one is wrong is the
  // office's to say: the save stands and this only points at it.
  const warnSameAadhaar = async (aadhaarNumber: string) => {
    const matches = await utils.student.possibleDuplicates
      .fetch(
        {
          organizationId,
          schoolId: student.schoolId,
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          dateOfBirth: form.dateOfBirth ?? student.dateOfBirth,
          aadhaarNumber,
        },
        { staleTime: 0 },
      )
      .catch(() => []);
    const other = matches.find((match) => match.sameAadhaar && match.id !== student.id);
    if (other) {
      Alert.alert(
        copy.studentForm.sameAadhaarTitle,
        copy.studentForm.sameAadhaar(`${other.firstName} ${other.lastName}`),
      );
    }
  };

  const confirmDeactivate = () => {
    Alert.alert(
      copy.studentForm.deactivateConfirmTitle,
      copy.studentForm.deactivateConfirmBody,
      [
        { text: copy.common.cancel, style: "cancel" },
        {
          text: copy.studentForm.deactivateConfirm,
          style: "destructive",
          onPress: () => void deactivateStudent(student.id),
        },
      ],
    );
  };

  const deactivateStudent = async (id: string) => {
    setDeactivateError(null);
    setDeactivating(true);
    try {
      await deactivate.mutateAsync({ organizationId, id });
      await utils.student.list.invalidate();
      setDeactivated(true);
    } catch (error) {
      setDeactivateError(error);
    } finally {
      setDeactivating(false);
    }
  };

  return (
    <ScreenFrame
      title={copy.studentForm.editTitle}
      backAccessibilityLabel={copy.common.back}
      backTestID="student-form-back"
      footer={
        canWrite ? (
          <>
            {saveError ? (
              <Notice
                tone="critical"
                message={toFriendlyError(saveError).message}
                testID="student-save-error"
              />
            ) : submitted && hasErrors ? (
              <Notice
                tone="critical"
                message={copy.forms.invalidSummary}
                testID="student-invalid"
              />
            ) : null}
            <CapsuleButton
              title={copy.studentForm.save}
              icon="check"
              onPress={() => void submit()}
              loading={update.isPending || checking}
              disabled={pending}
              testID="student-save"
              style={styles.save}
            />
          </>
        ) : undefined
      }
    >
      {!canWrite ? (
        <Notice
          tone="neutral"
          message={copy.forms.readOnly}
          testID="student-read-only"
        />
      ) : null}

      <SectionLabel>{copy.studentForm.sections.basics}</SectionLabel>
      <Card style={styles.card}>
        <FormField
          label={copy.studentForm.fields.admissionNumber}
          value={form.admissionNumber}
          onChangeText={(admissionNumber) => set("admissionNumber", admissionNumber)}
          onBlur={() => touch("admissionNumber")}
          error={fieldError("admissionNumber")}
          help={copy.studentForm.admissionNote}
          editable={canWrite}
          autoCapitalize="characters"
          maxLength={50}
          testID="student-admission-number"
        />
        <DateField
          label={copy.students.fields.admissionDate}
          value={form.admissionDate}
          onChange={(admissionDate) => set("admissionDate", admissionDate)}
          disabled={!canWrite}
          testID="student-admission-date"
        />
        <FormField
          label={copy.studentForm.fields.firstName}
          value={form.firstName}
          onChangeText={(firstName) => set("firstName", firstName)}
          onBlur={() => touch("firstName")}
          error={fieldError("firstName")}
          autoCapitalize="words"
          editable={canWrite}
          testID="student-first-name"
        />
        <FormField
          label={copy.studentForm.fields.middleName}
          value={form.middleName}
          onChangeText={(middleName) => set("middleName", middleName)}
          autoCapitalize="words"
          editable={canWrite}
          testID="student-middle-name"
        />
        <FormField
          label={copy.studentForm.fields.lastName}
          value={form.lastName}
          onChangeText={(lastName) => set("lastName", lastName)}
          onBlur={() => touch("lastName")}
          error={fieldError("lastName")}
          autoCapitalize="words"
          editable={canWrite}
          testID="student-last-name"
        />
        <DateField
          label={copy.studentForm.fields.dateOfBirth}
          value={form.dateOfBirth}
          onChange={(dateOfBirth) => {
            set("dateOfBirth", dateOfBirth);
            touch("dateOfBirth");
          }}
          error={fieldError("dateOfBirth")}
          maximumDate={todayIso()}
          disabled={!canWrite}
          testID="student-dob"
        />
        <SelectField
          label={copy.studentForm.fields.gender}
          valueLabel={form.gender ? copy.studentForm.genders[form.gender] : null}
          placeholder={copy.studentForm.genderPlaceholder}
          options={(["male", "female", "other"] as const).map((gender) => ({
            id: gender,
            label: copy.studentForm.genders[gender],
          }))}
          currentId={form.gender ?? ""}
          onSelect={(gender) => {
            set("gender", (gender || null) as StudentForm["gender"]);
            touch("gender");
          }}
          error={fieldError("gender")}
          disabled={!canWrite}
          testID="student-gender"
        />
      </Card>

      <StudentMoreFields
        form={form}
        set={set}
        touch={touch}
        fieldError={fieldError}
        editable={canWrite}
      />

      {canDelete ? (
        <View style={styles.deactivate}>
          <Notice
            tone="caution"
            title={copy.studentForm.deactivateNoticeTitle}
            message={copy.studentForm.deactivateNoticeBody}
          >
            <CapsuleButton
              title={copy.studentForm.deactivateAction}
              variant="destructive"
              size="compact"
              onPress={confirmDeactivate}
              loading={deactivating}
              disabled={pending}
              testID="student-deactivate"
            />
          </Notice>
          {deactivateError ? (
            <Notice
              tone="critical"
              message={toFriendlyError(deactivateError).message}
              testID="student-deactivate-error"
              style={styles.deactivateError}
            />
          ) : null}
        </View>
      ) : null}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
  },
  save: {
    alignSelf: "stretch",
  },
  skeleton: {
    gap: spacing.md,
  },
  deactivate: {
    marginTop: spacing.xxl,
    gap: spacing.md,
  },
  deactivateError: {
    backgroundColor: colors.tone.critical.bg,
  },
});
