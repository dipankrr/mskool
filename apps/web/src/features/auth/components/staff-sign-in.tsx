"use client";
import { useState } from "react";
import { ArrowLeftIcon, ArrowRightIcon, KeyRoundIcon, LockKeyholeIcon, LogInIcon, UsersRoundIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useAuth } from "@/features/auth/hooks/use-auth";
import { authCopy as t } from "@/features/auth/copy";
import {
  joinWithCode,
  STAFF_MIN_PASSWORD,
  staffAccountState,
  staffUsername,
} from "@/features/auth/lib/staff-join";
import { notAsked } from "@/lib/errors";
import { familyAccountState, familyJoinWithCode } from "@/features/auth/lib/family-join";

import {
  CodeBoxes,
  FieldLabel,
  FormError,
  PasswordInput,
  PhoneChip,
  PhoneInput,
  Rule,
  StepDots,
  StepHead,
} from "./auth-parts";

type Step = "phone" | "password" | "code" | "newPassword";

/** Off is plain grey, not a paler green: a pale green button still looks like one to press. */
export const primaryButton =
  "h-12 w-full rounded-xl text-[15px] font-semibold disabled:bg-foreground/[0.07] disabled:text-muted-foreground disabled:opacity-100 disabled:shadow-none";

/** What differs between the staff and family sign-in; the steps are the same. */
const kinds = {
  staff: {
    accountState: staffAccountState,
    join: joinWithCode,
    username: staffUsername,
    title: () => t.staffTitle,
    lead: () => t.staffLead,
    newHereTitle: () => t.newHereTitle,
    newHere: () => t.newHere,
    forgotBody: () => t.forgotBody,
    haveCode: () => t.haveCode,
    codeLead: () => t.codeLead,
    codeHint: () => t.codeHint,
    badCode: () => t.badCode,
  },
  family: {
    accountState: familyAccountState,
    join: familyJoinWithCode,
    username: (digits: string) => digits,
    title: () => t.familyTitle,
    lead: () => t.familyLead,
    newHereTitle: () => t.familyNewHereTitle,
    newHere: () => t.familyNewHere,
    forgotBody: () => t.familyForgotBody,
    haveCode: () => t.familyHaveCode,
    codeLead: () => t.familyCodeLead,
    codeHint: () => t.familyCodeHint,
    badCode: () => t.familyBadCode,
  },
};

/**
 * Staff sign-in on the web, step for step the phone app's (ADR-068): phone
 * first; the server answers `password` for someone who has joined and `code`
 * for everyone else. The code step leads to choosing a password, then signs
 * straight in. A joining code is also the forgot-password path.
 */
export function StaffSignIn(props: {
  onSignedIn: () => Promise<void>;
  /** Lets the page hide the family door once a staff member is past the first screen. */
  onStepChange?: (atStart: boolean) => void;
}) {
  return <PhoneSignIn kind="staff" {...props} />;
}

/**
 * Family sign-in (ADR-097): the same steps with the code the child's school
 * sent. The username is the bare 10 digits (ADR-037).
 */
export function FamilySignIn({
  onSignedIn,
  onBackToStaff,
}: {
  onSignedIn: () => Promise<void>;
  onBackToStaff: () => void;
}) {
  return <PhoneSignIn kind="family" onSignedIn={onSignedIn} onBack={onBackToStaff} />;
}

function PhoneSignIn({
  kind,
  onSignedIn,
  onStepChange,
  onBack,
}: {
  kind: keyof typeof kinds;
  onSignedIn: () => Promise<void>;
  onStepChange?: (atStart: boolean) => void;
  /** Family only: back to the staff sign-in, shown on the first screen. */
  onBack?: () => void;
}) {
  const k = kinds[kind];
  const id = (name: string) => `${kind}-${name}`;
  const { loginByPhone } = useAuth();
  const [step, setStep] = useState<Step>("phone");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [again, setAgain] = useState("");
  const [showForgot, setShowForgot] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; field?: "phone" | "password" | "code" | "new" } | null>(null);

  const digits = phone;

  const goto = (next: Step) => {
    setError(null);
    setShowForgot(false);
    if (next === "phone") {
      setPassword("");
      setCode("");
    }
    if (next === "code") {
      setNewPassword("");
      setAgain("");
    }
    setStep(next);
    onStepChange?.(next === "phone");
  };

  async function onContinue() {
    if (digits.length !== 10) {
      setError({ text: t.phoneTenDigits, field: "phone" });
      return;
    }
    setBusy(true);
    setError(null);
    const state = await k.accountState(digits);
    setBusy(false);
    if (state === "tooMany") setError({ text: t.tooMany });
    else if (state === "network") setError({ text: t.network });
    else if (state === "paused") setError({ text: t.paused });
    else goto(state);
  }

  async function signIn(secret: string): Promise<boolean> {
    try {
      const result = await loginByPhone(k.username(digits), secret);
      if (result.error) {
        if (!notAsked(result.error) && result.error.status !== 429) return false;
        setError({ text: result.error.status === 429 ? t.tooMany : t.network });
        return true;
      }
      await onSignedIn();
      return true;
    } catch {
      setError({ text: t.network });
      return true;
    }
  }

  async function onPassword() {
    if (!password) return;
    setBusy(true);
    setError(null);
    const ok = await signIn(password);
    if (!ok) setError({ text: t.wrongPassword, field: "password" });
    setBusy(false);
  }

  const rules = {
    length: newPassword.length >= STAFF_MIN_PASSWORD,
    number: /\d/.test(newPassword),
    match: newPassword.length > 0 && newPassword === again,
  };

  async function onSetPassword() {
    if (!rules.length) {
      setError({ text: t.passwordRule(STAFF_MIN_PASSWORD), field: "new" });
      return;
    }
    if (!rules.match) return;
    setBusy(true);
    setError(null);
    const joined = await k.join({ phone: digits, code, password: newPassword });
    if (!joined.ok) {
      setBusy(false);
      if (joined.reason === "mismatch") {
        setStep("code");
        onStepChange?.(false);
        setCode("");
        setError({ text: k.badCode(), field: "code" });
      } else if (joined.reason === "password") setError({ text: t.passwordRule(STAFF_MIN_PASSWORD), field: "new" });
      else if (joined.reason === "tooMany") setError({ text: t.tooMany });
      else setError({ text: t.network });
      return;
    }
    const ok = await signIn(newPassword);
    if (!ok) setError({ text: t.network });
    setBusy(false);
  }

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (step === "phone") void onContinue();
    else if (step === "password") void onPassword();
    else if (step === "code") {
      if (code.length === 6) goto("newPassword");
    } else void onSetPassword();
  };

  const primary =
    step === "phone"
      ? { label: t.continue, enabled: digits.length === 10 }
      : step === "password"
        ? { label: t.signIn, enabled: password.length > 0 }
        : step === "code"
          ? { label: t.next, enabled: code.length === 6 }
          : { label: t.setPassword, enabled: rules.length && rules.match };

  return (
    <form onSubmit={submit} noValidate key={step} className="animate-in fade-in slide-in-from-right-3 duration-300">
      {step === "phone" ? (
        <>
          <StepHead icon={kind === "staff" ? LogInIcon : UsersRoundIcon} tone="phone" title={k.title()} lead={k.lead()} />
          <FieldLabel htmlFor={id("phone")}>{t.phoneNumber}</FieldLabel>
          <PhoneInput
            id={id("phone")}
            name="username"
            autoComplete="username"
            placeholder="98765 43210"
            autoFocus
            value={phone}
            invalid={error?.field === "phone"}
            onDigits={(next) => {
              setPhone(next);
              if (error) setError(null);
            }}
          />
        </>
      ) : null}

      {step === "password" ? (
        <>
          <StepHead icon={LockKeyholeIcon} tone="password" title={t.welcomeBack} lead={<PhoneChip digits={digits} onChange={() => goto("phone")} />} />
          {/* For password managers: the saved login is the phone number. */}
          <input type="text" name="username" autoComplete="username" value={digits} readOnly hidden />
          <div className="mb-1.5 flex items-baseline justify-between">
            <label htmlFor={id("password")} className="text-[13px] font-medium text-ink-2">
              {t.password}
            </label>
            <button
              type="button"
              onClick={() => setShowForgot((s) => !s)}
              aria-expanded={showForgot}
              className="text-[13px] font-medium text-primary underline-offset-4 hover:underline"
            >
              {t.forgot}
            </button>
          </div>
          <PasswordInput
            id={id("password")}
            name="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            invalid={error?.field === "password"}
            onChange={(event) => {
              setPassword(event.target.value);
              if (error) setError(null);
            }}
          />
          {showForgot ? (
            <div className="mt-3 rounded-xl border border-border bg-sunk p-3.5 animate-in fade-in slide-in-from-top-1 duration-200">
              <div className="flex gap-2.5">
                <KeyRoundIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <p className="text-[13px] leading-snug text-ink-2">{k.forgotBody()}</p>
              </div>
              <Button type="button" variant="outline" className="mt-3 h-10 w-full rounded-lg" onClick={() => goto("code")}>
                {k.haveCode()}
              </Button>
            </div>
          ) : null}
        </>
      ) : null}

      {step === "code" ? (
        <>
          <StepDots at={1} of={2} />
          <StepHead
            icon={KeyRoundIcon}
            tone="code"
            title={t.codeTitle}
            lead={
              <>
                <span className="block">{k.codeLead()}</span>
                <PhoneChip digits={digits} onChange={() => goto("phone")} />
              </>
            }
          />
          <label htmlFor={id("code")} className="sr-only">
            {t.codeLabel}
          </label>
          <CodeBoxes
            id={id("code")}
            value={code}
            invalid={error?.field === "code"}
            onChange={(next) => {
              setCode(next);
              if (error) setError(null);
            }}
            onComplete={() => goto("newPassword")}
          />
          <p className="mt-3 text-center text-[12.5px] text-muted-foreground">{k.codeHint()}</p>
        </>
      ) : null}

      {step === "newPassword" ? (
        <>
          <StepDots at={2} of={2} />
          <StepHead icon={LockKeyholeIcon} tone="password" title={t.newPasswordTitle} lead={t.newPasswordLead} />
          <input type="text" name="username" autoComplete="username" value={digits} readOnly hidden />
          <FieldLabel htmlFor={id("new")}>{t.newPassword}</FieldLabel>
          <PasswordInput
            id={id("new")}
            name="new-password"
            autoComplete="new-password"
            autoFocus
            value={newPassword}
            invalid={error?.field === "new"}
            onChange={(event) => {
              setNewPassword(event.target.value);
              if (error) setError(null);
            }}
          />
          <div className="mt-4">
            <FieldLabel htmlFor={id("again")}>{t.again}</FieldLabel>
            <PasswordInput
              id={id("again")}
              name="new-password-again"
              autoComplete="new-password"
              value={again}
              onChange={(event) => setAgain(event.target.value)}
            />
          </div>
          <ul className="mt-4 grid gap-2">
            <Rule done={rules.length} label={t.ruleLength(STAFF_MIN_PASSWORD)} />
            <Rule done={rules.number} label={t.ruleNumber} />
            <Rule done={rules.match} label={t.ruleMatch} />
          </ul>
        </>
      ) : null}

      <div className="mt-5 grid gap-3">
        <FormError>{error?.text}</FormError>
        <Button type="submit" className={primaryButton} disabled={!primary.enabled || busy}>
          {busy ? (
            <>
              <Spinner className="size-[18px]" />
              {step === "phone" ? primary.label : t.signingIn}
            </>
          ) : (
            <>
              {primary.label}
              <ArrowRightIcon className="size-[18px]" />
            </>
          )}
        </Button>
        {step === "code" || step === "newPassword" ? (
          <Button
            type="button"
            variant="ghost"
            className="h-10 w-full rounded-xl text-muted-foreground"
            onClick={() => goto(step === "newPassword" ? "code" : "phone")}
          >
            <ArrowLeftIcon className="size-4" />
            {t.back}
          </Button>
        ) : null}
        {step === "phone" && onBack ? (
          <Button type="button" variant="ghost" className="h-10 w-full rounded-xl text-muted-foreground" onClick={onBack}>
            <ArrowLeftIcon className="size-4" />
            {t.backToStaff}
          </Button>
        ) : null}
      </div>

      {step === "phone" ? (
        <div className="mt-6 flex gap-3 border-t pt-5">
          <KeyRoundIcon className="mt-0.5 size-[18px] shrink-0 text-area-fees" aria-hidden />
          <p className="text-[13px] leading-relaxed text-muted-foreground">
            <b className="block font-semibold text-foreground">{k.newHereTitle()}</b>
            {k.newHere()}
          </p>
        </div>
      ) : null}
    </form>
  );
}
