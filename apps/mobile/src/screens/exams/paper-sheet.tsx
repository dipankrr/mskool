import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { DateField } from "../../components/date-field";
import { FormField } from "../../components/form-field";
import { FormSheet } from "../../components/form-sheet";
import { SegmentBar } from "../../components/segment-bar";
import { SwitchRow } from "../../components/switch-row";
import { ThemedText } from "../../components/themed-text";
import { TimeField } from "../../components/time-field";
import { examCopy } from "../../lib/exam-copy";
import { checkComponents, sameParts } from "../../lib/exam-setup";
import type { PaperDraft, PartCopy } from "../../lib/exam-setup";
import { dayLabel, durationLabel, outOf, partsPass, plainNumber, weightsFromMax } from "../../lib/exam-view";
import { formatClock } from "../../lib/format";
import { colors } from "../../theme/brand-admin";
import { fontFamily, radius, spacing } from "../../theme/tokens";

import { pal } from "./palette";
const c = examCopy.sheet;

export type SheetSection = { id: string; name: string };
export type SheetTab = "schedule" | "marking";

const START_TIMES = ["09:00", "09:30", "11:00", "14:00"] as const;
const LENGTHS = [60, 90, 120, 150, 180] as const;

const sitting = (row: PaperDraft) => [row.examDate, row.startTime, row.durationMinutes, row.venue.trim()].join("|");

/**
 * One subject's paper in one class, in a sheet with two tabs. Schedule holds
 * the day, start, length and venue, and below them the sections, each "Same"
 * until changed (a section almost always differs by date). Marking holds the
 * parts table with headings, the totals and one must-pass switch per part.
 *
 * The sheet opens on the tab that was tapped. A problem on the tab you are
 * not on puts a dot on its label, and Done takes you there instead of
 * closing. Schedule edits apply as you make them (Save on the screen sends
 * them); the parts apply on Done, once they check out.
 */
export function PaperSheet({
  title,
  rows,
  classSections,
  initialTab,
  parts,
  weightsShown,
  onPatchBase,
  onPatchSection,
  onSits,
  onParts,
  onRemove,
  onClose,
}: {
  title: string;
  /** This subject's rows in the class: one class-wide row, or section rows. */
  rows: readonly PaperDraft[];
  classSections: readonly SheetSection[];
  initialTab: SheetTab;
  /** The parts the paper has now (or will get). */
  parts: readonly PartCopy[];
  /** Show the weight column: the stored weights don't follow max marks. */
  weightsShown: boolean;
  onPatchBase: (patch: Partial<PaperDraft>) => void;
  onPatchSection: (sectionId: string, patch: Partial<PaperDraft>) => void;
  onSits: (sectionId: string, sits: boolean) => void;
  onParts: (parts: PartCopy[], passMarks: string | null) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<SheetTab>(initialTab);
  const [draft, setDraft] = useState<PartCopy[]>(() => parts.map((part, index) => ({ ...part, sequenceNumber: index + 1 })));
  const [showWeights] = useState(weightsShown);
  const [otherTime, setOtherTime] = useState(false);
  const [changing, setChanging] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const classWide = rows.find((row) => row.sectionId === null) ?? null;
  const ordered = [...rows].sort((a, b) => `${a.examDate || "0"}${a.startTime}`.localeCompare(`${b.examDate || "0"}${b.startTime}`));
  const base = classWide ?? ordered[0] ?? null;
  const [pass, setPass] = useState<string>(base?.passMarks ?? "");
  if (!base) return null;

  // ---- what is wrong where ---------------------------------------------------
  const scheduleProblem = rows.some((row) => !row.examDate) ? c.needsDay : null;
  const partsCheck = checkComponents(draft);
  const weightSum = draft.reduce((sum, part) => sum + (Number(part.weightagePercentage) || 0), 0);
  const markingProblem =
    draft.length === 0
      ? c.needsPart
      : !partsCheck.ok
        ? partsCheck.reason === "passOverMax"
          ? c.passOverMax(draft[partsCheck.row]?.name || c.partWord)
          : partsCheck.reason === "emptyName"
            ? c.emptyName
            : c.badNumber
        : showWeights && Math.abs(weightSum - 100) > 0.01
          ? c.weightsOff(plainNumber(weightSum))
          : null;

  const finalParts = (): PartCopy[] => {
    const weights = showWeights ? draft.map((part) => part.weightagePercentage) : weightsFromMax(draft.map((part) => part.maxMarks));
    return draft.map((part, index) => ({ ...part, name: part.name.trim(), weightagePercentage: weights[index]!, sequenceNumber: index + 1 }));
  };

  const done = () => {
    if (markingProblem) {
      setTab("marking");
      setError(markingProblem);
      return;
    }
    if (scheduleProblem) {
      setTab("schedule");
      setError(scheduleProblem);
      return;
    }
    const next = finalParts();
    const passValue = pass.trim() === "" ? null : pass.trim();
    if (!sameParts(next, parts.map((part) => ({ ...part }))) || passValue !== (base.passMarks ?? null)) {
      onParts(next, passValue);
    }
    onClose();
  };

  const setPart = (index: number, patch: Partial<PartCopy>) => {
    setError(null);
    setDraft((current) => current.map((part, at) => (at === index ? { ...part, ...patch } : part)));
  };

  const total = outOf(draft);
  const sub = [dayLabel(base.examDate) ?? c.noDay, total > 0 ? c.outOf(plainNumber(total)) : null].filter(Boolean).join(" · ");

  const scheduleLabel = tab === "marking" && scheduleProblem ? `${c.tabs.schedule} •` : c.tabs.schedule;
  const markingLabel = tab === "schedule" && markingProblem ? `${c.tabs.marking} •` : c.tabs.marking;

  // ---- sections ---------------------------------------------------------------
  const sectionState = (sectionId: string): { kind: "same" | "own" | "notSat"; row: PaperDraft | null } => {
    if (classWide) return { kind: "same", row: classWide };
    const row = rows.find((candidate) => candidate.sectionId === sectionId) ?? null;
    if (!row) return { kind: "notSat", row: null };
    return { kind: sitting(row) === sitting(base) ? "same" : "own", row };
  };

  return (
    <FormSheet
      title={title}
      onClose={onClose}
      testIDPrefix="paper-sheet"
      footer={<CapsuleButton title={c.done} onPress={done} testID="paper-sheet-done" style={styles.cta} />}
    >
      <View style={styles.headLine}>
        <ThemedText variant="meta" color={colors.muted} style={styles.grow}>
          {sub}
        </ThemedText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={c.remove}
          onPress={onRemove}
          hitSlop={8}
          style={({ pressed }) => [styles.remove, pressed ? styles.pressed : null]}
          testID="paper-sheet-remove"
        >
          <AppIcon name="trash" size={16} color={colors.tone.critical.fg} />
        </Pressable>
      </View>

      <SegmentBar
        label={c.tabsLabel}
        value={tab}
        options={[
          {
            value: "schedule",
            label: scheduleLabel,
            accessibilityLabel: scheduleProblem ? c.tabNeedsYou(c.tabs.schedule) : c.tabs.schedule,
            testID: "paper-sheet-tab-schedule",
          },
          {
            value: "marking",
            label: markingLabel,
            accessibilityLabel: markingProblem ? c.tabNeedsYou(c.tabs.marking) : c.tabs.marking,
            testID: "paper-sheet-tab-marking",
          },
        ]}
        onChange={(next) => {
          setError(null);
          setTab(next);
        }}
      />

      {error ? (
        <ThemedText variant="meta" color={colors.tone.critical.fg} testID="paper-sheet-error">
          {error}
        </ThemedText>
      ) : null}

      {tab === "schedule" ? (
        <View style={styles.stack}>
          <DateField
            label={c.day}
            value={base.examDate || null}
            onChange={(next) => {
              setError(null);
              onPatchBase({ examDate: next });
            }}
            testID="paper-sheet-day"
          />
          <View>
            <ThemedText variant="caption" style={styles.label}>
              {c.starts}
            </ThemedText>
            <View style={styles.chips}>
              {START_TIMES.map((time) => (
                <Mini
                  key={time}
                  label={formatClock(time)}
                  on={!otherTime && base.startTime === time}
                  onPress={() => {
                    setOtherTime(false);
                    onPatchBase({ startTime: time });
                  }}
                  testID={`paper-sheet-start-${time}`}
                />
              ))}
              <Mini
                label={
                  !otherTime && !START_TIMES.includes(base.startTime as (typeof START_TIMES)[number])
                    ? formatClock(base.startTime)
                    : c.other
                }
                on={otherTime || !START_TIMES.includes(base.startTime as (typeof START_TIMES)[number])}
                onPress={() => setOtherTime(true)}
                testID="paper-sheet-start-other"
              />
            </View>
            {otherTime ? (
              <View style={styles.inlineField}>
                <TimeField label={c.startTime} value={base.startTime} onChange={(next) => onPatchBase({ startTime: next })} testID="paper-sheet-time" />
              </View>
            ) : null}
          </View>
          <View>
            <ThemedText variant="caption" style={styles.label}>
              {c.length}
            </ThemedText>
            <View style={styles.chips}>
              {LENGTHS.map((minutes) => (
                <Mini
                  key={minutes}
                  label={durationLabel(minutes)}
                  on={base.durationMinutes === minutes}
                  onPress={() => onPatchBase({ durationMinutes: minutes })}
                  testID={`paper-sheet-length-${minutes}`}
                />
              ))}
              {!LENGTHS.includes(base.durationMinutes as (typeof LENGTHS)[number]) ? (
                <Mini label={durationLabel(base.durationMinutes)} on onPress={() => undefined} testID="paper-sheet-length-other" />
              ) : null}
            </View>
          </View>
          <FormField
            label={c.venue}
            value={base.venue}
            onChangeText={(next) => onPatchBase({ venue: next })}
            placeholder={c.venuePlaceholder}
            testID="paper-sheet-venue"
          />

          {classSections.length >= 2 ? (
            <View style={styles.block}>
              <ThemedText variant="caption" color={colors.muted}>
                {c.sections}
              </ThemedText>
              {classSections.map((section) => {
                const state = sectionState(section.id);
                const open = changing === section.id;
                return (
                  <View key={section.id} style={styles.sectionRow} testID={`paper-sheet-section-${section.id}`}>
                    <View style={styles.sectionLine}>
                      <View style={styles.grow}>
                        <ThemedText variant="bodyStrong" color={state.kind === "notSat" ? colors.muted : undefined}>
                          {section.name}
                        </ThemedText>
                        <ThemedText
                          variant="meta"
                          color={state.kind === "own" ? colors.tone.caution.fg : colors.muted}
                        >
                          {state.kind === "notSat"
                            ? c.notSat
                            : state.kind === "same"
                              ? c.sameAsAbove
                              : `${dayLabel(state.row!.examDate) ?? c.noDay} · ${formatClock(state.row!.startTime)} · ${durationLabel(state.row!.durationMinutes)}`}
                        </ThemedText>
                      </View>
                      {state.kind === "notSat" ? (
                        <SmallButton label={c.addBack} onPress={() => onSits(section.id, true)} testID={`paper-sheet-sits-${section.id}`} />
                      ) : (
                        <>
                          <SmallButton
                            label={open ? c.close : c.change}
                            onPress={() => setChanging(open ? null : section.id)}
                            testID={`paper-sheet-change-${section.id}`}
                          />
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={c.doesntSit(section.name)}
                            onPress={() => {
                              setChanging(null);
                              onSits(section.id, false);
                            }}
                            hitSlop={6}
                            style={styles.x}
                            testID={`paper-sheet-unsit-${section.id}`}
                          >
                            <AppIcon name="close" size={14} color={colors.muted} />
                          </Pressable>
                        </>
                      )}
                    </View>
                    {open && state.row ? (
                      <View style={styles.sectionEdit}>
                        <DateField
                          label={c.sectionDay(section.name)}
                          value={state.row.examDate || null}
                          onChange={(next) => onPatchSection(section.id, { examDate: next })}
                          testID={`paper-sheet-section-day-${section.id}`}
                        />
                        <TimeField
                          label={c.sectionStarts(section.name)}
                          value={state.row.startTime}
                          onChange={(next) => onPatchSection(section.id, { startTime: next })}
                          testID={`paper-sheet-section-time-${section.id}`}
                        />
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          ) : null}
        </View>
      ) : (
        <View style={styles.stack}>
          <View style={styles.table}>
            <View style={styles.tableHead}>
              <ThemedText variant="caption" color={colors.muted} style={styles.colName}>
                {c.part}
              </ThemedText>
              <ThemedText variant="caption" color={colors.muted} style={styles.colNum}>
                {c.max}
              </ThemedText>
              <ThemedText variant="caption" color={colors.muted} style={styles.colNum}>
                {c.pass}
              </ThemedText>
              {showWeights ? (
                <ThemedText variant="caption" color={colors.muted} style={styles.colNum}>
                  {c.weight}
                </ThemedText>
              ) : null}
              <View style={styles.colX} />
            </View>
            {draft.map((part, index) => (
              <View key={index} style={styles.tableRow} testID={`paper-sheet-part-${index}`}>
                <Cell
                  value={part.name}
                  onChange={(next) => setPart(index, { name: next })}
                  label={c.partName(index + 1)}
                  style={styles.colName}
                  testID={`paper-sheet-part-name-${index}`}
                />
                <Cell
                  value={plainNumber(part.maxMarks)}
                  onChange={(next) => setPart(index, { maxMarks: next.replace(/[^0-9.]/g, "") })}
                  label={c.partMax(part.name)}
                  numeric
                  style={styles.colNum}
                  testID={`paper-sheet-part-max-${index}`}
                />
                <Cell
                  value={plainNumber(part.passMarks)}
                  onChange={(next) => setPart(index, { passMarks: next.replace(/[^0-9.]/g, "") })}
                  label={c.partPass(part.name)}
                  numeric
                  style={styles.colNum}
                  testID={`paper-sheet-part-pass-${index}`}
                />
                {showWeights ? (
                  <Cell
                    value={plainNumber(part.weightagePercentage)}
                    onChange={(next) => setPart(index, { weightagePercentage: next.replace(/[^0-9.]/g, "") })}
                    label={c.partWeight(part.name)}
                    numeric
                    style={styles.colNum}
                    testID={`paper-sheet-part-weight-${index}`}
                  />
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={c.removePart(part.name || c.partWord)}
                  disabled={draft.length === 1}
                  onPress={() => setDraft((current) => current.filter((_, at) => at !== index))}
                  style={styles.colX}
                  hitSlop={6}
                  testID={`paper-sheet-part-remove-${index}`}
                >
                  <AppIcon name="close" size={14} color={draft.length === 1 ? colors.hairline : colors.muted} />
                </Pressable>
              </View>
            ))}
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              setDraft((current) => [
                ...current,
                { name: "", maxMarks: "20", passMarks: "7", weightagePercentage: "0", isMandatoryPass: false, sequenceNumber: current.length + 1 },
              ])
            }
            style={({ pressed }) => [styles.addPart, pressed ? styles.pressed : null]}
            testID="paper-sheet-add-part"
          >
            <AppIcon name="add" size={16} color={pal.act.fg} />
            <ThemedText variant="bodyStrong" color={pal.act.fg}>
              {c.addPart}
            </ThemedText>
          </Pressable>
          <View style={styles.total}>
            <ThemedText variant="body">{c.outOfLabel}</ThemedText>
            <ThemedText variant="bodyStrong">{plainNumber(total)}</ThemedText>
          </View>
          <View style={styles.totalPlain}>
            <ThemedText variant="body">{c.paperPass}</ThemedText>
            <ThemedText variant="bodyStrong">{plainNumber(partsPass(draft))}</ThemedText>
          </View>
          <FormField
            label={c.passOverride}
            value={pass}
            onChangeText={(next) => setPass(next.replace(/[^0-9.]/g, ""))}
            placeholder={c.passOverridePlaceholder}
            help={c.passOverrideHelp}
            keyboardType="decimal-pad"
            testID="paper-sheet-pass-override"
          />
          {draft.length > 1 ? (
            <View style={styles.block}>
              <ThemedText variant="caption" color={colors.muted}>
                {c.mustPass}
              </ThemedText>
              {draft.map((part, index) => (
                <SwitchRow
                  key={index}
                  label={part.name || c.partWord}
                  value={part.isMandatoryPass}
                  onChange={(next) => setPart(index, { isMandatoryPass: next })}
                  help={part.isMandatoryPass ? c.mustPassHelp(part.name || c.partWord) : undefined}
                  testID={`paper-sheet-must-${index}`}
                />
              ))}
            </View>
          ) : null}
          {rows.length > 1 || (classWide && classSections.length > 1) ? (
            <ThemedText variant="meta" color={colors.muted}>
              {c.sameMarking(classSections.map((section) => section.name).join(" and "))}
            </ThemedText>
          ) : null}
        </View>
      )}
    </FormSheet>
  );
}

function Mini({ label, on, onPress, testID }: { label: string; on: boolean; onPress: () => void; testID: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={({ pressed }) => [styles.mini, on ? styles.miniOn : null, pressed ? styles.pressed : null]}
      testID={testID}
    >
      <ThemedText variant="meta" color={on ? pal.act.fg : colors.ink}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

function SmallButton({ label, onPress, testID }: { label: string; onPress: () => void; testID: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.small, pressed ? styles.pressed : null]}
      testID={testID}
    >
      <ThemedText variant="caption" color={pal.act.fg}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

function Cell({
  value,
  onChange,
  label,
  numeric,
  style,
  testID,
}: {
  value: string;
  onChange: (next: string) => void;
  label: string;
  numeric?: boolean;
  style: object;
  testID: string;
}) {
  return (
    <View style={style}>
      <TextInput
        value={value}
        onChangeText={onChange}
        accessibilityLabel={label}
        keyboardType={numeric ? "decimal-pad" : "default"}
        style={[styles.cell, numeric ? styles.cellNum : null]}
        selectTextOnFocus
        testID={testID}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  grow: {
    flex: 1,
  },
  cta: {
    alignSelf: "stretch",
  },
  headLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: -spacing.xs,
  },
  remove: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.tone.critical.bg,
  },
  pressed: {
    opacity: 0.7,
  },
  stack: {
    gap: spacing.md,
  },
  label: {
    marginBottom: spacing.xs,
  },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
  },
  inlineField: {
    marginTop: spacing.sm,
  },
  mini: {
    paddingHorizontal: spacing.md,
    minHeight: 38,
    justifyContent: "center",
    borderRadius: radius.full,
    backgroundColor: colors.field,
    borderWidth: 1,
    borderColor: colors.field,
  },
  miniOn: {
    backgroundColor: pal.act.bg,
    borderColor: pal.act.fg,
  },
  block: {
    gap: spacing.xs,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  sectionRow: {
    paddingVertical: spacing.xs,
  },
  sectionLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 44,
  },
  sectionEdit: {
    gap: spacing.sm,
    paddingTop: spacing.sm,
  },
  small: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.full,
    backgroundColor: pal.act.bg,
  },
  x: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  table: {
    gap: spacing.xs,
  },
  tableHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  tableRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  colName: {
    flex: 2.2,
  },
  colNum: {
    flex: 1,
  },
  colX: {
    width: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  cell: {
    minHeight: 44,
    borderRadius: radius.sm,
    backgroundColor: colors.field,
    paddingHorizontal: spacing.sm,
    fontFamily: fontFamily.regular,
    fontSize: 15,
    color: colors.ink,
  },
  cellNum: {
    textAlign: "center",
  },
  addPart: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    minHeight: 44,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.hairline,
  },
  total: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  totalPlain: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
});
