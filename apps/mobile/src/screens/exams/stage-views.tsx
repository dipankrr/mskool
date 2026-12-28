import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { AppIcon } from "../../components/app-icon";
import { ThemedText } from "../../components/themed-text";
import { stageCopy as t } from "../../lib/exam-stage-copy";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, spacing } from "../../theme/tokens";
import {
  Go,
  MeterBar,
  Note,
  Pills,
  Row,
  SecHead,
  Tag,
  XCard,
  ink,
} from "./stage-ui";
import type { Seg, Tone } from "./stage-ui";

// ---------------------------------------------------------------------------
// Papers: All pill = one bar per class; a class pill = its grid (A1, A3)
// ---------------------------------------------------------------------------

export type ClassBar = { classId: string; name: string; ready: number; total: number; segments: Seg[] };

export type GridCell = {
  key: string;
  label: string;
  tone: Tone;
  onPress?: () => void;
} | null;

export type GridClass = {
  classId: string;
  columns: { key: string; label: string }[];
  subjects: { key: string; name: string; teacher: { you: boolean; others: string[] }; cells: GridCell[] }[];
};

export function PapersBlock({
  bars,
  grids,
  check,
  allLabel,
}: {
  bars: ClassBar[];
  grids: Map<string, GridClass>;
  check: boolean;
  allLabel: string;
}) {
  const [picked, setPicked] = useState<string>("all");
  // One class needs no choosing: its papers show at once.
  const only = bars.length === 1 && grids.has(bars[0]!.classId) ? bars[0]!.classId : null;
  const value = only ?? (picked === "all" || grids.has(picked) ? picked : "all");
  const grid = value === "all" ? null : (grids.get(value) ?? null);
  return (
    <>
      <SecHead title={t.marks.papers} />
      {only ? null : <Pills
        value={value}
        onChange={setPicked}
        options={[
          { value: "all", label: t.marks.all, count: allLabel },
          ...bars.map((bar) => ({ value: bar.classId, label: bar.name, count: `${bar.ready}/${bar.total}` })),
        ]}
        testIDPrefix="exam-papers-pill"
      />}
      {grid ? (
        <PaperGrid grid={grid} />
      ) : (
        <XCard testID="exam-papers-bars">
          {bars.map((bar, index) => (
            <Pressable
              key={bar.classId}
              onPress={() => setPicked(bar.classId)}
              accessibilityRole="button"
              style={[styles.cl, index > 0 ? styles.rule : null]}
              testID={`exam-papers-class-${bar.classId}`}
            >
              <View style={styles.clTop}>
                <ThemedText style={styles.clName}>{bar.name}</ThemedText>
                <ThemedText style={styles.clRight}>{t.marks.classReady(bar.ready, bar.total, check)}</ThemedText>
                <AppIcon name="chevronRight" size={14} color={colors.muted} />
              </View>
              <MeterBar segments={bar.segments} total={bar.total} style={styles.clBar} />
            </Pressable>
          ))}
        </XCard>
      )}
    </>
  );
}

const CELL_W = 84;

export function PaperGrid({ grid }: { grid: GridClass }) {
  return (
    <XCard testID={`exam-grid-${grid.classId}`}>
      <View style={styles.cols}>
        <ThemedText style={[styles.colHead, styles.grow]}>{t.marks.subject}</ThemedText>
        {grid.columns.map((col) => (
          <ThemedText key={col.key} style={[styles.colHead, { width: CELL_W, textAlign: "center" }]} numberOfLines={1}>
            {col.label}
          </ThemedText>
        ))}
      </View>
      {grid.subjects.map((subject, index) => (
        <View key={subject.key} style={[styles.gridRow, index > 0 ? styles.rule : null]}>
          <View style={styles.grow}>
            <ThemedText style={styles.gridName} numberOfLines={1}>
              {subject.name}
            </ThemedText>
            {subject.teacher.you || subject.teacher.others.length > 0 ? (
              <ThemedText style={styles.gridMeta} numberOfLines={1}>
                {subject.teacher.you ? <ThemedText style={styles.you}>{` ${t.marks.you} `}</ThemedText> : null}
                {subject.teacher.you && subject.teacher.others.length > 0 ? " " : ""}
                {subject.teacher.others.slice(0, subject.teacher.you ? 1 : 2).join(", ")}
                {subject.teacher.others.length > (subject.teacher.you ? 1 : 2) ? ` +${subject.teacher.others.length - (subject.teacher.you ? 1 : 2)}` : ""}
              </ThemedText>
            ) : null}
          </View>
          {subject.cells.map((cell, i) =>
            cell ? (
              <Pressable
                key={cell.key}
                onPress={cell.onPress}
                disabled={!cell.onPress}
                hitSlop={4}
                accessibilityRole={cell.onPress ? "button" : undefined}
                accessibilityLabel={`${subject.name} ${grid.columns[i]?.label ?? ""}: ${cell.label}`}
                testID={`exam-grid-cell-${cell.key}`}
              >
                <Tag label={cell.label} tone={cell.tone} width={CELL_W} />
              </Pressable>
            ) : (
              <View key={`empty-${i}`} style={{ width: CELL_W }} />
            ),
          )}
        </View>
      ))}
    </XCard>
  );
}

// ---------------------------------------------------------------------------
// Date tiles (indigo) for exam days
// ---------------------------------------------------------------------------

export function DateTile({ weekday, day, mode }: { weekday: string; day: string; mode: "today" | "next" | "past" }) {
  return (
    <View style={[styles.dt, mode === "today" ? styles.dtToday : mode === "past" ? styles.dtPast : null]}>
      <ThemedText style={[styles.dtW, mode === "today" ? styles.onDark : mode === "past" ? styles.dtPastText : null]}>{weekday}</ThemedText>
      <ThemedText style={[styles.dtD, mode === "today" ? styles.onDark : mode === "past" ? styles.dtPastText : null]}>{day}</ThemedText>
    </View>
  );
}

// ---------------------------------------------------------------------------
// One class on Results (C1, D2)
// ---------------------------------------------------------------------------

export type ClassCardData = {
  classId: string;
  name: string;
  state: "ready" | "check" | "published" | "waiting" | "stale" | "none" | "correction";
  publishedOn: string | null;
  tally: { pass: number; compartment: number; fail: number; absent: number; total: number } | null;
  avg: string | null;
  warn: { tone: "fail" | "wait"; text: string; action?: { label: string; onPress: () => void } } | null;
  cards: number;
  sections: string[];
  busy: boolean;
};

export function ClassCard({
  data,
  first,
  onOpen,
  onRecalc,
  onCards,
  onPrint,
  onPdf,
}: {
  data: ClassCardData;
  first: boolean;
  onOpen: () => void;
  onRecalc: () => void;
  onCards: () => void;
  onPrint: () => void;
  onPdf: () => void;
}) {
  const tag =
    data.state === "published"
      ? { label: data.publishedOn ? t.results.published(data.publishedOn) : t.results.ready, tone: "act" as Tone }
      : data.state === "correction"
        ? { label: t.results.correctionOpen, tone: "wait" as Tone }
        : data.state === "ready"
          ? { label: t.results.ready, tone: "act" as Tone }
          : data.state === "check"
            ? { label: t.results.checkThis, tone: "fail" as Tone }
            : data.state === "stale" || data.state === "none"
              ? { label: data.busy ? t.results.updating : data.state === "none" ? t.results.notWorked : t.results.changed, tone: "wait" as Tone }
              : { label: t.results.notPublished, tone: "wait" as Tone };
  const tl = data.tally;
  const published = data.state === "published" || data.state === "correction";
  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      style={({ pressed }) => [styles.rc, first ? null : styles.rule, pressed ? styles.pressed : null]}
      testID={`exam-results-class-${data.classId}`}
    >
      <View style={styles.rcTop}>
        <ThemedText style={styles.rcName}>{data.name}</ThemedText>
        <Tag label={tag.label} tone={tag.tone} />
      </View>
      {published ? (
        <>
          <View style={styles.nums}>
            <ThemedText style={styles.num}>
              <ThemedText style={styles.numB}>{data.cards}</ThemedText> {t.results.cards(data.cards).replace(/^\d+ /, "")}
            </ThemedText>
            <ThemedText style={styles.num}>{t.results.sections(data.sections)}</ThemedText>
          </View>
          <View style={styles.acts}>
            <Go label={t.results.cardsAct} tone="quiet" icon="reportCard" onPress={onCards} testID={`exam-cards-${data.classId}`} />
            <Go label={t.results.printAll} tone="quiet" icon="print" onPress={onPrint} testID={`exam-print-${data.classId}`} />
            <Go label={t.results.pdf} tone="quiet" icon="share" onPress={onPdf} testID={`exam-pdf-${data.classId}`} />
          </View>
        </>
      ) : tl ? (
        <>
          <View style={styles.spread}>
            {[
              { v: tl.pass, c: colors.accent },
              { v: tl.compartment, c: "#E9A3D9" },
              { v: tl.fail, c: ink.failBar },
              { v: tl.absent, c: colors.grabber },
            ].map((seg, i) =>
              seg.v > 0 ? <View key={i} style={{ flex: seg.v, backgroundColor: seg.c, height: 8 }} /> : null,
            )}
          </View>
          <View style={styles.nums}>
            <ThemedText style={styles.num}>
              <ThemedText style={styles.numB}>{tl.pass}</ThemedText> {t.results.pass}
            </ThemedText>
            {tl.compartment > 0 ? (
              <ThemedText style={styles.num}>
                <ThemedText style={[styles.numB, { color: ink.plum }]}>{tl.compartment}</ThemedText> {t.results.compartment}
              </ThemedText>
            ) : null}
            <ThemedText style={styles.num}>
              <ThemedText style={[styles.numB, { color: colors.tone.critical.fg }]}>{tl.fail}</ThemedText> {t.results.fail}
            </ThemedText>
            {tl.absent > 0 ? (
              <ThemedText style={styles.num}>
                <ThemedText style={styles.numB}>{tl.absent}</ThemedText> {t.results.absent}
              </ThemedText>
            ) : null}
            {data.avg ? <ThemedText style={[styles.num, styles.right]}>{t.results.avg(data.avg)}</ThemedText> : null}
          </View>
        </>
      ) : (
        <ThemedText style={[styles.num, { marginTop: 8 }]}>{data.state === "waiting" ? t.results.waitingRule : t.results.notComputed}</ThemedText>
      )}
      {data.warn ? (
        <View style={[styles.warn, { backgroundColor: data.warn.tone === "fail" ? colors.tone.critical.bg : colors.tone.caution.bg }]}>
          <AppIcon name={data.warn.tone === "fail" ? "filter" : "info"} size={15} color={data.warn.tone === "fail" ? colors.tone.critical.fg : colors.tone.caution.fg} />
          <ThemedText style={[styles.warnText, { color: data.warn.tone === "fail" ? colors.tone.critical.fg : colors.tone.caution.fg }]}>
            {data.warn.text}
          </ThemedText>
          {data.warn.action ? (
            <Pressable onPress={data.warn.action.onPress} hitSlop={8} accessibilityRole="button">
              <ThemedText style={[styles.warnAct, { color: data.warn.tone === "fail" ? colors.tone.critical.fg : colors.tone.caution.fg }]}>
                {data.warn.action.label}
              </ThemedText>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {(data.state === "stale" || data.state === "none") && !data.busy ? (
        <View style={styles.acts}>
          <Go label={data.state === "none" ? t.results.workOut : t.results.recalc} tone="wait" icon="refresh" onPress={onRecalc} testID={`exam-recalc-${data.classId}`} />
        </View>
      ) : null}
      {data.state === "waiting" || data.state === "correction" ? (
        <View style={styles.acts}>
          <Go label={t.results.openResults} onPress={onOpen} />
        </View>
      ) : null}
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// The teacher's own papers (F3)
// ---------------------------------------------------------------------------

export type MyPaper = {
  key: string;
  label: string;
  meta: string;
  state: "partial" | "notStarted" | "entered" | "checked";
  onPress: () => void;
};

export function TeacherPapers({ papers, note }: { papers: MyPaper[]; note: string | null }) {
  const todo = papers.filter((p) => p.state === "partial" || p.state === "notStarted");
  const done = papers.filter((p) => p.state === "entered" || p.state === "checked");
  return (
    <>
      {todo.length > 0 ? (
        <>
          <SecHead title={t.teacher.toEnter} count={todo.length} />
          <XCard>
            {todo.map((p, i) => (
              <Row
                key={p.key}
                first={i === 0}
                icon="marks"
                tone={p.state === "partial" ? "wait" : "quiet"}
                title={p.label}
                meta={p.meta}
                onPress={p.onPress}
                right={<Go label={p.state === "partial" ? t.teacher.continue : t.teacher.start} onPress={p.onPress} />}
                testID={`exam-mine-${p.key}`}
              />
            ))}
          </XCard>
        </>
      ) : null}
      {done.length > 0 ? (
        <>
          <SecHead title={t.teacher.done} />
          <XCard>
            {done.map((p, i) => (
              <Row
                key={p.key}
                first={i === 0}
                icon={p.state === "checked" ? "lock" : "check"}
                tone={p.state === "checked" ? "blue" : "act"}
                title={p.label}
                meta={p.meta}
                onPress={p.onPress}
                right={<Tag label={p.state === "checked" ? t.marks.tags.checked : t.marks.tags.entered} tone={p.state === "checked" ? "blue" : "act"} />}
                testID={`exam-mine-${p.key}`}
              />
            ))}
          </XCard>
        </>
      ) : null}
      {note ? <Note tone="white" body={note} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  pressed: { backgroundColor: colors.field },
  onDark: { color: colors.onAccent },
  right: { marginLeft: "auto" },

  cl: { paddingVertical: spacing.md, paddingHorizontal: 14 },
  clTop: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  clName: { flex: 1, fontSize: fontSize.small, fontFamily: fontFamily.semibold, color: colors.ink },
  clRight: { fontSize: fontSize.fine, color: colors.muted, fontVariant: ["tabular-nums"] },
  clBar: { marginTop: spacing.sm },

  cols: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingTop: 9,
    paddingBottom: 7,
    paddingLeft: 14,
    paddingRight: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.hairline,
  },
  colHead: { fontSize: fontSize.micro, fontFamily: fontFamily.semibold, letterSpacing: 0.5, textTransform: "uppercase", color: colors.muted },
  gridRow: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 52, paddingVertical: 8, paddingLeft: 14, paddingRight: 12 },
  gridName: { fontSize: fontSize.body, fontFamily: fontFamily.semibold, color: colors.ink },
  gridMeta: { fontSize: fontSize.fine, color: colors.muted, marginTop: 1 },
  // Inline so the row keeps its height: a tinted word, not a block tag.
  you: { fontSize: fontSize.fine, fontFamily: fontFamily.semibold, color: colors.accentDeep, backgroundColor: colors.tone.positive.bg, borderRadius: 4 },

  dt: { width: 44, borderRadius: 12, paddingTop: 6, paddingBottom: 5, alignItems: "center", backgroundColor: ink.indigoTint },
  dtToday: { backgroundColor: ink.indigo },
  dtPast: { backgroundColor: colors.tone.neutral.bg },
  dtPastText: { color: colors.chevron },
  dtW: { fontSize: 10, fontFamily: fontFamily.semibold, textTransform: "uppercase", letterSpacing: 0.4, color: ink.indigo },
  dtD: { fontSize: fontSize.callout, fontFamily: fontFamily.bold, color: ink.indigo, lineHeight: 19 },

  rc: { padding: 14 },
  rcTop: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  rcName: { flex: 1, fontSize: fontSize.callout, fontFamily: fontFamily.bold, letterSpacing: -0.2, color: colors.ink },
  spread: { flexDirection: "row", height: 8, borderRadius: 99, overflow: "hidden", gap: 2, marginTop: 10 },
  nums: { flexDirection: "row", gap: 14, marginTop: spacing.sm, alignItems: "baseline" },
  num: { fontSize: fontSize.fine, color: colors.muted, fontVariant: ["tabular-nums"] },
  numB: { fontSize: fontSize.fine, fontFamily: fontFamily.semibold, color: colors.ink },
  warn: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start", marginTop: 10, paddingVertical: 9, paddingHorizontal: 10, borderRadius: 12 },
  warnText: { flex: 1, fontSize: fontSize.fine, lineHeight: 18 },
  warnAct: { fontSize: fontSize.fine, fontFamily: fontFamily.semibold },
  acts: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md, flexWrap: "wrap" },
});
