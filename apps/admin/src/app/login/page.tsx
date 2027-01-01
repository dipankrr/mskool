"use client";

import { LoaderCircleIcon } from "lucide-react";
import { useState } from "react";

import { Mark } from "@/components/parts";
import { authClient } from "@/lib/api";

const field = "mt-1.5 h-11 w-full rounded-lg border border-line-strong bg-card px-3.5 text-[15px] outline-none focus:border-green focus:ring-3 focus:ring-green/15";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await authClient.signIn.email({ email: email.trim(), password }).catch(() => null);
    if (result && !result.error) return window.location.assign("/");
    setBusy(false);
    const status = result?.error?.status;
    setError(
      status === 401 || status === 400
        ? "That email and password don't match."
        : status === 429
          ? "Too many tries. Wait 15 minutes, then try again."
          : "Couldn't reach mskool. Try again in a moment.",
    );
  }

  return (
    <main className="mx-auto flex min-h-svh max-w-[360px] flex-col justify-center px-5 pb-20">
      <Mark />
      <h1 className="mt-7 text-[28px] leading-tight">All schools</h1>
      <p className="mt-1.5 text-muted">For the person who runs mskool. School staff sign in on their own page.</p>
      <form onSubmit={signIn} className="mt-7 space-y-4">
        <label className="block font-medium">
          Email
          <input className={field} type="email" name="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="block font-medium">
          Password
          <input className={field} type="password" name="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p role="alert" className="text-danger">{error}</p>}
        <button type="submit" disabled={busy} className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-green text-[15px] font-semibold text-white hover:bg-green-strong disabled:opacity-60">
          {busy && <LoaderCircleIcon className="size-4 animate-spin" aria-hidden />}
          {busy ? "Signing in" : "Sign in"}
        </button>
      </form>
    </main>
  );
}
