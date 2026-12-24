import { useState } from "react";
import { StyleSheet, View } from "react-native";
import * as Haptics from "expo-haptics";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { FormField } from "../../components/form-field";
import { FormSheet } from "../../components/form-sheet";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { copy } from "../../lib/copy";
import { thrownMessage } from "../../lib/errors";
import { todayIso } from "../../lib/format";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import { DaysField, daysOf } from "./days-field";
import type { Days } from "./days-field";
import { sectionName, whoText } from "./marker-words";
import { useMarkersChanged } from "./use-marker-sections";
import type { MarkerSectionRow } from "./use-marker-sections";

/** A teacher asks the office to mark a section, for a day or some days. */
export function RequestSheet({
  row,
  date,
  onClose,
  onSent,
}: {
  row: MarkerSectionRow;
  /** The day on screen; the sheet opens on it when it is still to come. */
  date: string;
  onClose: () => void;
  onSent: () => void;
}) {
  const words = copy.attendance.whoMarks.request;
  const { organizationId, schoolId, academicYear } = useActiveContext();
  const today = todayIso();
  const changed = useMarkersChanged();
  const [days, setDays] = useState<Days>(() => (date > today ? { mode: "dates", from: date, to: date } : { mode: "today", from: today, to: today }));
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const send = trpc.attendance.markers.request.useMutation();

  async function submit() {
    setError(null);
    try {
      await send.mutateAsync({
        organizationId: organizationId ?? "",
        schoolId: schoolId ?? "",
        data: { sectionId: row.sectionId, ...daysOf(days, today), ...(note.trim() ? { note: note.trim() } : {}) },
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await changed();
      onSent();
    } catch (cause) {
      setError(thrownMessage(cause));
    }
  }

  return (
    <FormSheet
      title={words.title(sectionName(row))}
      onClose={onClose}
      testIDPrefix="marking-request"
      footer={
        <CapsuleButton
          title={words.send}
          onPress={() => void submit()}
          loading={send.isPending}
          disabled={send.isPending}
          testID="marking-request-send"
          style={styles.wide}
        />
      }
    >
      <View style={styles.who}>
        <AppIcon name="person" size={18} color={colors.accentDeep} />
        <ThemedText variant="meta" color={colors.ink} style={styles.flex}>
          {`${whoText(row)}. ${words.body}`}
        </ThemedText>
      </View>
      <DaysField value={days} onChange={setDays} today={today} lastDay={academicYear?.endDate} />
      <FormField
        label={words.note}
        value={note}
        onChangeText={setNote}
        placeholder={words.notePlaceholder}
        maxLength={200}
        testID="marking-request-note"
      />
      {error ? (
        <ThemedText variant="meta" color={colors.tone.critical.fg} testID="marking-request-error">
          {error}
        </ThemedText>
      ) : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wide: { alignSelf: "stretch" },
  who: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.md,
    marginBottom: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.accentTint,
  },
});
