import { useState } from "react";
import type { ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { AppIcon } from "../../components/app-icon";
import { StatusPill } from "../../components/status-pill";
import { ThemedText } from "../../components/themed-text";
import { examCopy } from "../../lib/exam-copy";
import { stageIndex } from "../../lib/exams";
import { cellState } from "../../lib/exam-view";
import type { ProgressRow } from "../../lib/exam-view";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { stageLabel } from "./meta";

import { pal } from "./palette";
const c = examCopy.hub;

/** The seven stages as dots, the current one lit, with its word beside them. */
export function StageLine({ status, detail }: { status: string; detail?: string | null }) {
  const at = stageIndex(status);
  return (
    <View
      style={styles.stage}
      accessible
      accessibilityLabel={[stageLabel(status), detail].filter(Boolean).join(", ")}
      testID="exam-hub-stage"
    >
      <View style={styles.dots}>
        {[0, 1, 2, 3, 4, 5, 6].map((index) => (
          <View
            key={index}
            style={[
              styles.dot,
              index < at ? styles.dotDone : null,
              index === at ? styles.dotNow : null,
            ]}
          />
        ))}
      </View>
      <ThemedText variant="meta" numberOfLines={1} style={styles.grow}>
        <ThemedText variant="bodyStrong">{stageLabel(status)}</ThemedText>
        {detail ? ` · ${detail}` : ""}
      </ThemedText>
    </View>
  );
}

export function Surface({ children, testID, pad = false }: { children: ReactNode; testID?: string; pad?: boolean }) {
  return (
    <View style={[styles.surface, pad ? styles.surfacePad : null]} testID={testID}>
      {children}
    </View>
  );
}

/** A label, a big "31 of 42", and either one bar or one bar per class. */
export function CountCard({
  label,
  done,
  total,
  classes,
  tone = "accent",
  testID,
}: {
  label: string;
  done: number;
  total: number;
  classes?: { key: string; name: string; done: number; total: number }[];
  tone?: "accent" | "positive";
  testID?: string;
}) {
  const fill = tone === "positive" ? pal.done.fg : pal.act.solid;
  return (
    <Surface pad testID={testID}>
      <ThemedText variant="tab" color={colors.muted}>
        {label}
      </ThemedText>
      <ThemedText variant="title" style={styles.big}>
        {done.toLocaleString("en-IN")}
        <ThemedText variant="body" color={colors.muted}>
          {` ${c.of} ${total.toLocaleString("en-IN")}`}
        </ThemedText>
      </ThemedText>
      {classes && classes.length > 1 ? (
        <View style={styles.classBars}>
          {classes.map((row) => (
            <View key={row.key} style={styles.classBar}>
              <View style={styles.classBarHead}>
                <ThemedText variant="meta">{row.name}</ThemedText>
                <ThemedText variant="meta" color={colors.muted}>
                  {`${row.done}/${row.total}`}
                </ThemedText>
              </View>
              <Bar pct={row.total > 0 ? row.done / row.total : 0} color={fill} />
            </View>
          ))}
        </View>
      ) : (
        <View style={styles.oneBar}>
          <Bar pct={total > 0 ? done / total : 0} color={fill} />
        </View>
      )}
    </Surface>
  );
}

export function Bar({ pct, color = pal.done.fg }: { pct: number; color?: string }) {
  return (
    <View style={styles.track}>
      <View style={[styles.fill, { width: `${Math.round(Math.min(1, Math.max(0, pct)) * 100)}%`, backgroundColor: color }]} />
    </View>
  );
}

/** A row in a view's list: a title, one line, an optional act on the right. */
export function ListRow({
  title,
  meta,
  metaTone,
  action,
  actionTone = "act",
  pill,
  first,
  onPress,
  testID,
}: {
  title: string;
  meta: string | null;
  metaTone?: "caution" | "muted";
  action?: string | null;
  /** Amber for an act that clears a wait (Verify), green otherwise. */
  actionTone?: "act" | "wait";
  pill?: { label: string; tone: "neutral" | "positive" | "caution" } | null;
  first: boolean;
  onPress?: () => void;
  testID?: string;
}) {
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={[title, meta, action].filter(Boolean).join(", ")}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.row, first ? null : styles.rule, pressed ? styles.pressed : null]}
      testID={testID}
    >
      <View style={styles.grow}>
        <ThemedText variant="bodyStrong" numberOfLines={1}>
          {title}
        </ThemedText>
        {meta ? (
          <ThemedText
            variant="meta"
            color={metaTone === "caution" ? colors.tone.caution.fg : colors.muted}
            numberOfLines={2}
          >
            {meta}
          </ThemedText>
        ) : null}
      </View>
      {pill ? <StatusPill label={pill.label} tone={pill.tone} /> : null}
      {action ? (
        <View style={[styles.go, { backgroundColor: pal[actionTone].bg }]}>
          <ThemedText variant="caption" color={pal[actionTone].fg}>
            {action}
          </ThemedText>
        </View>
      ) : null}
    </Pressable>
  );
}

/** "6 more" under a cut list; tapping shows the rest. */
export function MoreRow({ count, onPress }: { count: number; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.more, styles.rule, pressed ? styles.pressed : null]}
      testID="exam-hub-more"
    >
      <ThemedText variant="bodyStrong" color={pal.act.fg}>
        {c.more(count)}
      </ThemedText>
    </Pressable>
  );
}

/** A list cut to `limit` with a "N more" row. */
export function useCut<T>(items: readonly T[], limit: number): { shown: readonly T[]; hidden: number; expand: () => void } {
  const [open, setOpen] = useState(false);
  if (open || items.length <= limit + 1) return { shown: items, hidden: 0, expand: () => setOpen(true) };
  return { shown: items.slice(0, limit), hidden: items.length - limit, expand: () => setOpen(true) };
}

export function SectionHead({ title, count, right }: { title: string; count?: number; right?: string | null }) {
  return (
    <View style={styles.sectionHead}>
      <ThemedText variant="name">{title}</ThemedText>
      {count ? (
        <View style={styles.count}>
          <ThemedText variant="caption" color={colors.onAccent}>
            {count}
          </ThemedText>
        </View>
      ) : null}
      <View style={styles.grow} />
      {right ? (
        <ThemedText variant="caption" color={colors.muted}>
          {right}
        </ThemedText>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// The subject × section grid ("Whole exam")
// ---------------------------------------------------------------------------

export type GridSubject = {
  subjectId: string;
  name: string;
  marking: string | null;
  /** Per column: the progress row of the paper that section sits, or null (doesn't sit). */
  cells: (ProgressRow | null)[];
};

export function ProgressGrid({
  columns,
  subjects,
  onOpen,
}: {
  columns: { key: string; label: string }[];
  subjects: GridSubject[];
  onOpen: (row: ProgressRow) => void;
}) {
  const scroll = columns.length > 4;
  const table = (
    <View style={scroll ? { width: 118 + columns.length * 76 } : styles.gridFull}>
      <View style={styles.gridHead}>
        <ThemedText variant="tab" color={colors.muted} style={styles.gridSubject}>
          {c.gridSubject}
        </ThemedText>
        {columns.map((column) => (
          <ThemedText key={column.key} variant="tab" color={colors.muted} style={styles.gridCol} numberOfLines={1}>
            {column.label}
          </ThemedText>
        ))}
      </View>
      {subjects.map((subject) => (
        <View key={subject.subjectId} style={styles.gridRow}>
          <View style={styles.gridSubject}>
            <ThemedText variant="bodyStrong" numberOfLines={1}>
              {subject.name}
            </ThemedText>
            {subject.marking ? (
              <ThemedText variant="tab" color={colors.muted} numberOfLines={1}>
                {subject.marking}
              </ThemedText>
            ) : null}
          </View>
          {subject.cells.map((cell, index) => (
            <GridCell key={columns[index]!.key} cell={cell} label={`${subject.name}, ${columns[index]!.label}`} onOpen={onOpen} />
          ))}
        </View>
      ))}
    </View>
  );
  return (
    <Surface testID="exam-hub-grid">
      {scroll ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.gridPad}>
          {table}
        </ScrollView>
      ) : (
        <View style={styles.gridPad}>{table}</View>
      )}
      <View style={styles.legend}>
        {[
          { key: "done", label: c.legendDone, style: styles.cellDone },
          { key: "part", label: c.legendPart, style: styles.cellPart },
          { key: "none", label: c.legendNone, style: styles.cellNone },
          { key: "na", label: c.legendNa, style: styles.cellNa },
        ].map((item) => (
          <View key={item.key} style={styles.legendItem}>
            <View style={[styles.legendSwatch, item.style]} />
            <ThemedText variant="tab" color={colors.muted}>
              {item.label}
            </ThemedText>
          </View>
        ))}
      </View>
    </Surface>
  );
}

function GridCell({ cell, label, onOpen }: { cell: ProgressRow | null; label: string; onOpen: (row: ProgressRow) => void }) {
  if (!cell) {
    return (
      <View style={styles.gridCol} accessible accessibilityLabel={`${label}: ${c.legendNa}`}>
        <View style={[styles.cell, styles.cellNa]}>
          <ThemedText variant="meta" color={colors.muted}>
            —
          </ThemedText>
        </View>
      </View>
    );
  }
  const state = cellState(cell);
  const text =
    state === "done"
      ? `✓ ${cell.students}`
      : state === "empty"
        ? "0"
        : `${cell.entered}/${cell.students}`;
  const sub =
    state === "part" ? c.cellLeft(cell.students - cell.entered) : state === "none" ? c.cellNotStarted : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${cell.entered} of ${cell.students} entered`}
      onPress={() => onOpen(cell)}
      style={({ pressed }) => [styles.gridCol, pressed ? styles.pressedSoft : null]}
    >
      <View
        style={[
          styles.cell,
          state === "done" ? styles.cellDone : state === "part" ? styles.cellPart : state === "none" ? styles.cellNone : styles.cellNa,
        ]}
      >
        <ThemedText
          variant="caption"
          color={state === "done" ? colors.tone.positive.fg : state === "part" ? colors.tone.caution.fg : colors.muted}
        >
          {text}
        </ThemedText>
        {sub ? (
          <ThemedText variant="tab" color={colors.muted} style={styles.cellSub} numberOfLines={1}>
            {sub}
          </ThemedText>
        ) : null}
      </View>
    </Pressable>
  );
}

/** The two starts for an exam with no papers: copy (blue) or fresh (purple). */
export function StartChoices({ onCopy, onFresh }: { onCopy: () => void; onFresh: () => void }) {
  return (
    <View style={styles.starts}>
      <ThemedText variant="name" style={styles.startsTitle}>
        {examCopy.setup.howStart}
      </ThemedText>
      <Surface testID="exam-start-choices">
        <StartRow icon="copySession" hue={pal.copy} title={examCopy.setup.copyTitle} body={examCopy.setup.copyBody} first onPress={onCopy} testID="exam-start-copy" />
        <StartRow icon="add" hue={pal.fresh} title={examCopy.setup.freshTitle} body={examCopy.setup.freshBody} onPress={onFresh} testID="exam-start-fresh" />
      </Surface>
      <ThemedText variant="meta" color={colors.muted} style={styles.startsNote}>
        {examCopy.setup.editableNote}
      </ThemedText>
    </View>
  );
}

function StartRow({
  icon,
  hue,
  title,
  body,
  first,
  onPress,
  testID,
}: {
  icon: "copySession" | "add";
  hue: { fg: string; bg: string };
  title: string;
  body: string;
  first?: boolean;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${body}`}
      onPress={onPress}
      style={({ pressed }) => [styles.startRow, first ? null : styles.rule, pressed ? styles.pressed : null]}
      testID={testID}
    >
      <View style={[styles.startIcon, { backgroundColor: hue.bg }]}>
        <AppIcon name={icon} size={20} color={hue.fg} />
      </View>
      <View style={styles.grow}>
        <ThemedText variant="bodyStrong">{title}</ThemedText>
        <ThemedText variant="meta" color={colors.muted}>
          {body}
        </ThemedText>
      </View>
      <AppIcon name="chevronRight" size={16} color={colors.chevron} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  starts: {
    gap: spacing.sm,
  },
  startsTitle: {
    marginHorizontal: spacing.xs,
  },
  startsNote: {
    marginHorizontal: spacing.xs,
  },
  startRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg - 2,
    paddingVertical: spacing.md,
  },
  startIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  grow: {
    flex: 1,
  },
  stage: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  dots: {
    flexDirection: "row",
    gap: 4,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.hairline,
  },
  dotDone: {
    backgroundColor: pal.done.fg,
  },
  dotNow: {
    width: 18,
    backgroundColor: colors.ink,
  },
  surface: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardLine,
    borderRadius: radius.lg,
    overflow: "hidden",
  },
  surfacePad: {
    padding: spacing.lg - 2,
  },
  big: {
    marginTop: spacing.xs,
  },
  classBars: {
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  classBar: {
    gap: 4,
  },
  classBarHead: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  oneBar: {
    marginTop: spacing.md,
  },
  track: {
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.field,
    overflow: "hidden",
  },
  fill: {
    height: 7,
    borderRadius: 4,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg - 2,
    paddingVertical: spacing.md,
    minHeight: 56,
  },
  rule: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  pressed: {
    backgroundColor: colors.field,
  },
  pressedSoft: {
    opacity: 0.7,
  },
  go: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.full,
    backgroundColor: pal.act.bg,
  },
  more: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 46,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: spacing.sm,
    marginHorizontal: spacing.xs,
  },
  count: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.tone.caution.fg,
  },
  gridPad: {
    padding: spacing.md,
  },
  gridFull: {
    width: "100%",
  },
  gridHead: {
    flexDirection: "row",
    alignItems: "center",
    paddingBottom: spacing.xs,
  },
  gridRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  gridSubject: {
    width: 118,
    paddingRight: spacing.xs,
  },
  gridCol: {
    flex: 1,
    flexBasis: 0,
    minWidth: 60,
    paddingHorizontal: 3,
    textAlign: "center",
  },
  cell: {
    minHeight: 38,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 2,
  },
  cellSub: {
    fontSize: 10,
    lineHeight: 12,
  },
  cellDone: {
    backgroundColor: colors.tone.positive.bg,
  },
  cellPart: {
    backgroundColor: colors.tone.caution.bg,
  },
  cellNone: {
    backgroundColor: colors.field,
  },
  cellNa: {
    backgroundColor: colors.canvas,
  },
  legend: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: spacing.md,
    rowGap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  legendSwatch: {
    width: 10,
    height: 10,
    borderRadius: 3,
  },
});
