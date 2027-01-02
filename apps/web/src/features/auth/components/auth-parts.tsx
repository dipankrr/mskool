"use client";
import { useRef, useState } from "react";
import { AlertCircleIcon, CheckIcon, EyeIcon, EyeOffIcon, PhoneIcon, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { authCopy } from "@/features/auth/copy";

/**
 * Small pieces the sign-in steps share. Fields here are taller (48px) than the
 * desk's 36px: this is a page people meet once a day, often on a laptop
 * trackpad or a phone browser, and it should feel calm and easy to hit.
 */

const shell =
  "flex h-12 w-full items-center rounded-xl border border-input bg-card transition-[border-color,box-shadow] duration-150 hover:border-[rgb(16_24_40/0.24)] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/20 has-[input[aria-invalid=true]]:border-destructive has-[input[aria-invalid=true]]:ring-[3px] has-[input[aria-invalid=true]]:ring-destructive/15";

const bare =
  "h-full min-w-0 flex-1 bg-transparent px-3.5 text-[15px] text-foreground outline-none placeholder:text-faint";

export function FieldLabel({ htmlFor, children }: { htmlFor: string; children: React.ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-[13px] font-medium text-ink-2">
      {children}
    </label>
  );
}

/** 98765 43210 */
function formatPhone(digits: string): string {
  return digits.length > 5 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : digits;
}

/**
 * The digits a change should leave in a 10-digit phone field. Typing past 10
 * is ignored. A paste or autofill that brings in more at once ("+91 98765
 * 43210", "098765 43210") keeps the last 10, which drops the country code or
 * the leading 0.
 */
export function nextPhoneDigits(previous: string, typed: string): string {
  const all = typed.replace(/\D/g, "");
  if (all.length <= 10) return all;
  return all.length - previous.length > 1 ? all.slice(-10) : previous;
}

/**
 * +91 then the digits, shown as people write them (98765 43210). The value is
 * the bare digits, never more than 10. No maxLength on the input: it would cut
 * a pasted "+91 98765 43210" short before we could clean it.
 */
export function PhoneInput({
  invalid,
  className,
  value,
  onDigits,
  ...props
}: Omit<React.ComponentProps<"input">, "value" | "onChange"> & {
  invalid?: boolean;
  /** The bare digits. */
  value: string;
  onDigits: (digits: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className={cn(shell, className)}>
      <span className="flex h-full items-center gap-2 border-r border-border pr-3 pl-3.5 text-[15px] font-medium text-ink-2 tabular-nums">
        <PhoneIcon className="size-4 text-muted-foreground" aria-hidden />
        +91
      </span>
      <input
        ref={ref}
        type="tel"
        inputMode="numeric"
        aria-invalid={invalid ? true : undefined}
        className={cn(bare, "tabular-nums tracking-[0.01em]")}
        value={formatPhone(value)}
        onChange={(event) => {
          const input = event.target;
          // Keep the caret after the same digit once the space moves.
          const digitsBeforeCaret = input.value.slice(0, input.selectionStart ?? input.value.length).replace(/\D/g, "").length;
          const next = nextPhoneDigits(value, input.value);
          onDigits(next);
          if (next === value) {
            // Rejected (an 11th digit): put the text back where it was.
            input.value = formatPhone(value);
          }
          const caret = Math.min(next === value ? digitsBeforeCaret - 1 : digitsBeforeCaret, next.length);
          requestAnimationFrame(() => {
            const el = ref.current;
            if (!el || document.activeElement !== el) return;
            const pos = caret > 5 ? caret + 1 : caret;
            el.setSelectionRange(pos, pos);
          });
        }}
        {...props}
      />
      {/* Why the button is still off, and the moment it turns on. */}
      <span className="flex shrink-0 items-center pr-3.5 text-[12.5px] text-muted-foreground tabular-nums" aria-live="polite">
        {value.length === 10 ? (
          <span className="grid size-5 animate-in place-items-center rounded-full bg-primary text-primary-foreground duration-200 zoom-in-50">
            <CheckIcon className="size-3" strokeWidth={3} aria-hidden />
          </span>
        ) : value.length > 0 ? (
          authCopy.digitsLeft(10 - value.length)
        ) : null}
      </span>
    </div>
  );
}

export function TextInput({
  invalid,
  className,
  ...props
}: React.ComponentProps<"input"> & { invalid?: boolean }) {
  return (
    <div className={cn(shell, className)}>
      <input aria-invalid={invalid ? true : undefined} className={bare} {...props} />
    </div>
  );
}

/** A password field with a show/hide eye; typing a long new password blind is a common slip. */
export function PasswordInput({
  invalid,
  className,
  ...props
}: Omit<React.ComponentProps<"input">, "type"> & { invalid?: boolean }) {
  const [shown, setShown] = useState(false);
  return (
    <div className={cn(shell, className)}>
      <input
        type={shown ? "text" : "password"}
        aria-invalid={invalid ? true : undefined}
        className={bare}
        {...props}
      />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-label={shown ? authCopy.hidePassword : authCopy.showPassword}
        aria-pressed={shown}
        className="mr-1.5 grid size-9 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
      >
        {shown ? <EyeOffIcon className="size-[18px]" /> : <EyeIcon className="size-[18px]" />}
      </button>
    </div>
  );
}

/**
 * Six boxes over ONE real input, so paste, autofill and the phone's
 * one-time-code suggestion all work. Clicking anywhere on the row focuses it.
 */
export function CodeBoxes({
  value,
  onChange,
  onComplete,
  invalid,
  id,
}: {
  value: string;
  onChange: (next: string) => void;
  onComplete?: () => void;
  invalid?: boolean;
  id: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  return (
    <div className="relative" onClick={() => ref.current?.focus()}>
      <div className="grid grid-cols-6 gap-2" aria-hidden>
        {Array.from({ length: 6 }, (_, i) => {
          const active = focused && i === Math.min(value.length, 5);
          const filled = i < value.length;
          return (
            <div
              key={i}
              className={cn(
                "grid h-14 place-items-center rounded-xl border bg-card font-heading text-[24px] font-semibold tabular-nums text-foreground transition-[border-color,box-shadow,transform] duration-150",
                invalid
                  ? "border-destructive ring-[3px] ring-destructive/15"
                  : active
                    ? "border-ring ring-[3px] ring-ring/20"
                    : filled
                      ? "border-[rgb(16_24_40/0.24)]"
                      : "border-input",
              )}
            >
              {value[i] ?? (active ? <span className="h-6 w-px animate-pulse bg-foreground/60" /> : "")}
            </div>
          );
        })}
      </div>
      <input
        ref={ref}
        id={id}
        value={value}
        onChange={(event) => {
          const next = event.target.value.replace(/\D/g, "").slice(0, 6);
          onChange(next);
          if (next.length === 6 && value.length < 6) onComplete?.();
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        autoFocus
        aria-invalid={invalid ? true : undefined}
        className="absolute inset-0 h-full w-full cursor-text opacity-0"
      />
    </div>
  );
}

/** The two dots over the joining steps. */
export function StepDots({ at, of }: { at: number; of: number }) {
  return (
    <div className="mb-5 flex items-center gap-2.5" aria-label={authCopy.stepOf(at, of)}>
      <div className="flex gap-1.5">
        {Array.from({ length: of }, (_, i) => (
          <span
            key={i}
            className={cn(
              "h-1.5 rounded-full transition-all duration-300",
              i + 1 === at ? "w-8 bg-primary" : i + 1 < at ? "w-5 bg-primary/40" : "w-5 bg-foreground/10",
            )}
          />
        ))}
      </div>
      <span className="text-[12px] font-medium text-muted-foreground">{authCopy.stepOf(at, of)}</span>
    </div>
  );
}

export function Rule({ done, label }: { done: boolean; label: string }) {
  return (
    <li className={cn("flex items-center gap-2 text-[13px] transition-colors", done ? "text-foreground" : "text-muted-foreground")}>
      <span
        className={cn(
          "grid size-[18px] place-items-center rounded-full border-[1.5px] transition-colors",
          done ? "border-primary bg-primary text-primary-foreground" : "border-foreground/15",
        )}
      >
        {done ? <CheckIcon className="size-3" strokeWidth={3} /> : null}
      </span>
      {label}
    </li>
  );
}

export function FormError({ children }: { children: React.ReactNode }) {
  if (!children) return null;
  return (
    <div
      role="alert"
      className="flex gap-2.5 rounded-xl bg-danger-tint px-3.5 py-3 text-[13px] leading-snug text-danger animate-in fade-in slide-in-from-top-1 duration-200"
    >
      <AlertCircleIcon className="mt-px size-4 shrink-0" />
      <span>{children}</span>
    </div>
  );
}

/** Each step has its own icon and colour, so the change of step is seen before it is read. */
const headTones = {
  phone: "bg-primary-tint text-primary-strong",
  code: "bg-area-fees-tint text-area-fees",
  password: "bg-area-classes-tint text-area-classes",
};

/** Heading block every step opens with. */
export function StepHead({
  title,
  lead,
  icon: Icon,
  tone,
}: {
  title: string;
  lead?: React.ReactNode;
  icon: LucideIcon;
  tone: keyof typeof headTones;
}) {
  return (
    <div className="mb-7">
      <span className={cn("mb-4 grid size-11 place-items-center rounded-[13px]", headTones[tone])} aria-hidden>
        <Icon className="size-[22px]" strokeWidth={2} />
      </span>
      <h1 className="font-heading text-[30px] leading-[1.1] font-semibold tracking-[-0.02em] text-foreground">
        {title}
      </h1>
      {lead ? <div className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{lead}</div> : null}
    </div>
  );
}

/** "+91 98765 43210 · Change" under a step's heading. */
export function PhoneChip({ digits, onChange }: { digits: string; onChange: () => void }) {
  return (
    <div className="mt-3 inline-flex items-center gap-1 rounded-full border border-border bg-card py-1 pr-1 pl-3 text-[13px] shadow-[0_1px_2px_rgb(16_24_40/0.04)]">
      <span className="font-medium text-ink-2 tabular-nums">
        +91 {digits.slice(0, 5)} {digits.slice(5)}
      </span>
      <button
        type="button"
        onClick={onChange}
        className="rounded-full px-2.5 py-0.5 font-medium text-primary transition-colors hover:bg-primary-tint"
      >
        {authCopy.change}
      </button>
    </div>
  );
}
