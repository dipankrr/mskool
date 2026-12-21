import { useEffect, useState } from "react";
import { ActivityIndicator, Linking, Share, StyleSheet, View } from "react-native";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { FormSheet } from "../../components/form-sheet";
import { ThemedText } from "../../components/themed-text";
import { formatPhone } from "../../family/lib/sign-in";
import { copy } from "../../lib/copy";
import { thrownMessage } from "../../lib/errors";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";

/** "19 Feb" in the school's time. */
function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}

/** The WhatsApp message, written for the parent who receives it. */
export function familyCodeMessage(input: {
  parentName: string;
  studentName: string;
  schoolName: string;
  phone: string;
  code: string;
  expiresAt: string;
  resetsPassword: boolean;
}): string {
  const hello = `Namaste${input.parentName ? ` ${input.parentName}` : ""},`;
  const until = shortDate(input.expiresAt);
  if (input.resetsPassword) {
    return [
      hello,
      `Here is your code to set a new password on the ${input.schoolName} family app.`,
      `Open the app, tap Student / Parent, enter ${formatPhone(input.phone)}, then tap "Forgot password?".`,
      `Code: ${input.code} (works once, till ${until}).`,
    ].join("\n");
  }
  return [
    hello,
    `${input.schoolName} has added you to the family app for ${input.studentName}: homework, results, fees and attendance.`,
    `1. Install the app and tap Student / Parent`,
    `2. Enter your phone ${formatPhone(input.phone)}`,
    `3. Enter the code ${input.code}`,
    `The code works once, till ${until}.`,
  ].join("\n");
}

/**
 * Send a parent a joining code (ADR-097): issues a fresh code as it opens
 * (the server revokes the parent's older one), shows it once, and hands it on
 * by WhatsApp (ADR-096) or the share sheet. Also the forgot-password path.
 */
export function FamilyCodeSheet({
  organizationId,
  schoolId,
  studentId,
  guardianId,
  name,
  onClose,
}: {
  organizationId: string;
  schoolId: string;
  studentId: string;
  guardianId: string;
  name: string;
  onClose: () => void;
}) {
  const words = copy.people.portal.code;
  const utils = trpc.useUtils();
  const issue = trpc.portalAccess.issueCode.useMutation({
    onSuccess: () => void utils.portalAccess.status.invalidate({ studentId }),
  });
  const [shareError, setShareError] = useState<string | null>(null);

  useEffect(() => {
    issue.mutate({ organizationId, schoolId, studentId, guardianId });
    // One code per open of the sheet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const data = issue.data;
  const message = data ? familyCodeMessage(data) : "";

  async function whatsapp() {
    if (!data?.whatsapp) return;
    setShareError(null);
    const url = `whatsapp://send?phone=91${data.whatsapp}&text=${encodeURIComponent(message)}`;
    try {
      if (await Linking.canOpenURL(url)) await Linking.openURL(url);
      else await Share.share({ message });
    } catch (cause) {
      setShareError(thrownMessage(cause));
    }
  }

  return (
    <FormSheet
      title={data?.resetsPassword ? words.newTitle(name) : words.title(name)}
      onClose={onClose}
      testIDPrefix="family-code"
      footer={
        <View style={styles.footer}>
          {data?.whatsapp || !data ? (
            <CapsuleButton
              title={words.whatsapp}
              icon="whatsapp"
              onPress={() => void whatsapp()}
              disabled={!data}
              testID="family-code-whatsapp"
              style={{ alignSelf: "stretch" }}
            />
          ) : null}
          <CapsuleButton
            title={words.share}
            icon="share"
            variant="secondary"
            size="compact"
            onPress={() => void Share.share({ message })}
            disabled={!data}
            testID="family-code-share"
            style={{ alignSelf: "stretch" }}
          />
        </View>
      }
    >
      {issue.isPending || (!data && !issue.isError) ? (
        <View style={styles.center}>
          <ActivityIndicator />
        </View>
      ) : issue.isError ? (
        <View style={styles.error}>
          <AppIcon name="warningCircle" size={18} color={colors.tone.critical.fg} />
          <ThemedText variant="meta" style={styles.errorText}>
            {thrownMessage(issue.error)}
          </ThemedText>
        </View>
      ) : data ? (
        <View style={styles.body}>
          <ThemedText variant="meta">
            {data.resetsPassword ? words.resetsBody(formatPhone(data.phone)) : words.body(formatPhone(data.phone))}
          </ThemedText>
          <View style={styles.code} accessibilityLabel={`Code ${data.code.split("").join(" ")}`} testID="family-code-digits">
            {data.code.split("").map((digit, i) => (
              <View key={i} style={styles.digit}>
                <ThemedText variant="hero" style={styles.digitText}>
                  {digit}
                </ThemedText>
              </View>
            ))}
          </View>
          <View style={styles.facts}>
            <Fact icon="clock" label={words.validTill(shortDate(data.expiresAt))} />
            <Fact icon="lock" label={words.once} />
          </View>
          <View style={styles.preview}>
            <ThemedText variant="meta" style={styles.previewText}>
              {message}
            </ThemedText>
          </View>
          {!data.whatsapp ? <ThemedText variant="meta">{words.noWhatsapp}</ThemedText> : null}
          {shareError ? (
            <ThemedText variant="meta" style={styles.errorText}>
              {shareError}
            </ThemedText>
          ) : null}
        </View>
      ) : null}
    </FormSheet>
  );
}

function Fact({ icon, label }: { icon: "clock" | "lock"; label: string }) {
  return (
    <View style={styles.fact}>
      <AppIcon name={icon} size={14} color={colors.tone.neutral.fg} />
      <ThemedText variant="caption" style={styles.factText}>
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { padding: spacing.xxl, alignItems: "center" },
  body: { gap: spacing.md },
  code: { flexDirection: "row", justifyContent: "center", gap: spacing.sm, marginTop: spacing.xs },
  digit: {
    width: 44,
    height: 58,
    borderRadius: radius.md,
    backgroundColor: colors.accentTint,
    alignItems: "center",
    justifyContent: "center",
  },
  digitText: { color: colors.accentDeep, fontVariant: ["tabular-nums"] },
  facts: { flexDirection: "row", justifyContent: "center", gap: spacing.sm },
  fact: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    height: 26,
    paddingHorizontal: spacing.sm + 1,
    borderRadius: 999,
    backgroundColor: colors.tone.neutral.bg,
  },
  factText: { color: colors.tone.neutral.fg },
  preview: {
    padding: spacing.md,
    borderRadius: radius.md,
    borderBottomLeftRadius: 4,
    backgroundColor: "#E7F8EC",
  },
  previewText: { color: "#1E3A2A", lineHeight: 19 },
  footer: { gap: spacing.sm },
  error: {
    flexDirection: "row",
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.tone.critical.bg,
  },
  errorText: { flex: 1, color: colors.tone.critical.fg },
});
