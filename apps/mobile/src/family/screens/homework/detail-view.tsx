import type { ReactNode } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { useTranslation } from "react-i18next";

import { Glyph } from "../../art";
import { SubjectIcon } from "../../art/subjects";
import { useFormat } from "../../i18n/format";
import { dayMark, needsWork, resultLabel, sendsNothing } from "../../lib/homework";
import type { PortalDetail } from "../../lib/homework";
import { Enter, Pop } from "../../motion";
import { useFamilyTheme } from "../../theme";
import type { SkyHue } from "../../theme";
import { FBox, FBoxLabel, FSkyButton, FSkyHero, FSkyNote, FSkyScreen, FSkyWord, FTap, FText } from "../../ui";
import { AddButtons, Facts, LinkedText, PageHead, Part, PhotoTiles } from "./shared";
import type { Photo } from "./shared";
import type { Page } from "./use-send-photos";
import { useHomeworkWords } from "./use-words";

/** The work being put together on the page: null when it is not being sent or changed. */
export type Draft = {
  pages: readonly Page[];
  text: string;
  typing: boolean;
  onAdd: (source: "camera" | "library") => void;
  onType: () => void;
  onText: (text: string) => void;
  onRemove: (key: string) => void;
  onRetry: (key: string) => void;
  onSend: () => void;
  sending: boolean;
  /** What went wrong, already in words. */
  problem: string | null;
};

const photoOf = (file: PortalDetail["files"][number]): Photo => ({ id: file.id, url: file.url, thumb: file.thumbUrl ?? file.url });

/**
 * One homework, drawn: what to do, then the work itself, with the one thing
 * to press at the foot. Work is added, sent and changed on this page. It has
 * no queries of its own, so the preview can show every situation.
 */
export function HomeworkDetailView({
  data,
  now,
  ready,
  finished,
  next,
  draft,
  busy,
  problem,
  onDone,
  onUndo,
  onReady,
  onQuiz,
  onChange,
  onQuestions,
  onNext,
  onBack,
  notice,
  onRefresh,
  refreshing,
}: {
  data: PortalDetail;
  now: Date;
  /** Ticked on this phone, for work that sends nothing back. */
  ready: boolean;
  /** Just finished here: the foot leads on instead. */
  finished: boolean;
  next: { title: string } | null;
  draft: Draft | null;
  busy: boolean;
  problem: string | null;
  onDone: () => void;
  onUndo: () => void;
  onReady: () => void;
  onQuiz: () => void;
  onChange: () => void;
  onQuestions: () => void;
  onNext: () => void;
  onBack: () => void;
  notice?: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
}) {
  const { t } = useTranslation("homework");
  const { t: tc } = useTranslation();
  const format = useFormat();
  const { sky } = useFamilyTheme();
  const words = useHomeworkWords(now);
  const { word } = data;
  const name = data.teacherName;
  const open = word === "to_do" || word === "redo";
  const mark = dayMark({ ...data, ready }, now);
  const closed = new Date(data.closeAt).getTime() <= now.getTime();
  const quizDone = data.quiz?.attemptStatus === "submitted" || data.quiz?.attemptStatus === "graded";

  // Handed in, but the teacher keeps the score, now or for good: there is no result to open.
  const scoreHidden = quizDone && (data.quiz?.showScore === "never" || (data.quiz?.showScore === "after_close" && !closed));

  const hue: SkyHue =
    word === "missed"
      ? "red"
      : mark === "care" || (word === "checked" && needsWork(data))
        ? "orange"
        : (word === "checked" && data.checkStatus !== "absent") || ready || (word === "sent" && data.comesBack === "tick")
          ? "green"
          : "blue";

  const line = (): string => {
    if (scoreHidden) return t(`quiz.${SCORE_RULE[data.quiz!.showScore]}`);
    if (ready && word === "to_do") return t(data.comesBack === "brought" ? "detail.line.ready" : "detail.line.done");
    switch (word) {
      case "to_do":
        return mark === "care"
          ? t(data.comesBack === "sent" ? "detail.line.late" : "detail.line.lateDo", { when: words.until(data.closeAt) })
          : t("detail.line.open", { subject: data.subjectName, name });
      case "redo":
        return t("detail.line.redo", { name });
      case "missed":
        return data.checkStatus === "not_done" ? t("detail.line.notDone", { name }) : t("detail.line.missed");
      case "checked":
        return data.checkStatus === "incomplete" ? t("detail.line.incomplete", { name }) : data.checkStatus === "absent" ? t("detail.line.absent") : t("detail.line.checked", { name });
      case "with_teacher":
        return t("detail.line.with_teacher", { name });
      case "over":
        return t("detail.line.over", { subject: data.subjectName, name });
      default:
        if (data.comesBack === "tick") return t("detail.line.done");
        if (data.comesBack === "questions") return t("detail.line.handedIn", { name });
        return t(word === "late" ? "detail.line.sentLate" : "detail.line.sent", { name });
    }
  };

  const facts = [
    { label: t("detail.due"), value: words.when(data.dueAt) },
    open && data.estimatedMinutes ? { label: t("detail.takes"), value: format.duration(data.estimatedMinutes) } : null,
    data.quiz && !quizDone ? { label: t("detail.questionCount"), value: String(data.quiz.questionCount) } : null,
    data.maxMarks && word !== "checked" ? { label: t("detail.marks"), value: format.marks(data.maxMarks) } : null,
  ].filter((fact) => fact !== null);

  const { submission } = data;
  const sent = submission && (submission.files.length > 0 || submission.bodyText) ? submission : null;
  const nothing = sendsNothing(data) && word === "to_do";

  // ---- The foot

  const dock = (() => {
    if (finished) {
      return (
        <>
          {word === "sent" && data.canUntick ? (
            <FSkyButton testID="homework-undo" look="soft" label={t("detail.undo")} loading={busy} onPress={onUndo} />
          ) : ready && nothing ? (
            <FSkyButton testID="homework-undo" look="soft" label={t("detail.undo")} onPress={onReady} />
          ) : null}
          <FSkyButton testID="homework-next" label={next ? t("detail.next", { title: next.title }) : t("detail.toList")} onPress={onNext} style={styles.grow} />
        </>
      );
    }
    if (draft) {
      const count = draft.pages.length;
      if (count === 0 && !draft.text.trim()) return null;
      const uploading = draft.pages.some((p) => p.status === "uploading");
      const failed = draft.pages.some((p) => p.status === "failed");
      return (
        <FSkyButton
          testID="homework-send"
          label={uploading ? t("send.uploading") : count > 0 ? t("send.photos", { count }) : t("send.answer")}
          disabled={uploading || failed}
          loading={draft.sending}
          onPress={draft.onSend}
          style={styles.grow}
        />
      );
    }
    if (data.comesBack === "tick") {
      if (word === "to_do" && !closed) {
        return <FSkyButton testID="homework-done" icon="tick" label={t(data.kind === "reading" ? "detail.readIt" : "detail.didIt")} loading={busy} onPress={onDone} style={styles.grow} />;
      }
      return data.canUntick ? <FSkyButton testID="homework-undo" look="soft" label={t("detail.undo")} loading={busy} onPress={onUndo} style={styles.grow} /> : null;
    }
    if (data.comesBack === "questions") {
      if (scoreHidden) return null;
      if (quizDone) return <FSkyButton testID="homework-quiz-result" label={t("quiz.seeResult")} onPress={onQuiz} style={styles.grow} />;
      if (closed || !open) return null;
      return <FSkyButton testID="homework-quiz-start" label={t(data.quiz?.attemptStatus === "in_progress" ? "quiz.resume" : "quiz.start")} onPress={onQuiz} style={styles.grow} />;
    }
    if (nothing) {
      return ready ? (
        <FSkyButton testID="homework-undo" look="soft" label={t("detail.undo")} onPress={onReady} style={styles.grow} />
      ) : (
        <FSkyButton testID="homework-ready" icon="tick" label={t(data.comesBack === "brought" ? "detail.itsReady" : data.kind === "reading" ? "detail.readIt" : "detail.didIt")} onPress={onReady} style={styles.grow} />
      );
    }
    return null;
  })();

  return (
    <FSkyScreen
      testID="family-homework-detail"
      hue={hue}
      onRefresh={onRefresh}
      refreshing={refreshing}
      dock={dock}
      top={
        <View>
          <PageHead title={t(`kind.${data.kind}`)} onBack={onBack} />
          {notice}
          <FSkyHero compact art={<ResultTile data={data} hue={hue} />}>
            <FSkyWord title testID="homework-title">
              {data.title}
            </FSkyWord>
            <FSkyNote>{line()}</FSkyNote>
          </FSkyHero>
        </View>
      }
    >
      <FBox style={styles.card}>
        <Facts facts={facts} />
        {data.note ? (
          <Part label={word === "redo" ? t("detail.fix") : t("detail.wrote", { name })}>
            <FText testID="homework-note" variant="skyRow" tint={sky.ink} selectable>
              {data.note}
            </FText>
          </Part>
        ) : null}
        {data.book ? (
          <Part label={t("detail.book")}>
            <FText variant="skyRow" tint={sky.ink} selectable>
              {data.book}
            </FText>
          </Part>
        ) : null}
        {data.details || data.files.length > 0 ? (
          <Part label={t("detail.do")}>
            {data.details ? <LinkedText>{data.details}</LinkedText> : null}
            <PhotoTiles photos={data.files.map(photoOf)} />
          </Part>
        ) : null}
        {sendsNothing(data) && open ? (
          <View style={[styles.quiet, { borderColor: sky.line }]}>
            <FText variant="skyNote" tint={sky.soft}>
              {data.comesBack === "brought" ? t("detail.bring", { name }) : t("detail.nothing")}
            </FText>
          </View>
        ) : null}
        {data.quiz && open && !quizDone && !closed ? (
          <View style={[styles.quiet, styles.rules, { borderColor: sky.line }]}>
            {(["ruleOne", "ruleSkip", SCORE_RULE[data.quiz.showScore]] as const).map((rule) => (
              <View key={rule} style={styles.rule}>
                <View style={[styles.bullet, { backgroundColor: sky.button.blue.bg, borderRadius: sky.homework.dotRadius }]} />
                <FText variant="skyRow" tint={sky.ink} style={styles.grow}>
                  {t(`quiz.${rule}`)}
                </FText>
              </View>
            ))}
          </View>
        ) : null}
      </FBox>
      {problem ? <Problem text={problem} /> : null}

      {draft ? <DraftCard draft={draft} /> : null}

      {sent && (!draft || word === "redo") ? (
        <>
          <FBoxLabel title={t(word === "redo" ? "detail.sentBefore" : "detail.sentWork")} note={words.when(sent.submittedAt)} />
          <FBox testID="homework-sent" style={styles.work}>
            {sent.bodyText ? <LinkedText>{sent.bodyText}</LinkedText> : null}
            <PhotoTiles numbered photos={sent.files.map(photoOf)} />
          </FBox>
          {!draft && data.canSend ? <FSkyButton testID="homework-change" look="soft" label={t("detail.change")} onPress={onChange} style={styles.under} /> : null}
        </>
      ) : null}

      <FTap testID="homework-questions" onPress={onQuestions} scaleTo={0.985} style={styles.under}>
        <FBox style={styles.questions}>
          <Glyph name="chat" size={24} weight={2} color={sky.hue[hue].fg} />
          <View style={styles.grow}>
            <FText variant="skyRowStrong" tint={sky.ink}>
              {t("detail.questions")}
            </FText>
            <FText variant={data.newReplies > 0 ? "skyNoteStrong" : "skyNote"} tint={data.newReplies > 0 ? sky.button.soft.fg : sky.soft} numberOfLines={1}>
              {data.newReplies > 0 ? t("row.replied", { name }) : t("detail.askHere")}
            </FText>
          </View>
          <Glyph name="right" size={18} color={sky.soft} />
        </FBox>
      </FTap>
      {/* Read out what the foot just became. */}
      <View accessibilityLiveRegion="polite" accessible={finished} accessibilityLabel={finished ? tc("done") : undefined} />
    </FSkyScreen>
  );
}

const SCORE_RULE = { after_submit: "ruleScore", after_close: "ruleScoreClose", never: "ruleScoreNever" } as const;

/** The mark once there is one, else the subject. */
function ResultTile({ data, hue }: { data: PortalDetail; hue: SkyHue }) {
  const { t } = useTranslation("homework");
  const { sky } = useFamilyTheme();
  const result = data.word === "checked" ? resultLabel(data) : null;
  const look = { backgroundColor: sky.white, borderRadius: sky.card.radius };
  if (!result) {
    return (
      <View style={[styles.tile, look]}>
        <SubjectIcon name={data.subjectName} size={64} />
      </View>
    );
  }
  const words = "remark" in result;
  const text = words ? t(`remark.${result.remark}`) : result.value;
  return (
    <Pop replayKey={data.studentAssignmentId}>
      <View accessible testID="homework-result" style={[styles.tile, words || text.length > 4 ? styles.wide : null, look]}>
        <FText variant={words ? "skyHeading" : text.length > 4 ? "skyTitle" : "skyWordSmall"} tint={sky.hue[hue].fg} align="center" allowFontScaling={false}>
          {text}
        </FText>
        {!words && data.gradingMode === "marks" && data.maxMarks ? (
          <FText variant="skySmall" tint={sky.soft} allowFontScaling={false}>
            {t("detail.outOf", { max: result.unit?.slice(1) ?? "" })}
          </FText>
        ) : null}
      </View>
    </Pop>
  );
}

function DraftCard({ draft }: { draft: Draft }) {
  const { t } = useTranslation("homework");
  const theme = useFamilyTheme();
  const { sky } = theme;
  const { field } = sky.homework;
  const some = draft.pages.length > 0 || draft.typing;
  return (
    <>
      <FBoxLabel title={t("detail.work")} />
      <FBox testID="homework-work" style={styles.work}>
        <PhotoTiles
          numbered
          photos={draft.pages.map((p) => ({ id: p.key, url: p.uri, thumb: p.uri, status: p.status }))}
          onRemove={draft.onRemove}
          onRetry={draft.onRetry}
        />
        {draft.typing ? (
          <TextInput
            testID="homework-typed"
            value={draft.text}
            onChangeText={draft.onText}
            multiline
            autoFocus={!draft.text}
            maxLength={10000}
            accessibilityLabel={t("send.typeLabel")}
            placeholder={t("send.typeHint")}
            placeholderTextColor={field.placeholder}
            style={[theme.text("skyRow"), styles.field, { color: sky.ink, backgroundColor: field.bg, borderRadius: field.radius }]}
          />
        ) : null}
        <AddButtons
          low={some}
          buttons={[
            { key: "camera", label: t("send.camera"), icon: "camera" as const, onPress: () => draft.onAdd("camera") },
            { key: "gallery", label: t("send.gallery"), icon: "picture" as const, onPress: () => draft.onAdd("library") },
            ...(draft.typing ? [] : [{ key: "type", label: t("send.type"), icon: "type" as const, onPress: draft.onType }]),
          ]}
        />
        {draft.problem ? <Problem text={draft.problem} inside /> : null}
      </FBox>
    </>
  );
}

function Problem({ text, inside = false }: { text: string; inside?: boolean }) {
  const { sky } = useFamilyTheme();
  return (
    <Enter style={inside ? null : styles.problem}>
      <FText testID="homework-problem" variant="skyNoteStrong" tint={sky.hue.red.fg} accessibilityLiveRegion="polite">
        {text}
      </FText>
    </Enter>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  tile: { width: 88, height: 88, alignItems: "center", justifyContent: "center", borderCurve: "continuous" },
  wide: { width: 116, paddingHorizontal: 8 },
  card: { paddingHorizontal: 20, paddingVertical: 3 },
  quiet: { borderTopWidth: 1, paddingVertical: 15 },
  rules: { gap: 9 },
  rule: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  bullet: { width: 7, height: 7, marginTop: 9 },
  work: { gap: 14, padding: 16 },
  field: { minHeight: 112, paddingHorizontal: 16, paddingVertical: 13, textAlignVertical: "top" },
  under: { marginTop: 12 },
  problem: { paddingHorizontal: 8, paddingTop: 12 },
  questions: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 20, paddingVertical: 15 },
});
