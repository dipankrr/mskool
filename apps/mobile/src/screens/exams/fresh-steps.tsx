import { Pressable, StyleSheet, View } from "react-native";

import { AppIcon } from "../../components/app-icon";
import { ThemedText } from "../../components/themed-text";
import { examCopy } from "../../lib/exam-copy";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { ChipRow } from "./chip-row";
import { PresetList } from "./setup-sheets";

import { pal } from "./palette";
const c = examCopy.fresh;

/** The three dots over the steps. */
export function Steps({ at }: { at: 1 | 2 | 3 }) {
  return (
    <View style={styles.steps} accessible accessibilityLabel={c.stepOf(at)}>
      {[1, 2, 3].map((n) => (
        <View key={n} style={[styles.step, n <= at ? styles.stepOn : null]} />
      ))}
    </View>
  );
}

function Question({ title, body }: { title: string; body: string }) {
  return (
    <View style={styles.question}>
      <ThemedText variant="title">{title}</ThemedText>
      <ThemedText variant="meta" color={colors.muted}>
        {body}
      </ThemedText>
    </View>
  );
}

export type FreshClass = { id: string; name: string; sections: number; subjects: number | null };

/** Step 1: which classes sit it, with what each brings. */
export function FreshClasses({
  examName,
  classes,
  picked,
  onToggle,
  onAll,
  onClear,
}: {
  examName: string;
  classes: FreshClass[];
  picked: readonly string[];
  onToggle: (id: string) => void;
  onAll: () => void;
  onClear: () => void;
}) {
  return (
    <View style={styles.body}>
      <Steps at={1} />
      <Question title={c.classesQ(examName)} body={c.classesBody} />
      <View style={styles.card}>
        {classes.map((row, index) => {
          const on = picked.includes(row.id);
          return (
            <Tick
              key={row.id}
              first={index === 0}
              on={on}
              title={row.name}
              meta={[c.sections(row.sections), row.subjects === null ? null : c.subjects(row.subjects)].filter(Boolean).join(" · ")}
              onPress={() => onToggle(row.id)}
              testID={`fresh-class-${row.id}`}
            />
          );
        })}
      </View>
      <View style={styles.links}>
        <Pressable accessibilityRole="button" onPress={onAll} style={styles.link} testID="fresh-all">
          <ThemedText variant="caption" color={pal.act.fg}>
            {c.selectAll}
          </ThemedText>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onClear} style={styles.link} testID="fresh-clear">
          <ThemedText variant="caption" color={pal.act.fg}>
            {c.clear}
          </ThemedText>
        </Pressable>
      </View>
    </View>
  );
}

export type FreshSubject = { id: string; name: string; paper: boolean; why: string | null };

/** Step 2: per class, every paper subject ticked; untick what isn't examined. */
export function FreshSubjects({
  classes,
  activeClass,
  onClass,
  subjects,
  ticked,
  onToggle,
}: {
  classes: { id: string; name: string; count: string }[];
  activeClass: string;
  onClass: (id: string) => void;
  subjects: FreshSubject[] | null;
  ticked: readonly string[];
  onToggle: (id: string) => void;
}) {
  return (
    <View style={styles.body}>
      <Steps at={2} />
      <Question title={c.subjectsQ} body={c.subjectsBody} />
      {classes.length > 1 ? (
        <ChipRow
          label={c.classLabel}
          value={activeClass}
          options={classes.map((row) => ({ value: row.id, label: `${row.name} ${row.count}`, testID: `fresh-chip-${row.id}` }))}
          onChange={onClass}
        />
      ) : null}
      <View style={styles.card}>
        {subjects === null ? (
          <ThemedText variant="meta" color={colors.muted} style={styles.pad}>
            {c.loading}
          </ThemedText>
        ) : subjects.length === 0 ? (
          <ThemedText variant="meta" color={colors.muted} style={styles.pad}>
            {c.noSubjects}
          </ThemedText>
        ) : (
          subjects.map((subject, index) => (
            <Tick
              key={subject.id}
              first={index === 0}
              on={subject.paper && ticked.includes(subject.id)}
              disabled={!subject.paper}
              title={subject.name}
              meta={subject.why}
              onPress={() => onToggle(subject.id)}
              testID={`fresh-subject-${subject.id}`}
            />
          ))
        )}
      </View>
    </View>
  );
}

/** Step 3: one marking for everything. */
export function FreshMarking({ count, value, onChange }: { count: number; value: string; onChange: (key: string) => void }) {
  return (
    <View style={styles.body}>
      <Steps at={3} />
      <Question title={c.markingQ} body={c.markingBody(count)} />
      <PresetList value={value} onChange={onChange} other />
    </View>
  );
}

function Tick({
  on,
  title,
  meta,
  first,
  disabled,
  onPress,
  testID,
}: {
  on: boolean;
  title: string;
  meta: string | null;
  first: boolean;
  disabled?: boolean;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on, disabled: Boolean(disabled) }}
      accessibilityLabel={[title, meta].filter(Boolean).join(", ")}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.tick, first ? null : styles.rule, pressed ? styles.pressed : null]}
      testID={testID}
    >
      <View style={[styles.box, on ? styles.boxOn : null, disabled ? styles.boxOff : null]}>
        {on ? <AppIcon name="check" size={14} color={colors.onAccent} /> : null}
      </View>
      <View style={styles.grow}>
        <ThemedText variant="bodyStrong" color={disabled || !on ? colors.muted : undefined}>
          {title}
        </ThemedText>
        {meta ? (
          <ThemedText variant="meta" color={colors.muted}>
            {meta}
          </ThemedText>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: spacing.md,
  },
  grow: {
    flex: 1,
  },
  steps: {
    flexDirection: "row",
    gap: spacing.xs,
  },
  step: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.hairline,
  },
  stepOn: {
    backgroundColor: pal.act.solid,
  },
  question: {
    gap: spacing.xs,
  },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardLine,
    borderRadius: radius.lg,
    overflow: "hidden",
  },
  pad: {
    padding: spacing.lg,
  },
  tick: {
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
  box: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: colors.chevron,
    alignItems: "center",
    justifyContent: "center",
  },
  boxOn: {
    backgroundColor: pal.act.solid,
    borderColor: pal.act.solid,
  },
  boxOff: {
    borderColor: colors.hairline,
    backgroundColor: colors.field,
  },
  links: {
    flexDirection: "row",
    gap: spacing.lg,
    paddingHorizontal: spacing.xs,
  },
  link: {
    paddingVertical: spacing.xs,
  },
});
