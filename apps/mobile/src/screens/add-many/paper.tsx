import { useMemo, useState } from "react";
import { Pressable, Share, StyleSheet, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import {
  DRAFT_FIELDS,
  chatbotQuestion,
  missingLines,
  parseChatbotAnswer,
  type DraftFieldKey,
} from "@repo/contracts/student-draft";

import { CapsuleButton } from "../../components/capsule-button";
import { ErrorCard } from "../../components/error-card";
import { Notice } from "../../components/notice";
import { ScreenFrame } from "../../components/screen-frame";
import { Skeleton } from "../../components/skeleton";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { newRowId } from "./cells";

const t = copy.addMany.paper;

/**
 * From the paper register (ADR-084, mockups B1–B3). mskool has no AI: the
 * clerk shares our question to their own chatbot with photos of the pages,
 * then pastes its reply here. We read the code block at its end (or a plain
 * table) into draft rows, one per register line.
 */
export function PaperScreen() {
  const params = useLocalSearchParams<{ classId: string; sectionId?: string; isNew?: string }>();
  const { organizationId, schoolId, academicYear } = useActiveContext();
  const utils = trpc.useUtils();
  const board = trpc.studentDraft.board.useQuery(
    { organizationId: organizationId ?? "", schoolId: schoolId ?? "", academicYearId: academicYear?.id ?? "" },
    { enabled: Boolean(organizationId && schoolId && academicYear?.id) },
  );
  const klass = board.data?.classes.find((c) => c.classId === params.classId);
  const section = klass?.sections.find((s) => s.sectionId === params.sectionId) ?? null;

  const [fields, setFields] = useState<Set<DraftFieldKey>>(
    () => new Set(DRAFT_FIELDS.filter((f) => f.chatbot).map((f) => f.key)),
  );
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const question = useMemo(
    () =>
      board.data && klass
        ? chatbotQuestion({
            schoolName: board.data.schoolName,
            schoolCode: board.data.schoolCode,
            className: klass.className,
            sectionName: section?.sectionName ?? null,
            sectionNames: klass.sections.map((s) => s.sectionName),
            session: board.data.sessionName,
            fields: DRAFT_FIELDS.filter((f) => fields.has(f.key)).map((f) => f.key),
          })
        : "",
    [board.data, klass, section, fields],
  );

  const block = useMemo(() => (text.trim() ? parseChatbotAnswer(text) : null), [text]);
  const gaps = useMemo(() => (block ? missingLines(block) : []), [block]);
  const expected = klass ? `${klass.className}${section ? `-${section.sectionName}` : ""}` : "";
  const wrongClass =
    block?.classSection && expected && block.classSection.replace(/\s/g, "").toLowerCase() !== expected.replace(/\s/g, "").toLowerCase()
      ? block.classSection
      : null;
  const sectionFor = (name: string | null) => {
    if (section) return section.sectionId;
    const hit = name
      ? klass?.sections.find((s) => s.sectionName.toLowerCase() === name.trim().toLowerCase())
      : undefined;
    return hit?.sectionId ?? null;
  };
  const unknownSection = block && !section ? block.rows.filter((r) => !sectionFor(r.section)).length : 0;

  const put = async () => {
    if (!block || !klass || !academicYear) return;
    setBusy(true);
    setError(null);
    const fallback = section?.sectionId ?? klass.sections[0]!.sectionId;
    const isNew = params.isNew === "1" ? "Yes" : params.isNew === "0" ? "No" : undefined;
    const upserts = [
      ...block.rows.map((r, i) => ({
        id: newRowId(),
        sectionId: sectionFor(r.section) ?? fallback,
        position: r.page && r.line ? Math.min(30000, r.page * 100 + r.line) : 20000 + i,
        page: r.page,
        line: r.line,
        missingLine: false,
        values: { ...(isNew ? { isNewAdmission: isNew } : {}), ...(r.values as Record<string, string>) },
        unsure: r.unsure,
      })),
      ...gaps.map((g) => ({
        id: newRowId(),
        sectionId: fallback,
        position: Math.min(30000, g.page * 100 + g.line),
        page: g.page,
        line: g.line,
        missingLine: true,
        values: isNew ? { isNewAdmission: isNew } : {},
        unsure: [],
      })),
    ];
    const pages = [...new Set(upserts.flatMap((u) => (u.page ? [u.page] : [])))];
    try {
      await utils.client.studentDraft.edit.mutate({
        organizationId: organizationId ?? "",
        schoolId: schoolId ?? "",
        academicYearId: academicYear.id,
        classId: klass.classId,
        ...(section ? { sectionId: section.sectionId } : {}),
        upserts,
        ...(block.marked && pages.length > 0 ? { replacePages: pages } : {}),
      });
      void utils.studentDraft.board.invalidate();
      router.replace({
        pathname: "/students/add-many-sheet",
        params: { classId: klass.classId, ...(section ? { sectionId: section.sectionId } : {}) },
      });
    } catch (cause) {
      setError(toFriendlyError(cause).message);
    } finally {
      setBusy(false);
    }
  };

  const title = klass ? `${klass.className}${section ? ` ${section.sectionName}` : ""}` : "";
  return (
    <ScreenFrame
      title={t.title}
      meta={title}
      backAccessibilityLabel={copy.common.back}
      titleTestID="add-many-paper-title"
      footer={
        block && block.rows.length > 0 ? (
          <CapsuleButton
            title={t.put(block.rows.length)}
            onPress={() => void put()}
            loading={busy}
            testID="add-many-paper-put"
          />
        ) : undefined
      }
      footerVariant="floating"
    >
      {board.isError ? (
        <ErrorCard cause={board.error} onRetry={() => void board.refetch()} />
      ) : !board.data || !klass ? (
        <Skeleton height={240} />
      ) : (
        <View style={styles.stack}>
          <View style={styles.card}>
            <ThemedText variant="name">{t.step1}</ThemedText>
            <ThemedText variant="body">{t.step1Body}</ThemedText>
            <ThemedText variant="sectionLabel">{t.columns}</ThemedText>
            <View style={styles.chips}>
              {DRAFT_FIELDS.filter((f) => f.key !== "isNewAdmission").map((f) => {
                const on = fields.has(f.key);
                return (
                  <Pressable
                    key={f.key}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    disabled={f.key === "name"}
                    onPress={() =>
                      setFields((all) => {
                        const next = new Set(all);
                        if (on) next.delete(f.key);
                        else next.add(f.key);
                        return next;
                      })
                    }
                    style={[styles.chip, on ? styles.chipOn : null]}
                  >
                    <ThemedText variant="chip" color={on ? colors.surface : colors.ink}>
                      {f.short}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
            <CapsuleButton
              title={t.share}
              icon="share"
              onPress={() => void Share.share({ message: question })}
              testID="add-many-paper-share"
            />
          </View>

          <View style={styles.card}>
            <ThemedText variant="name">{t.step2}</ThemedText>
            <ThemedText variant="body">{t.step2Body}</ThemedText>
            <TextInput
              value={text}
              onChangeText={setText}
              multiline
              placeholder={t.placeholder}
              placeholderTextColor={colors.muted}
              autoCorrect={false}
              autoCapitalize="none"
              style={styles.paste}
              textAlignVertical="top"
              testID="add-many-paper-paste"
            />
            {text ? (
              <CapsuleButton title={t.clear} size="mini" variant="secondary" onPress={() => setText("")} />
            ) : null}
          </View>

          {text.trim() && !block ? <Notice tone="critical" message={t.notFound} /> : null}
          {block ? (
            <View style={styles.stack}>
              <Notice tone="positive" icon="checkCircle" title={t.found(block.rows.length)} message={block.marked ? t.replace : undefined} />
              {wrongClass ? <Notice tone="caution" message={t.otherClass(wrongClass)} /> : null}
              {gaps.length > 0 ? (
                <Notice
                  tone="caution"
                  message={t.missing(gaps.map((g) => `P${g.page} L${g.line}`).join(", "))}
                />
              ) : null}
              {unknownSection > 0 ? <Notice tone="caution" message={t.noSection(unknownSection)} /> : null}
            </View>
          ) : null}
          {error ? <Notice tone="critical" message={error} /> : null}
        </View>
      )}
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.md, paddingBottom: spacing.huge * 2 },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  chip: {
    paddingHorizontal: spacing.md,
    height: 32,
    borderRadius: radius.full,
    backgroundColor: colors.chip,
    justifyContent: "center",
  },
  chipOn: { backgroundColor: colors.ink },
  paste: {
    minHeight: 140,
    maxHeight: 260,
    borderRadius: radius.sm,
    backgroundColor: colors.field,
    padding: spacing.md,
    fontSize: 14,
    color: colors.ink,
  },
});
