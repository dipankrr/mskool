import { useEffect, useState } from "react";
import { BackHandler } from "react-native";
import { useTranslation } from "react-i18next";

import { loginByPhone, notAsked } from "../../../lib/auth";
import { trpc } from "../../../lib/trpc";
import { Envelope } from "../../art/home";
import { LockArt, PhoneArt } from "../../art/profile";
import { accountStatus, formatPhone, isPhone, join, MIN_PASSWORD, phoneDigits } from "../../lib/sign-in";
import { FamilyThemeProvider } from "../../theme";
import { FCodeBoxes, FSkyField } from "../../ui";
import { AuthFrame, AuthLink } from "./frame";

type Step = "phone" | "password" | "code" | "newPassword";

/**
 * Parent and student sign-in (ADR-097), one question at a time: the phone
 * number, then the server says password (has joined) or code (first time).
 * The code comes from the school and leads to choosing a password. "Forgot
 * password?" is the same road with a new code. Every refusal is one uniform
 * line.
 */
export function FamilyLogin(props: {
  /** Settle the session and route on (the login route owns this). */
  onSignedIn: () => Promise<void>;
  /** Back to the welcome screen. */
  onBack: () => void;
}) {
  return (
    <FamilyThemeProvider>
      <Flow {...props} />
    </FamilyThemeProvider>
  );
}

function Flow({ onSignedIn, onBack }: { onSignedIn: () => Promise<void>; onBack: () => void }) {
  const { t } = useTranslation("auth");
  const utils = trpc.useUtils();
  const [step, setStep] = useState<Step>("phone");
  /** Has a password already and is replacing it. */
  const [forgot, setForgot] = useState(false);
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The error belongs to the box itself, not to the whole step. */
  const [wrong, setWrong] = useState<string | null>(null);

  const digits = phoneDigits(phone);
  const secure = { show: t("showPassword"), hide: t("hidePassword") };

  const go = (next: Step) => {
    setError(null);
    setWrong(null);
    setStep(next);
  };
  /** A code and a password belong to one phone: a different number starts again. */
  const toPhone = () => {
    setForgot(false);
    setPassword("");
    setCode("");
    setNewPassword("");
    go("phone");
  };
  const clear = () => {
    if (wrong) setWrong(null);
    if (error) setError(null);
  };

  async function onContinue() {
    if (!isPhone(phone)) return setWrong(t("phoneInvalid"));
    setBusy(true);
    setError(null);
    const result = await accountStatus(digits);
    setBusy(false);
    if (result === "tooMany") return setError(t("tooMany"));
    if (result === "network") return setError(t("network"));
    go(result);
  }

  async function signIn(secret: string) {
    try {
      const result = await loginByPhone(digits, secret);
      if (result.error) return setError(notAsked(result.error) ? t("network") : result.error.status === 429 ? t("tooMany") : t("wrongPassword"));
      // Home needs these two first; ask while the session settles.
      void utils.me.get.prefetch();
      void utils.portal.children.list.prefetch();
      await onSignedIn();
    } catch {
      setError(t("network"));
    }
  }

  async function onPassword() {
    if (password.length === 0) return;
    setBusy(true);
    setError(null);
    await signIn(password);
    setBusy(false);
  }

  function onCode() {
    if (code.length === 6) go("newPassword");
    else setWrong(t("codeInvalid"));
  }

  async function onJoin() {
    if (newPassword.length < MIN_PASSWORD) return setWrong(t("newPasswordInvalid"));
    setBusy(true);
    setError(null);
    const result = await join({ phone: digits, code, password: newPassword });
    if (result.ok) {
      await signIn(newPassword);
    } else if (result.reason === "mismatch") {
      // The code is only checked now, with the password. The password stays typed.
      go("code");
      setWrong(t("codeMismatch"));
    } else if (result.reason === "password") {
      setWrong(t("newPasswordInvalid"));
    } else {
      setError(t(result.reason));
    }
    setBusy(false);
  }

  // Back goes out one step at a time.
  const back = () => {
    if (busy) return;
    if (step === "phone") onBack();
    else if (step === "newPassword") go("code");
    else if (step === "code" && forgot) {
      setForgot(false);
      setCode("");
      go("password");
    } else toPhone();
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      back();
      return true;
    });
    return () => sub.remove();
  });

  const number = `${t("countryCode")} ${formatPhone(digits)}`;
  const frame = {
    id: step,
    testID: "family-login",
    busy,
    error,
    onBack: back,
    phone: step === "phone" ? undefined : { number, change: t("change"), label: t("changeNumber", { phone: number }), onChange: () => (busy ? undefined : toPhone()) },
  };
  const press = (run: () => unknown) => () => {
    if (!busy) void run();
  };

  switch (step) {
    case "phone":
      return (
        <AuthFrame {...frame} title={t("phoneTitle")} note={t("phoneBody")} art={<PhoneArt />} action={t("continue")} onAction={press(onContinue)}>
          <FSkyField
            testID="family-login-phone"
            label={t("phoneLabel")}
            lead={t("countryCode")}
            figures
            error={wrong}
            value={phone}
            onChangeText={(value) => {
              setPhone(value);
              clear();
            }}
            keyboardType="phone-pad"
            textContentType="telephoneNumber"
            autoComplete="tel"
            autoFocus
            returnKeyType="next"
            onSubmitEditing={press(onContinue)}
            editable={!busy}
            maxLength={16}
          />
        </AuthFrame>
      );
    case "password":
      return (
        <AuthFrame
          {...frame}
          title={t("passwordTitle")}
          art={<LockArt />}
          action={t("signIn")}
          onAction={press(onPassword)}
          footer={
            <AuthLink
              testID="family-login-forgot"
              label={t("forgot")}
              onPress={press(() => {
                setForgot(true);
                setPassword("");
                go("code");
              })}
            />
          }
        >
          <FSkyField
            testID="family-login-password"
            label={t("passwordLabel")}
            value={password}
            onChangeText={(value) => {
              setPassword(value);
              clear();
            }}
            secure={secure}
            textContentType="password"
            autoComplete="password"
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            returnKeyType="go"
            onSubmitEditing={press(onPassword)}
            editable={!busy}
          />
        </AuthFrame>
      );
    case "code":
      return (
        <AuthFrame {...frame} title={t(forgot ? "resetTitle" : "codeTitle")} note={t(forgot ? "resetBody" : "codeBody")} art={<Envelope width={104} />} step={{ at: 1, of: 2 }} action={t("next")} onAction={press(onCode)}>
          <FCodeBoxes
            testID="family-login-code"
            label={t("codeLabel")}
            hint={t("codeHint")}
            error={wrong}
            value={code}
            onChange={(value) => {
              setCode(value);
              clear();
            }}
            onDone={press(onCode)}
            editable={!busy}
          />
        </AuthFrame>
      );
    case "newPassword":
      return (
        <AuthFrame {...frame} title={t("newPasswordTitle")} note={t("newPasswordBody")} art={<LockArt open />} step={{ at: 2, of: 2 }} action={t("signIn")} onAction={press(onJoin)}>
          <FSkyField
            testID="family-login-new-password"
            label={t("newPasswordLabel")}
            hint={t("newPasswordHint")}
            met={newPassword.length >= MIN_PASSWORD}
            error={wrong}
            value={newPassword}
            onChangeText={(value) => {
              setNewPassword(value);
              clear();
            }}
            secure={secure}
            textContentType="newPassword"
            autoComplete="password-new"
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            returnKeyType="go"
            onSubmitEditing={press(onJoin)}
            editable={!busy}
          />
        </AuthFrame>
      );
  }
}
