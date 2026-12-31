import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { useConnection } from "../../../lib/connection";
import { todayIso } from "../../../lib/format";
import { trpc } from "../../../lib/trpc";
import { useFamilyChild } from "../../child-context";
import { examEntries, firstEntry } from "../../lib/exams";
import { Glyph } from "../../art";
import { useFamilyTheme } from "../../theme";
import { FBox, FSkeleton, FSkyEmpty, FSkyError, FSkyScreen, FTap, FText, useFamilyTabBarSpace } from "../../ui";
import type { Tab } from "./types";
import { useExamDocument } from "./use-exam-document";
import { useSeenResults } from "./use-seen-results";
import { ExamsView, hasPapers } from "./view";

function clockNow(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

/** The Exams tab. */
export function FamilyExams() {
  return <Exams space={useFamilyTabBarSpace()} />;
}

type Picked = { studentId: string; key: string; tab: Tab };

/**
 * Family Exams: date sheets and published results in one place. Results come
 * from the cards the school has published, never from live marks (hard rule 8),
 * and a held one says only that it is held.
 */
export function Exams({ examId, onBack, space = 0 }: { examId?: string; onBack?: () => void; space?: number }) {
  const { t } = useTranslation("exams");
  const { t: tc } = useTranslation();
  const { sky } = useFamilyTheme();
  const { child, children } = useFamilyChild();
  const studentId = child?.studentId ?? "";
  const enabled = studentId.length > 0;

  const connected = useConnection() === "ok";
  const list = trpc.portalExam.schedule.list.useQuery({ studentId }, { enabled });
  const results = trpc.portalExam.results.session.useQuery({ studentId }, { enabled });
  const { seen, ready, markSeen } = useSeenResults(studentId);
  const documents = useExamDocument(studentId);

  // The family's own pick belongs to one child; another child starts afresh.
  const [picked, setPicked] = useState<Picked | null>(null);
  const mine = picked?.studentId === studentId ? picked : null;

  const today = todayIso();
  const loaded = list.data && results.data && ready ? { exams: list.data, session: results.data } : null;
  const entries = loaded ? examEntries(loaded.exams, loaded.session.results) : [];
  const wanted = mine?.key ?? examId;
  const entry = entries.find((e) => e.key === wanted) ?? (examId && !mine ? null : firstEntry(entries, seen, today));
  const tab = mine?.tab ?? "results";

  const exam = entry && hasPapers(entry) && (entry.result === null || tab === "dates") ? entry.exam : null;
  const sheet = trpc.portalExam.schedule.detail.useQuery({ studentId, examId: exam?.id ?? "" }, { enabled: enabled && exam !== null });

  const failed = list.isError || results.isError;
  const refresh = () => {
    void list.refetch();
    void results.refetch();
    if (exam) void sheet.refetch();
  };
  const refreshing = list.isRefetching || results.isRefetching;

  if (!loaded || !entry || !child) {
    const broken = failed && !loaded;
    return (
      <FSkyScreen
        testID="family-exams-loading"
        hue="blue"
        bottomSpace={space}
        onRefresh={broken || loaded ? refresh : undefined}
        refreshing={refreshing}
        top={
          <View style={[styles.top, loaded || broken ? null : styles.loadingTop]}>
            {onBack ? (
              <FTap testID="exams-back" label={t("back")} onPress={onBack} style={styles.back}>
                <Glyph name="left" color={sky.white} />
              </FTap>
            ) : null}
            <FText variant="skyTitle" tint={sky.white} accessibilityRole="header" style={styles.grow}>
              {t("title")}
            </FText>
          </View>
        }
      >
        {broken ? (
          <FSkyError cause={list.error ?? results.error} onRetry={refresh} />
        ) : loaded ? (
          examId ? (
            <FSkyEmpty testID="exams-gone" title={tc("gone.title")} body={tc("gone.body")} />
          ) : (
            <FSkyEmpty testID="exams-none" title={t("none.title")} body={t("none.body")} />
          )
        ) : (
          <FBox style={styles.loading}>
            <FSkeleton onSky height={230} radius="md" />
            <FSkeleton onSky height={64} radius="sm" />
          </FBox>
        )}
      </FSkyScreen>
    );
  }

  const { student, academicYear } = loaded.session;
  const keep = (next: Partial<Picked>) => setPicked({ studentId, key: entry.key, tab, ...next });
  const offline = !connected || failed || (sheet.isError && sheet.data !== undefined);

  return (
    <ExamsView
      key={studentId}
      entries={entries}
      entry={entry}
      onPick={(key) => keep({ key, tab: "results" })}
      tab={tab}
      onTab={(next) => keep({ tab: next })}
      papers={exam ? sheet.data?.papers : undefined}
      papersSlot={
        sheet.isError ? (
          <FSkyError cause={sheet.error} onRetry={() => void sheet.refetch()} />
        ) : (
          <FBox style={styles.loading}>
            <FSkeleton onSky height={230} radius="md" />
          </FBox>
        )
      }
      seen={seen}
      onOpenResult={(cardId) => {
        // Stay on this exam: once seen, it may no longer be the one that opens first.
        keep({});
        markSeen(cardId);
      }}
      now={{ today, clock: clockNow() }}
      child={{
        name: student.name,
        photo: child.photo?.url ?? null,
        className: student.sectionName ? t("report.classSection", { className: student.className, section: student.sectionName }) : student.className,
        rollNumber: student.rollNumber,
        admissionNumber: student.admissionNumber,
        schoolName: child.schoolName,
        schoolLogo: child.schoolLogo?.url ?? null,
        session: academicYear.name,
      }}
      label={children.length > 1 ? child.firstName : null}
      reportDownload={entry.result?.state === "published" ? documents("report", entry.result.id) : undefined}
      admitDownload={exam ? documents("admit", exam.id) : undefined}
      onBack={onBack}
      notice={
        offline ? (
          <FText variant="skyNoteStrong" tint={sky.white} align="center" style={styles.offline}>
            {tc("offline")}
          </FText>
        ) : undefined
      }
      onRefresh={refresh}
      refreshing={refreshing}
      bottomSpace={space}
    />
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  top: { flexDirection: "row", alignItems: "center", minHeight: 48, paddingHorizontal: 4, marginBottom: 14 },
  loadingTop: { alignItems: "flex-start", minHeight: 206 },
  back: { width: 44, height: 44, marginLeft: -12, alignItems: "center", justifyContent: "center" },
  loading: { padding: 16, gap: 16 },
  offline: { marginTop: 10 },
});
