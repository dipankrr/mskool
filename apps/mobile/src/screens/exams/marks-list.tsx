import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { FlatList, Pressable, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { AppIcon } from "../../components/app-icon";
import { ThemedText } from "../../components/themed-text";
import { cellKey, isBelowPass, isLockedStatus } from "../../lib/exam-draft";
import type { Cell, ExemptionType, PaperDraft } from "../../lib/exam-draft";
import { displayMarks } from "../../lib/exams";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, gutter, spacing } from "../../theme/tokens";
import { Cta, ExamSheet, FootBar, MeterBar, Note, Pills, ink } from "./stage-ui";
import type { RosterStudent } from "./types";

/**
 * MARKS ENTRY, as drawn in mockup B1/B2/B3/F1/F2 (ADR-078). One list of
 * 48px rows, one column per part with the total on the right, our own number
 * pad (one tap for Absent, Next to the next empty mark), checking as a tick
 * column on the same list, and locks that say why with Unlock right there.
 * The PaperDraft store (exam-draft) still owns every typed value and save.
 */

export type MarksColumn = { id: string; name: string; max: string; pass: number };

export type MarksFilter = "all" | "toCheck" | "below" | "absent" | "missing";

type PadKeyName = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "⌫" | "NEXT" | "ABS" | ".5" | "EX";

export const marksCopy = {
  of: (n: number, total: number) => `${n} of ${total}`,
  col: "#",
  student: "Student",
  marks: "Marks",
  total: "Total",
  absentShort: "Abs",
  absent: "Absent",
  medicalShort: "Med",
  medical: "Medical",
  remarkTag: "Remark added",
  openStudentHint: "Opens Medical, exemption and remark for this student",
  exempt: "Exempt",
  changed: "changed",
  savedAsYouGo: "saved as you go",
  overMax: (max: string) => `More than ${max}. Check the mark.`,
  notNumber: "That isn't a mark. Type a number.",
  outOf: (max: string) => `out of ${max}`,
  roll: (r: string) => `roll ${r}`,
  next: "Next",
  filters: { all: "All", toCheck: "To check", below: "Below pass", absent: "Absent", missing: "Missing" },
  checkedHint: (n: number, of: number) => `${n} of ${of} checked · tap a mark to fix it first`,
  checkRest: (n: number) => `Check the other ${n}`,
  allChecked: "Every mark here is checked",
  enterRest: "The rest can be checked once they are entered",
  lockTitle: "Checked marks are locked",
  lockBody: "So they can't change by accident. Tap one to unlock and fix it; it will need checking again.",
  unlockTitle: (name: string, value: string) => `${name} · ${value}`,
  unlockBody: "Unlocking puts this mark back to \"entered\" until someone checks it again.",
  unlockNoRight: "Ask someone who can check marks to unlock it.",
  unlock: "Unlock and fix",
  keep: "Keep it",
  exemptTitle: (name: string) => `Exempt ${name}?`,
  exemptMeta: (subject: string, part: string, max: string, many: boolean) =>
    many ? `${subject} · ${part} (${max}). The other parts keep their marks.` : `${subject} (${max}).`,
  why: "Why",
  note: "Note",
  noteHint: " (optional, staff only)",
  notePlaceholder: "e.g. certificate from the doctor",
  reasons: { medical: "Medical", disability: "Disability", board_approved: "Board approved", other: "Other" } as Record<ExemptionType, string>,
  exemptNote: "How an exempt part counts follows your school's rule (left out of the total, or counted as zero). The card shows it as exempt.",
  markExempt: "Mark exempt",
  cancel: "Cancel",
  saved: "All changes saved",
  saving: "Saving…",
  typing: "Typing…",
  unsaved: (n: number) => `${n} not saved`,
  retry: "Retry",
  empty: "No students to show",
  staleTitle: "Marks changed",
  staleBody: "Some marks changed while you were looking. Check them again.",
};

type Focus = { studentId: string; componentId: string } | null;

export function MarksList({
  title,
  onBack,
  meta,
  notes,
  draft,
  version,
  roster,
  columns,
  editable,
  showTicks,
  canUnlock,
  progress,
  filterCounts,
  filter,
  onFilter,
  onVerifyStudent,
  onVerifyRest,
  checkedCount,
  restCount,
  onUnlock,
  saveLine,
  subjectName,
  listRef,
  onRefresh,
  refreshing,
  onOpenStudent,
}: {
  title: string;
  onBack: () => void;
  meta: string | null;
  notes?: ReactNode;
  draft: PaperDraft;
  version: number;
  roster: RosterStudent[];
  columns: MarksColumn[];
  editable: boolean;
  showTicks: boolean;
  canUnlock: boolean;
  progress: { done: number; total: number };
  filterCounts: Partial<Record<MarksFilter, number>>;
  filter: MarksFilter;
  onFilter: (f: MarksFilter) => void;
  onVerifyStudent: (studentId: string) => void;
  onVerifyRest: () => void;
  checkedCount: number;
  restCount: number;
  onUnlock: (studentId: string) => Promise<void>;
  saveLine: { tone: "ok" | "busy" | "failed"; text: string; onRetry?: () => void };
  subjectName: string;
  listRef: React.RefObject<FlatList<RosterStudent> | null>;
  onRefresh: () => void;
  refreshing: boolean;
  /** Tapping a name opens the student's sheet: Medical, exemption, remark. */
  onOpenStudent?: (studentId: string) => void;
}) {
  void version;
  const insets = useSafeAreaInsets();
  const [focus, setFocus] = useState<Focus>(null);
  const [columnMode, setColumnMode] = useState<string | null>(null);
  const [unlockFor, setUnlockFor] = useState<{ studentId: string; value: string } | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [exemptFor, setExemptFor] = useState<{ studentId: string; componentId: string } | null>(null);
  const [reason, setReason] = useState<ExemptionType>("medical");
  const [note, setNote] = useState("");
  const typed = useRef(false);

  const many = columns.length > 1;
  const cellOf = (studentId: string, componentId: string): Cell | undefined => draft.get(cellKey(studentId, componentId));
  const locked = (cell: Cell | undefined) => Boolean(cell && isLockedStatus(cell.base.status));
  const shown = (cell: Cell | undefined) => {
    if (!cell) return { text: "–", kind: "empty" as const };
    if (cell.absent && cell.medical) return { text: many ? marksCopy.medicalShort : marksCopy.medical, kind: "absent" as const };
    if (cell.absent) return { text: many ? marksCopy.absentShort : marksCopy.absent, kind: "absent" as const };
    if (cell.exempt) return { text: marksCopy.exempt, kind: "exempt" as const };
    if (cell.text.trim() === "") return { text: "–", kind: "empty" as const };
    return { text: cell.text, kind: "value" as const };
  };
  const studentTotal = (studentId: string) => {
    let sum = 0;
    let max = 0;
    let any = false;
    let complete = true;
    for (const col of columns) {
      const cell = cellOf(studentId, col.id);
      if (cell?.exempt) continue;
      max += Number(col.max);
      if (!cell || cell.absent) {
        if (!cell?.absent) complete = false;
        continue;
      }
      const n = Number(cell.text);
      if (cell.text.trim() === "" || !Number.isFinite(n)) {
        complete = false;
        continue;
      }
      any = true;
      sum += n;
    }
    return { sum, max, any, complete };
  };

  const order = (studentId: string, componentId: string) => {
    const s = roster.findIndex((r) => r.studentId === studentId);
    const c = columns.findIndex((col) => col.id === componentId);
    return { s, c };
  };
  const editableCell = (studentId: string, componentId: string) => {
    const cell = cellOf(studentId, componentId);
    return editable && cell !== undefined && !locked(cell);
  };
  const moveNext = (from: { studentId: string; componentId: string }) => {
    const { s, c } = order(from.studentId, from.componentId);
    const seq: { studentId: string; componentId: string }[] = [];
    if (columnMode || !many) {
      const comp = columnMode ?? from.componentId;
      for (let i = s + 1; i < roster.length; i++) seq.push({ studentId: roster[i]!.studentId, componentId: comp });
    } else {
      for (let i = c + 1; i < columns.length; i++) seq.push({ studentId: from.studentId, componentId: columns[i]!.id });
      for (let i = s + 1; i < roster.length; i++) for (const col of columns) seq.push({ studentId: roster[i]!.studentId, componentId: col.id });
    }
    const next = seq.find((p) => editableCell(p.studentId, p.componentId)) ?? null;
    setFocus(next);
    typed.current = false;
    if (next) {
      const index = roster.findIndex((r) => r.studentId === next.studentId);
      if (index >= 0) listRef.current?.scrollToIndex({ index, viewPosition: 0.3, animated: true });
    }
  };
  const commitFocus = () => {
    if (focus) draft.commit(focus.studentId, focus.componentId);
  };

  // Keystrokes after the first don't bump the draft's global version (the cell
  // was already dirty), so follow the focused student's cells directly; without
  // this the box kept showing the first digit while later ones were stored.
  const focusId = focus?.studentId ?? null;
  const subscribeFocus = useCallback(
    (cb: () => void) => (focusId ? draft.subscribeStudent(focusId, cb) : () => undefined),
    [draft, focusId],
  );
  const focusSig = useSyncExternalStore(subscribeFocus, () => (focusId ? draft.studentSignature(focusId) : ""));

  const press = (key: PadKeyName) => {
    if (!focus) return;
    const cell = cellOf(focus.studentId, focus.componentId);
    if (!cell || locked(cell)) return;
    // The first key on a cell that already holds a value replaces it.
    const base = typed.current ? cell.text : "";
    if (key === "NEXT") {
      commitFocus();
      // 150 out of 100 isn't saved: stay on it, so the reason above the keys is read.
      const problem = draft.get(cellKey(focus.studentId, focus.componentId))?.problem;
      if (problem && problem.kind !== "server" && problem.kind !== "conflict") {
        typed.current = false;
        return;
      }
      moveNext(focus);
      return;
    }
    if (key === "ABS") {
      draft.setAbsent(focus.studentId, focus.componentId, true);
      moveNext(focus);
      return;
    }
    if (key === "EX") {
      setExemptFor(focus);
      return;
    }
    if (key === "⌫") {
      draft.setText(focus.studentId, focus.componentId, (typed.current ? cell.text : cell.text).slice(0, -1));
      typed.current = true;
      return;
    }
    if (key === ".5") {
      if (base.includes(".")) return;
      draft.setText(focus.studentId, focus.componentId, `${base === "" ? "0" : base}.5`);
      typed.current = true;
      return;
    }
    draft.setText(focus.studentId, focus.componentId, `${base}${key}`);
    typed.current = true;
  };

  const focusStudent = focus ? roster.find((r) => r.studentId === focus.studentId) : null;
  const focusCol = focus ? columns.find((c) => c.id === focus.componentId) : null;

  const header = (
    <View>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={8} onPress={onBack} style={styles.back} testID="paper-back">
          <AppIcon name="chevronLeft" size={22} color={colors.ink} />
        </Pressable>
        <View style={styles.grow}>
          <ThemedText style={styles.title} numberOfLines={1} testID="paper-title">
            {title}
          </ThemedText>
          {meta ? (
            <ThemedText style={styles.meta} numberOfLines={1}>
              {meta}
            </ThemedText>
          ) : null}
        </View>
      </View>
      {notes ? <View style={styles.notes}>{notes}</View> : null}
      {!showTicks ? (
        <View style={styles.ehead}>
          <MeterBar segments={[{ value: progress.done, color: colors.accent }]} total={progress.total} height={6} style={styles.grow} />
          <ThemedText style={styles.eheadText}>{marksCopy.of(progress.done, progress.total)}</ThemedText>
        </View>
      ) : null}
      {Object.keys(filterCounts).length > 0 ? (
        <Pills
          value={filter}
          onChange={onFilter}
          style={styles.chips}
          options={(Object.keys(filterCounts) as MarksFilter[]).map((key) => ({
            value: key,
            label: marksCopy.filters[key],
            count: String(filterCounts[key] ?? 0),
            tone: key === "below" ? ("fail" as const) : undefined,
          }))}
          testIDPrefix="paper-filter"
        />
      ) : null}
      <View style={[styles.cols, styles.cardTop]}>
        <ThemedText style={[styles.colText, styles.cRoll]}>{marksCopy.col}</ThemedText>
        <ThemedText style={[styles.colText, styles.grow]}>{marksCopy.student}</ThemedText>
        {many ? (
          <>
            {columns.map((col) => (
              <ThemedText key={col.id} style={[styles.colText, styles.cPart]} numberOfLines={1}>
                {`${col.name.slice(0, 2)} ${displayMarks(col.max)}`}
              </ThemedText>
            ))}
            <ThemedText style={[styles.colText, styles.cTotal]}>{marksCopy.total}</ThemedText>
          </>
        ) : (
          <ThemedText style={[styles.colText, styles.cValue]}>{marksCopy.marks}</ThemedText>
        )}
        {showTicks || roster.some((r) => columns.some((c) => locked(cellOf(r.studentId, c.id)))) ? <View style={styles.cTick} /> : null}
      </View>
    </View>
  );

  const listHasLock = roster.some((r) => columns.some((c) => locked(cellOf(r.studentId, c.id))));

  const renderRow = ({ item, index }: { item: RosterStudent; index: number }) => {
    const anyLocked = columns.some((c) => locked(cellOf(item.studentId, c.id)));
    const allLocked = columns.every((c) => locked(cellOf(item.studentId, c.id)));
    const changed = columns.some((c) => cellOf(item.studentId, c.id)?.remoteChange);
    const allEntered = columns.every((c) => {
      const cell = cellOf(item.studentId, c.id);
      return cell && (cell.base.status === "entered" || isLockedStatus(cell.base.status));
    });
    const current = focus?.studentId === item.studentId;
    const total = studentTotal(item.studentId);
    const hasRemark = Boolean(cellOf(item.studentId, columns[0]?.id ?? "")?.remark);
    const last = index === roster.length - 1;
    return (
      <View style={[styles.mk, current ? styles.mkCur : null, index > 0 ? styles.rule : null, last ? styles.cardBottom : null]} testID={`paper-row-${item.studentId}`}>
        <ThemedText style={styles.roll}>{item.rollNumber ?? "–"}</ThemedText>
        <Pressable
          style={styles.nameHit}
          disabled={!onOpenStudent}
          onPress={() => onOpenStudent?.(item.studentId)}
          accessibilityRole="button"
          accessibilityHint={marksCopy.openStudentHint}
          testID={`paper-name-${item.studentId}`}
        >
          <ThemedText style={styles.name} numberOfLines={1}>
            {`${item.firstName} ${item.lastName}`.trim()}
            {changed ? <ThemedText style={styles.changed}>{`  ${marksCopy.changed}`}</ThemedText> : null}
          </ThemedText>
          {hasRemark ? <ThemedText style={styles.remarkTag} numberOfLines={1}>{marksCopy.remarkTag}</ThemedText> : null}
        </Pressable>
        {columns.map((col) => {
          const cell = cellOf(item.studentId, col.id);
          const s = shown(cell);
          const isLocked = locked(cell);
          const on = current && focus?.componentId === col.id;
          const below = cell && s.kind === "value" && !(on && typed.current) && isBelowPass(cell, col.pass);
          return (
            <Pressable
              key={col.id}
              accessibilityRole="button"
              accessibilityLabel={`${item.firstName} ${col.name}: ${s.text}`}
              onPress={() => {
                if (isLocked) {
                  setUnlockFor({ studentId: item.studentId, value: s.text });
                  return;
                }
                if (!editable || !cell) return;
                commitFocus();
                typed.current = false;
                setFocus({ studentId: item.studentId, componentId: col.id });
                // Keep the row being typed above the pad (it opens over the
                // lower half of the list).
                setTimeout(() => listRef.current?.scrollToIndex({ index, viewPosition: 0.3, animated: true }), 50);
              }}
              style={[
                many ? styles.pv : styles.v,
                on ? styles.vOn : null,
                s.kind === "exempt" ? styles.vExempt : null,
                s.kind === "absent" ? styles.vAbsentBox : null,
              ]}
              testID={`paper-cell-${item.studentId}-${col.id}`}
            >
              <ThemedText
                style={[
                  styles.vText,
                  s.kind === "empty" ? { color: colors.chevron } : null,
                  s.kind === "absent" ? styles.vAbsent : null,
                  s.kind === "exempt" ? styles.vExemptText : null,
                  below ? { color: colors.tone.critical.fg } : null,
                  cell?.phase === "failed" || cell?.problem ? { color: colors.tone.caution.fg } : null,
                ]}
                numberOfLines={1}
              >
                {on && typed.current ? `${s.text}_` : s.text}
              </ThemedText>
            </Pressable>
          );
        })}
        {many ? (
          <ThemedText style={[styles.tot, !total.complete ? { color: colors.chevron } : null]}>
            {total.any ? `${displayMarks(String(total.sum))}` : total.complete ? "–" : ""}
          </ThemedText>
        ) : null}
        {showTicks ? (
          allLocked ? (
            <View style={[styles.tk, styles.tkOn]}>
              <AppIcon name="check" size={13} color={colors.onAccent} />
            </View>
          ) : allEntered && !changed ? (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityLabel={`Check ${item.firstName}`}
              onPress={() => onVerifyStudent(item.studentId)}
              hitSlop={8}
              style={[styles.tk, styles.tkOff]}
              testID={`paper-tick-${item.studentId}`}
            />
          ) : (
            <View style={styles.cTick} />
          )
        ) : anyLocked ? (
          <View style={styles.cTick}>
            <AppIcon name="lock" size={15} color={ink.blue} />
          </View>
        ) : listHasLock ? (
          <View style={styles.cTick} />
        ) : null}
      </View>
    );
  };

  const pad =
    focus && focusStudent && focusCol && editable ? (
      <View style={[styles.pad, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]} testID="paper-pad">
        {many ? (
          <View style={styles.ptabs}>
            {columns.map((col) => (
              <Pressable
                key={col.id}
                onPress={() => {
                  commitFocus();
                  setColumnMode(col.id);
                  setFocus({ studentId: focus.studentId, componentId: col.id });
                  typed.current = false;
                }}
                style={[styles.ptab, focus.componentId === col.id ? styles.ptabOn : null]}
              >
                <ThemedText style={[styles.ptabText, focus.componentId === col.id ? { color: colors.ink } : null]}>
                  {`${col.name} · ${displayMarks(col.max)}`}
                </ThemedText>
              </Pressable>
            ))}
          </View>
        ) : null}
        <View style={styles.who}>
          <ThemedText style={styles.whoName} numberOfLines={1}>{`${focusStudent.firstName} ${focusStudent.lastName}`.trim()}</ThemedText>
          {focusStudent.rollNumber ? <ThemedText style={styles.whoRoll}>{marksCopy.roll(focusStudent.rollNumber)}</ThemedText> : null}
          {(() => {
            const p = cellOf(focus.studentId, focus.componentId)?.problem;
            const text = !p ? null : p.kind === "range" ? marksCopy.overMax(displayMarks(focusCol.max)) : p.kind === "server" || p.kind === "conflict" ? p.message : marksCopy.notNumber;
            return text ? (
              <ThemedText style={[styles.whoOut, { color: colors.tone.caution.fg }]} numberOfLines={2}>{text}</ThemedText>
            ) : (
              <ThemedText style={styles.whoOut}>{`${marksCopy.outOf(displayMarks(focusCol.max))} · ${marksCopy.savedAsYouGo}`}</ThemedText>
            );
          })()}
        </View>
        <View style={styles.keys}>
          <View style={styles.keyGrid}>
            {[["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"], ["ABS", "0", ".5"]].map((row) => (
              <View key={row.join()} style={styles.keyRow}>
                {row.map((key) => (
                  <PadKey key={key} k={key as PadKeyName} onPress={press} />
                ))}
              </View>
            ))}
          </View>
          <View style={styles.keyCol}>
            <PadKey k="⌫" onPress={press} />
            <Pressable onPress={() => press("NEXT")} style={[styles.key, styles.keyNext]} accessibilityRole="button" testID="pad-next">
              <ThemedText style={[styles.keySmall, { color: colors.onAccent }]}>{marksCopy.next}</ThemedText>
            </Pressable>
            <PadKey k="EX" onPress={press} />
          </View>
        </View>
      </View>
    ) : null;

  const footer = pad ? null : showTicks && saveLine.tone !== "failed" && restCount > 0 ? (
    <FootBar hint={marksCopy.checkedHint(checkedCount, progress.total)}>
      <Cta title={marksCopy.checkRest(restCount)} tone="blue" onPress={onVerifyRest} testID="paper-check-rest" />
    </FootBar>
  ) : (
    <View style={styles.saveLine}>
      <AppIcon
        name={saveLine.tone === "failed" ? "warning" : "check"}
        size={18}
        color={saveLine.tone === "failed" ? colors.tone.caution.fg : colors.accentDeep}
      />
      <ThemedText style={[styles.saveText, saveLine.tone === "failed" ? { color: colors.tone.caution.fg } : null]} testID="paper-save-status">
        {showTicks && saveLine.tone === "ok" && progress.total > 0 && checkedCount >= progress.total ? marksCopy.allChecked : saveLine.text}
      </ThemedText>
      {saveLine.onRetry ? (
        <Pressable onPress={saveLine.onRetry} hitSlop={8}>
          <ThemedText style={styles.retry}>{marksCopy.retry}</ThemedText>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView style={styles.safe} edges={["top"]} testID="paper-screen">
      <FlatList
        ref={listRef}
        data={roster}
        keyExtractor={(row) => row.studentId}
        renderItem={renderRow}
        extraData={[version, focus, columnMode, focusSig]}
        ListHeaderComponent={header}
        ListEmptyComponent={
          <View style={[styles.mk, styles.cardBottom]}>
            <ThemedText style={styles.meta}>{marksCopy.empty}</ThemedText>
          </View>
        }
        contentContainerStyle={[styles.content, { paddingBottom: spacing.xl + (pad ? 320 : 0) }]}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={20}
        windowSize={11}
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          listRef.current?.scrollToOffset({ offset: Math.max(0, averageItemLength * index), animated: false });
        }}
        onRefresh={onRefresh}
        refreshing={refreshing}
      />
      {pad ? <View style={styles.padWrap}>{pad}</View> : null}
      {footer ? <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>{footer}</View> : null}

      {unlockFor ? (
        <ExamSheet
          title={marksCopy.unlockTitle(
            (() => {
              const s = roster.find((r) => r.studentId === unlockFor.studentId);
              return s ? `${s.firstName} ${s.lastName}`.trim() : "";
            })(),
            unlockFor.value,
          )}
          meta={canUnlock ? marksCopy.unlockBody : marksCopy.unlockNoRight}
          onClose={() => setUnlockFor(null)}
          testID="paper-unlock"
          buttons={
            <>
              {canUnlock ? (
                <Cta
                  title={marksCopy.unlock}
                  icon="history"
                  busy={unlocking}
                  onPress={async () => {
                    setUnlocking(true);
                    try {
                      await onUnlock(unlockFor.studentId);
                      setUnlockFor(null);
                    } finally {
                      setUnlocking(false);
                    }
                  }}
                  testID="paper-unlock-confirm"
                />
              ) : null}
              <Cta title={marksCopy.keep} tone="ghost" onPress={() => setUnlockFor(null)} />
            </>
          }
        />
      ) : null}

      {exemptFor ? (
        <ExamSheet
          title={marksCopy.exemptTitle(
            (() => {
              const s = roster.find((r) => r.studentId === exemptFor.studentId);
              return s ? `${s.firstName} ${s.lastName}`.trim() : "";
            })(),
          )}
          meta={(() => {
            const col = columns.find((c) => c.id === exemptFor.componentId);
            return col ? marksCopy.exemptMeta(subjectName, col.name, displayMarks(col.max), many) : null;
          })()}
          onClose={() => setExemptFor(null)}
          testID="paper-exempt"
          buttons={
            <>
              <Cta
                title={marksCopy.markExempt}
                onPress={() => {
                  draft.setExempt(exemptFor.studentId, exemptFor.componentId, true, reason, note.trim() || null);
                  setNote("");
                  setExemptFor(null);
                  moveNext(exemptFor);
                }}
                testID="paper-exempt-confirm"
              />
              <Cta title={marksCopy.cancel} tone="ghost" onPress={() => setExemptFor(null)} />
            </>
          }
        >
          <ThemedText style={styles.flbl}>{marksCopy.why}</ThemedText>
          <View style={styles.reasons}>
            {(Object.keys(marksCopy.reasons) as ExemptionType[]).map((key) => (
              <Pressable
                key={key}
                onPress={() => setReason(key)}
                style={[styles.reason, reason === key ? styles.reasonOn : null]}
                accessibilityRole="radio"
                accessibilityState={{ selected: reason === key }}
                testID={`paper-exempt-${key}`}
              >
                <ThemedText style={[styles.reasonText, reason === key ? { color: colors.onAccent } : null]}>{marksCopy.reasons[key]}</ThemedText>
              </Pressable>
            ))}
          </View>
          <ThemedText style={styles.flbl}>
            {marksCopy.note}
            <ThemedText style={styles.flblSoft}>{marksCopy.noteHint}</ThemedText>
          </ThemedText>
          <TextInput
            value={note}
            onChangeText={setNote}
            maxLength={200}
            placeholder={marksCopy.notePlaceholder}
            placeholderTextColor={colors.chevron}
            style={styles.field}
            testID="paper-exempt-note"
          />
          <View style={styles.exNote}>
            <Note tone="indigo" icon="info" body={marksCopy.exemptNote} />
          </View>
        </ExamSheet>
      ) : null}
    </SafeAreaView>
  );
}

function PadKey({ k, onPress }: { k: PadKeyName; onPress: (k: PadKeyName) => void }) {
  const label = k === "ABS" ? marksCopy.absent : k === "EX" ? marksCopy.exempt : k;
  return (
    <Pressable
      onPress={() => onPress(k)}
      style={({ pressed }) => [
        styles.key,
        k === "⌫" || k === ".5" || k === "EX" ? styles.keyFn : null,
        k === "ABS" ? styles.keyAbs : null,
        pressed ? { opacity: 0.6 } : null,
      ]}
      accessibilityRole="button"
      accessibilityLabel={k === "⌫" ? "Delete" : label}
      testID={`pad-${k === "⌫" ? "del" : k}`}
    >
      <ThemedText style={[styles.keyText, k === "ABS" || k === "EX" ? styles.keySmall : null, k === "ABS" ? { color: colors.tone.neutral.fg } : null]}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

/** A small "locked" explanation shown above a list that has checked marks. */
export function LockNote() {
  return <Note tone="blue" icon="lock" title={marksCopy.lockTitle} body={marksCopy.lockBody} testID="paper-lock-note" />;
}


const ROW = 48;

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  grow: { flex: 1, minWidth: 0 },
  content: { paddingHorizontal: gutter - 4 },
  top: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 56, marginLeft: -6 },
  back: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 20 },
  title: { fontSize: fontSize.title, fontFamily: fontFamily.bold, letterSpacing: -0.4, color: colors.ink },
  meta: { fontSize: fontSize.fine, color: colors.muted },
  notes: { gap: spacing.sm, marginTop: spacing.sm },
  ehead: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: spacing.md, marginBottom: 2 },
  eheadText: { fontSize: fontSize.fine, fontFamily: fontFamily.semibold, color: colors.muted, fontVariant: ["tabular-nums"] },
  chips: { marginTop: spacing.md },
  cardTop: { marginTop: spacing.md, borderTopLeftRadius: 20, borderTopRightRadius: 20, borderTopWidth: 1, borderTopColor: colors.cardLine, borderLeftWidth: 1, borderRightWidth: 1, borderLeftColor: colors.cardLine, borderRightColor: colors.cardLine },
  cardBottom: { borderBottomLeftRadius: 20, borderBottomRightRadius: 20, borderBottomWidth: 1, borderBottomColor: colors.cardLine },
  cols: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: colors.surface,
    paddingTop: 10,
    paddingBottom: 8,
    paddingLeft: 14,
    paddingRight: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.hairline,
  },
  colText: { fontSize: fontSize.micro, fontFamily: fontFamily.semibold, letterSpacing: 0.5, textTransform: "uppercase", color: colors.muted },
  cRoll: { width: 22 },
  cValue: { width: 58, textAlign: "right" },
  cPart: { width: 46, textAlign: "right" },
  cTotal: { width: 40, textAlign: "right" },
  cTick: { width: 22, alignItems: "center" },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },

  mk: { flexDirection: "row", alignItems: "center", gap: 10, height: ROW, paddingLeft: 14, paddingRight: 12, backgroundColor: colors.surface, borderLeftWidth: 1, borderRightWidth: 1, borderLeftColor: colors.cardLine, borderRightColor: colors.cardLine },
  mkCur: { backgroundColor: "#F3FAF6" },
  roll: { width: 22, fontSize: fontSize.fine, fontFamily: fontFamily.semibold, color: colors.chevron, fontVariant: ["tabular-nums"] },
  nameHit: { flex: 1, minWidth: 0, minHeight: 44, justifyContent: "center" },
  name: { minWidth: 0, fontSize: fontSize.body, fontFamily: fontFamily.medium, color: colors.ink },
  remarkTag: { fontSize: fontSize.micro, fontFamily: fontFamily.medium, color: colors.muted },
  changed: { fontSize: fontSize.micro, fontFamily: fontFamily.semibold, color: colors.tone.caution.fg },
  v: { width: 58, height: 34, borderRadius: 10, backgroundColor: colors.field, alignItems: "flex-end", justifyContent: "center", paddingHorizontal: 10 },
  pv: { width: 46, height: 34, borderRadius: 10, backgroundColor: colors.field, alignItems: "flex-end", justifyContent: "center", paddingHorizontal: 8 },
  vOn: { backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.accent },
  vExempt: { backgroundColor: ink.indigoTint, alignItems: "center", paddingHorizontal: 0 },
  vText: { fontSize: fontSize.body, fontFamily: fontFamily.semibold, color: colors.ink, fontVariant: ["tabular-nums"] },
  vAbsentBox: { alignItems: "center", paddingHorizontal: 0 },
  vAbsent: { fontSize: fontSize.fine, color: colors.tone.neutral.fg },
  vExemptText: { fontSize: fontSize.caption, color: ink.indigo },
  tot: { width: 40, textAlign: "right", fontSize: fontSize.small, fontFamily: fontFamily.bold, color: colors.ink, fontVariant: ["tabular-nums"] },
  tk: { width: 22, height: 22, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  tkOn: { backgroundColor: ink.blue },
  tkOff: { borderWidth: 2, borderColor: "rgba(16, 24, 40, 0.16)" },

  padWrap: { position: "absolute", left: 0, right: 0, bottom: 0 },
  pad: { backgroundColor: "#E4E7EC", paddingHorizontal: spacing.sm, paddingTop: spacing.sm, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  ptabs: { flexDirection: "row", gap: 6, paddingHorizontal: spacing.sm, paddingBottom: spacing.sm },
  ptab: { flex: 1, height: 32, borderRadius: 9, backgroundColor: "#D0D5DD", alignItems: "center", justifyContent: "center" },
  ptabOn: { backgroundColor: colors.surface },
  ptabText: { fontSize: fontSize.fine, fontFamily: fontFamily.semibold, color: colors.tone.neutral.fg },
  who: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.sm, paddingTop: 4, paddingBottom: 10 },
  whoName: { fontSize: fontSize.small, fontFamily: fontFamily.semibold, color: colors.ink, flexShrink: 1 },
  whoRoll: { fontSize: fontSize.fine, color: colors.muted },
  whoOut: { marginLeft: "auto", flexShrink: 1, textAlign: "right", fontSize: fontSize.fine, color: colors.muted },
  keys: { flexDirection: "row", gap: 6 },
  keyGrid: { flex: 3, gap: 6 },
  keyCol: { flex: 1, gap: 6 },
  keyRow: { flexDirection: "row", gap: 6 },
  key: { flex: 1, height: 44, borderRadius: 10, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center", boxShadow: "0 1px 0 rgba(16, 24, 40, 0.12)" },
  keyFn: { backgroundColor: "#D0D5DD" },
  keyAbs: { backgroundColor: colors.tone.neutral.bg },
  keyNext: { backgroundColor: colors.accent, height: 94 },
  keyText: { fontSize: fontSize.title, fontFamily: fontFamily.semibold, color: colors.ink },
  keySmall: { fontSize: fontSize.small, fontFamily: fontFamily.semibold, color: colors.ink },

  footer: { backgroundColor: colors.canvas, paddingHorizontal: gutter - 4, paddingTop: spacing.sm },
  saveLine: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 34 },
  saveText: { flex: 1, fontSize: fontSize.small, color: colors.muted },
  retry: { fontSize: fontSize.small, fontFamily: fontFamily.semibold, color: colors.accentDeep },

  flbl: { fontSize: fontSize.fine, fontFamily: fontFamily.semibold, color: colors.ink, marginTop: 14 },
  reasons: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: spacing.sm },
  reason: { height: 36, paddingHorizontal: 13, borderRadius: 999, backgroundColor: colors.field, justifyContent: "center" },
  reasonOn: { backgroundColor: colors.ink },
  reasonText: { fontSize: fontSize.small, fontFamily: fontFamily.semibold, color: colors.tone.neutral.fg },
  exNote: { marginTop: 14 },
  flblSoft: { fontFamily: fontFamily.regular, color: colors.muted },
  field: { marginTop: spacing.sm, height: 46, borderRadius: 12, backgroundColor: colors.field, paddingHorizontal: 14, fontSize: fontSize.small, fontFamily: fontFamily.regular, color: colors.ink },
});
