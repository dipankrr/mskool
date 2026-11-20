import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { useLocalSearchParams } from "expo-router";

import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { asSnapshot, isoOf } from "../../lib/exam-results";
import { shortRange } from "../../lib/exam-view";
import { printDocument, shareDocument } from "../../lib/fee-print";
import { reportCardsDocument } from "../../lib/report-card-html";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, spacing } from "../../theme/tokens";
import { Cta, FootBar, Tag, XCard } from "./stage-ui";
import { useCardVersions } from "./use-results";
import { useExamDetail, useExamScope } from "./use-exam-data";

/**
 * One student's report card from THIS exam (ADR-078, mockup D3). Cards are
 * kept per term, so the screen reads the exam's term and shows its current
 * card exactly as families see it (the frozen snapshot), with pass or fail
 * and Print / Share PDF. History appears only after a correction, as one
 * "Corrected on…" line, never as a list of "Current" rows.
 */
const c = {
  meta: (exam: string, rank: number | null) => [`${exam} card`, rank ? `rank ${rank}` : null].filter(Boolean).join(" · "),
  subject: "Subject",
  marks: "Marks",
  grade: "Grade",
  pass: "Pass",
  fail: "Fail",
  rankLine: (pct: string | null, grade: string | null, rank: number | null) =>
    [pct ? `${pct}%` : null, grade, rank ? `rank ${rank} in class` : null].filter(Boolean).join(" · "),
  corrected: (day: string, v: number) => `Corrected on ${day} · version ${v}`,
  print: "Print",
  share: "Share PDF",
  absent: "Absent",
  exempt: "Exempt",
  attendance: (p: number, w: number, pct: string | null) => `Attendance ${p} of ${w} days${pct ? ` (${pct}%)` : ""}`,
};

const num = (v: string | null) => (v == null ? "" : String(Math.round(Number(v) * 100) / 100));

export function CardViewScreen() {
  const { examId = "", classId = "", studentId = "" } = useLocalSearchParams<{
    examId: string;
    classId: string;
    studentId: string;
  }>();
  void classId;
  const scope = useExamScope();
  const detail = useExamDetail(examId);
  const versions = useCardVersions(studentId);
  const termId = detail.data?.exam.termId ?? null;
  const [busy, setBusy] = useState<"print" | "share" | null>(null);

  // Cards are kept per term, not per exam: a student has one history per
  // term plus the annual one. Opened from an exam, the screen shows THAT
  // exam's term only. Picking "the first current row" across every term once
  // showed an October card on a November exam (owner walk, 2026-11-20).
  const parsed = useMemo(() => {
    const rows = (versions.data ?? []).filter((row) => termId !== null && row.termId === termId);
    const current = rows.find((row) => row.isCurrent) ?? null;
    return { current: current ? { row: current, card: asSnapshot(current.snapshotData) } : null };
  }, [versions.data, termId]);

  const card = parsed.current?.card ?? null;
  const row = parsed.current?.row ?? null;
  const fileName = card ? `${card.student.name.replace(/[^\w-]+/g, "-")}-report-card.pdf` : "report-card.pdf";
  const act = async (kind: "print" | "share") => {
    if (!card) return;
    setBusy(kind);
    try {
      const doc = reportCardsDocument([card], fileName);
      if (kind === "print") await printDocument(doc);
      else await shareDocument(doc, card.student.name);
    } catch (cause) {
      Alert.alert(toFriendlyError(cause).message);
    } finally {
      setBusy(null);
    }
  };

  const frame = (children: ReactNode, footer?: ReactNode) => (
    <ScreenFrame
      title={card?.student.name ?? copy.exams.cards.row}
      meta={card && detail.data ? c.meta(detail.data.exam.name, card.totals.rankInClass) : undefined}
      titleInTopRow
      compactTitle
      backAccessibilityLabel={copy.common.back}
      backTestID="exam-card-back"
      titleTestID="exam-card-title"
      footer={footer}
      footerVariant="bar"
      onRefresh={() => void versions.refetch()}
      refreshing={versions.isRefetching}
    >
      {children}
    </ScreenFrame>
  );

  if (!scope.canReadCards) {
    return frame(<EmptyState icon="lock" title={copy.exams.deniedTitle} message={copy.exams.deniedBody} testID="exam-card-denied" />);
  }
  if (versions.isPending || detail.isPending) {
    return frame(
      <View style={styles.body} testID="exam-card-loading">
        <Skeleton height={320} />
      </View>,
    );
  }
  if (versions.isError) {
    return frame(<ErrorCard cause={versions.error} onRetry={() => void versions.refetch()} testID="exam-card-error" />);
  }
  if (!parsed.current) {
    return frame(<EmptyState icon="grade" title={copy.exams.cards.noCard} message={copy.exams.cards.noCardBody} testID="exam-card-none" />);
  }
  if (!card || !row) {
    return frame(
      <EmptyState icon="grade" title={copy.exams.cards.unreadableTitle} message={copy.exams.cards.unreadableBody} testID="exam-card-unreadable" />,
    );
  }

  const s = card.student;
  const t = card.totals;
  const klass = [s.className.replace(/^Class\s+/i, "Class "), s.sectionName].filter(Boolean).join("-");
  return frame(
    <View style={styles.body}>
      <XCard pad testID="exam-card">
        <View style={styles.sch}>
          <View style={styles.logo}>
            <ThemedText style={styles.logoText}>{card.school.name.slice(0, 1)}</ThemedText>
          </View>
          <View style={styles.grow}>
            <ThemedText style={styles.schName} numberOfLines={1}>
              {card.school.name}
            </ThemedText>
            <ThemedText style={styles.schMeta}>{[detail.data?.exam.name, card.term?.name].filter(Boolean).join(" · ")}</ThemedText>
          </View>
        </View>
        <View style={styles.who}>
          <ThemedText style={styles.whoName}>{s.name}</ThemedText>
          <ThemedText style={styles.whoMeta}>{[klass, s.rollNumber ? `roll ${s.rollNumber}` : null, s.admissionNumber].filter(Boolean).join(" · ")}</ThemedText>
        </View>
        <View style={styles.thead}>
          <ThemedText style={[styles.th, styles.grow]}>{c.subject}</ThemedText>
          <ThemedText style={[styles.th, styles.colM]}>{c.marks}</ThemedText>
          <ThemedText style={[styles.th, styles.colG]}>{c.grade}</ThemedText>
        </View>
        {card.subjects.map((sub) => (
          <View key={sub.subjectId} style={styles.tr}>
            <ThemedText style={[styles.td, styles.grow]}>{sub.subjectName}</ThemedText>
            <ThemedText style={[styles.td, styles.colM]}>
              {sub.isAbsent
                ? c.absent
                : sub.isExempted
                  ? c.exempt
                  : sub.marksObtained != null && sub.maxMarks != null
                    ? `${num(sub.marksObtained)}/${num(sub.maxMarks)}`
                    : "–"}
            </ThemedText>
            <ThemedText style={[styles.td, styles.colG]}>{sub.grade ?? ""}</ThemedText>
          </View>
        ))}
        <View style={[styles.tot, t.isPassed === false ? styles.totFail : null]}>
          <View style={styles.grow}>
            <ThemedText style={styles.totB}>
              {t.totalMarks != null && t.maxMarks != null ? `${num(t.totalMarks)}/${num(t.maxMarks)}` : (t.grade ?? "")}
            </ThemedText>
            <ThemedText style={[styles.totS, t.isPassed === false ? { color: colors.tone.critical.fg } : null]}>
              {c.rankLine(t.percentage ? num(t.percentage) : null, t.grade, t.rankInClass)}
            </ThemedText>
          </View>
          {t.isPassed !== null ? <Tag label={t.isPassed ? c.pass : c.fail} tone={t.isPassed ? "act" : "fail"} /> : null}
        </View>
        {card.attendance ? (
          <ThemedText style={styles.att}>
            {c.attendance(card.attendance.daysPresent, card.attendance.workingDays, card.attendance.percentage ? num(card.attendance.percentage) : null)}
          </ThemedText>
        ) : null}
      </XCard>
      {row.version > 1 ? (
        <ThemedText style={styles.corrected}>{c.corrected(shortRange(isoOf(row.publishedAt)?.slice(0, 10), null) ?? "", row.version)}</ThemedText>
      ) : null}
    </View>,
    <FootBar>
      <Cta title={c.print} tone="ghost" icon="print" busy={busy === "print"} onPress={() => void act("print")} testID="exam-card-print" />
      <Cta title={c.share} icon="share" busy={busy === "share"} onPress={() => void act("share")} testID="exam-card-share" />
    </FootBar>,
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.md },
  grow: { flex: 1, minWidth: 0 },
  sch: { flexDirection: "row", alignItems: "center", gap: 10, paddingBottom: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  logo: { width: 36, height: 36, borderRadius: 10, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  logoText: { color: colors.onAccent, fontFamily: fontFamily.bold, fontSize: fontSize.small },
  schName: { fontSize: fontSize.small, fontFamily: fontFamily.semibold, color: colors.ink },
  schMeta: { fontSize: fontSize.caption, color: colors.muted },
  who: { paddingTop: spacing.md, paddingBottom: 6 },
  whoName: { fontSize: fontSize.title, fontFamily: fontFamily.bold, letterSpacing: -0.3, color: colors.ink },
  whoMeta: { fontSize: fontSize.fine, color: colors.muted, marginTop: 2 },
  thead: { flexDirection: "row", paddingVertical: 6, marginTop: 6 },
  th: { fontSize: 10, fontFamily: fontFamily.semibold, textTransform: "uppercase", letterSpacing: 0.5, color: colors.muted },
  tr: { flexDirection: "row", paddingVertical: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  td: { fontSize: fontSize.small, color: colors.ink, fontVariant: ["tabular-nums"] },
  colM: { width: 90, textAlign: "right" },
  colG: { width: 50, textAlign: "right" },
  tot: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 10, padding: spacing.md, borderRadius: 14, backgroundColor: colors.accentTint },
  totFail: { backgroundColor: colors.tone.critical.bg },
  totB: { fontSize: fontSize.title, fontFamily: fontFamily.bold, letterSpacing: -0.4, color: colors.ink, fontVariant: ["tabular-nums"] },
  totS: { fontSize: fontSize.fine, color: colors.accentDeep },
  att: { fontSize: fontSize.fine, color: colors.muted, marginTop: spacing.md },
  corrected: { fontSize: fontSize.fine, color: colors.muted, textAlign: "center" },
});
