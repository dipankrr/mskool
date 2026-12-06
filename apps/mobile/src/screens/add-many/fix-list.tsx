import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { EmptyState } from "../../components/empty-state";
import { ThemedText } from "../../components/themed-text";
import { copy } from "../../lib/copy";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import type { DraftProblem, LocalRow } from "./use-draft";

const t = copy.addMany;

const GROUP: Record<DraftProblem["kind"], string> = {
  missing_line: "Missing lines",
  duplicate_in_draft: "Same child twice",
  already_saved: "Already saved",
  in_other_draft: "In another draft",
  number_taken: "Admission number taken",
  number_twice: "Admission number twice",
  unsure: "The chatbot wasn't sure",
  missing: "Missing",
  wrong: "Doesn't read",
  save_failed: "Couldn't save",
};
const ORDER = Object.keys(GROUP) as DraftProblem["kind"][];
const SAME: DraftProblem["kind"][] = ["duplicate_in_draft", "already_saved", "in_other_draft"];

/**
 * "To fix" (mockup C2): only the rows with problems, grouped by what is
 * wrong. A tap opens the cell; a possible duplicate opens the comparison.
 * Notes that don't stop a save come last.
 */
export function FixList({
  rows,
  problems,
  lineOf,
  onOpen,
  onCompare,
  onAsk,
}: {
  rows: LocalRow[];
  problems: Map<string, DraftProblem[]>;
  lineOf: (r: LocalRow) => string;
  onOpen: (rowId: string, field?: string) => void;
  onCompare: (rowId: string) => void;
  /** Rows read from paper: share their problems back to the chatbot. */
  onAsk?: (count: number) => { share: () => void; paste: () => void } | null;
}) {
  const items = rows.flatMap((r, i) =>
    (problems.get(r.id) ?? []).map((p) => ({ r, i, p })),
  );
  const blocking = items.filter((x) => x.p.blocks);
  const notes = items.filter((x) => !x.p.blocks);
  if (blocking.length === 0 && notes.length === 0) {
    return <EmptyState icon="checkCircle" title={t.sheet.fixNone} message={t.sheet.fixNoneBody} testID="add-many-fix-none" />;
  }

  const item = ({ r, i, p }: (typeof items)[number], key: string) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      onPress={() => onOpen(r.id, p.field)}
      style={({ pressed }) => [styles.item, pressed ? styles.pressed : null]}
    >
      <ThemedText variant="meta" style={styles.no}>
        {i + 1}
      </ThemedText>
      <View style={styles.grow}>
        <ThemedText variant="bodyStrong" numberOfLines={1}>
          {r.values.name || lineOf(r)}
        </ThemedText>
        <ThemedText variant="meta" color={p.blocks ? colors.tone.critical.fg : colors.tone.caution.fg}>
          {p.message}
        </ThemedText>
        {r.page || r.line ? <ThemedText variant="caption" color={colors.muted}>{lineOf(r)}</ThemedText> : null}
      </View>
      {SAME.includes(p.kind) ? (
        <CapsuleButton title={t.same.open} size="mini" variant="secondary" onPress={() => onCompare(r.id)} />
      ) : (
        <AppIcon name="chevronRight" size={18} color={colors.chevron} />
      )}
    </Pressable>
  );

  const paperRows = new Set(blocking.filter((x) => x.r.page || x.r.line).map((x) => x.r.id)).size;
  const ask = paperRows > 0 ? onAsk?.(paperRows) : null;

  return (
    <ScrollView contentContainerStyle={styles.list} testID="add-many-fix-list">
      {ask ? (
        <View style={styles.ask}>
          <ThemedText variant="bodyStrong">{t.paper.askFix}</ThemedText>
          <ThemedText variant="meta">{t.paper.askFixBody(paperRows)}</ThemedText>
          <View style={styles.askRow}>
            <CapsuleButton title={t.paper.share} icon="share" size="compact" onPress={ask.share} testID="add-many-ask-share" />
            <CapsuleButton title={t.paper.step2} size="compact" variant="secondary" onPress={ask.paste} testID="add-many-ask-paste" />
          </View>
        </View>
      ) : null}
      {ORDER.map((kind) => {
        const group = blocking.filter((x) => x.p.kind === kind);
        if (group.length === 0) return null;
        return (
          <View key={kind} style={styles.group}>
            <ThemedText variant="sectionLabel">
              {GROUP[kind]} · {group.length}
            </ThemedText>
            <View style={styles.card}>{group.map((x, n) => item(x, `${x.r.id}-${n}`))}</View>
          </View>
        );
      })}
      {notes.length > 0 ? (
        <View style={styles.group}>
          <ThemedText variant="sectionLabel">
            {t.sheet.notes} · {notes.length}
          </ThemedText>
          <View style={styles.card}>{notes.map((x, n) => item(x, `${x.r.id}-note-${n}`))}</View>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  list: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.huge * 2 },
  group: { gap: spacing.sm },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, overflow: "hidden" },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    minHeight: 56,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.hairline,
  },
  no: { width: 24 },
  ask: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  askRow: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" },
  grow: { flex: 1 },
  pressed: { opacity: 0.7 },
});
