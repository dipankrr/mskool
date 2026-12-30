import { useState } from "react";
import { Platform, StyleSheet, TextInput, View } from "react-native";
import { Image } from "expo-image";
import { useTranslation } from "react-i18next";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { Glyph } from "../../art";
import { Trophy } from "../../art/homework";
import { SubjectIcon } from "../../art/subjects";
import { useFormat } from "../../i18n/format";
import { answerText, isAnswered, quizScore, typedNumber } from "../../lib/quiz";
import type { QuizQuestion } from "../../lib/quiz";
import { Enter, Pop, useCountUp } from "../../motion";
import { useFamilyTheme } from "../../theme";
import { FBox, FSheet, FSkyButton, FSkyHero, FSkyNote, FSkyScreen, FSkyWord, FTap, FText } from "../../ui";
import { PageHead } from "./shared";

export type QuizResult = NonNullable<inferRouterOutputs<AppRouter>["portalHomework"]["attempts"]["result"]>;

/** Options this short stand two to a row. */
const SHORT = 16;
/** A trophy is for a good score only. */
const GOOD = 0.6;

const optionIds = (value: unknown): number[] => {
  const ids = (value as { option_ids?: unknown } | null)?.option_ids;
  return Array.isArray(ids) ? (ids as number[]) : [];
};

/** Taking the quiz: one question at a time, any order, each answer kept as it is given. */
export function QuizTakingView({
  questions,
  answerOf,
  onAnswer,
  onLeave,
  saveFailed,
  submitting,
  submitFailed,
  onSubmit,
  onClose,
  start,
  ask = false,
}: {
  questions: readonly QuizQuestion[];
  answerOf: (question: QuizQuestion) => unknown;
  /** `keep` false while still typing; `onLeave` then saves it. */
  onAnswer: (question: QuizQuestion, value: unknown, keep: boolean) => void;
  onLeave: (question: QuizQuestion) => void;
  saveFailed: boolean;
  submitting: boolean;
  submitFailed: boolean;
  onSubmit: () => void;
  onClose: () => void;
  /** Where to open; the first question without an answer when left out. */
  start?: number;
  /** The preview opens on the hand-in sheet. */
  ask?: boolean;
}) {
  const { t } = useTranslation("homework");
  const theme = useFamilyTheme();
  const { sky } = theme;
  const c = sky.homework;
  const format = useFormat();
  const done = (q: QuizQuestion) => isAnswered(q.questionType, answerOf(q));
  const [index, setIndex] = useState(() => start ?? Math.max(0, questions.findIndex((q) => !done(q))));
  const [confirm, setConfirm] = useState(ask);
  // A number half typed ("1.") is not a number yet, so the field keeps its own words.
  const [typed, setTyped] = useState<Record<string, string>>({});

  const q = questions[index];
  if (!q) return null;
  const value = answerOf(q);
  const gaps = questions.filter((one) => !done(one)).length;
  const last = index === questions.length - 1;
  const go = (to: number) => {
    onLeave(q);
    setIndex(to);
  };
  const marks = t("quiz.marks", { count: Number(q.marks), marks: format.marks(q.marks) });
  const many = q.questionType === "mcq_multi";
  const choice = many || q.questionType === "mcq_single";
  const options = choice
    ? (q.options ?? []).map((o) => ({ key: String(o.id), text: o.text, image: o.image?.thumbUrl ?? o.image?.url ?? null, value: o.id }))
    : [];
  const picked = optionIds(value);
  const pairs = options.every((o) => o.text.length <= SHORT);
  const long = q.questionType === "long_answer";
  const number = q.questionType === "numeric";
  const text = number || long || q.questionType === "fill_blank" || q.questionType === "short_answer";

  return (
    <>
      <FSkyScreen
        testID="family-homework-quiz"
        hue="blue"
        top={
          <View style={styles.top}>
            <PageHead
              icon="close"
              title={t("quiz.of", { n: index + 1, total: questions.length })}
              onBack={() => {
                onLeave(q);
                onClose();
              }}
            />
            <View style={styles.bars}>
              {questions.map((one, i) => (
                <FTap key={one.id} label={t("quiz.of", { n: i + 1, total: questions.length })} state={{ selected: i === index }} onPress={() => go(i)} style={styles.barTap}>
                  <View style={[styles.bar, { borderRadius: c.dotRadius, backgroundColor: i === index ? c.progress.on : done(one) ? c.progress.done : c.progress.rest }]} />
                </FTap>
              ))}
            </View>
          </View>
        }
        dock={
          <>
            {index > 0 ? <FSkyButton testID="homework-quiz-back" look="soft" label={t("quiz.prev")} onPress={() => go(index - 1)} /> : null}
            {last ? (
              <FSkyButton
                testID="homework-quiz-finish"
                label={t("quiz.finish")}
                onPress={() => {
                  onLeave(q);
                  setConfirm(true);
                }}
                style={styles.grow}
              />
            ) : (
              <FSkyButton testID="homework-quiz-next" label={done(q) ? t("quiz.next") : t("quiz.skip")} onPress={() => go(index + 1)} style={styles.grow} />
            )}
          </>
        }
      >
        <Enter key={q.id}>
          <FBox style={styles.card}>
            {q.image ? (
              <Image
                source={{ uri: q.image.url }}
                recyclingKey={q.image.id}
                cachePolicy="disk"
                contentFit="contain"
                accessibilityIgnoresInvertColors
                style={[
                  styles.picture,
                  { aspectRatio: q.image.width && q.image.height ? q.image.width / q.image.height : 4 / 3, borderRadius: c.picture.radius, backgroundColor: c.picture.bg },
                ]}
              />
            ) : null}
            <View style={styles.question}>
              <FText variant="skyHeading" tint={sky.ink} accessibilityRole="header">
                {q.body}
              </FText>
              <FText variant="skyNote" tint={sky.soft}>
                {many ? t("quiz.pickManyMarks", { marks }) : marks}
              </FText>
            </View>
            {choice || q.questionType === "true_false" ? (
              <View style={styles.options}>
                {choice
                  ? options.map((o) => {
                      const on = picked.includes(o.value);
                      return (
                        <Option
                          key={o.key}
                          text={o.text}
                          image={o.image}
                          on={on}
                          many={many}
                          half={pairs}
                          onPress={() => onAnswer(q, { option_ids: !many ? [o.value] : on ? picked.filter((id) => id !== o.value) : [...picked, o.value] }, true)}
                        />
                      );
                    })
                  : [true, false].map((v) => (
                      <Option
                        key={String(v)}
                        text={t(v ? "quiz.true" : "quiz.false")}
                        on={(value as { value?: unknown } | null)?.value === v}
                        half
                        onPress={() => onAnswer(q, { value: v }, true)}
                      />
                    ))}
              </View>
            ) : text ? (
              <TextInput
                testID="homework-quiz-input"
                value={typed[q.id] ?? answerText(q.questionType, value)}
                onChangeText={(next) => {
                  setTyped((all) => ({ ...all, [q.id]: next }));
                  onAnswer(q, number ? { value: typedNumber(next) } : { text: next }, false);
                }}
                onBlur={() => onLeave(q)}
                keyboardType={number ? Platform.select({ ios: "numbers-and-punctuation", default: "numeric" }) : "default"}
                multiline={long}
                placeholder={t(number ? "quiz.numberHere" : "quiz.typeHere")}
                placeholderTextColor={c.field.placeholder}
                accessibilityLabel={q.body}
                style={[theme.text("skyRow"), styles.field, long ? styles.longField : null, { color: sky.ink, backgroundColor: c.field.bg, borderRadius: c.field.radius }]}
              />
            ) : (
              <FText variant="skyRow" tint={sky.soft} style={styles.inset}>
                {t("quiz.unsupported")}
              </FText>
            )}
            {number && (typed[q.id] ?? "").trim() !== "" && !done(q) ? (
              <FText variant="skyNote" tint={sky.soft} style={styles.inset}>
                {t("quiz.numberOnly")}
              </FText>
            ) : null}
            {saveFailed ? (
              <FText variant="skyNoteStrong" tint={sky.hue.red.fg} accessibilityLiveRegion="polite" style={styles.inset}>
                {t("quiz.saveFailed")}
              </FText>
            ) : null}
          </FBox>
        </Enter>
      </FSkyScreen>

      <FSheet onSky visible={confirm} onDismiss={() => setConfirm(false)} title={t("quiz.confirmTitle")}>
        <View style={styles.sheet}>
          <FText variant="skyRow" tint={sky.soft}>
            {gaps > 0 ? t("quiz.confirmBody", { count: gaps }) : t("quiz.confirmAll")}
          </FText>
          {submitFailed ? (
            <FText variant="skyNoteStrong" tint={sky.hue.red.fg} accessibilityLiveRegion="polite">
              {t("quiz.submitFailed")}
            </FText>
          ) : null}
          <View style={styles.sheetButtons}>
            <FSkyButton
              testID="homework-quiz-gaps"
              look="soft"
              label={gaps > 0 ? t("quiz.goToGap", { count: gaps }) : t("quiz.notYet")}
              disabled={submitting}
              onPress={() => {
                setConfirm(false);
                if (gaps > 0) setIndex(questions.findIndex((one) => !done(one)));
              }}
              style={styles.grow}
            />
            <FSkyButton testID="homework-quiz-confirm" label={t("quiz.confirm")} loading={submitting} onPress={onSubmit} style={styles.grow} />
          </View>
        </View>
      </FSheet>
    </>
  );
}

function Option({ text, image = null, on, many = false, half, onPress }: { text: string; image?: string | null; on: boolean; many?: boolean; half: boolean; onPress: () => void }) {
  const { sky } = useFamilyTheme();
  const { option, photo } = sky.homework;
  return (
    <FTap
      role={many ? "checkbox" : "radio"}
      state={many ? { checked: on } : { selected: on }}
      onPress={onPress}
      style={[styles.option, half ? styles.half : styles.full, half && image ? styles.stacked : null, { borderRadius: option.radius, backgroundColor: on ? option.on : option.bg }]}
    >
      {image ? <Image source={{ uri: image }} cachePolicy="disk" contentFit="cover" style={[half ? styles.bigImage : styles.smallImage, { borderRadius: photo.radius }]} /> : null}
      <FText variant="skyRowStrong" tint={on ? sky.white : sky.ink} align={half ? "center" : "left"} style={half ? null : styles.grow}>
        {text}
      </FText>
      {on && !half ? <Glyph name="tick" size={20} color={sky.white} /> : null}
    </FTap>
  );
}

/** After handing in: the score, then every answer, the wrong ones first. */
export function QuizResultView({
  title,
  subject,
  questions,
  result,
  onClose,
}: {
  title: string;
  subject: string;
  questions: readonly QuizQuestion[];
  /** Null while the school keeps it back. */
  result: QuizResult | null;
  onClose: () => void;
}) {
  const { t } = useTranslation("homework");
  const { t: tc } = useTranslation();
  const { sky } = useFamilyTheme();
  const format = useFormat();
  const shown = result?.scoreVisible ? result : null;
  const max = Number(shown?.maxScore ?? 0);
  const total = Number(shown?.totalScore ?? 0);
  const whole = Number.isInteger(total);
  const count = useCountUp(whole ? total : 0, { replayKey: result ? "shown" : "waiting" });
  const pending = shown ? quizScore(shown).pending : 0;
  const good = max > 0 && total / max >= GOOD;
  const tf = { yes: t("quiz.true"), no: t("quiz.false") };

  const rows = shown
    ? questions
        .map((q) => {
          const a = shown.answers.find((x) => x.assignmentQuestionId === q.id);
          const right = a?.isCorrect ?? null;
          const key = a?.correctOptionIds?.length
            ? answerText(q.questionType, { option_ids: a.correctOptionIds }, q.options, tf)
            : a?.correctAnswer !== undefined && a.correctAnswer !== null
              ? answerText(q.questionType, a.correctAnswer, q.options, tf)
              : null;
          // Marked, but not all or nothing: show the marks instead of a tick.
          const part = right === null && a?.marksAwarded != null ? a.marksAwarded : null;
          return { q, right, part, note: a?.feedback ?? null, mine: plain(answerText(q.questionType, q.savedAnswer, q.options, tf)), key: key ? plain(key) : null };
        })
        .sort((a, b) => order(a.right) - order(b.right))
    : [];

  return (
    <FSkyScreen
      testID="family-homework-quiz-result"
      hue={good ? "green" : "blue"}
      top={
        <View>
          <PageHead title={t("kind.quiz")} onBack={onClose} />
          <FSkyHero
            compact
            art={
              shown && good ? (
                <Pop>
                  <Trophy size={116} />
                </Pop>
              ) : (
                <View style={[styles.tile, { backgroundColor: sky.white, borderRadius: sky.card.radius }]}>
                  <SubjectIcon name={subject} size={64} />
                </View>
              )
            }
          >
            {shown ? (
              <View accessible accessibilityLabel={t("quiz.scored", { score: format.marks(shown.totalScore ?? "0"), max: format.marks(shown.maxScore) })} testID="homework-quiz-score" style={styles.score}>
                <FText variant="skyNumber" tint={sky.white} maxFontSizeMultiplier={1.05}>
                  {whole ? String(count) : format.marks(shown.totalScore ?? "0")}
                </FText>
                <FText variant="skyFigure" tint={sky.onSkySoft} maxFontSizeMultiplier={1.05}>
                  {t("quiz.scoreMax", { max: format.marks(shown.maxScore) })}
                </FText>
              </View>
            ) : (
              <FSkyWord long>{t("quiz.handedIn")}</FSkyWord>
            )}
            <FSkyNote>{shown ? t("quiz.name", { title, subject }) : t("quiz.hidden")}</FSkyNote>
          </FSkyHero>
        </View>
      }
      dock={<FSkyButton testID="homework-quiz-done" label={tc("done")} onPress={onClose} style={styles.grow} />}
    >
      {rows.length ? (
        <FBox style={styles.rows}>
          {rows.map(({ q, right, part, note, mine, key }, i) => (
            <View key={q.id} accessible style={[styles.row, i > 0 ? { borderTopWidth: 1, borderColor: sky.line } : null]}>
              {q.image ? <Image source={{ uri: q.image.thumbUrl ?? q.image.url }} cachePolicy="disk" contentFit="cover" style={[styles.thumb, { borderRadius: sky.homework.photo.radius }]} /> : null}
              <View style={[styles.grow, styles.lines]}>
                <FText variant="skyRowStrong" tint={sky.ink} numberOfLines={3}>
                  {q.body}
                </FText>
                <FText variant="skyNote" tint={right === false ? sky.homework.answer.wrongText : sky.soft}>
                  {!mine ? t("quiz.noAnswer") : right === false ? t("quiz.answered", { answer: mine }) : mine}
                </FText>
                {right !== true && key ? (
                  <FText variant="skyNoteStrong" tint={sky.homework.answer.rightText}>
                    {t("quiz.correct", { answer: key })}
                  </FText>
                ) : null}
                {note ? (
                  <FText variant="skyNote" tint={sky.ink}>
                    {t("quiz.teacherSays", { note })}
                  </FText>
                ) : null}
              </View>
              {part !== null ? (
                <FText variant="skyNoteStrong" tint={sky.ink}>
                  {t("quiz.partMarks", { marks: format.marks(part), max: format.marks(q.marks) })}
                </FText>
              ) : (
                <Mark right={right} />
              )}
            </View>
          ))}
        </FBox>
      ) : null}
      {shown && (pending > 0 || !shown.answersVisible) ? (
        <FText variant="skyNote" tint={sky.soft} align="center" style={styles.foot}>
          {pending > 0 ? t("quiz.checking") : t("quiz.keyLater")}
        </FText>
      ) : null}
    </FSkyScreen>
  );
}

const order = (right: boolean | null) => (right === false ? 0 : right === null ? 1 : 2);
/** Options carry no letters on this screen, so an answer drops its "B. ". */
const plain = (text: string) => text.replace(/(^|, )[A-Z]\. /g, "$1");

function Mark({ right }: { right: boolean | null }) {
  const { t } = useTranslation("homework");
  const { sky } = useFamilyTheme();
  const { answer } = sky.homework;
  return (
    <View
      accessible
      accessibilityLabel={t(right === null ? "quiz.waiting" : right ? "quiz.right" : "quiz.wrong")}
      style={[styles.mark, { borderRadius: sky.round.button, backgroundColor: right === null ? answer.waiting : right ? answer.right : answer.wrong }]}
    >
      {right === null ? <View style={[styles.pause, { backgroundColor: sky.white, borderRadius: sky.homework.dotRadius }]} /> : <Glyph name={right ? "tick" : "close"} size={16} weight={3.2} color={sky.white} />}
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  top: { paddingBottom: 16 },
  bars: { flexDirection: "row", gap: 5, marginTop: 4 },
  barTap: { flex: 1, height: 28, justifyContent: "center" },
  bar: { height: 6 },
  card: { padding: 12, gap: 16 },
  picture: { width: "100%", maxHeight: 260 },
  question: { gap: 3, paddingHorizontal: 6, paddingTop: 4 },
  options: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  option: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderCurve: "continuous" },
  half: { flexBasis: "46%", flexGrow: 1, justifyContent: "center" },
  full: { width: "100%" },
  stacked: { flexDirection: "column", paddingHorizontal: 8, paddingTop: 8 },
  bigImage: { width: "100%", height: 96 },
  smallImage: { width: 56, height: 56 },
  field: { minHeight: 60, paddingHorizontal: 18, paddingVertical: 14 },
  longField: { minHeight: 150, textAlignVertical: "top" },
  inset: { paddingHorizontal: 6, paddingBottom: 6 },
  sheet: { gap: 20 },
  sheetButtons: { flexDirection: "row", gap: 10 },
  score: { flexDirection: "row", alignItems: "baseline" },
  tile: { width: 88, height: 88, alignItems: "center", justifyContent: "center" },
  rows: { paddingHorizontal: 16, paddingVertical: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 13 },
  lines: { gap: 1 },
  thumb: { width: 66, height: 46 },
  mark: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  pause: { width: 10, height: 3 },
  foot: { paddingHorizontal: 20, paddingTop: 16 },
});
