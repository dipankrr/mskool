import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { isAppPath, localDay, relativeTime } from "../../../lib/push-data";
import { Crest, TotalIcon } from "../../art/exams";
import { DuePage, MethodIcon } from "../../art/fees";
import { Notebook } from "../../art/homework";
import { BellArt } from "../../art/profile";
import { useFormat } from "../../i18n/format";
import { byDay, isNewer } from "../../lib/inbox";
import { Enter, Pop } from "../../motion";
import { useFamilyTheme } from "../../theme";
import { FAvatar, FBox, FSkeleton, FSkyButton, FSkyEmpty, FSkyError, FSkyHead, FSkyHero, FSkyScreen, FSkyWord, FTap, FText } from "../../ui";

export type InboxItem = inferRouterOutputs<AppRouter>["portalNotifications"]["list"]["items"][number];
export type Faces = ReadonlyMap<string, { name: string; photo: string | null }>;

/** The inbox, drawn: how many are new on the sky, then a card for each day. */
export function NotificationsView({
  items,
  first,
  seenAt,
  now,
  faces,
  notice,
  failed,
  more,
  onMore,
  onOpen,
  onRetry,
  onRefresh,
  refreshing,
  onBack,
}: {
  /** Null while loading. */
  items: readonly InboxItem[] | null;
  /** The first page alone: the count is taken from it, so it stays put while more pages load. */
  first?: { items: readonly InboxItem[]; more: boolean };
  seenAt: string | null;
  now: Date;
  /** Whose news it is, when this login has several children. */
  faces: Faces | null;
  notice?: ReactNode;
  failed: { cause: unknown } | null;
  more: "loading" | "failed" | null;
  onMore: () => void;
  onOpen: (item: InboxItem) => void;
  onRetry: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  onBack: () => void;
}) {
  const { t } = useTranslation("notifications");
  const { t: tc } = useTranslation();
  const format = useFormat();
  const { sky } = useFamilyTheme();
  const counted = first?.items ?? items ?? [];
  const fresh = counted.filter((item) => isNewer(item.updatedAt, seenAt)).length;
  const plus = first?.more === true && fresh === counted.length;
  const today = localDay(now);
  const yesterday = localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));

  return (
    <FSkyScreen
      testID="family-notifications"
      hue="blue"
      onRefresh={onRefresh}
      refreshing={refreshing}
      onEndReached={onMore}
      top={
        <>
          <FSkyHead testID="notifications-back" title={t("title")} onBack={onBack} />
          {items && items.length > 0 ? (
            <FSkyHero compact art={<Pop><BellArt ringing={fresh > 0} /></Pop>}>
              <FSkyWord testID="notifications-new">{fresh > 0 ? t(plus ? "newMore" : "new", { count: fresh }) : t("none")}</FSkyWord>
            </FSkyHero>
          ) : (
            <View style={styles.gap} />
          )}
        </>
      }
    >
      <View style={styles.cards}>
        {notice}
        {failed ? (
          <FSkyError cause={failed.cause} onRetry={onRetry} />
        ) : items === null ? (
          <FBox style={styles.loading}>
            {[0, 1, 2, 3].map((i) => (
              <FSkeleton key={i} onSky height={56} radius="md" />
            ))}
          </FBox>
        ) : items.length === 0 ? (
          <FSkyEmpty testID="notifications-empty" title={t("empty.title")} body={t("empty.body")} />
        ) : (
          byDay(items, (item) => localDay(new Date(item.updatedAt))).map(({ day, rows }, i) => (
            <Enter key={day} index={i}>
              <FBox testID={`notifications-${day}`} style={styles.day}>
                <FText variant="skyHeading" tint={sky.ink} accessibilityRole="header" style={styles.heading}>
                  {day === today ? t("today") : day === yesterday ? t("yesterday") : format.date(day, "weekdayDayMonth")}
                </FText>
                {rows.map((item, n) => (
                  <Row
                    key={item.id}
                    item={item}
                    day={day}
                    now={now}
                    first={n === 0}
                    fresh={isNewer(item.updatedAt, seenAt)}
                    face={item.studentId ? faces?.get(item.studentId) : undefined}
                    onPress={isAppPath(item.link) ? () => onOpen(item) : undefined}
                  />
                ))}
              </FBox>
            </Enter>
          ))
        )}
        {more === "loading" ? <FSkeleton onSky height={84} radius="xl" /> : null}
        {more === "failed" ? (
          <View style={styles.more}>
            <FText variant="skyNote" tint={sky.soft} align="center">
              {t("moreFailed")}
            </FText>
            <FSkyButton look="soft" fit label={tc("retry")} onPress={onMore} />
          </View>
        ) : null}
      </View>
    </FSkyScreen>
  );
}

/** What the news is about, as a picture. A day's attendance shows the day. */
function Picture({ category, day }: { category: string; day: string }) {
  const format = useFormat();
  const { sky } = useFamilyTheme();
  switch (category) {
    case "attendance":
      return <DuePage width={44} month={format.month(day, "short").toUpperCase()} day={format.day(day)} />;
    case "homework":
      return <Notebook total={3} done={3} width={40} />;
    case "fees":
      return <MethodIcon mode="cash" size={46} />;
    case "results":
      return <TotalIcon size={42} />;
    default:
      return <Crest color={sky.hue.violet.top} size={34} />;
  }
}

function Row({ item, day, now, first, fresh, face, onPress }: { item: InboxItem; day: string; now: Date; first: boolean; fresh: boolean; face?: { name: string; photo: string | null }; onPress?: () => void }) {
  const { t } = useTranslation("notifications");
  const format = useFormat();
  const { sky } = useFamilyTheme();
  // The card's heading says which day; the row only says when in it.
  const ago = relativeTime(item.updatedAt, now);
  const at = new Date(item.updatedAt);
  const time =
    ago.kind === "now"
      ? t("time.now")
      : ago.kind === "minutes"
        ? t("time.minutes", { count: ago.count })
        : ago.kind === "hours"
          ? t("time.hours", { count: ago.count })
          : format.time(`${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`);
  const inside = (
    <>
      {first ? null : <View style={[styles.rule, { backgroundColor: sky.line }]} />}
      <View style={styles.picture}>
        <Picture category={item.category} day={day} />
        {face ? (
          <View style={styles.face}>
            <FAvatar name={face.name} photo={face.photo} size={24} ring={sky.white} />
          </View>
        ) : null}
      </View>
      <View style={styles.grow}>
        <View style={styles.line}>
          <FText variant={fresh ? "skyRowStrong" : "skyRow"} tint={sky.ink} numberOfLines={3} style={styles.title}>
            {item.title}
          </FText>
          <View style={styles.end}>
            {fresh ? <View style={[styles.dot, { borderRadius: sky.profile.dotRadius, backgroundColor: sky.profile.fresh }]} /> : null}
            <FText variant="skySmall" tint={sky.soft} maxFontSizeMultiplier={1.15}>
              {time}
            </FText>
          </View>
        </View>
        {item.body ? (
          <FText variant="skyNote" tint={sky.soft} numberOfLines={3}>
            {item.body}
          </FText>
        ) : null}
      </View>
    </>
  );
  const label = [fresh ? t("newA11y", { title: item.title }) : item.title, item.body, time].filter(Boolean).join(", ");
  return onPress ? (
    <FTap testID={`notification-${item.id}`} label={label} onPress={onPress} scaleTo={0.985} style={styles.row}>
      {inside}
    </FTap>
  ) : (
    <View testID={`notification-${item.id}`} accessible accessibilityLabel={label} style={styles.row}>
      {inside}
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0, gap: 1 },
  gap: { height: 14 },
  cards: { gap: 12 },
  loading: { padding: 18, gap: 14 },
  day: { paddingTop: 16, paddingBottom: 6 },
  heading: { paddingHorizontal: 20, paddingBottom: 4 },
  row: { flexDirection: "row", alignItems: "flex-start", gap: 14, minHeight: 72, paddingHorizontal: 16, paddingVertical: 13 },
  rule: { position: "absolute", left: 76, right: 16, top: 0, height: 1 },
  picture: { width: 46, minHeight: 46, alignItems: "center", justifyContent: "center" },
  face: { position: "absolute", right: -4, bottom: -4 },
  line: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  title: { flex: 1, minWidth: 0 },
  end: { flexDirection: "row", alignItems: "center", gap: 6, paddingTop: 2 },
  dot: { width: 9, height: 9 },
  more: { alignItems: "center", gap: 10, paddingVertical: 12 },
});
