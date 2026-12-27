import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";

import { AppIcon } from "../../../components/app-icon";
import { resultLabel, subjectSlot } from "../../lib/homework";
import type { Countdown, PortalItem, ShownWord } from "../../lib/homework";
import { useFamilyTheme } from "../../theme";
import { FText } from "../../ui";

/** The time, refreshed every minute, so countdowns tick while a screen is open. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/** A homework's tile: its type's icon on its subject's colour. */
export function KindTile({ kind, subject, size }: { kind: PortalItem["kind"]; subject: string; size?: number }) {
  const theme = useFamilyTheme();
  const h = theme.components.homework;
  const colors = h.subjects[subjectSlot(subject, h.subjects.length)]!;
  const side = size ?? h.tile.size;
  return (
    <View
      style={[
        styles.center,
        { width: side, height: side, borderRadius: h.tile.radius, backgroundColor: colors.bg },
      ]}
    >
      <AppIcon name={kind} size={Math.round(side * 0.52)} color={colors.fg} />
    </View>
  );
}

const WORD_ICON: Partial<Record<ShownWord, "check" | "resubmit" | "clock">> = {
  checked: "check",
  done: "check",
  redo: "resubmit",
  late: "clock",
};

/** One of the words, in its own colour everywhere. `result` replaces the word on a Checked row ("9/10"). */
export function WordPill({
  word,
  result,
  style,
}: {
  word: ShownWord;
  result?: string | null;
  style?: StyleProp<ViewStyle>;
}) {
  const { t } = useTranslation("homework");
  const theme = useFamilyTheme();
  const look = theme.components.homework.word[word];
  const icon = WORD_ICON[word];
  return (
    <View
      style={[
        styles.pill,
        {
          backgroundColor: look.bg,
          borderRadius: theme.radius.full,
          borderWidth: look.border ? 1.5 : 0,
          borderColor: look.border ?? undefined,
          paddingHorizontal: theme.space.md,
          gap: theme.space.xs,
        },
        style,
      ]}
    >
      {icon ? <AppIcon name={icon} size={14} color={look.fg} /> : null}
      <FText variant="caption" tint={look.fg} numberOfLines={1}>
        {result ?? t(`word.${word}`)}
      </FText>
    </View>
  );
}

/** "40m left" / "Late work closes in 1d" / "Closed for sending". */
export function useCountdownLabel() {
  const { t } = useTranslation("homework");
  return (c: Countdown): string =>
    c.kind === "left"
      ? t(`left.${c.unit}`, { amount: c.amount })
      : c.kind === "lateOpen"
        ? t(`lateOpen.${c.unit}`, { amount: c.amount })
        : t("closed");
}

/** The short result for a Checked row: "9/10", "A", "Excellent". */
export function useResultText() {
  const { t } = useTranslation("homework");
  return (item: PortalItem): string | null => {
    const r = resultLabel(item);
    if (!r) return null;
    if ("remark" in r) return t(`remark.${r.remark}`);
    return r.value + (r.unit ?? "");
  };
}

/** A coral dot for a new result, or a speech bubble with the count of unread teacher messages. */
export function NewMark({ isNew, replies }: { isNew: boolean; replies: number }) {
  const { t } = useTranslation("homework");
  const theme = useFamilyTheme();
  const coral = theme.color.highlight;
  if (replies > 0) {
    return (
      <View
        accessible
        accessibilityLabel={t("newReplies", { count: replies })}
        style={[styles.pill, { gap: 2, paddingHorizontal: theme.space.sm, borderRadius: theme.radius.full, backgroundColor: coral }]}
      >
        <AppIcon name="comments" size={12} color={theme.color.onAccent} />
        <FText variant="caption" color="onAccent">
          {String(replies)}
        </FText>
      </View>
    );
  }
  return isNew ? (
    <View accessible accessibilityLabel={t("new")} style={{ width: 10, height: 10, borderRadius: theme.radius.full, backgroundColor: coral }} />
  ) : null;
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  pill: { flexDirection: "row", alignItems: "center", minHeight: 28, alignSelf: "center" },
});
