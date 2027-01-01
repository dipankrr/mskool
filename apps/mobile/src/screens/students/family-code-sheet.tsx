import { useEffect, useState } from "react";
import { ActivityIndicator, Linking, Share, StyleSheet, View } from "react-native";

import { parentMessages } from "@repo/contracts/parent-messages";
import { whatsappLink } from "@repo/contracts/whatsapp";

import { AppIcon } from "../../components/app-icon";
import { CapsuleButton } from "../../components/capsule-button";
import { FormSheet } from "../../components/form-sheet";
import { ThemedText } from "../../components/themed-text";
import { formatPhone } from "../../family/lib/sign-in";
import { useParentMessages } from "../../hooks/use-parent-messages";
import { copy } from "../../lib/copy";
import { thrownMessage } from "../../lib/errors";
import { printDocument } from "../../lib/fee-print";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { radius, spacing } from "../../theme/tokens";

/** "19 Feb" in the school's time. */
function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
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
  const strip = trpc.portalAccess.printCodeStrip.useMutation();
  const [printing, setPrinting] = useState<"thermal_58" | "thermal_80" | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);

  useEffect(() => {
    issue.mutate({ organizationId, schoolId, studentId, guardianId });
    // One code per open of the sheet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const data = issue.data;
  // Never empty: the code is shown once. Without the branch's text, the built-in English.
  const { m } = useParentMessages();
  const message = data
    ? (m ?? parentMessages({ language: "en", own: [] })).familyCode({
        parent: data.parentName,
        child: data.studentName,
        school: data.schoolName,
        phone: data.phone,
        code: data.code,
        expiresAt: data.expiresAt,
        resetsPassword: data.resetsPassword,
      })
    : "";

  async function whatsapp() {
    if (!data?.whatsapp) return;
    setShareError(null);
    try {
      await Linking.openURL(whatsappLink(data.whatsapp, message));
    } catch (cause) {
      setShareError(thrownMessage(cause));
    }
  }

  /** The code on screen, on paper: nothing new is made, so it can be printed again. */
  async function print(paper: "thermal_58" | "thermal_80") {
    if (!data) return;
    setShareError(null);
    setPrinting(paper);
    try {
      await printDocument(await strip.mutateAsync({ organizationId, schoolId, studentId, guardianId, code: data.code, paper }));
    } catch (cause) {
      setShareError(thrownMessage(cause));
    } finally {
      setPrinting(null);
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
          <View style={styles.print}>
            {(["thermal_58", "thermal_80"] as const).map((paper) => (
              <CapsuleButton
                key={paper}
                title={words.printRoll(paper === "thermal_58" ? 58 : 80)}
                icon="print"
                variant="secondary"
                size="compact"
                loading={printing === paper}
                disabled={printing !== null}
                onPress={() => void print(paper)}
                style={{ flex: 1 }}
                testID={`family-code-print-${paper}`}
              />
            ))}
          </View>
          <ThemedText variant="meta">{words.printHelp}</ThemedText>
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
  print: { flexDirection: "row", gap: spacing.sm },
  error: {
    flexDirection: "row",
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.tone.critical.bg,
  },
  errorText: { flex: 1, color: colors.tone.critical.fg },
});
