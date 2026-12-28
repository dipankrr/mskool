import { Pressable, StyleSheet, View } from "react-native";
import type { NoticeOptions } from "@repo/contracts";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { FormSheet } from "../../components/form-sheet";
import { Notice } from "../../components/notice";
import { ThemedText } from "../../components/themed-text";
import { classOn, sectionOn, toggleClass, toggleSection, toggleWholeSchool, type Picked } from "../../lib/notices";
import { noticesCopy } from "../../lib/notices-copy";
import { colors } from "../../theme/brand-admin";
import { radius, spacing, touch } from "../../theme/tokens";

const words = noticesCopy.audience;

/** Whole school or classes and sections, and staff on top. Only what this person may write to. */
export function AudienceSheet({
  options,
  picked,
  onChange,
  onClose,
}: {
  options: NoticeOptions;
  picked: Picked;
  onChange: (next: Picked) => void;
  onClose: () => void;
}) {
  const wide = options.mayWholeSchool || options.mayStaff;
  return (
    <FormSheet
      title={words.title}
      onClose={onClose}
      testIDPrefix="notice-audience"
      footer={<CapsuleButton title={words.done} onPress={onClose} style={styles.stretch} testID="notice-audience-done" />}
    >
      {options.mayWholeSchool ? (
        <Tick
          label={noticesCopy.wholeSchool}
          help={words.wholeHelp}
          on={picked.wholeSchool}
          onPress={() => onChange(toggleWholeSchool(picked))}
          testID="notice-audience-whole"
        />
      ) : null}
      {options.mayStaff ? (
        <Tick
          label={noticesCopy.allStaff}
          help={words.staffHelp}
          on={picked.staff}
          onPress={() => onChange({ ...picked, staff: !picked.staff })}
          testID="notice-audience-staff"
        />
      ) : null}
      {!options.hasSession ? <Notice message={words.noSession} style={styles.note} /> : null}
      {options.classes.length > 0 ? (
        <View>
          {wide ? (
            <ThemedText variant="sectionLabel" style={styles.label}>
              {words.classes}
            </ThemedText>
          ) : null}
          {options.classes.map((c) => (
            <View key={c.id} style={styles.klass}>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: classOn(picked, c) }}
                accessibilityLabel={c.name}
                onPress={() => onChange(toggleClass(picked, c))}
                style={({ pressed }) => [styles.className, pressed ? styles.pressed : null]}
                testID={`notice-audience-class-${c.id}`}
              >
                <Box on={classOn(picked, c)} />
                <ThemedText variant="bodyStrong" style={styles.grow}>
                  {c.name}
                </ThemedText>
              </Pressable>
              <View style={styles.sections}>
                {c.sections.map((s) => {
                  const on = sectionOn(picked, c, s.id);
                  return (
                    <Pressable
                      key={s.id}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel={`${c.name} ${s.name}`}
                      onPress={() => onChange(toggleSection(picked, c, s.id))}
                      style={[styles.section, on ? styles.sectionOn : null]}
                      testID={`notice-audience-section-${s.id}`}
                    >
                      <ThemedText variant="bodyStrong" color={on ? colors.accentDeep : colors.ink}>
                        {s.name}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </FormSheet>
  );
}

function Box({ on }: { on: boolean }) {
  return <View style={[styles.box, on ? styles.boxOn : null]}>{on ? <AppIcon name="check" size={15} color={colors.onAccent} /> : null}</View>;
}

function Tick({ label, help, on, onPress, testID }: { label: string; help: string; on: boolean; onPress: () => void; testID: string }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={`${label}. ${help}`}
      onPress={onPress}
      style={({ pressed }) => [styles.tick, pressed ? styles.pressed : null]}
      testID={testID}
    >
      <Box on={on} />
      <View style={styles.grow}>
        <ThemedText variant="name">{label}</ThemedText>
        <ThemedText variant="meta">{help}</ThemedText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stretch: { alignSelf: "stretch" },
  grow: { flex: 1, minWidth: 0 },
  note: { marginTop: spacing.md },
  tick: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 60, paddingVertical: spacing.sm, borderRadius: radius.sm },
  pressed: { backgroundColor: colors.field },
  box: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: colors.chevron,
    alignItems: "center",
    justifyContent: "center",
  },
  boxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  label: { marginTop: spacing.lg, marginBottom: spacing.xs },
  klass: {
    flexDirection: "row",
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  className: { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: touch.min, borderRadius: radius.sm },
  sections: { flex: 1.2, flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: spacing.sm },
  section: {
    minWidth: touch.min,
    minHeight: touch.min,
    paddingHorizontal: spacing.md,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.inputLine,
  },
  sectionOn: { borderColor: colors.accent, backgroundColor: colors.accentTint },
});
