import { useEffect, useState } from "react";
import { BackHandler } from "react-native";

import { Envelope } from "../../family/art/home";
import { LockArt, PhoneArt } from "../../family/art/profile";
import { formatPhone, phoneDigits } from "../../family/lib/sign-in";
import { AuthFrame, AuthLink } from "../../family/screens/auth/frame";
import { FamilyThemeProvider } from "../../family/theme";
import { FCodeBoxes, FSkyField } from "../../family/ui";
import { joinWithCode, STAFF_MIN_PASSWORD, staffAccountState, staffLogin } from "../../lib/staff-sign-in";

type Step = "phone" | "password" | "code" | "newPassword";

const COPY = {
  title: "Staff sign in",
  paused: "Your school has paused your access to the app. Talk to the office.",
  phoneLead: "With the phone number the school has.",
  phoneLabel: "Phone number",
  country: "+91",
  continue: "Continue",
  welcomeBack: "Welcome back",
  change: "Change",
  passwordLabel: "Password",
  show: "Show password",
  hide: "Hide password",
  signIn: "Sign in",
  forgot: "Forgot password?",
  codeTitle: "Enter code",
  codeLead: "The school office gives it to you.",
  resetTitle: "Get a new code",
  resetLead: "Ask the school office for one, then enter it here.",
  codeLabel: "6-digit code",
  codeHint: "A code works once and lasts 7 days.",
  codeShort: "The code is 6 digits.",
  next: "Next",
  newPasswordTitle: "Choose a password",
  newPasswordLead: "You'll sign in with it from now on.",
  newPasswordLabel: "New password",
  ruleLength: `${STAFF_MIN_PASSWORD} or more characters`,
  badPhone: "Enter a 10-digit phone number.",
  wrongPassword: "That password doesn't match this phone number.",
  badCode: "That code is wrong or has expired. The office can give a new one.",
  tooMany: "Too many tries. Wait a while, then try again.",
  network: "Couldn't reach the school. Check your connection and try again.",
  passwordRule: `Use ${STAFF_MIN_PASSWORD} or more characters.`,
} as const;

/**
 * Staff sign-in (ADR-068), drawn like the family's (ADR-116): phone first;
 * the server answers `password` for someone who has joined and `code` for
 * everyone else. The code step leads to choosing a password, then signs
 * straight in. A joining code is also the forgot-password path. No email
 * anywhere.
 */
export function StaffSignIn(props: {
  onBack: () => void;
  /** Settles the session and routes on; `firstJoin` opens the welcome. */
  onSignedIn: (firstJoin: boolean) => Promise<void>;
}) {
  return (
    <FamilyThemeProvider>
      <Flow {...props} />
    </FamilyThemeProvider>
  );
}

function Flow({ onBack, onSignedIn }: { onBack: () => void; onSignedIn: (firstJoin: boolean) => Promise<void> }) {
  const [step, setStep] = useState<Step>("phone");
  const [forgot, setForgot] = useState(false);
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  /** `wrong` is about the box, `error` about the whole step. */
  const [error, setError] = useState<string | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);

  const digits = phoneDigits(phone);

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

  async function onContinue() {
    if (digits.length !== 10) return setWrong(COPY.badPhone);
    setBusy(true);
    setError(null);
    const state = await staffAccountState(digits);
    setBusy(false);
    if (state === "tooMany" || state === "network" || state === "paused") setError(COPY[state]);
    else go(state);
  }

  async function onPassword() {
    if (password.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const result = await staffLogin(digits, password);
      if (result.error) return setError(result.error.status === 429 ? COPY.tooMany : COPY.wrongPassword);
      await onSignedIn(false);
    } catch {
      setError(COPY.network);
    } finally {
      setBusy(false);
    }
  }

  function onCode() {
    if (code.length === 6) go("newPassword");
    else setWrong(COPY.codeShort);
  }

  async function onSetPassword() {
    if (newPassword.length < STAFF_MIN_PASSWORD) return setWrong(COPY.passwordRule);
    setBusy(true);
    setError(null);
    try {
      const joined = await joinWithCode({ phone: digits, code, password: newPassword });
      if (!joined.ok) {
        if (joined.reason === "mismatch") {
          go("code");
          setWrong(COPY.badCode);
        } else if (joined.reason === "password") setWrong(COPY.passwordRule);
        else setError(COPY[joined.reason]);
        return;
      }
      const result = await staffLogin(digits, newPassword);
      if (result.error) return setError(COPY.network);
      await onSignedIn(joined.firstJoin);
    } catch {
      setError(COPY.network);
    } finally {
      setBusy(false);
    }
  }

  const number = `${COPY.country} ${formatPhone(digits)}`;
  const frame = {
    id: step,
    testID: "staff-signin",
    busy,
    error,
    onBack: back,
    phone: step === "phone" ? undefined : { number, change: COPY.change, label: `${COPY.change} ${number}`, onChange: () => (busy ? undefined : toPhone()) },
  };
  const press = (run: () => unknown) => () => {
    if (!busy) void run();
  };
  const secure = { show: COPY.show, hide: COPY.hide };

  switch (step) {
    case "phone":
      return (
        <AuthFrame {...frame} title={COPY.title} note={COPY.phoneLead} art={<PhoneArt />} action={COPY.continue} onAction={press(onContinue)}>
          <FSkyField
            testID="staff-phone"
            label={COPY.phoneLabel}
            lead={COPY.country}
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
            maxLength={16}
            returnKeyType="next"
            onSubmitEditing={press(onContinue)}
            editable={!busy}
          />
        </AuthFrame>
      );
    case "password":
      return (
        <AuthFrame
          {...frame}
          title={COPY.welcomeBack}
          art={<LockArt />}
          action={COPY.signIn}
          onAction={press(onPassword)}
          footer={
            <AuthLink
              testID="staff-signin-forgot"
              label={COPY.forgot}
              onPress={press(() => {
                setForgot(true);
                setPassword("");
                go("code");
              })}
            />
          }
        >
          <FSkyField
            testID="staff-password"
            label={COPY.passwordLabel}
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
        <AuthFrame {...frame} title={forgot ? COPY.resetTitle : COPY.codeTitle} note={forgot ? COPY.resetLead : COPY.codeLead} art={<Envelope width={104} />} step={{ at: 1, of: 2 }} action={COPY.next} onAction={press(onCode)}>
          <FCodeBoxes
            testID="staff-code"
            label={COPY.codeLabel}
            hint={COPY.codeHint}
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
        <AuthFrame {...frame} title={COPY.newPasswordTitle} note={COPY.newPasswordLead} art={<LockArt open />} step={{ at: 2, of: 2 }} action={COPY.signIn} onAction={press(onSetPassword)}>
          <FSkyField
            testID="staff-new-password"
            label={COPY.newPasswordLabel}
            hint={COPY.ruleLength}
            met={newPassword.length >= STAFF_MIN_PASSWORD}
            error={wrong}
            value={newPassword}
            onChangeText={(value) => {
              setNewPassword(value);
              clear();
            }}
            secure={secure}
            textContentType="newPassword"
            autoComplete="new-password"
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            returnKeyType="go"
            onSubmitEditing={press(onSetPassword)}
            editable={!busy}
          />
        </AuthFrame>
      );
  }
}
