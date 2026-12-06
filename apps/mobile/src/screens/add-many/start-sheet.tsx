import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { AppIcon, type AppIconName } from "../../components/app-icon";
import { FormSheet } from "../../components/form-sheet";
import { ThemedText } from "../../components/themed-text";
import { copy } from "../../lib/copy";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";

const t = copy.addMany.start;

export type StartTarget = {
  classId: string;
  className: string;
  sections: { sectionId: string; sectionName: string }[];
  /** Null: the whole class. */
  sectionId: string | null;
};

/**
 * Where a draft starts (ADR-084, mockup A2): are these students already here
 * (the New admission column for everyone), which section, and where the
 * names come from — the paper register via a chatbot, or an empty sheet.
 */
export function StartSheet({
  target,
  onClose,
}: {
  target: StartTarget;
  onClose: () => void;
}) {
  const [already, setAlready] = useState<boolean | null>(null);
  const [sectionId, setSectionId] = useState<string | null>(target.sectionId);
  const label = sectionId
    ? `${target.className} ${target.sections.find((s) => s.sectionId === sectionId)?.sectionName ?? ""}`
    : target.className;

  const go = (pathname: "/students/add-many-paper" | "/students/add-many-sheet" | "/students/add-many-excel") => {
    if (already === null) return;
    onClose();
    router.push({
      pathname,
      params: {
        classId: target.classId,
        ...(sectionId ? { sectionId } : {}),
        isNew: already ? "0" : "1",
        add: "1",
      },
    });
  };

  return (
    <FormSheet title={t.title(label)} onClose={onClose} footer={null} testIDPrefix="add-many-start">
      <View style={styles.stack}>
        <ThemedText variant="sectionLabel">{t.already}</ThemedText>
        <View style={styles.row}>
          <Choice
            selected={already === true}
            title={t.alreadyYes}
            hint={t.alreadyYesHint}
            onPress={() => setAlready(true)}
            testID="add-many-start-old"
          />
          <Choice
            selected={already === false}
            title={t.alreadyNo}
            hint={t.alreadyNoHint}
            onPress={() => setAlready(false)}
            testID="add-many-start-new"
          />
        </View>

        {target.sections.length > 1 ? (
          <>
            <ThemedText variant="sectionLabel">{t.where}</ThemedText>
            <View style={styles.chips}>
              {[{ sectionId: null, sectionName: t.wholeClass }, ...target.sections].map((s) => {
                const on = sectionId === s.sectionId;
                return (
                  <Pressable
                    key={s.sectionId ?? "all"}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    onPress={() => setSectionId(s.sectionId)}
                    style={[styles.chip, on ? styles.chipOn : null]}
                    testID={`add-many-start-section-${s.sectionId ?? "all"}`}
                  >
                    <ThemedText variant="chip" color={on ? colors.surface : colors.ink}>
                      {s.sectionName}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
          </>
        ) : null}

        <ThemedText variant="sectionLabel">{t.from}</ThemedText>
        <View style={[styles.list, already === null ? styles.dim : null]}>
          <Source
            icon="camera"
            title={t.paper}
            hint={t.paperHint}
            disabled={already === null}
            onPress={() => go("/students/add-many-paper")}
            testID="add-many-start-paper"
          />
          <Source
            icon="ledger"
            title={t.excel}
            hint={t.excelHint}
            disabled={already === null}
            onPress={() => go("/students/add-many-excel")}
            testID="add-many-start-excel"
          />
          <Source
            icon="edit"
            title={t.empty}
            hint={t.emptyHint}
            disabled={already === null}
            onPress={() => go("/students/add-many-sheet")}
            testID="add-many-start-empty"
          />
        </View>
      </View>
    </FormSheet>
  );
}

function Choice({
  selected,
  title,
  hint,
  onPress,
  testID,
}: {
  selected: boolean;
  title: string;
  hint: string;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.choice, selected ? styles.choiceOn : null]}
      testID={testID}
    >
      <ThemedText variant="bodyStrong">{title}</ThemedText>
      <ThemedText variant="meta">{hint}</ThemedText>
    </Pressable>
  );
}

function Source({
  icon,
  title,
  hint,
  disabled,
  onPress,
  testID,
}: {
  icon: AppIconName;
  title: string;
  hint: string;
  disabled?: boolean;
  onPress?: () => void;
  testID: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled || !onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.source, pressed ? styles.pressed : null]}
      testID={testID}
    >
      <View style={styles.icon}>
        <AppIcon name={icon} size={20} color={colors.area.students.fg} />
      </View>
      <View style={styles.grow}>
        <ThemedText variant="bodyStrong">{title}</ThemedText>
        <ThemedText variant="meta">{hint}</ThemedText>
      </View>
      {onPress ? <AppIcon name="chevronRight" size={18} color={colors.chevron} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.md, paddingBottom: spacing.md },
  row: { flexDirection: "row", gap: spacing.sm },
  choice: {
    flex: 1,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.hairline,
    backgroundColor: colors.field,
    gap: spacing.xxs,
  },
  choiceOn: { borderColor: colors.ink, backgroundColor: colors.surface },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: {
    paddingHorizontal: spacing.lg,
    height: 36,
    borderRadius: radius.full,
    backgroundColor: colors.chip,
    justifyContent: "center",
  },
  chipOn: { backgroundColor: colors.ink },
  list: { borderRadius: radius.lg, backgroundColor: colors.field, overflow: "hidden" },
  dim: { opacity: 0.5 },
  source: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    minHeight: 64,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.hairline,
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: radius.sm,
    backgroundColor: colors.area.students.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  grow: { flex: 1 },
  pressed: { opacity: 0.7 },
});
