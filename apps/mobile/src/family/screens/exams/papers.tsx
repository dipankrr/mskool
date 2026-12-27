import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { DoneTick } from "../../art/exams";
import { SubjectIcon } from "../../art/subjects";
import { useFormat } from "../../i18n/format";
import { endTime, nextPaper, paperDone } from "../../lib/exams";
import { useFamilyTheme } from "../../theme";
import type { SkyHue } from "../../theme";
import { FBox, FSheet, FTap, FText } from "../../ui";
import type { Paper } from "./types";

export type Now = { today: string; clock: string };

/** The date sheet as one card; the next paper's date is in the sky's colour. */
export function PaperList({ papers, now, over, hue, note, onPick }: { papers: readonly Paper[]; now: Now; over: boolean; hue: SkyHue; note?: string; onPick: (index: number) => void }) {
  const { t } = useTranslation("exams");
  const { t: tc } = useTranslation();
  const { sky } = useFamilyTheme();
  const format = useFormat();
  const isDone = (p: Paper) => over || paperDone(p, now.today, now.clock);
  const next = over ? null : nextPaper(papers, now.today, now.clock);
  const done = papers.filter(isDone).length;
  const aside = !over && done > 0 ? t("sheet.done", { done, count: papers.length }) : note;
  return (
    <FBox testID="exams-papers" style={styles.box}>
      <View style={styles.head}>
        <FText variant="skyHeading" tint={sky.ink} accessibilityRole="header">
          {t("sheet.papers")}
        </FText>
        {aside ? (
          <FText variant="skyNote" tint={sky.soft} numberOfLines={1} style={styles.aside} align="right">
            {aside}
          </FText>
        ) : null}
      </View>
      {papers.map((paper, i) => {
        const finished = isDone(paper);
        const sameDay = i > 0 && papers[i - 1]!.examDate === paper.examDate;
        const dateTint = paper === next ? sky.hue[hue].fg : finished ? sky.soft : sky.ink;
        return (
          <FTap key={`${paper.examDate}-${paper.startTime}-${paper.subjectName}`} testID={`exams-paper-${i}`} onPress={() => onPick(i)} scaleTo={0.985} style={styles.row}>
            {i > 0 ? <View style={[styles.rule, { backgroundColor: sky.line }]} /> : null}
            <View style={styles.date}>
              {sameDay ? null : (
                <>
                  <FText variant="skySmall" tint={paper === next ? dateTint : sky.soft} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                    {tc(`weekdayShort.${weekday(paper.examDate)}`)}
                  </FText>
                  <FText variant="skyHeading" tint={dateTint} maxFontSizeMultiplier={1.1}>
                    {format.day(paper.examDate)}
                  </FText>
                </>
              )}
            </View>
            <View style={styles.grow}>
              <FText variant={finished ? "skyRow" : "skyRowStrong"} tint={finished ? sky.soft : sky.ink} numberOfLines={1}>
                {paper.subjectName}
              </FText>
              <FText variant="skyNote" tint={sky.soft} numberOfLines={1}>
                {format.timeRange(paper.startTime, endTime(paper.startTime, paper.durationMinutes))}
              </FText>
            </View>
            {finished ? <DoneTick /> : <SubjectIcon name={paper.subjectName} size={38} />}
          </FTap>
        );
      })}
    </FBox>
  );
}

function weekday(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return String(new Date(y!, m! - 1, d!).getDay()) as "0" | "1" | "2" | "3" | "4" | "5" | "6";
}

/** One paper: when, where, out of how much. */
export function PaperSheet({ paper, visible, onClose }: { paper: Paper | null; visible: boolean; onClose: () => void }) {
  const { t } = useTranslation("exams");
  const { sky } = useFamilyTheme();
  const format = useFormat();
  const facts = paper
    ? [
        { label: t("sheet.time"), value: format.time(paper.startTime), note: format.duration(paper.durationMinutes) },
        paper.venue ? { label: t("sheet.room"), value: paper.venue, note: null } : null,
        paper.maxMarks ? { label: t("sheet.marks"), value: format.marks(paper.maxMarks), note: null } : null,
      ].filter((fact) => fact !== null)
    : [];
  return (
    <FSheet onSky visible={visible} onDismiss={onClose}>
      {paper ? (
        <View testID="exams-paper-sheet">
          <View style={styles.sheetHead}>
            <SubjectIcon name={paper.subjectName} size={54} />
            <View style={styles.grow}>
              <FText variant="skyTitle" tint={sky.ink} accessibilityRole="header" numberOfLines={2}>
                {paper.subjectName}
              </FText>
              <FText variant="skyNote" tint={sky.soft}>
                {format.fullDay(paper.examDate)}
              </FText>
            </View>
          </View>
          <View style={styles.facts}>
            {facts.map((fact) => (
              <View key={fact.label} accessible style={styles.fact}>
                <FText variant="skySmall" tint={sky.soft} maxFontSizeMultiplier={1.2}>
                  {fact.label}
                </FText>
                <FText variant="skyCount" tint={sky.ink} numberOfLines={2} maxFontSizeMultiplier={1.15}>
                  {fact.value}
                </FText>
                {fact.note ? (
                  <FText variant="skySmall" tint={sky.soft} maxFontSizeMultiplier={1.2}>
                    {fact.note}
                  </FText>
                ) : null}
              </View>
            ))}
          </View>
          {paper.parts.length > 1 ? (
            <View style={[styles.parts, { borderColor: sky.line }]}>
              {paper.parts.map((part) => (
                <View key={part.name} accessible style={styles.part}>
                  <FText variant="skyNote" tint={sky.soft}>
                    {part.name}
                  </FText>
                  <FText variant="skyNoteStrong" tint={sky.ink}>
                    {format.marks(part.maxMarks)}
                  </FText>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </FSheet>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  box: { paddingBottom: 4 },
  head: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12, paddingHorizontal: 18, paddingTop: 17, paddingBottom: 5 },
  aside: { flexShrink: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 16, minHeight: 72, paddingLeft: 18, paddingRight: 18 },
  rule: { position: "absolute", left: 72, right: 16, top: 0, height: 1 },
  date: { width: 38, alignItems: "center" },
  sheetHead: { flexDirection: "row", alignItems: "center", gap: 14, paddingTop: 6 },
  facts: { flexDirection: "row", gap: 16, marginTop: 18 },
  fact: { flexGrow: 1, flexShrink: 1 },
  parts: { flexDirection: "row", flexWrap: "wrap", columnGap: 22, rowGap: 4, marginTop: 14, paddingTop: 12, borderTopWidth: 1 },
  part: { flexDirection: "row", alignItems: "baseline", gap: 5 },
});
