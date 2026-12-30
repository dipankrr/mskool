import { ScrollView, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { useFormat } from "../../i18n/format";
import { isoOf, weekdayOf } from "../../lib/days";
import type { NoticeRow, NoticeTag } from "../../lib/notices";
import { useFamilyTheme } from "../../theme";
import { FAvatar, FBox, FTap, FText } from "../../ui";
import { Replied } from "./board";

/** Whose notices these are, when the family has more than one child here. */
export type Who = { name: string; firstName: string; photo: string | null };

/** At the end of the page's head. */
export function WhoseNotices({ who }: { who: Who }) {
  const { sky } = useFamilyTheme();
  return (
    <View testID="notices-child" accessible accessibilityLabel={who.firstName} style={styles.who}>
      <FText variant="skyNoteStrong" tint={sky.white} numberOfLines={1} maxFontSizeMultiplier={1.15} style={styles.whoName}>
        {who.firstName}
      </FText>
      <FAvatar name={who.name} photo={who.photo} size={34} ring={sky.white} />
    </View>
  );
}

/** The first words of a notice's page. */
export function NoticeHead({ row, date, edited = false }: { row: NoticeRow; date: string; edited?: boolean }) {
  const { t } = useTranslation("notices");
  const { sky } = useFamilyTheme();
  return (
    <View>
      <TagName tag={row.tag} />
      <FText testID="notice-title" variant="skyTitle" tint={sky.ink} accessibilityRole="header" selectable style={styles.title}>
        {row.title}
      </FText>
      <FText variant="skyNote" tint={sky.soft}>
        {[t("by", { author: row.authorName, date }), edited ? t("edited") : null].filter(Boolean).join(" · ")}
      </FText>
    </View>
  );
}

/** What to show: everything, or one kind. Set into the sky. */
export function TagChoice({ tags, tag, onTag }: { tags: readonly NoticeTag[]; tag: NoticeTag | null; onTag: (tag: NoticeTag | null) => void }) {
  const { t } = useTranslation("notices");
  const { sky } = useFamilyTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" accessibilityLabel={t("filter")} style={styles.choice} contentContainerStyle={styles.chips}>
      {[null, ...tags].map((key) => {
        const on = key === tag;
        return (
          <FTap
            key={key ?? "all"}
            testID={`notices-tag-${key ?? "all"}`}
            role="tab"
            state={{ selected: on }}
            onPress={() => onTag(key)}
            style={[styles.chip, { borderRadius: sky.segment.radius, backgroundColor: on ? sky.white : sky.inset }]}
          >
            <FText variant="skyNoteStrong" tint={on ? sky.ink : sky.white} maxFontSizeMultiplier={1.2}>
              {key ? t(`tag.${key}`) : t("all")}
            </FText>
          </FTap>
        );
      })}
    </ScrollView>
  );
}

/** The older notices of one month, under the board. */
export function MonthRows({ rows, onOpen }: { rows: readonly NoticeRow[]; onOpen: (row: NoticeRow) => void }) {
  const { t } = useTranslation("notices");
  const { t: tc } = useTranslation();
  const format = useFormat();
  const { sky } = useFamilyTheme();
  return (
    <FBox style={styles.rows}>
      {rows.map((row, i) => {
        const iso = isoOf(new Date(row.at));
        const tag = t(`tag.${row.tag}`);
        return (
          <FTap
            key={row.id}
            testID={`notice-row-${row.id}`}
            label={[t("paperA11y", { tag, title: row.title, date: format.fullDay(iso) }), row.answered ? t("replied") : null].filter(Boolean).join(". ")}
            onPress={() => onOpen(row)}
            scaleTo={0.985}
            style={styles.row}
          >
            {i === 0 ? null : <View style={[styles.rule, { backgroundColor: sky.line }]} />}
            <View style={styles.lead}>
              <FText variant="skySmall" tint={sky.soft} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                {tc(`weekdayShort.${weekdayOf(iso)}`)}
              </FText>
              <FText variant="skyHeading" tint={sky.ink} maxFontSizeMultiplier={1.1}>
                {format.day(iso)}
              </FText>
            </View>
            <View style={styles.grow}>
              <FText variant="skyRowStrong" tint={sky.ink} numberOfLines={2}>
                {row.title}
              </FText>
              <TagName tag={row.tag} />
              {row.answered ? <Replied /> : null}
            </View>
          </FTap>
        );
      })}
    </FBox>
  );
}

/** The tag's name beside its pin's colour. */
export function TagName({ tag }: { tag: NoticeTag }) {
  const { t } = useTranslation("notices");
  const { sky } = useFamilyTheme();
  return (
    <View style={styles.tag}>
      <View style={[styles.dot, { borderRadius: sky.notices.dotRadius, backgroundColor: sky.notices.pin[tag].main }]} />
      <FText variant="skyNote" tint={sky.soft} numberOfLines={1}>
        {t(`tag.${tag}`)}
      </FText>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  who: { flexDirection: "row", alignItems: "center", gap: 9, maxWidth: 150 },
  whoName: { flexShrink: 1 },
  choice: { marginHorizontal: -16, marginTop: 8 },
  chips: { gap: 8, paddingHorizontal: 16 },
  chip: { minHeight: 42, justifyContent: "center", paddingHorizontal: 16, borderCurve: "continuous" },
  rows: { paddingVertical: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 72, paddingLeft: 16, paddingRight: 18, paddingVertical: 11 },
  rule: { position: "absolute", left: 72, right: 16, top: 0, height: 1 },
  lead: { width: 42, alignItems: "center" },
  title: { marginTop: 8, marginBottom: 6 },
  tag: { flexDirection: "row", alignItems: "center", gap: 7, marginTop: 1 },
  dot: { width: 9, height: 9 },
});
