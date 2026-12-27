import { StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";

import { childClass, useFamilyChild } from "../../child-context";
import type { FamilyChild } from "../../child-context";
import { Town } from "../../art/home";
import { FBox, FEmptyState, FErrorState, FScreen, FSkeleton, FSkyError, FSkyScreen, useFamilyTabBarSpace } from "../../ui";
import { AddChild } from "../add-child";
import { Offline } from "../homework/shared";
import { FamilyBell } from "../notifications/bell";
import { FamilyPushPrompt } from "../notifications/prompt";
import { SignOutButton } from "../sign-out-button";
import type { HomeChild } from "./head";
import { isNight } from "./head";
import type { TileGoal } from "./tiles";
import { useHome } from "./use-home";
import { HomeTop, HomeView } from "./view";

const TAB = { attendance: "/family/attendance", exams: "/family/exams", fees: "/family/fees", homework: "/family/homework" } as const satisfies Record<TileGoal, string>;

/** "Class 8", "A" → "8A"; a class without a number keeps its first letters. */
const badgeOf = (c: FamilyChild) => `${/\d+/.exec(c.className)?.[0] ?? c.className.slice(0, 3)}${c.sectionName && c.sectionName.length <= 2 ? c.sectionName : ""}`;

/** The Home tab. Its rules are in `lib/home.ts`, its look in `view.tsx`. */
export function FamilyHome() {
  const { t } = useTranslation("family");
  const space = useFamilyTabBarSpace();
  const { child, children, select, query } = useFamilyChild();
  const studentId = child?.studentId ?? "";
  const home = useHome(studentId);

  if (query.isError && !query.data) {
    return (
      <FScreen bottomSpace={space}>
        <FErrorState onRetry={() => void query.refetch()} />
        <SignOutButton />
      </FScreen>
    );
  }
  if (query.isSuccess && children.length === 0) {
    return (
      <FScreen bottomSpace={space}>
        <FEmptyState title={t("noChildren.title")} body={t("noChildren.body")} />
        <AddChild onAdded={() => query.refetch()} />
        <SignOutButton />
      </FScreen>
    );
  }

  const person = (c: FamilyChild): HomeChild => ({
    studentId: c.studentId,
    name: c.name,
    firstName: c.firstName,
    photo: c.photo?.thumbUrl ?? c.photo?.url ?? null,
    className: childClass(t, c),
    badge: badgeOf(c),
  });
  const top = child ? { child: person(child), siblings: children.map(person), bell: <FamilyBell />, onChild: select, onProfile: () => router.push("/family/profile") } : null;

  if (!top || !home.ready) {
    return (
      <FSkyScreen
        testID="family-home-loading"
        hue="blue"
        bottomSpace={space}
        backdrop={<Town night={isNight(home.data.now)} />}
        onRefresh={home.failed ? home.refetch : undefined}
        refreshing={home.refreshing}
        top={
          <>
            {top ? <HomeTop {...top} /> : <View style={styles.head} />}
            <View style={styles.hero}>{home.failed ? null : <FSkeleton onSky width="46%" height={48} />}</View>
          </>
        }
      >
        {home.failed ? (
          <FSkyError cause={home.error} onRetry={home.refetch} />
        ) : (
          <View style={styles.cards}>
            <FBox style={styles.card}>
              <FSkeleton onSky height={126} radius="lg" />
            </FBox>
            <FBox style={styles.card}>
              <FSkeleton onSky height={190} radius="lg" />
            </FBox>
          </View>
        )}
      </FSkyScreen>
    );
  }

  return (
    <HomeView
      key={studentId}
      {...top}
      data={home.data}
      notice={home.offline ? <Offline /> : null}
      prompt={<FamilyPushPrompt />}
      onHomework={(item) => router.push({ pathname: "/family/homework/[id]", params: { id: item.studentAssignmentId } })}
      onExam={(id) => router.push({ pathname: "/family/exam/[id]", params: { id } })}
      onTick={home.tick}
      onGo={(to) => router.navigate(TAB[to])}
      onRefresh={home.refetch}
      refreshing={home.refreshing}
      bottomSpace={space}
    />
  );
}

const styles = StyleSheet.create({
  head: { height: 54 },
  hero: { height: 196, justifyContent: "center", paddingLeft: 8 },
  cards: { gap: 12 },
  card: { padding: 16 },
});
