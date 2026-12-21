import { useState } from "react";
import { View } from "react-native";
import { isTRPCClientError } from "@trpc/client";
import { useTranslation } from "react-i18next";

import { AppIcon } from "../../components/app-icon";
import { trpc } from "../../lib/trpc";
import { codeDigits } from "../lib/sign-in";
import { useFamilyTheme } from "../theme";
import { FButton, FCard, FRow, FRowStack, FText, FTextField } from "../ui";

/**
 * A child added after the parent joined (ADR-097): the school sends a new
 * code, and the signed-in parent enters it here. The password is untouched.
 */
export function AddChild({ onAdded }: { onAdded: () => Promise<unknown> }) {
  const { t } = useTranslation("family");
  const theme = useFamilyTheme();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const redeem = trpc.portalAccess.redeemCode.useMutation();

  async function submit() {
    if (redeem.isPending) return;
    if (code.length !== 6) {
      setError(t("addChild.invalid"));
      return;
    }
    setError(null);
    try {
      const out = await redeem.mutateAsync({ code });
      await onAdded();
      setCode("");
      setOpen(false);
      setDone(out.added > 0 ? t("addChild.added", { count: out.added }) : t("addChild.already"));
    } catch (cause) {
      const known = isTRPCClientError(cause) && cause.data?.code === "BAD_REQUEST";
      setError(known ? t("addChild.mismatch") : t("addChild.network"));
    }
  }

  if (!open) {
    return (
      <View style={{ gap: theme.space.sm }}>
        <FRowStack>
          <FRow
            testID="profile-add-child"
            title={t("addChild.title")}
            subtitle={t("addChild.subtitle")}
            leading={<AppIcon name="personAdd" size={22} color={theme.color.ink} />}
            onPress={() => {
              setDone(null);
              setOpen(true);
            }}
          />
        </FRowStack>
        {done ? (
          <FText testID="profile-add-child-done" variant="meta" color="muted" accessibilityLiveRegion="polite">
            {done}
          </FText>
        ) : null}
      </View>
    );
  }

  return (
    <FCard testID="profile-add-child-card" style={{ gap: theme.space.lg }}>
      <View style={{ gap: theme.space.xs }}>
        <FText variant="heading" accessibilityRole="header">
          {t("addChild.title")}
        </FText>
        <FText variant="body" color="muted">
          {t("addChild.body")}
        </FText>
      </View>
      <FTextField
        testID="profile-add-child-code"
        label={t("addChild.codeLabel")}
        error={error ?? undefined}
        value={code}
        onChangeText={(value) => {
          setCode(codeDigits(value));
          if (error) setError(null);
        }}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        autoFocus
        maxLength={7}
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
        editable={!redeem.isPending}
      />
      <View style={{ gap: theme.space.sm }}>
        <FButton
          testID="profile-add-child-submit"
          block
          label={t("addChild.action")}
          loading={redeem.isPending}
          onPress={() => void submit()}
        />
        <FButton
          testID="profile-add-child-cancel"
          block
          variant="quiet"
          label={t("addChild.cancel")}
          onPress={() => {
            setOpen(false);
            setCode("");
            setError(null);
          }}
        />
      </View>
    </FCard>
  );
}
