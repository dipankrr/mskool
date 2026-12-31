import { StyleSheet } from "react-native";

import { Notice } from "../../components/notice";
import { useActiveContext } from "../../hooks/use-active-context";
import { seatsCopy } from "../../lib/students-list-copy";
import { trpc } from "../../lib/trpc";
import { spacing } from "../../theme/tokens";

/** "Section A is full" under a section choice. Only a caution: the save still goes through. */
export function SeatsNote({
  sectionId,
  currentSectionId = null,
}: {
  sectionId: string | null;
  /** The section the child is in already: staying there takes no new seat. */
  currentSectionId?: string | null;
}) {
  const { organizationId, schoolId, academicYear } = useActiveContext();
  const scope = {
    organizationId: organizationId ?? "",
    schoolId: schoolId ?? "",
    academicYearId: academicYear?.id ?? "",
  };
  const enabled =
    Boolean(sectionId) &&
    sectionId !== currentSectionId &&
    Boolean(organizationId && schoolId && academicYear?.id);
  const sections = trpc.academic.section.list.useQuery(scope, { enabled });
  const strength = trpc.academic.section.strength.useQuery(scope, { enabled });
  const section = enabled ? sections.data?.find((row) => row.id === sectionId) : undefined;
  if (!section?.maxStudents || !strength.data) return null;
  const students = strength.data.find((row) => row.sectionId === section.id)?.students ?? 0;
  if (students < section.maxStudents) return null;
  return (
    <Notice
      tone="caution"
      message={seatsCopy.full(section.name, students, section.maxStudents)}
      style={styles.note}
      testID="seats-note"
    />
  );
}

const styles = StyleSheet.create({ note: { marginTop: spacing.sm } });
