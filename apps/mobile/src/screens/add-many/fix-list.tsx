import { ScrollView, StyleSheet, View } from "react-native";

import { EmptyState } from "../../components/empty-state";
import { ThemedText } from "../../components/themed-text";
import { copy } from "../../lib/copy";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing } from "../../theme/tokens";
import { Mini } from "./sheet-grid";
import type { DraftProblem, LocalRow } from "./use-draft";

const t = copy.addMany.fix;

type Group = "same" | "number" | "unsure" | "wrong" | "missing" | "line" | "failed";
const GROUP_OF: Record<DraftProblem["kind"], Group> = {
  already_saved: "same",
  in_other_draft: "same",
  duplicate_in_draft: "same",
  number_taken: "number",
  number_twice: "number",
  unsure: "unsure",
  wrong: "wrong",
  missing: "missing",
  missing_line: "line",
  save_failed: "failed",
};
const ORDER: Group[] = ["failed", "same", "number", "wrong", "unsure", "line", "missing"];
const AMBER: Group[] = ["unsure", "line", "missing"];

export type FixActions = {
  /** Opens the row (C4), focused on a field. */
  open: (rowId: string, field?: string) => void;
  compare: (rowId: string) => void;
  remove: (rowId: string) => void;
  /** Blanks the number so the save gives the next one; null when the school types them. */
  clearNumber: ((rowId: string) => void) | null;
  /** Shares this row's problems to the chatbot; null for typed rows. */
  ask: ((rowIds: string[]) => void) | null;
  paste: (() => void) | null;
};

/**
 * To fix (ADR-084, mockup C2): only the rows still to fix, one card each,
 * grouped worst first. Each card says what is wrong in one line and gives
 * the one-tap answers. Notes that don't stop a save come last.
 */
export function FixList({
  rows,
  problems,
  actions,
}: {
  rows: LocalRow[];
  problems: Map<string, DraftProblem[]>;
  actions: FixActions;
}) {
  const cards = rows.flatMap((r, index) => {
    const list = problems.get(r.id) ?? [];
    const blocking = list.filter((p) => p.blocks);
    if (blocking.length === 0) return [];
    const worst = [...blocking].sort((a, b) => ORDER.indexOf(GROUP_OF[a.kind]) - ORDER.indexOf(GROUP_OF[b.kind]))[0]!;
    return [{ r, index, worst, more: blocking.length - 1 }];
  });
  const notes = rows.flatMap((r, index) =>
    (problems.get(r.id) ?? []).filter((p) => !p.blocks).map((p) => ({ r, index, p })),
  );
  const fromPaper = cards.filter((c) => c.r.page || c.r.line).map((c) => c.r.id);

  if (cards.length === 0 && notes.length === 0) {
    return (
      <EmptyState icon="checkCircle" title={copy.addMany.sheet.fixNone} message={copy.addMany.sheet.fixNoneBody} testID="add-many-fix-none" />
    );
  }

  const where = (r: LocalRow, index: number) =>
    r.page || r.line ? (
      <View style={styles.wh}>
        <ThemedText style={styles.whSmall}>P{r.page ?? 1}</ThemedText>
        <ThemedText style={styles.whBig}>{r.line ?? "?"}</ThemedText>
      </View>
    ) : (
      <View style={styles.wh}>
        <ThemedText style={styles.whSmall}>#</ThemedText>
        <ThemedText style={styles.whBig}>{index + 1}</ThemedText>
      </View>
    );

  const buttons = (group: Group, r: LocalRow, p: DraftProblem) => {
    const paper = Boolean(r.page || r.line) && actions.ask;
    switch (group) {
      case "same":
        return [
          <Mini key="c" label={t.compare} dark onPress={() => actions.compare(r.id)} />,
          <Mini key="r" label={t.remove} onPress={() => actions.remove(r.id)} />,
        ];
      case "number":
        return [
          <Mini key="c" label={t.changeNumber} dark onPress={() => actions.open(r.id, "admissionNumber")} />,
          ...(actions.clearNumber
            ? [<Mini key="a" label={t.useAuto} onPress={() => actions.clearNumber!(r.id)} />]
            : []),
        ];
      case "unsure":
        return [
          <Mini key="f" label={t.fix} dark onPress={() => actions.open(r.id, p.field)} />,
          ...(paper ? [<Mini key="a" label={t.ask} onPress={() => actions.ask!([r.id])} />] : []),
        ];
      case "line":
        return [
          <Mini key="f" label={t.addIt} dark onPress={() => actions.open(r.id, "name")} />,
          ...(paper ? [<Mini key="a" label={t.ask} onPress={() => actions.ask!([r.id])} />] : []),
          <Mini key="x" label={t.crossedOut} onPress={() => actions.remove(r.id)} />,
        ];
      default:
        return [<Mini key="f" label={t.fix} dark onPress={() => actions.open(r.id, p.field)} />];
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.list} testID="add-many-fix-list">
      {ORDER.map((group) => {
        const mine = cards.filter((c) => GROUP_OF[c.worst.kind] === group);
        if (mine.length === 0) return null;
        const amber = AMBER.includes(group);
        return (
          <View key={group} style={styles.group}>
            <View style={styles.grp}>
              <ThemedText style={[styles.grpText, { color: amber ? colors.tone.caution.fg : colors.tone.critical.fg }]}>
                {t.groups[group]}
              </ThemedText>
              <ThemedText style={styles.grpCount}>{mine.length}</ThemedText>
            </View>
            {mine.map(({ r, index, worst, more }) => (
              <View key={r.id} style={[styles.card, { borderLeftColor: amber ? colors.tone.caution.fg : colors.tone.critical.fg }]} testID={`add-many-fix-${r.id}`}>
                <View style={styles.r1}>
                  {where(r, index)}
                  <View style={styles.grow}>
                    <ThemedText variant="bodyStrong" numberOfLines={1}>
                      {r.values.name || (r.missingLine ? t.lineMissing(r.line ?? 0) : copy.addMany.sheet.line(r.page, r.line))}
                    </ThemedText>
                    <ThemedText variant="meta" numberOfLines={2}>
                      {worst.message}
                      {more > 0 ? ` · ${t.more(more)}` : ""}
                    </ThemedText>
                  </View>
                </View>
                <View style={styles.acts}>{buttons(GROUP_OF[worst.kind], r, worst)}</View>
              </View>
            ))}
          </View>
        );
      })}

      {fromPaper.length > 0 && actions.ask ? (
        <View style={styles.askAll}>
          <ThemedText variant="meta" style={styles.grow}>
            {t.askAllBody(fromPaper.length)}
          </ThemedText>
          <View style={styles.acts}>
            <Mini label={t.askAll} icon="share" dark onPress={() => actions.ask!(fromPaper)} testID="add-many-ask-all" />
            {actions.paste ? <Mini label={t.paste} onPress={actions.paste} testID="add-many-ask-paste" /> : null}
          </View>
        </View>
      ) : null}

      {notes.length > 0 ? (
        <View style={styles.group}>
          <View style={styles.grp}>
            <ThemedText style={[styles.grpText, { color: colors.muted }]}>{copy.addMany.sheet.notes}</ThemedText>
            <ThemedText style={styles.grpCount}>{notes.length}</ThemedText>
          </View>
          {notes.map(({ r, index, p }, n) => (
            <View key={`${r.id}-${n}`} style={styles.noteRow}>
              <ThemedText variant="meta" style={styles.noteNo}>
                {r.line ? `${r.page ?? 1}·${r.line}` : index + 1}
              </ThemedText>
              <ThemedText variant="meta" style={styles.grow} numberOfLines={2}>
                <ThemedText variant="meta" color={colors.ink}>
                  {r.values.name}
                </ThemedText>
                {` · ${p.message}`}
              </ThemedText>
            </View>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  list: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.huge * 2 },
  group: { gap: 7 },
  grp: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: 2 },
  grpText: { fontSize: fontSize.caption, fontFamily: fontFamily.bold, letterSpacing: 0.3, textTransform: "uppercase" },
  grpCount: { fontSize: fontSize.caption, fontFamily: fontFamily.semibold, color: colors.muted },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: 10,
    borderLeftWidth: 3,
    boxShadow: "0 1px 2px rgba(16, 24, 40, 0.06)",
  },
  r1: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  wh: {
    width: 40,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: colors.field,
    alignItems: "center",
  },
  whSmall: { fontSize: 10, fontFamily: fontFamily.bold, color: colors.muted },
  whBig: { fontSize: fontSize.callout, lineHeight: 20, fontFamily: fontFamily.bold, color: colors.ink, fontVariant: ["tabular-nums"] },
  grow: { flex: 1 },
  acts: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  askAll: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md, gap: spacing.sm },
  noteRow: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: 2 },
  noteNo: { width: 34 },
});
