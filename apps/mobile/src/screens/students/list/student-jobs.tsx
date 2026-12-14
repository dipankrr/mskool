import { useState } from "react";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { ChoiceSheet } from "../../../components/choice-sheet";
import { ThemedText } from "../../../components/themed-text";
import { useActiveContext } from "../../../hooks/use-active-context";
import { usePermissions } from "../../../hooks/use-permissions";
import { Alert } from "../../../lib/alert";
import { copy } from "../../../lib/copy";
import { toFriendlyError } from "../../../lib/errors";
import { feesCopy } from "../../../lib/fees-copy";
import { studentSheetCopy as words } from "../../../lib/students-list-copy";
import { trpc } from "../../../lib/trpc";
import { PrintSheet } from "../../fees/print-sheet";
import { StudentSummarySheet } from "../../staff-attendance/student-summary-sheet";
import type { SummaryRow } from "../../staff-attendance/summary";
import { StudentSlipSheet } from "../admission-slip-card";
import { IdCardPrintSheet } from "../id-card-print-sheet";
import { leavingOptions, type EnrollmentStatus, type LeavingStatus } from "../people-logic";
import { EnrollmentSheet, LeavingSheet } from "../profile/enrollment-sheets";
import { HomeworkSheet } from "../profile/homework-sheet";
import type { RecentHomework } from "../profile/use-profile-data";
import { PhotoSourceSheet, useStudentPhoto } from "../student-photo";
import { studentName } from "./sheet-logic";

type Outputs = inferRouterOutputs<AppRouter>;
type RosterRow = Outputs["student"]["roster"]["rows"][number];
type Enrollment = Outputs["enrollment"]["byId"];

/** A job that opens its own sheet, with what that sheet needs already in hand. */
export type StudentJob =
  | { kind: "idCard" | "slip" | "statement" | "photo" }
  | { kind: "enrol"; enrollment?: undefined }
  | { kind: "roll" | "move" | "leaving"; enrollment: Enrollment }
  | { kind: "attendance"; summary: SummaryRow | null }
  | { kind: "homework"; homework: RecentHomework };

/**
 * The sheets behind the student sheet's buttons: the profile's own ones, so a job
 * works the same from the list and from the profile. Give it a `key` per opening.
 */
export function StudentJobs({
  row,
  job,
  onDone,
  onSaved,
}: {
  row: RosterRow;
  job: StudentJob;
  onDone: () => void;
  /** Something changed on the server; the list is already refreshing. */
  onSaved: (message: string) => void;
}) {
  const { organizationId, schoolId, academicYear } = useActiveContext();
  const { has } = usePermissions();
  const utils = trpc.useUtils();
  const photo = useStudentPhoto(organizationId, row.id, job.kind === "photo");
  // The sheets that slide stay mounted, closed, until they have left the screen.
  const [open, setOpen] = useState(true);
  const [leavingTo, setLeavingTo] = useState<LeavingStatus | null>(null);

  if (!organizationId || !schoolId || !academicYear) return null;

  const saved = (message: string) => {
    void utils.student.roster.invalidate();
    void utils.student.rosterSummary.invalidate();
    void utils.student.byId.invalidate({ id: row.id });
    void utils.enrollment.byId.invalidate();
    onSaved(message);
  };
  const failed = (error: unknown) => Alert.alert(toFriendlyError(error).message);

  switch (job.kind) {
    case "idCard":
      return (
        <IdCardPrintSheet
          organizationId={organizationId}
          schoolId={schoolId}
          list={{ academicYearId: academicYear.id, view: "all", sort: "class", studentId: row.id }}
          onClose={onDone}
        />
      );
    case "slip":
      return (
        <StudentSlipSheet
          organizationId={organizationId}
          schoolId={schoolId}
          studentId={row.id}
          canSeeFees={has("fee_report:read")}
          onClose={onDone}
        />
      );
    case "statement":
      return (
        <PrintSheet
          title={feesCopy.print.statementTitle}
          onClose={onDone}
          load={() =>
            utils.fees.document.statement.fetch(
              { organizationId, schoolId, academicYearId: academicYear.id, studentId: row.id },
              { staleTime: 0 },
            )
          }
          testIDPrefix="student-statement"
        >
          <ThemedText variant="meta">{feesCopy.print.statementHint}</ThemedText>
        </PrintSheet>
      );
    case "photo":
      return (
        <PhotoSourceSheet
          visible={open}
          hasPhoto={row.photo !== null}
          onDismiss={() => setOpen(false)}
          onPicked={(picked) =>
            void photo
              .upload(picked)
              .then(() => saved(words.saved.photo))
              .catch(failed)
          }
          onRemove={() =>
            Alert.alert(copy.profilePhoto.removeConfirmTitle, copy.profilePhoto.removeConfirmBody, [
              { text: copy.common.cancel, style: "cancel" },
              {
                text: copy.profilePhoto.removeConfirm,
                style: "destructive",
                onPress: () =>
                  void photo
                    .remove()
                    .then(() => saved(words.saved.photoRemoved))
                    .catch(failed),
              },
            ])
          }
          onError={failed}
        />
      );
    case "enrol":
    case "roll":
    case "move":
      return (
        <EnrollmentSheet
          organizationId={organizationId}
          schoolId={schoolId}
          academicYearId={academicYear.id}
          studentId={row.id}
          mode={job.kind === "enrol" ? "create" : job.kind}
          existing={job.enrollment ?? null}
          onClose={onDone}
          onSaved={(message) => {
            onDone();
            saved(message);
          }}
        />
      );
    case "leaving":
      return leavingTo ? (
        <LeavingSheet
          organizationId={organizationId}
          enrollmentId={job.enrollment.id}
          enrollmentDate={job.enrollment.enrollmentDate}
          firstName={row.firstName}
          to={leavingTo}
          onClose={onDone}
          onSaved={() => {
            onDone();
            saved(words.saved.left(row.firstName));
          }}
        />
      ) : (
        <ChoiceSheet
          visible={open}
          title={copy.students.profile.leavingTitle}
          options={leavingOptions(job.enrollment.enrollmentStatus as EnrollmentStatus).map(
            (to) => ({
              id: to,
              label: copy.students.profile.leavingReasons[to].label,
              detail: copy.students.profile.leavingReasons[to].detail,
            }),
          )}
          currentId=""
          onSelect={(to) => setLeavingTo(to as LeavingStatus)}
          onDismiss={() => setOpen(false)}
          testIDPrefix="student-leaving-option"
        />
      );
    case "attendance":
      return row.sectionId ? (
        <StudentSummarySheet
          sectionId={row.sectionId}
          entry={{ studentId: row.id, name: studentName(row), roll: row.rollNumber }}
          row={job.summary}
          visible={open}
          onDismiss={() => setOpen(false)}
        />
      ) : null;
    case "homework":
      return (
        <HomeworkSheet visible={open} homework={job.homework} onDismiss={() => setOpen(false)} />
      );
  }
}
