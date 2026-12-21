import { useEffect, useRef, useState } from "react";
import { BackHandler, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from "react-native";
import type { TextInput } from "react-native";
import { useTranslation } from "react-i18next";

import { AppIcon } from "../../components/app-icon";
import { loginByPhone } from "../../lib/auth";
import { Enter } from "../motion";
import { FamilyThemeProvider, useFamilyTheme } from "../theme";
import { FButton, FMascot, FScreen, FText, FTextField } from "../ui";
import {
  accountStatus,
  codeDigits,
  formatPhone,
  isPhone,
  join,
  MIN_PASSWORD,
  phoneDigits,
} from "../lib/sign-in";

type Step = "phone" | "password" | "code" | "reset";

/**
 * Parent and student sign-in (ADR-097): phone first, then the server says
 * password (has joined) or code (first time). The code comes from the
 * child's school; "Forgot password?" is the same step with a new code.
 * Every refusal is one uniform line.
 */
export function FamilyLogin({
  onSignedIn,
  onBack,
}: {
  /** Settle the session and route on (the login route owns this). */
  onSignedIn: () => Promise<void>;
  /** Back to the welcome screen. */
  onBack: () => void;
}) {
  return (
    <FamilyThemeProvider>
      <Flow onSignedIn={onSignedIn} onBack={onBack} />
    </FamilyThemeProvider>
  );
}

function Flow({ onSignedIn, onBack }: { onSignedIn: () => Promise<void>; onBack: () => void }) {
  const { t } = useTranslation(["auth", "common"]);
  const theme = useFamilyTheme();
  const [step, setStep] = useState<Step>("phone");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ phone?: string; code?: string; newPassword?: string }>({});
  const newPasswordRef = useRef<TextInput>(null);

  const digits = phoneDigits(phone);

  const reset = (next: Step) => {
    setError(null);
    setFieldErrors({});
    setPassword("");
    setNewPassword("");
    // A code belongs to one phone: a different number starts again.
    if (next === "phone") setCode("");
    setStep(next);
  };

  async function onContinue() {
    if (busy) return;
    if (!isPhone(phone)) {
      setFieldErrors({ phone: t("phoneInvalid") });
      return;
    }
    setBusy(true);
    setError(null);
    setFieldErrors({});
    const result = await accountStatus(digits);
    setBusy(false);
    if (result === "tooMany") return setError(t("tooMany"));
    if (result === "network") return setError(t("network"));
    setStep(result);
  }

  async function signIn(secret: string): Promise<boolean> {
    try {
      const result = await loginByPhone(digits, secret);
      if (result.error) {
        setError(result.error.status === 429 ? t("tooMany") : t("wrongPassword"));
        return false;
      }
      await onSignedIn();
      return true;
    } catch {
      setError(t("network"));
      return false;
    }
  }

  async function onPassword() {
    if (busy || password.length === 0) return;
    setBusy(true);
    setError(null);
    await signIn(password);
    setBusy(false);
  }

  async function onJoin() {
    if (busy) return;
    const errors = {
      code: code.length === 6 ? undefined : t("codeInvalid"),
      newPassword: newPassword.length >= MIN_PASSWORD ? undefined : t("newPasswordInvalid"),
    };
    setFieldErrors(errors);
    if (errors.code || errors.newPassword) return;
    setBusy(true);
    setError(null);
    const result = await join({ phone: digits, code, password: newPassword });
    if (!result.ok) {
      setBusy(false);
      const message = {
        mismatch: t("codeMismatch"),
        tooMany: t("tooMany"),
        network: t("network"),
        password: t("newPasswordInvalid"),
      }[result.reason];
      setError(message);
      return;
    }
    await signIn(newPassword);
    setBusy(false);
  }

  // Back steps out one level: a later step returns to the phone, the phone step to the welcome screen.
  const goBack = () => {
    if (busy) return;
    if (step === "phone") onBack();
    else reset("phone");
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      goBack();
      return true;
    });
    return () => sub.remove();
  });

  const forNumber = t("forNumber", { phone: formatPhone(digits) });

  return (
    <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <FScreen testID="family-login">
        <Pressable
          testID="family-login-back"
          accessibilityRole="button"
          accessibilityLabel={t("common:back")}
          hitSlop={12}
          onPress={goBack}
          style={[styles.back, { minHeight: theme.touch.min }]}
        >
          <AppIcon name="chevronLeft" size={24} color={theme.color.ink} />
        </Pressable>
        <Enter style={[styles.hero, { gap: theme.space.md, paddingTop: theme.space.lg }]}>
          <FMascot size={88} mood={step === "phone" ? "happy" : "calm"} />
          <FText variant={step === "phone" ? "display" : "title"}>
            {step === "phone"
              ? t("welcomeTitle")
              : step === "password"
                ? t("passwordTitle")
                : step === "code"
                  ? t("codeTitle")
                  : t("resetTitle")}
          </FText>
          {step === "phone" ? (
            <FText variant="body" color="muted">
              {t("welcomeBody")}
            </FText>
          ) : (
            <View style={[styles.row, { gap: theme.space.sm }]}>
              <FText variant="meta" color="muted" style={styles.shrink}>
                {forNumber}
              </FText>
              <Pressable
                testID="family-login-change"
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => reset("phone")}
              >
                <FText variant="meta" color="ink">
                  {t("changeNumber")}
                </FText>
              </Pressable>
            </View>
          )}
          {step === "code" || step === "reset" ? (
            <FText variant="body" color="muted">
              {step === "code" ? t("codeBody") : t("resetBody")}
            </FText>
          ) : null}
        </Enter>

        <View style={{ gap: theme.space.lg }}>
          {step === "phone" ? (
            <FTextField
              testID="family-login-phone"
              label={t("phoneLabel")}
              hint={t("phoneHint")}
              error={fieldErrors.phone}
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              textContentType="telephoneNumber"
              autoComplete="tel"
              returnKeyType="next"
              onSubmitEditing={() => void onContinue()}
              editable={!busy}
              maxLength={16}
            />
          ) : null}

          {step === "password" ? (
            <>
              <FTextField
                testID="family-login-password"
                label={t("passwordLabel")}
                value={password}
                onChangeText={setPassword}
                secure={{ show: t("showPassword"), hide: t("hidePassword") }}
                textContentType="password"
                autoComplete="password"
                autoFocus
                returnKeyType="go"
                onSubmitEditing={() => void onPassword()}
                editable={!busy}
              />
              <Pressable
                testID="family-login-forgot"
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => reset("reset")}
                style={styles.start}
              >
                <FText variant="label">{t("forgot")}</FText>
              </Pressable>
            </>
          ) : null}

          {step === "code" || step === "reset" ? (
            <>
              <FTextField
                testID="family-login-code"
                label={t("codeLabel")}
                hint={t("codeHint")}
                error={fieldErrors.code}
                value={code}
                onChangeText={(value) => setCode(codeDigits(value))}
                keyboardType="number-pad"
                textContentType="oneTimeCode"
                autoComplete="sms-otp"
                autoFocus
                maxLength={7}
                returnKeyType="next"
                onSubmitEditing={() => newPasswordRef.current?.focus()}
                editable={!busy}
              />
              <FTextField
                ref={newPasswordRef}
                testID="family-login-new-password"
                label={t("newPasswordLabel")}
                hint={t("newPasswordHint")}
                error={fieldErrors.newPassword}
                value={newPassword}
                onChangeText={setNewPassword}
                secure={{ show: t("showPassword"), hide: t("hidePassword") }}
                textContentType="newPassword"
                autoComplete="password-new"
                returnKeyType="go"
                onSubmitEditing={() => void onJoin()}
                editable={!busy}
              />
            </>
          ) : null}

          {error ? (
            <FText testID="family-login-error" variant="meta" color="critical" accessibilityLiveRegion="polite">
              {error}
            </FText>
          ) : null}

          <FButton
            testID="family-login-submit"
            block
            loading={busy}
            label={
              step === "phone"
                ? t("continue")
                : step === "password"
                  ? t("signIn")
                  : t("codeAction")
            }
            onPress={() =>
              void (step === "phone" ? onContinue() : step === "password" ? onPassword() : onJoin())
            }
          />
        </View>

      </FScreen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  hero: {
    alignItems: "flex-start",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
  },
  shrink: {
    flexShrink: 1,
  },
  start: {
    alignSelf: "flex-start",
  },
  back: {
    alignSelf: "flex-start",
    justifyContent: "center",
  },
});
