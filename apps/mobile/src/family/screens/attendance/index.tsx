import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { trpc } from "../../../lib/trpc";
import { childClass, useFamilyChild } from "../../child-context";
import { useFamilyTheme } from "../../theme";
import { FBox, FButton, FErrorState, FSkeleton, FSkyScreen, FText, useFamilyTabBarSpace } from "../../ui";
import { SkyChild } from "../sky-child";
import { AttendanceView, firstChoice } from "./view";
import type { Choice } from "./view";

/**
 * Family Attendance. One read brings the whole session, so months, terms and
 * the year switch at once; only the class ranking is asked for each period.
 * Every figure counts days that have happened, from the day the child joined
 * (ADR-061).
 */
export function FamilyAttendance() {
  const { t } = useTranslation("attendance");
  const { t: tc } = useTranslation();
  const { t: tf } = useTranslation("family");
  const { sky } = useFamilyTheme();
  const space = useFamilyTabBarSpace();
  const { child, children } = useFamilyChild();
  const studentId = child?.studentId ?? "";
  const enabled = studentId.length > 0;

  // The family’s own pick belongs to one child; another child starts at today.
  const [picked, setPicked] = useState<{ studentId: string; choice: Choice } | null>(null);

  const session = trpc.portalAttendance.session.useQuery({ studentId }, { enabled });
  const data = session.data;
  const choice = data ? (picked?.studentId === studentId ? picked.choice : firstChoice(data)) : null;

  const ranking = trpc.portalAttendance.ranking.useQuery(
    choice?.period === "month"
      ? { studentId, period: "month", month: choice.month }
      : choice?.period === "term"
        ? { studentId, period: "term", termId: choice.termId ?? undefined }
        : { studentId, period: "year" },
    { enabled: enabled && choice !== null && (choice.period !== "term" || choice.termId !== null), staleTime: 60_000 },
  );

  if (!data || !choice || !child) {
    return (
      <FSkyScreen
        testID="family-attendance-loading"
        hue="blue"
        bottomSpace={space}
        onRefresh={session.isError ? () => void session.refetch() : undefined}
        refreshing={session.isRefetching}
        top={
          <View style={styles.loadingTop}>
            <FText variant="skyTitle" tint={sky.white} accessibilityRole="header" style={styles.grow}>
              {t("title")}
            </FText>
            <SkyChild />
          </View>
        }
      >
        {session.isError ? (
          <FBox>
            <FErrorState cause={session.error} onRetry={() => void session.refetch()} />
          </FBox>
        ) : (
          <FBox style={styles.loading}>
            <FSkeleton onSky height={300} radius="md" />
            <FSkeleton onSky height={44} radius="sm" />
          </FBox>
        )}
      </FSkyScreen>
    );
  }

  const offline = session.isError || (ranking.isError && ranking.data !== undefined);
  const refresh = () => {
    void session.refetch();
    void ranking.refetch();
  };

  return (
    <AttendanceView
      key={studentId}
      data={data}
      choice={choice}
      onChoice={(next) => setPicked({ studentId, choice: next })}
      ranking={ranking.data}
      rankingSlot={
        ranking.data ? undefined : ranking.isError ? (
          <FBox style={styles.retry}>
            <FText variant="skyNote" tint={sky.soft} style={styles.grow}>
              {tc("error.title")}
            </FText>
            <FButton label={tc("retry")} variant="secondary" size="sm" onPress={() => void ranking.refetch()} />
          </FBox>
        ) : (
          <FBox style={styles.slot}>
            <FSkeleton onSky height={220} radius="md" />
          </FBox>
        )
      }
      className={childClass(tf, child)}
      me={{
        studentId,
        name: child.name,
        photo: child.photo?.thumbUrl ?? child.photo?.url ?? null,
        label: children.length > 1 ? child.firstName : null,
      }}
      child={<SkyChild />}
      notice={
        offline ? (
          <FText variant="skyNoteStrong" tint={sky.white} align="center" style={styles.offline}>
            {tc("offline")}
          </FText>
        ) : undefined
      }
      onRefresh={refresh}
      refreshing={session.isRefetching}
      bottomSpace={space}
    />
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  loadingTop: { flexDirection: "row", alignItems: "flex-start", minHeight: 254, paddingHorizontal: 4 },
  loading: { padding: 16, gap: 16 },
  slot: { marginTop: 28, padding: 16 },
  retry: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 28, padding: 16 },
  offline: { marginTop: 10 },
});
