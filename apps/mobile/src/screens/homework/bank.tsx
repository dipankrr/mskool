import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { Card } from "../../components/card";
import { EmptyState } from "../../components/empty-state";
import { ErrorCard } from "../../components/error-card";
import { FormSheet } from "../../components/form-sheet";
import { Notice } from "../../components/notice";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { SwitchRow } from "../../components/switch-row";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { usePermissions } from "../../hooks/use-permissions";
import { Alert } from "../../lib/alert";
import { copy } from "../../lib/copy";
import { errorMessage } from "../../lib/errors";
import type { BankItemRow } from "../../lib/homework";
import { checkQuestionDraft, draftFromSnapshot, emptyQuestionDraft, toSnapshotQuestion, type QuestionDraft } from "../../lib/homework-questions";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, radius, spacing } from "../../theme/tokens";
import { answerKeyLines } from "./bank-key";
import { questionTypeLabel } from "./meta";
import { Chip } from "./pickers";
import { QuestionFields } from "./question-fields";
import { InfoChip } from "./ui";

const text = copy.homework.bank;

type Subject = { subjectId: string; subjectName: string; sectionId: string };

/**
 * The question bank: questions kept for use in any quiz. A teacher sees their
 * own and the ones other teachers shared, and adds to the subjects they teach.
 */
export function QuestionBankScreen() {
  const { organizationId, schoolId } = useActiveContext();
  const { has } = usePermissions();
  const scope = { organizationId: organizationId ?? "", schoolId: schoolId ?? "" };
  const enabled = Boolean(organizationId && schoolId);
  const list = trpc.homework.bank.list.useQuery(scope, { enabled });
  const pairs = trpc.homework.pairs.useQuery({ ...scope, for: "give" }, { enabled, staleTime: 60_000 });
  const [search, setSearch] = useState("");
  const [subjectId, setSubjectId] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [writing, setWriting] = useState<"new" | BankItemRow | null>(null);

  const teaches: Subject[] = useMemo(
    () => (pairs.data ?? []).flatMap((s) => (s.sections[0] ? [{ subjectId: s.subjectId, subjectName: s.subjectName, sectionId: s.sections[0].sectionId }] : [])),
    [pairs.data],
  );
  const items = useMemo(() => list.data ?? [], [list.data]);
  // Every subject with a question in it, by name.
  const subjects = useMemo(
    () => [...new Map(items.map((i) => [i.subjectId, i.subjectName])).entries()].sort((a, b) => a[1].localeCompare(b[1])),
    [items],
  );
  const term = search.trim().toLowerCase();
  const shown = items.filter(
    (i) => (!subjectId || i.subjectId === subjectId) && (!term || `${i.body} ${i.topic ?? ""}`.toLowerCase().includes(term)),
  );
  const viewing = items.find((i) => i.id === open) ?? null;
  const canAdd = teaches.length > 0;
  const add = canAdd ? { label: text.new, icon: "add" as const, onPress: () => setWriting("new"), testID: "bank-new" } : undefined;

  return (
    <ScreenFrame
      title={text.title}
      backAccessibilityLabel={copy.common.back}
      action={add}
      onRefresh={() => void list.refetch()}
      refreshing={list.isRefetching}
      stickyHeader={
        items.length ? (
          <View style={styles.header}>
            <View style={styles.search}>
              <AppIcon name="search" size={18} color={colors.muted} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder={text.searchPlaceholder}
                placeholderTextColor={colors.muted}
                returnKeyType="search"
                style={styles.searchInput}
                testID="bank-search"
              />
            </View>
            {subjects.length > 1 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                <Chip label={text.allSubjects} on={subjectId === null} onPress={() => setSubjectId(null)} />
                {subjects.map(([id, name]) => (
                  <Chip key={id} label={name} on={subjectId === id} onPress={() => setSubjectId(id)} />
                ))}
              </ScrollView>
            ) : null}
          </View>
        ) : null
      }
    >
      {list.isPending ? (
        <View style={styles.stack}>
          <Skeleton height={72} />
          <Skeleton height={72} />
          <Skeleton height={72} />
        </View>
      ) : list.isError ? (
        <ErrorCard cause={list.error} onRetry={() => void list.refetch()} testID="bank-error" />
      ) : items.length === 0 ? (
        <EmptyState icon="bank" title={text.emptyTitle} message={canAdd ? text.emptyBody : text.emptyReader}>
          {canAdd ? <CapsuleButton title={text.emptyAction} icon="add" onPress={() => setWriting("new")} testID="bank-first" /> : null}
        </EmptyState>
      ) : shown.length === 0 ? (
        <EmptyState icon="bank" title={text.filteredEmptyTitle} message={text.filteredEmptyBody} />
      ) : (
        <Card padless style={styles.list}>
          {shown.map((item, i) => (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              onPress={() => setOpen(item.id)}
              style={({ pressed }) => [styles.row, i > 0 ? styles.divider : null, pressed ? styles.pressed : null]}
              testID={`bank-row-${i}`}
            >
              <View style={styles.grow}>
                <ThemedText variant="bodyStrong" numberOfLines={2}>
                  {item.body}
                </ThemedText>
                <ThemedText variant="meta" numberOfLines={1}>
                  {[subjectId || subjects.length < 2 ? null : item.subjectName, text.meta(questionTypeLabel(item.questionType), String(Number(item.defaultMarks)))]
                    .filter(Boolean)
                    .join(" · ")}
                </ThemedText>
              </View>
              {item.mine ? null : <InfoChip label={text.fromOther} />}
              <AppIcon name="chevronRight" size={18} color={colors.chevron} />
            </Pressable>
          ))}
        </Card>
      )}

      {viewing && !writing ? (
        <QuestionSheet
          item={viewing}
          canRetire={viewing.mine || has("school_settings:update")}
          onEdit={viewing.mine && teaches.some((t) => t.subjectId === viewing.subjectId) && draftOf(viewing) ? () => setWriting(viewing) : undefined}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {writing ? (
        <WriteSheet
          item={writing === "new" ? null : writing}
          subjects={teaches}
          start={subjectId}
          onClose={() => {
            setWriting(null);
            setOpen(null);
          }}
        />
      ) : null}
    </ScreenFrame>
  );
}

function draftOf(item: BankItemRow): QuestionDraft | null {
  return draftFromSnapshot({
    questionType: item.questionType,
    body: item.body,
    marks: item.defaultMarks,
    explanation: item.explanation,
    options: item.options.map((o, i) => ({ id: i + 1, text: o.optionText, isCorrect: o.isCorrect })),
    correctAnswer: item.correctAnswer,
  });
}

/** One question with its answer; its author edits or removes it. */
function QuestionSheet({ item, canRetire, onEdit, onClose }: { item: BankItemRow; canRetire: boolean; onEdit?: () => void; onClose: () => void }) {
  const { organizationId, schoolId } = useActiveContext();
  const utils = trpc.useUtils();
  const retire = trpc.homework.bank.setActive.useMutation({
    onSuccess: async () => {
      await utils.homework.bank.list.invalidate();
      onClose();
    },
  });
  const key = answerKeyLines(item);
  return (
    <FormSheet
      title={questionTypeLabel(item.questionType)}
      onClose={onClose}
      testIDPrefix="bank-question"
      footer={
        canRetire || onEdit ? (
          <View style={styles.buttons}>
            {canRetire ? (
              <CapsuleButton
                title={text.retire}
                variant="secondary"
                loading={retire.isPending}
                onPress={() =>
                  Alert.alert(text.retireTitle, text.retireBody, [
                    { text: copy.common.cancel, style: "cancel" },
                    {
                      text: text.retire,
                      style: "destructive",
                      onPress: () =>
                        retire.mutate({ organizationId: organizationId ?? "", schoolId: schoolId ?? "", itemId: item.id, isActive: false }),
                    },
                  ])
                }
                style={styles.grow}
                testID="bank-retire"
              />
            ) : null}
            {onEdit ? <CapsuleButton title={text.edit} onPress={onEdit} style={styles.grow} testID="bank-edit" /> : null}
          </View>
        ) : undefined
      }
    >
      <View style={styles.view}>
        {retire.isError ? <Notice tone="critical" message={errorMessage(retire.error)} /> : null}
        <ThemedText variant="bodyStrong">{item.body}</ThemedText>
        <ThemedText variant="meta">
          {[item.subjectName, text.meta("", String(Number(item.defaultMarks))).replace(/^ · /, ""), item.visibility === "school" ? text.school : text.private].join(" · ")}
        </ThemedText>
        {key.length ? (
          <View style={styles.key}>
            {key.map((line, i) => (
              <View key={i} style={styles.keyRow}>
                <AppIcon name={line.right ? "check" : "close"} size={16} color={line.right ? colors.tone.positive.fg : colors.muted} />
                <ThemedText variant={line.right ? "bodyStrong" : "body"} style={styles.grow}>
                  {line.text}
                </ThemedText>
              </View>
            ))}
          </View>
        ) : (
          <ThemedText variant="meta">{text.noKey}</ThemedText>
        )}
        {item.explanation ? <ThemedText variant="body">{item.explanation}</ThemedText> : null}
      </View>
    </FormSheet>
  );
}

/** Writes a new question, or a changed one in place of the old. */
function WriteSheet({ item, subjects, start, onClose }: { item: BankItemRow | null; subjects: Subject[]; start: string | null; onClose: () => void }) {
  const { organizationId, schoolId } = useActiveContext();
  const utils = trpc.useUtils();
  const [draft, setDraft] = useState<QuestionDraft>(() => (item ? draftOf(item) : null) ?? emptyQuestionDraft("mcq_single"));
  const [subjectId, setSubjectId] = useState(
    item?.subjectId ?? (subjects.length === 1 ? subjects[0]!.subjectId : (subjects.find((s) => s.subjectId === start)?.subjectId ?? "")),
  );
  const [shared, setShared] = useState(item ? item.visibility === "school" : true);
  const [touched, setTouched] = useState(false);
  const save = trpc.homework.bank.create.useMutation({
    onSuccess: async () => {
      await utils.homework.bank.list.invalidate();
      onClose();
    },
  });
  const check = checkQuestionDraft(draft);
  const subject = subjects.find((s) => s.subjectId === subjectId);
  const problem = !subject ? text.subjectRequired : check.valid ? null : Object.values(check.errors)[0];

  const submit = () => {
    setTouched(true);
    if (problem || !subject) return;
    const q = toSnapshotQuestion(draft, 1);
    save.mutate({
      organizationId: organizationId ?? "",
      schoolId: schoolId ?? "",
      sectionId: subject.sectionId,
      subjectId: subject.subjectId,
      questionType: q.questionType,
      body: q.body,
      defaultMarks: q.marks,
      visibility: shared ? "school" : "private",
      ...(q.options ? { options: q.options } : {}),
      ...(q.correctAnswer !== undefined ? { correctAnswer: q.correctAnswer } : {}),
      ...(q.explanation ? { explanation: q.explanation } : {}),
      ...(item ? { replaces: item.id } : {}),
    });
  };

  return (
    <FormSheet
      title={item ? text.edit : text.newTitle}
      onClose={onClose}
      testIDPrefix="bank-write"
      footer={
        <>
          {touched && problem ? <Notice tone="caution" message={problem} testID="bank-write-check" /> : null}
          {save.isError ? <Notice tone="critical" message={errorMessage(save.error)} testID="bank-write-error" /> : null}
          <CapsuleButton title={text.save} icon="check" onPress={submit} loading={save.isPending} disabled={save.isPending} style={styles.save} testID="bank-write-save" />
        </>
      }
    >
      {!item && subjects.length > 1 ? (
        <View style={styles.subjects}>
          <ThemedText variant="sectionLabel">{text.filterSubject}</ThemedText>
          <View style={styles.wrap}>
            {subjects.map((s) => (
              <Chip key={s.subjectId} label={s.subjectName} on={s.subjectId === subjectId} onPress={() => setSubjectId(s.subjectId)} testID={`bank-subject-${s.subjectName}`} />
            ))}
          </View>
        </View>
      ) : null}
      <QuestionFields draft={draft} onChange={setDraft} submitting={save.isPending} touched={touched} />
      <SwitchRow label={text.share} help={text.shareHelp} value={shared} onChange={setShared} testID="bank-share" />
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.sm, paddingHorizontal: spacing.xl, paddingBottom: spacing.sm },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    height: 48,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.input,
    borderWidth: 1,
    borderColor: colors.inputLine,
  },
  searchInput: { flex: 1, color: colors.ink, fontFamily: fontFamily.regular, fontSize: 16 },
  chips: { gap: spacing.xs },
  stack: { gap: spacing.md, marginTop: spacing.md },
  list: { marginTop: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 64, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  pressed: { opacity: 0.85 },
  grow: { flex: 1, gap: spacing.xxs },
  buttons: { flexDirection: "row", gap: spacing.sm },
  save: { alignSelf: "stretch" },
  view: { gap: spacing.md },
  key: { gap: spacing.sm },
  keyRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  subjects: { gap: spacing.sm, marginBottom: spacing.md },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
});
