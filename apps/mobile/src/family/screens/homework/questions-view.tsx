import { StyleSheet, TextInput, View } from "react-native";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { Glyph } from "../../art";
import { isoOf } from "../../lib/days";
import { useFamilyTheme } from "../../theme";
import { FBox, FSegment, FSkyScreen, FTap, FText } from "../../ui";
import { PageHead } from "./shared";
import { useHomeworkWords } from "./use-words";

export type Comment = inferRouterOutputs<AppRouter>["portalHomework"]["comments"]["list"][number];
export type Board = "teacher" | "class";

/** The board to open on: where a teacher wrote last, else the private one. */
export function firstBoard(comments: readonly Comment[]): Board {
  const latest = [...comments].reverse().find((c) => c.fromStaff);
  return latest && latest.studentAssignmentId === null ? "class" : "teacher";
}

/** Questions on one homework, drawn: with the teacher alone, or with the whole class. */
export function QuestionsView({
  title,
  teacher,
  comments,
  board,
  onBoard,
  slot,
  now,
  body,
  onBody,
  onSend,
  sending,
  failed,
  onBack,
  onRefresh,
  refreshing,
}: {
  title: string;
  teacher: string;
  comments: readonly Comment[];
  board: Board;
  onBoard: (board: Board) => void;
  /** In place of the messages while they load or when they failed. */
  slot?: ReactNode;
  now: Date;
  body: string;
  onBody: (body: string) => void;
  onSend: () => void;
  sending: boolean;
  failed: boolean;
  onBack: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
}) {
  const { t } = useTranslation("homework");
  const theme = useFamilyTheme();
  const { sky } = theme;
  const { bubble, field, inputShadow } = sky.homework;
  const words = useHomeworkWords(now);
  const shown = comments.filter((c) => (board === "class" ? c.studentAssignmentId === null : c.studentAssignmentId !== null));
  const at = (value: Comment["createdAt"]) => (isoOf(new Date(value)) === isoOf(now) ? words.time(value) : words.when(value));
  const blocked = !body.trim() || sending;
  return (
    <FSkyScreen
      testID="family-homework-questions"
      hue="blue"
      atEnd
      onRefresh={onRefresh}
      refreshing={refreshing}
      top={
        <View style={styles.top}>
          <PageHead title={t("comments.title")} onBack={onBack} />
          <FSegment
            testID="homework-board"
            onSky
            value={board}
            onChange={onBoard}
            options={[
              { key: "teacher", label: teacher },
              { key: "class", label: t("comments.class") },
            ]}
          />
          <FText variant="skyNoteStrong" tint={sky.onSkySoft} align="center">
            {board === "class" ? t("comments.classHint") : t("comments.teacherHint", { name: teacher })}
          </FText>
        </View>
      }
      dock={
        <View style={styles.grow}>
          {failed ? (
            <FText variant="skyNoteStrong" tint={sky.hue.red.fg} accessibilityLiveRegion="polite" style={styles.failed}>
              {t("comments.failed")}
            </FText>
          ) : null}
          <View style={styles.write}>
            <TextInput
              testID="homework-question-input"
              value={body}
              onChangeText={onBody}
              placeholder={t("comments.placeholder", { title })}
              placeholderTextColor={field.placeholder}
              multiline
              maxLength={2000}
              accessibilityLabel={t("comments.placeholder", { title })}
              style={[theme.text("skyRow"), styles.input, { color: sky.ink, backgroundColor: sky.white, borderRadius: field.radius, boxShadow: inputShadow }]}
            />
            <FTap
              testID="homework-question-send"
              label={t("comments.send")}
              disabled={blocked}
              onPress={onSend}
              style={[styles.send, { backgroundColor: sky.button.blue.bg, borderRadius: field.radius, opacity: blocked ? 0.5 : 1 }]}
            >
              <Glyph name="up" size={24} color={sky.white} />
            </FTap>
          </View>
        </View>
      }
    >
      {slot ?? (
        <FBox style={styles.card}>
          {shown.length === 0 ? (
            <FText variant="skyRow" tint={sky.soft} align="center" style={styles.none}>
              {t("comments.empty")}
            </FText>
          ) : (
            shown.map((c, i) => {
              const before = shown[i - 1];
              const named = !c.isMine && !(before && !before.isMine && before.authorName === c.authorName);
              const mine = c.isMine;
              return (
                <View key={c.id} accessible style={[mine ? styles.mine : styles.theirs, i > 0 ? styles.gap : null]}>
                  {named ? (
                    <FText variant="skySmall" tint={sky.ink} style={styles.name}>
                      {c.fromStaff ? t("comments.teacherTag", { name: c.authorName }) : c.authorName}
                    </FText>
                  ) : null}
                  <View
                    style={[
                      styles.bubble,
                      { backgroundColor: mine ? bubble.mine : bubble.theirs, borderRadius: bubble.radius },
                      mine ? { borderBottomRightRadius: bubble.corner } : { borderTopLeftRadius: bubble.corner },
                    ]}
                  >
                    <FText variant="skyRow" tint={mine ? sky.white : sky.ink} selectable>
                      {c.body}
                    </FText>
                  </View>
                  <FText variant="skyTiny" tint={sky.soft} style={styles.name}>
                    {at(c.createdAt)}
                  </FText>
                </View>
              );
            })
          )}
        </FBox>
      )}
    </FSkyScreen>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  top: { gap: 10, paddingBottom: 18 },
  card: { padding: 18 },
  none: { paddingVertical: 34 },
  mine: { alignItems: "flex-end" },
  theirs: { alignItems: "flex-start" },
  gap: { marginTop: 16 },
  name: { paddingHorizontal: 4, marginVertical: 4 },
  bubble: { maxWidth: "88%", paddingHorizontal: 16, paddingVertical: 11, borderCurve: "continuous" },
  failed: { paddingHorizontal: 6, paddingBottom: 8 },
  write: { flexDirection: "row", alignItems: "flex-end", gap: 10 },
  input: { flex: 1, minHeight: 54, maxHeight: 140, paddingHorizontal: 18, paddingVertical: 14 },
  send: { width: 54, height: 54, alignItems: "center", justifyContent: "center" },
});
