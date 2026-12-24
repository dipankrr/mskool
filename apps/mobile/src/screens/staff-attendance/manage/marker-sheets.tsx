import { useMemo, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { AppIcon } from "../../../components/app-icon";
import { CapsuleButton } from "../../../components/capsule-button";
import { FormSheet } from "../../../components/form-sheet";
import { Skeleton } from "../../../components/skeleton";
import { ThemedText } from "../../../components/themed-text";
import { useActiveContext } from "../../../hooks/use-active-context";
import { copy } from "../../../lib/copy";
import { errorMessage, thrownMessage } from "../../../lib/errors";
import { todayIso } from "../../../lib/format";
import { trpc } from "../../../lib/trpc";
import { colors } from "../../../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing } from "../../../theme/tokens";
import { StaffAvatar } from "../../staff/staff-photo";
import { DaysField, daysOf } from "../days-field";
import type { Days } from "../days-field";
import { sectionName } from "../marker-words";
import { useMarkersChanged } from "../use-marker-sections";

const words = copy.attendance.whoMarks.manage;

export type SectionRef = { sectionId: string; sectionName: string; classId: string; className: string };

/**
 * The branch's teachers. Someone who can't be named yet stays in the list
 * with the reason, so the office isn't left wondering where they are.
 */
function TeacherList({ picked, onToggle, multiple }: { picked: readonly string[]; onToggle: (staffId: string, name: string) => void; multiple: boolean }) {
  const { organizationId, schoolId } = useActiveContext();
  const query = trpc.attendance.markers.candidates.useQuery(
    { organizationId: organizationId ?? "", schoolId: schoolId ?? "" },
    { enabled: Boolean(organizationId && schoolId), staleTime: 60_000 },
  );
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const rank = (state: string) => (state === "ready" ? 0 : 1);
    return (query.data ?? [])
      .filter((p) => p.name.toLowerCase().includes(needle))
      .sort((a, b) => rank(a.state) - rank(b.state));
  }, [query.data, q]);
  return (
    <View style={styles.teachers}>
      <View style={styles.search}>
        <AppIcon name="search" size={18} color={colors.muted} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder={words.search}
          placeholderTextColor={colors.muted}
          style={styles.searchText}
          autoCorrect={false}
          accessibilityLabel={words.search}
        />
      </View>
      {query.isPending ? (
        <>
          <Skeleton height={56} />
          <Skeleton height={56} />
          <Skeleton height={56} />
        </>
      ) : query.isError ? (
        <ThemedText variant="meta" color={colors.tone.critical.fg}>
          {errorMessage(query.error)}
        </ThemedText>
      ) : list.length === 0 ? (
        <ThemedText variant="meta" style={styles.none}>
          {words.none}
        </ThemedText>
      ) : (
        <View style={styles.card}>
          {list.map((p, i) => {
            const on = picked.includes(p.staffId);
            const blocked = p.state !== "ready" && !on;
            return (
              <Pressable
                key={p.staffId}
                accessibilityRole={multiple ? "checkbox" : "radio"}
                accessibilityState={{ checked: on, disabled: blocked }}
                disabled={blocked}
                onPress={() => onToggle(p.staffId, p.name)}
                style={[styles.person, i > 0 ? styles.line : null, on ? styles.personOn : null]}
                testID={`marker-teacher-${p.staffId}`}
              >
                <View style={blocked ? styles.faded : null}>
                  <StaffAvatar name={p.name} size={36} />
                </View>
                <View style={styles.grow}>
                  <ThemedText variant="name" numberOfLines={1} color={blocked ? colors.muted : colors.ink}>
                    {p.name}
                  </ThemedText>
                  <ThemedText variant="meta" numberOfLines={1}>
                    {p.state === "ready" ? (p.designation ?? "") : words.states[p.state]}
                  </ThemedText>
                </View>
                {blocked ? null : (
                  <View style={[styles.mark, on ? styles.markOn : null]}>{on ? <AppIcon name="check" size={14} color={colors.onAccent} /> : null}</View>
                )}
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

/** The teachers picked for one section, when the school picks them itself. */
export function PickTeachersSheet({ section, chosen, onClose }: { section: SectionRef; chosen: readonly string[]; onClose: () => void }) {
  const { organizationId, schoolId } = useActiveContext();
  const changed = useMarkersChanged();
  const [picked, setPicked] = useState<string[]>([...chosen]);
  const [error, setError] = useState<string | null>(null);
  const save = trpc.attendance.markers.setChosen.useMutation();
  const submit = async () => {
    setError(null);
    try {
      await save.mutateAsync({ organizationId: organizationId ?? "", schoolId: schoolId ?? "", data: { sectionId: section.sectionId, staffIds: picked } });
      await changed();
      onClose();
    } catch (cause) {
      setError(thrownMessage(cause));
    }
  };
  return (
    <FormSheet
      title={sectionName(section)}
      onClose={onClose}
      testIDPrefix="pick-markers"
      footer={
        <View style={styles.footer}>
          {error ? <ThemedText variant="meta" color={colors.tone.critical.fg}>{error}</ThemedText> : null}
          <CapsuleButton title={words.saveCount(picked.length)} onPress={() => void submit()} loading={save.isPending} disabled={save.isPending} testID="pick-markers-save" style={styles.wide} />
        </View>
      }
    >
      <TeacherList
        multiple
        picked={picked}
        onToggle={(id) => setPicked((old) => (old.includes(id) ? old.filter((x) => x !== id) : [...old, id]))}
      />
    </FormSheet>
  );
}

/** Someone else marks a section, for today, tomorrow or a range. */
export function CoverSheet({ sections, onClose }: { sections: readonly SectionRef[]; onClose: () => void }) {
  const { organizationId, schoolId, academicYear } = useActiveContext();
  const changed = useMarkersChanged();
  const today = todayIso();
  const [section, setSection] = useState<SectionRef | null>(null);
  const [who, setWho] = useState<{ staffId: string; name: string } | null>(null);
  /** One question on screen at a time: which section, which teacher, which days. */
  const [open, setOpen] = useState<"section" | "teacher" | null>("section");
  const [days, setDays] = useState<Days>({ mode: "today", from: today, to: today });
  const [error, setError] = useState<string | null>(null);
  const give = trpc.attendance.markers.giveCover.useMutation();
  const submit = async () => {
    if (!section || !who) return;
    setError(null);
    try {
      await give.mutateAsync({
        organizationId: organizationId ?? "",
        schoolId: schoolId ?? "",
        data: { sectionId: section.sectionId, staffId: who.staffId, ...daysOf(days, today) },
      });
      await changed();
      onClose();
    } catch (cause) {
      setError(thrownMessage(cause));
    }
  };
  const classes = useMemo(() => {
    const map = new Map<string, SectionRef[]>();
    for (const s of sections) map.set(s.classId, [...(map.get(s.classId) ?? []), s]);
    return [...map.values()];
  }, [sections]);
  return (
    <FormSheet
      title={words.coverTitle}
      onClose={onClose}
      testIDPrefix="cover"
      footer={
        <View style={styles.footer}>
          {error ? <ThemedText variant="meta" color={colors.tone.critical.fg}>{error}</ThemedText> : null}
          <CapsuleButton title={words.confirm} onPress={() => void submit()} loading={give.isPending} disabled={!section || !who || give.isPending} testID="cover-save" style={styles.wide} />
        </View>
      }
    >
      <View style={styles.form}>
      <ThemedText variant="meta">{words.coverBody}</ThemedText>
      <Choice label={words.section} value={section ? sectionName(section) : null} open={open === "section"} onPress={() => setOpen(open === "section" ? null : "section")} testID="cover-section">
        <View>
          {classes.map((list, i) => (
            <View key={list[0]!.classId} style={[styles.classRow, i > 0 ? styles.line : null]}>
              <ThemedText variant="bodyStrong" numberOfLines={2} style={styles.className}>{list[0]!.className}</ThemedText>
              <View style={styles.chips}>
                {list.map((s) => {
                  const on = s.sectionId === section?.sectionId;
                  return (
                    <Pressable
                      key={s.sectionId}
                      accessibilityRole="radio"
                      accessibilityLabel={sectionName(s)}
                      accessibilityState={{ checked: on }}
                      onPress={() => {
                        setSection(s);
                        setOpen(who ? null : "teacher");
                      }}
                      style={[styles.chip, on ? styles.chipOn : null]}
                      testID={`cover-section-${s.sectionId}`}
                    >
                      <ThemedText variant="bodyStrong" color={on ? colors.onAccent : colors.ink}>{s.sectionName}</ThemedText>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))}
        </View>
      </Choice>
      <Choice label={words.teacher} value={who?.name ?? null} open={open === "teacher"} onPress={() => setOpen(open === "teacher" ? null : "teacher")} testID="cover-teacher">
        <TeacherList
          multiple={false}
          picked={who ? [who.staffId] : []}
          onToggle={(staffId, name) => {
            setWho({ staffId, name });
            setOpen(section ? null : "section");
          }}
        />
      </Choice>
      <DaysField value={days} onChange={setDays} today={today} lastDay={academicYear?.endDate} />
      </View>
    </FormSheet>
  );
}

/** A question that folds to its answer once it is given. */
function Choice({ label, value, open, onPress, testID, children }: { label: string; value: string | null; open: boolean; onPress: () => void; testID: string; children: React.ReactNode }) {
  return (
    <View style={styles.choice}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onPress} style={styles.choiceHead} testID={testID}>
        <ThemedText variant="meta" style={styles.choiceLabel}>{label}</ThemedText>
        <ThemedText variant="bodyStrong" numberOfLines={1} color={value ? colors.ink : colors.accentDeep} style={styles.choiceValue}>{value ?? words.choose}</ThemedText>
        <AppIcon name={open ? "chevronUp" : "chevronDown"} size={18} color={colors.chevron} />
      </Pressable>
      {open ? <View style={styles.choiceBody}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wide: { alignSelf: "stretch" },
  footer: { gap: spacing.sm },
  form: { gap: spacing.md },
  teachers: { gap: spacing.sm },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 44,
    borderRadius: radius.full,
    backgroundColor: colors.field,
    paddingHorizontal: spacing.md,
  },
  searchText: { flex: 1, fontFamily: fontFamily.regular, fontSize: fontSize.body, color: colors.ink, paddingVertical: spacing.sm },
  none: { textAlign: "center", padding: spacing.lg },
  card: { backgroundColor: colors.canvas, borderRadius: radius.lg, overflow: "hidden" },
  person: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 60, paddingHorizontal: spacing.md },
  personOn: { backgroundColor: colors.accentTint },
  faded: { opacity: 0.45 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  grow: { flex: 1, minWidth: 0 },
  mark: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: colors.grabber, alignItems: "center", justifyContent: "center" },
  markOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  choice: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.hairline, overflow: "hidden" },
  choiceHead: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 52, paddingHorizontal: spacing.md },
  choiceLabel: { width: 72 },
  choiceValue: { flex: 1 },
  choiceBody: { paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  classRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm },
  className: { width: 84 },
  chips: { flex: 1, flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  chip: { minWidth: 48, minHeight: 44, paddingHorizontal: spacing.md, alignItems: "center", justifyContent: "center", borderRadius: radius.md, backgroundColor: colors.field },
  chipOn: { backgroundColor: colors.accent },
});
