"use client";
import { useState } from "react";
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useAuth } from "@/features/auth/hooks/use-auth";
import { authCopy as t } from "@/features/auth/copy";
import { phoneDigits } from "@/features/auth/lib/staff-join";
import { copy } from "@/lib/copy";
import { locale } from "@/lib/i18n";
import { translateServerMessage } from "@/lib/server-messages.bn";

import { FieldLabel, FormError, PasswordInput, PhoneChip, PhoneInput, StepHead, TextInput } from "./auth-parts";
import { primaryButton } from "./staff-sign-in";

/** better-auth and the portal routes write English; Bangla gets the known ones swapped. */
const serverText = (message: string | undefined) =>
  message && locale === "bn" ? translateServerMessage(message) : message;

type Step = "phone" | "password" | "setup";

/**
 * Families sign in by the 10-digit phone the school verified (ADR-007, global
 * identity per ADR-037). Digits first; the server says password for a
 * claimed login, or admission no + date of birth + new password for a first
 * claim. The phone IS the username, so there is no school picker.
 */
export function FamilySignIn({
  onSignedIn,
  onBackToStaff,
}: {
  onSignedIn: () => Promise<void>;
  onBackToStaff: () => void;
}) {
  const { loginByPhone } = useAuth();
  const [step, setStep] = useState<Step>("phone");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [admissionNumber, setAdmissionNumber] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const digits = phoneDigits(phone);

  const backToPhone = () => {
    setError(null);
    setPassword("");
    setNewPassword("");
    setStep("phone");
  };

  async function onContinue() {
    if (digits.length !== 10) {
      setError(t.phoneTenDigits);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/portal/account-status", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phone: digits }),
      });
      const body = (await res.json().catch(() => ({}))) as { state?: string };
      // Fail closed to the claim shape: it fails closed server-side too,
      // so an outage degrades to the same uniform refusal, not a leak.
      setStep(body.state === "password" ? "password" : "setup");
    } catch {
      setError(t.network);
    } finally {
      setBusy(false);
    }
  }

  async function onPassword() {
    setBusy(true);
    setError(null);
    try {
      const result = await loginByPhone(digits, password);
      if (result.error) {
        setError(serverText(result.error.message) || copy.errors.unknown);
        return;
      }
      await onSignedIn();
    } finally {
      setBusy(false);
    }
  }

  async function onSetup() {
    if (!admissionNumber.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth) || newPassword.length < 8) {
      setError(copy.auth.claimIncomplete);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/portal/claim", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          phone: digits,
          admissionNumber: admissionNumber.trim(),
          dateOfBirth,
          password: newPassword,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(serverText(body.error) || copy.errors.unknown);
        return;
      }
      const result = await loginByPhone(digits, newPassword);
      if (result.error) {
        setError(serverText(result.error.message) || copy.errors.unknown);
        return;
      }
      await onSignedIn();
    } catch {
      setError(t.network);
    } finally {
      setBusy(false);
    }
  }

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (step === "phone") void onContinue();
    else if (step === "password") void onPassword();
    else void onSetup();
  };

  const label = step === "phone" ? t.continue : step === "password" ? t.signIn : copy.auth.claimAndSignIn;
  const enabled =
    step === "phone" ? phone.trim().length > 0 : step === "password" ? password.length > 0 : true;

  return (
    <form onSubmit={submit} noValidate key={step} className="animate-in fade-in slide-in-from-right-3 duration-300">
      {step === "phone" ? (
        <>
          <StepHead title={t.familyTitle} lead={copy.auth.familySubtitle} />
          <FieldLabel htmlFor="family-phone">{t.phoneNumber}</FieldLabel>
          <PhoneInput
            id="family-phone"
            name="username"
            autoComplete="username"
            placeholder="98765 43210"
            autoFocus
            maxLength={16}
            value={phone}
            invalid={!!error}
            onChange={(event) => {
              setPhone(event.target.value);
              if (error) setError(null);
            }}
          />
          <p className="mt-2 text-[12.5px] text-muted-foreground">{copy.auth.phoneHelp}</p>
        </>
      ) : step === "password" ? (
        <>
          <StepHead title={t.welcomeBack} lead={<PhoneChip digits={digits} onChange={backToPhone} />} />
          <input type="text" name="username" autoComplete="username" value={digits} readOnly hidden />
          <FieldLabel htmlFor="family-password">{t.password}</FieldLabel>
          <PasswordInput
            id="family-password"
            name="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              if (error) setError(null);
            }}
          />
        </>
      ) : (
        <>
          <StepHead
            title={t.familyTitle}
            lead={
              <>
                <span className="block">{copy.auth.firstClaimHelp}</span>
                <PhoneChip digits={digits} onChange={backToPhone} />
              </>
            }
          />
          <div className="grid gap-4">
            <div>
              <FieldLabel htmlFor="family-admission">{copy.auth.admissionNumber}</FieldLabel>
              <TextInput
                id="family-admission"
                autoComplete="off"
                autoFocus
                value={admissionNumber}
                onChange={(event) => setAdmissionNumber(event.target.value)}
              />
            </div>
            <div>
              <FieldLabel htmlFor="family-dob">{copy.auth.dateOfBirth}</FieldLabel>
              <TextInput
                id="family-dob"
                type="date"
                value={dateOfBirth}
                onChange={(event) => setDateOfBirth(event.target.value)}
              />
            </div>
            <div>
              <input type="text" name="username" autoComplete="username" value={digits} readOnly hidden />
              <FieldLabel htmlFor="family-new-password">{copy.auth.choosePassword}</FieldLabel>
              <PasswordInput
                id="family-new-password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
              />
              <p className="mt-2 text-[12.5px] text-muted-foreground">{copy.auth.choosePasswordHelp}</p>
            </div>
          </div>
        </>
      )}

      <div className="mt-5 grid gap-3">
        <FormError>{error}</FormError>
        <Button type="submit" className={primaryButton} disabled={!enabled || busy}>
          {busy ? <Spinner className="size-[18px]" /> : null}
          {busy && step !== "phone" ? t.signingIn : label}
          {busy ? null : <ArrowRightIcon className="size-[18px]" />}
        </Button>
        <Button type="button" variant="ghost" className="h-10 w-full rounded-xl text-muted-foreground" onClick={onBackToStaff}>
          <ArrowLeftIcon className="size-4" />
          {t.backToStaff}
        </Button>
      </div>
    </form>
  );
}
