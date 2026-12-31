import { useMemo } from "react";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";

import { useConnection } from "../../../lib/connection";
import { trpc } from "../../../lib/trpc";
import { useFamilyChild } from "../../child-context";
import { withReady } from "../../lib/homework";
import { useLocalTicks } from "../../lib/use-local-ticks";
import { useFamilyTheme } from "../../theme";
import { FBox, FSkeleton, FSkyError, FSkyHero, FSkyScreen, FSkyWord, FText, useFamilyTabBarSpace } from "../../ui";
import { HomeworkListView } from "./list-view";
import { useNow } from "../../lib/use-now";
import { Offline } from "./shared";

/** The Homework tab: one read of the session's homework, split into weeks on the phone. */
export function FamilyHomework() {
  const { t } = useTranslation("homework");
  const { t: tf } = useTranslation("family");
  const { sky } = useFamilyTheme();
  const space = useFamilyTabBarSpace();
  const now = useNow();
  const { child, children } = useFamilyChild();
  const studentId = child?.studentId ?? "";
  const enabled = studentId.length > 0;
  const connected = useConnection() === "ok";
  const list = trpc.portalHomework.list.useQuery({ studentId, filter: "all" }, { enabled });
  // Only for naming holidays; the page never waits for it. The Attendance tab shares the read.
  const calendar = trpc.portalAttendance.session.useQuery({ studentId }, { enabled });
  const { ticks } = useLocalTicks(studentId);
  const items = useMemo(() => withReady(list.data ?? [], ticks), [list.data, ticks]);
  const closed = useMemo(
    () => new Map((calendar.data?.days ?? []).filter((d) => d.dayType === "holiday").map((d) => [d.date, d.label] as const)),
    [calendar.data],
  );

  if (!list.data) {
    return (
      <FSkyScreen
        testID="family-homework"
        hue="blue"
        bottomSpace={space}
        top={
          <>
            <FText variant="skyTitle" tint={sky.white} accessibilityRole="header">
              {tf("tabs.homework")}
            </FText>
            <FSkyHero compact>{list.isError ? <FSkyWord long>{t("top.none")}</FSkyWord> : <FSkeleton onSky width="55%" height={48} />}</FSkyHero>
          </>
        }
      >
        {list.isError ? (
          <FSkyError cause={list.error} onRetry={() => void list.refetch()} />
        ) : (
          <FBox>
            <FSkeleton height={290} radius="xl" />
          </FBox>
        )}
      </FSkyScreen>
    );
  }

  return (
    <HomeworkListView
      key={studentId}
      items={items}
      now={now}
      closed={closed}
      label={children.length > 1 ? (child?.firstName ?? null) : null}
      notice={!connected || list.isError ? <Offline /> : null}
      onOpen={(item) => router.push({ pathname: "/family/homework/[id]", params: { id: item.studentAssignmentId } })}
      onRefresh={() => void list.refetch()}
      refreshing={list.isRefetching}
      bottomSpace={space}
    />
  );
}
