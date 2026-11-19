import { Pressable, StyleSheet, View } from "react-native";

import { ThemedText } from "../../components/themed-text";
import { dayTile } from "../../lib/exam-view";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { AREAS } from "../more/areas";

const look = AREAS.exams;

/**
 * One paper in a date-ordered list (the Papers screen, and the exam screen
 * before marks open): its day as a tile, the subject with its "out of", the
 * time line, and how it is marked as small tags. A section that sits it on
 * another day is the one amber line.
 *
 * Two places to tap: the date tile and the body open the paper on its
 * Schedule tab, the tags open it on Marking. Without handlers it is read-only.
 */
export function PaperListCard({
  subject,
  examDate,
  outOf,
  timeLine,
  tags,
  passLabel,
  exception,
  first,
  onSchedule,
  onMarking,
  testID,
}: {
  subject: string;
  /** Null or empty = no date yet: a dashed tile and "Needs a date". */
  examDate: string | null;
  outOf: string | null;
  timeLine: string | null;
  tags: readonly { label: string; must: boolean }[];
  passLabel: string | null;
  exception?: string | null;
  first: boolean;
  onSchedule?: () => void;
  onMarking?: () => void;
  testID?: string;
}) {
  const tile = dayTile(examDate);
  const label = [subject, outOf ? `out of ${outOf}` : null, tile ? `${tile.weekday} ${tile.day} ${tile.month}` : "needs a date", timeLine, ...tags.map((tag) => tag.label), passLabel, exception]
    .filter(Boolean)
    .join(", ");
  return (
    <View style={[styles.card, first ? null : styles.rule]} testID={testID}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={onSchedule ? `${label}. Change the day and time` : label}
        disabled={!onSchedule}
        onPress={onSchedule}
        style={({ pressed }) => [styles.tile, tile ? null : styles.tileEmpty, pressed ? styles.pressed : null]}
      >
        <ThemedText variant="caption" color={colors.muted} maxFontSizeMultiplier={1.2}>
          {tile ? tile.weekday : "—"}
        </ThemedText>
        <ThemedText variant="name" color={tile ? undefined : colors.muted} maxFontSizeMultiplier={1.2}>
          {tile ? tile.day : "?"}
        </ThemedText>
      </Pressable>
      <Pressable
        accessible={false}
        disabled={!onSchedule}
        onPress={onSchedule}
        style={({ pressed }) => [styles.body, pressed ? styles.pressedBody : null]}
      >
        <View style={styles.titleLine}>
          <ThemedText variant="bodyStrong" numberOfLines={1} style={styles.shrink}>
            {subject}
          </ThemedText>
          {outOf ? (
            <ThemedText variant="meta" color={colors.muted}>
              {outOf}
            </ThemedText>
          ) : null}
        </View>
        <ThemedText variant="meta" color={tile ? colors.muted : colors.tone.caution.fg} numberOfLines={1}>
          {tile ? timeLine : "Needs a date"}
        </ThemedText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${subject}: ${tags.map((tag) => tag.label).join(", ")}. Change the marking`}
          disabled={!onMarking}
          onPress={onMarking}
          hitSlop={4}
          style={({ pressed }) => [styles.tags, pressed ? styles.pressedTags : null]}
        >
          {tags.map((tag) => (
            <View key={tag.label} style={[styles.tag, tag.must ? styles.tagMust : null]}>
              <ThemedText variant="caption" color={tag.must ? look.h0 : colors.muted} numberOfLines={1}>
                {tag.label}
              </ThemedText>
            </View>
          ))}
          {passLabel ? (
            <View style={styles.tag}>
              <ThemedText variant="caption" color={colors.muted}>
                {passLabel}
              </ThemedText>
            </View>
          ) : null}
        </Pressable>
        {exception ? (
          <ThemedText variant="caption" color={colors.tone.caution.fg} numberOfLines={2}>
            {exception}
          </ThemedText>
        ) : null}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    paddingHorizontal: spacing.lg - 2,
    paddingVertical: spacing.md,
  },
  rule: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  tile: {
    width: 46,
    minHeight: 52,
    borderRadius: radius.md,
    backgroundColor: look.tint,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: spacing.xs,
  },
  tileEmpty: {
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: colors.hairline,
  },
  pressed: {
    opacity: 0.7,
  },
  body: {
    flex: 1,
    gap: 3,
    borderRadius: radius.sm,
  },
  pressedBody: {
    opacity: 0.75,
  },
  titleLine: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  shrink: {
    flexShrink: 1,
  },
  tags: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
    marginTop: 3,
    alignSelf: "flex-start",
    borderRadius: radius.sm,
  },
  pressedTags: {
    opacity: 0.6,
  },
  tag: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
    backgroundColor: colors.field,
  },
  tagMust: {
    backgroundColor: look.tint,
  },
});
