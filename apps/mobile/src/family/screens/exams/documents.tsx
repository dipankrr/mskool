import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { useTranslation } from "react-i18next";

import { Crest, NoPhoto } from "../../art/exams";
import { useFormat } from "../../i18n/format";
import { endTime, oneRoom } from "../../lib/exams";
import { useFamilyTheme } from "../../theme";
import type { SkyHue } from "../../theme";
import { FBoxLabel, FSkyButton, FText } from "../../ui";
import { gradeOnly, mixedFull } from "./result";
import type { Child, Paper, Published } from "./types";

export type DownloadState = { busy: boolean; failed: boolean; onPress: () => void };

/** A printed card on the page: the school at its head, and Download under it. */
function Document({ title, heading, child, hue, testID, download, children }: { title: string; heading: string; child: Child; hue: SkyHue; testID: string; download?: DownloadState; children: ReactNode }) {
  const { t } = useTranslation("exams");
  const { sky } = useFamilyTheme();
  const color = sky.hue[hue].top;
  return (
    <>
      <FBoxLabel title={title} />
      <View testID={testID} style={[styles.paper, { borderRadius: sky.exams.paper.radius, backgroundColor: sky.white, boxShadow: sky.card.shadow }]}>
        <View style={[styles.stripe, { height: sky.exams.paper.bar, backgroundColor: color }]} />
        <View style={styles.school}>
          {child.schoolLogo ? <Image source={{ uri: child.schoolLogo }} cachePolicy="disk" contentFit="contain" style={styles.logo} /> : <Crest color={color} />}
          <View style={styles.grow}>
            <FText variant="skyRowStrong" tint={sky.ink} numberOfLines={2}>
              {child.schoolName}
            </FText>
            <FText variant="skySmall" tint={sky.soft} numberOfLines={2}>
              {heading}
            </FText>
          </View>
        </View>
        {children}
      </View>
      {download ? (
        <>
          <FSkyButton testID={`${testID}-download`} look="soft" icon="download" label={t("download.button")} loading={download.busy} onPress={download.onPress} style={styles.download} />
          {download.failed ? (
            <FText variant="skyNote" tint={sky.hue.red.fg} align="center" accessibilityLiveRegion="polite" style={styles.failed}>
              {t("download.failed")}
            </FText>
          ) : null}
        </>
      ) : null}
    </>
  );
}

function Field({ label, value, tint, wide = false, firm = false }: { label: string; value: string; tint?: string; wide?: boolean; /** Keeps its width; the name gives way instead. */ firm?: boolean }) {
  const { sky } = useFamilyTheme();
  return (
    <View accessible style={wide ? styles.nameField : firm ? undefined : styles.field}>
      <FText variant="skySmall" tint={sky.soft} numberOfLines={1} maxFontSizeMultiplier={1.2}>
        {label}
      </FText>
      <FText variant="skyNoteStrong" tint={tint ?? sky.ink} numberOfLines={2} maxFontSizeMultiplier={1.2}>
        {value}
      </FText>
    </View>
  );
}

export function ReportCard({ result, child, download }: { result: Published; child: Child; download?: DownloadState }) {
  const { t } = useTranslation("exams");
  const { sky } = useFamilyTheme();
  const format = useFormat();
  const marked = result.subjects.filter((s) => !gradeOnly(s));
  const graded = result.subjects.filter(gradeOnly);
  const showHighest = marked.some((s) => s.classHighest !== null);
  const showGrade = marked.some((s) => s.grade !== null) || (result.grade !== null && marked.length > 0);
  const mixed = mixedFull(marked);

  const outcomes = ["promoted", "passed", "promoted_needs_support", "re_exam", "compartment", "not_promoted", "not_promoted_attendance"] as const;
  const final = outcomes.find((o) => o === result.outcome);
  const outcome = final ? t(`report.outcome.${final}`) : result.passed === null ? null : t(result.passed ? "report.outcome.passed" : "report.outcome.notPassed");

  const cell = (text: string, width: "mark" | "wideMark" | "grade", tint: string, strong = false) => (
    <FText variant={strong ? "skyNoteStrong" : "skyNote"} tint={tint} tabular align="right" numberOfLines={1} maxFontSizeMultiplier={1.15} style={styles[width]}>
      {text}
    </FText>
  );
  const head = (text: string, width: "mark" | "wideMark" | "grade") => (
    <FText variant="skySmall" tint={sky.soft} align="right" numberOfLines={1} maxFontSizeMultiplier={1.1} style={styles[width]}>
      {text}
    </FText>
  );
  const markWidth = mixed ? "wideMark" : "mark";
  const markText = (marks: string, full: string | null) => (mixed && full !== null ? `${format.marks(marks)}${t("outOf", { full: format.marks(full) })}` : format.marks(marks));
  const { paper } = sky.exams;

  return (
    <Document title={t("report.title")} heading={t("report.heading", { name: result.label, session: child.session })} child={child} hue="blue" testID="exams-report" download={download}>
      <View style={[styles.who, { borderColor: sky.line }]}>
        <Field wide label={t("report.name")} value={child.name} />
        <Field label={t("report.class")} value={child.className} />
        {child.rollNumber ? <Field firm label={t("report.roll")} value={child.rollNumber} /> : null}
        {child.admissionNumber ? <Field firm label={t("report.admission")} value={child.admissionNumber} /> : null}
      </View>

      {marked.length > 0 ? (
        <View style={styles.table}>
          <View style={[styles.line, { borderColor: sky.line }]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <FText variant="skySmall" tint={sky.soft} maxFontSizeMultiplier={1.1} style={styles.grow}>
              {t("report.subject")}
            </FText>
            {showHighest ? head(t("subject.highest"), "mark") : null}
            {head(t("subject.marks"), markWidth)}
            {showGrade ? head(t("subject.grade"), "grade") : null}
          </View>
          {marked.map((s) => (
            <View key={s.subjectId} accessible style={[styles.line, { borderColor: sky.line }]}>
              <FText variant="skyNote" tint={sky.ink} numberOfLines={2} maxFontSizeMultiplier={1.2} style={styles.grow}>
                {s.name}
              </FText>
              {showHighest ? cell(s.classHighest === null ? t("subject.none") : format.marks(s.classHighest), "mark", sky.soft) : null}
              {cell(
                s.absent ? t("subject.absentShort") : s.marks === null ? t("subject.none") : markText(s.marks, s.fullMarks),
                markWidth,
                s.passed === false ? sky.hue.red.fg : sky.ink,
                true,
              )}
              {showGrade ? cell(s.grade ?? t("subject.none"), "grade", sky.ink) : null}
            </View>
          ))}
          {result.total !== null ? (
            <View accessible style={[styles.totalLine, { borderRadius: paper.totalRadius, backgroundColor: paper.totalBg }]}>
              <FText variant="skyNoteStrong" tint={sky.ink} maxFontSizeMultiplier={1.2} style={styles.grow}>
                {t("subject.total")}
              </FText>
              {showHighest ? cell(result.classHighest === null ? t("subject.none") : format.marks(result.classHighest), "mark", sky.ink, true) : null}
              {cell(markText(result.total, result.fullMarks), markWidth, sky.ink, true)}
              {showGrade ? cell(result.grade ?? t("subject.none"), "grade", sky.ink, true) : null}
            </View>
          ) : null}
        </View>
      ) : null}
      {graded.length > 0 ? (
        <View>
          {graded.map((s) => (
            <View key={s.subjectId} accessible style={[styles.line, { borderColor: sky.line }]}>
              <FText variant="skyNote" tint={sky.ink} numberOfLines={2} maxFontSizeMultiplier={1.2} style={styles.grow}>
                {s.name}
              </FText>
              {cell(s.grade ?? t("subject.none"), "grade", sky.ink, true)}
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.summary}>
        {outcome ? <Field label={t("report.result")} value={outcome} tint={result.passed ? sky.exams.passed : undefined} /> : null}
        {result.percent !== null ? <Field label={t("report.percent")} value={format.percent(result.percent, 2)} /> : null}
        {result.rank ? <Field label={t("report.rank")} value={format.ordinal(result.rank.place)} /> : null}
        {result.attendance ? <Field label={t("report.attendance")} value={t("report.attended", { attended: result.attendance.attended, working: result.attendance.working })} /> : null}
      </View>

      {result.attendance?.since ? (
        <FText variant="skySmall" tint={sky.soft} style={styles.small}>
          {t("report.attendanceSince", { date: format.date(result.attendance.since) })}
        </FText>
      ) : null}
      {result.gradeKey.length > 0 && (showGrade || graded.length > 0) ? (
        <View style={styles.key}>
          {result.gradeKey.map((band) => (
            <FText key={band.label} variant="skySmall" tint={sky.soft} maxFontSizeMultiplier={1.1}>
              {t("report.band", { label: band.label, min: format.marks(band.min) })}
            </FText>
          ))}
        </View>
      ) : null}
    </Document>
  );
}

export function AdmitCard({ name, papers, child, hue, download }: { name: string; papers: readonly Paper[]; child: Child; hue: SkyHue; download?: DownloadState }) {
  const { t } = useTranslation("exams");
  const { sky } = useFamilyTheme();
  const format = useFormat();
  const room = oneRoom(papers);
  const { paper } = sky.exams;
  return (
    <Document title={t("admit.title")} heading={t("report.heading", { name, session: child.session })} child={child} hue={hue} testID="exams-admit" download={download}>
      <View style={[styles.pass, { borderColor: sky.line }]}>
        <View style={[styles.photo, { borderRadius: paper.photoRadius, backgroundColor: paper.photoBg }]}>
          <NoPhoto />
          {child.photo ? <Image source={{ uri: child.photo }} cachePolicy="disk" contentFit="cover" style={StyleSheet.absoluteFill} /> : null}
        </View>
        <View style={styles.passFields}>
          <View style={styles.full}>
            <Field label={t("report.name")} value={child.name} />
          </View>
          <Half label={t("report.class")} value={child.className} />
          {child.rollNumber ? <Half label={t("report.roll")} value={child.rollNumber} /> : null}
          {child.admissionNumber ? <Half label={t("report.admission")} value={child.admissionNumber} /> : null}
          {room ? <Half label={t("admit.room")} value={room} /> : null}
        </View>
      </View>
      <View style={[styles.timetable, { borderColor: sky.line }]}>
        <View style={[styles.line, { borderColor: sky.line }]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <FText variant="skySmall" tint={sky.soft} style={styles.day}>
            {t("admit.date")}
          </FText>
          <FText variant="skySmall" tint={sky.soft} style={styles.grow}>
            {t("report.subject")}
          </FText>
          <FText variant="skySmall" tint={sky.soft}>
            {t("admit.time")}
          </FText>
        </View>
        {papers.map((p, i) => (
          <View key={`${p.examDate}-${p.startTime}-${p.subjectName}`} accessible style={[styles.line, i < papers.length - 1 ? { borderColor: sky.line } : styles.last]}>
            <FText variant="skyNote" tint={sky.ink} numberOfLines={1} maxFontSizeMultiplier={1.1} style={styles.day}>
              {format.date(p.examDate)}
            </FText>
            <FText variant="skyNoteStrong" tint={sky.ink} numberOfLines={2} maxFontSizeMultiplier={1.1} style={styles.grow}>
              {p.subjectName}
            </FText>
            <FText variant="skySmall" tint={sky.ink} align="right" maxFontSizeMultiplier={1.1}>
              {format.timeRange(p.startTime, endTime(p.startTime, p.durationMinutes))}
            </FText>
          </View>
        ))}
      </View>
    </Document>
  );
}

function Half(props: { label: string; value: string }) {
  return (
    <View style={styles.half}>
      <Field {...props} />
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  paper: { paddingHorizontal: 16, paddingTop: 18, paddingBottom: 16, overflow: "hidden", borderCurve: "continuous" },
  stripe: { position: "absolute", left: 0, right: 0, top: 0 },
  school: { flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 4, paddingBottom: 14 },
  logo: { width: 42, height: 42 },
  who: { flexDirection: "row", gap: 16, paddingVertical: 11, borderTopWidth: 1, borderBottomWidth: 1 },
  nameField: { flex: 1, minWidth: 96 },
  field: { flexShrink: 1 },
  table: { marginTop: 6 },
  line: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 38, paddingVertical: 4, borderBottomWidth: 1 },
  last: { borderBottomWidth: 0 },
  totalLine: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 38, marginHorizontal: -10, paddingHorizontal: 10 },
  mark: { width: 58 },
  wideMark: { width: 76 },
  grade: { width: 48 },
  summary: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: 14, rowGap: 10, paddingTop: 12 },
  small: { marginTop: 11 },
  key: { flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 2, marginTop: 11 },
  download: { marginTop: 10 },
  failed: { marginTop: 8 },
  pass: { flexDirection: "row", gap: 16, paddingTop: 14, borderTopWidth: 1 },
  photo: { width: 84, height: 100, overflow: "hidden" },
  passFields: { flex: 1, minWidth: 0, flexDirection: "row", flexWrap: "wrap", rowGap: 6 },
  full: { width: "100%" },
  half: { width: "50%", paddingRight: 8 },
  timetable: { marginTop: 14, borderTopWidth: 1 },
  day: { width: 54 },
});
