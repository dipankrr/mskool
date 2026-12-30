import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { ChoicePills } from "../../components/choice-pills";
import { FormField } from "../../components/form-field";
import { ScreenFrame } from "../../components/screen-frame";
import { SwitchRow } from "../../components/switch-row";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { thrownMessage } from "../../lib/errors";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";
import {
  type AdmissionNumberDraft,
  draftFromSettings,
  sampleNumber,
  settingsFromDraft,
  validateDraft,
} from "./admission-number-logic";

/**
 * How this branch gives admission numbers. Auto on: the admit form starts with
 * the next number, either following the last one typed or in a set format
 * (prefix + zero-padded count, from a starting number). Auto off: the desk
 * types every number. Numbers already given never change.
 */
export function AdmissionNumberSettingsScreen() {
  const { organizationId, schoolId } = useActiveContext();
  const input = { organizationId: organizationId ?? "", schoolId: schoolId ?? "" };
  const utils = trpc.useUtils();
  const current = trpc.student.admissionNumberSettings.useQuery(input, {
    enabled: Boolean(organizationId && schoolId),
  });
  const save = trpc.student.setAdmissionNumberSettings.useMutation({
    onSuccess: (data) => {
      utils.student.admissionNumberSettings.setData(input, data);
      void utils.student.nextAdmissionNumber.invalidate();
    },
  });

  const [draft, setDraft] = useState<AdmissionNumberDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const loaded = current.data ? draftFromSettings(current.data.settings) : null;
  const form = draft ?? loaded;

  if (!form || !loaded) {
    return (
      <ScreenFrame title="Admission numbers" backAccessibilityLabel="Back">
        <ThemedText variant="meta">
          {current.error ? thrownMessage(current.error) : "Loading…"}
        </ThemedText>
      </ScreenFrame>
    );
  }

  const errors = validateDraft(form);
  const dirty = JSON.stringify(form) !== JSON.stringify(loaded);
  const edit = (patch: Partial<AdmissionNumberDraft>) => {
    setSaved(false);
    setError(null);
    setDraft({ ...form, ...patch });
  };
  const sample = form.auto && form.mode === "format" && !errors.prefix && !errors.digits ? sampleNumber(form) : null;

  return (
    <ScreenFrame
      title="Admission numbers"
      backAccessibilityLabel="Back"
      footer={
        <CapsuleButton
          title={saved && !dirty ? "Saved" : "Save"}
          disabled={!dirty || Object.keys(errors).length > 0}
          loading={save.isPending}
          onPress={() => {
            save.mutate(
              { ...input, settings: settingsFromDraft(form) },
              {
                onSuccess: () => {
                  setDraft(null);
                  setSaved(true);
                },
                onError: (cause) => setError(thrownMessage(cause)),
              },
            );
          }}
          testID="admission-numbers-save"
        />
      }
    >
      <View style={styles.card}>
        <SwitchRow
          label="Fill in the next number"
          help={
            form.auto
              ? "The admit form starts with the next number. The desk can still change it."
              : "The desk types every admission number."
          }
          value={form.auto}
          onChange={(auto) => edit({ auto })}
          testID="admission-numbers-auto"
        />
      </View>

      {form.auto ? (
        <View style={styles.card}>
          <ChoicePills
            label="The next number"
            value={form.mode}
            options={[
              { value: "follow", label: "Follows the last one" },
              { value: "format", label: "Uses our format" },
            ]}
            onChange={(mode) => edit({ mode })}
            help={
              form.mode === "follow"
                ? "One more than the highest number like the last one typed: after ADM-1042 comes ADM-1043."
                : undefined
            }
            testIDPrefix="admission-numbers-mode"
          />
          {form.mode === "format" ? (
            <>
              <FormField
                label="Prefix"
                value={form.prefix}
                onChangeText={(prefix) => edit({ prefix })}
                placeholder="ADM-"
                help="Comes before the count. Leave empty for plain numbers."
                error={errors.prefix}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={20}
                testID="admission-numbers-prefix"
              />
              <FormField
                label="Digits"
                value={form.digits}
                onChangeText={(digits) => edit({ digits: digits.replace(/[^0-9]/g, "") })}
                placeholder="4"
                help="4 digits gives 0001, 0002 …"
                error={errors.digits}
                keyboardType="number-pad"
                maxLength={1}
                testID="admission-numbers-digits"
              />
              <FormField
                label="Start from"
                value={form.start}
                onChangeText={(start) => edit({ start: start.replace(/[^0-9]/g, "") })}
                placeholder="1"
                help="Moving from a paper register? The next number in it."
                error={errors.start}
                keyboardType="number-pad"
                maxLength={8}
                testID="admission-numbers-start"
              />
              {sample ? (
                <ThemedText variant="meta" style={styles.sample}>
                  Looks like {sample}
                </ThemedText>
              ) : null}
            </>
          ) : null}
        </View>
      ) : null}

      {error ? (
        <ThemedText variant="meta" style={styles.error}>
          {error}
        </ThemedText>
      ) : null}

      {current.data?.next && !dirty ? (
        <View style={styles.next}>
          <ThemedText variant="meta">The next admission gets</ThemedText>
          <ThemedText variant="name" testID="admission-numbers-next">
            {current.data?.next}
          </ThemedText>
        </View>
      ) : null}

      <View style={styles.info}>
        <AppIcon name="shield" size={18} color={colors.tone.neutral.fg} />
        <ThemedText variant="meta" style={styles.infoText}>
          A child keeps their admission number for life. Changing this only changes the numbers
          given from now on, in this branch.
        </ThemedText>
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  card: { padding: spacing.md, paddingTop: spacing.xs, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.cardLine, marginBottom: spacing.md },
  sample: { marginTop: spacing.sm, color: colors.ink },
  next: { gap: spacing.xs, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.cardLine, marginBottom: spacing.md },
  info: { flexDirection: "row", gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.tone.neutral.bg },
  infoText: { flex: 1, color: colors.ink },
  error: { color: colors.tone.critical.fg, marginBottom: spacing.md },
});
