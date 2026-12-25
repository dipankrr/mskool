"use client";

import type { SiteLanguage } from "@repo/contracts";
import { useState, type FormEvent } from "react";

import { siteWords } from "../context";

const phoneOk = (raw: string) => /^(?:0|91)?[6-9]\d{9}$/.test(raw.replace(/\D/g, ""));
const field = "site-field mt-1.5 w-full px-4 py-3 text-base";

/**
 * The admission enquiry form (ADR-101). Posts to the API through this app's
 * own `/trpc` address, so it works on every school's host. `website` is a
 * field people never see; only bots fill it.
 */
export function EnquiryForm({
  slug,
  lang,
  classes,
  buttonLabel,
  thanks,
}: {
  slug?: string;
  lang: SiteLanguage;
  classes: string[];
  buttonLabel?: string;
  thanks?: string;
}) {
  const t = siteWords(lang).form;
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<{ field?: "parentName" | "phone"; text: string } | null>(null);

  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!slug || state === "sending") return;
    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const bad = (name: "parentName" | "phone", text: string) => {
      setError({ field: name, text });
      (form.elements.namedItem(name) as HTMLInputElement).focus();
    };
    if ((data.parentName ?? "").trim().length < 2) return bad("parentName", t.badName);
    if (!phoneOk(data.phone ?? "")) return bad("phone", t.badPhone);
    setError(null);
    setState("sending");
    try {
      const res = await fetch("/trpc/publicSite.submitEnquiry", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...data, slug }),
      });
      if (!res.ok) throw new Error();
      setState("sent");
    } catch {
      setState("idle");
      setError({ text: t.failed });
    }
  }

  if (state === "sent") {
    return (
      <div role="status" className="site-card site-solid grid min-h-64 place-items-center p-8 text-center">
        <p className="site-heading max-w-[24ch] text-2xl text-[var(--site-primary)]">{thanks || t.thanks}</p>
      </div>
    );
  }

  const err = (name: string) => (error?.field === name ? { "aria-invalid": true, "aria-describedby": "enquiry-error" } : {});
  const extra = <span className="font-normal opacity-65"> ({t.optional})</span>;
  return (
    <form noValidate onSubmit={(e) => void send(e)} className="site-card site-solid grid gap-4 p-6 sm:grid-cols-2 sm:p-8">
      <label className="text-sm font-bold">{t.parent}<input name="parentName" autoComplete="name" maxLength={120} className={field} {...err("parentName")} /></label>
      <label className="text-sm font-bold">{t.phone}<input name="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={16} className={field} {...err("phone")} /></label>
      <label className="text-sm font-bold">{t.child}{extra}<input name="childName" maxLength={120} className={field} /></label>
      <label className="text-sm font-bold">{t.className}{extra}
        {classes.length > 0 ? (
          <select name="className" defaultValue="" className={field}>
            <option value="">{t.anyClass}</option>
            {classes.map((c, i) => <option key={`${c}-${i}`} value={c}>{c}</option>)}
          </select>
        ) : (
          <input name="className" maxLength={60} className={field} />
        )}
      </label>
      <label className="text-sm font-bold sm:col-span-2">{t.message}{extra}<textarea name="message" rows={3} maxLength={1000} className={field} /></label>
      <div aria-hidden className="absolute -left-[9999px] h-0 overflow-hidden"><input name="website" tabIndex={-1} autoComplete="off" /></div>
      {error ? <p id="enquiry-error" role="alert" className="text-sm font-semibold text-[#B42318] sm:col-span-2">{error.text}</p> : null}
      <div className="sm:col-span-2">
        <button type="submit" disabled={!slug || state === "sending"} className="site-btn site-btn-fill site-on-page w-full sm:w-auto">
          <span data-cpath="buttonLabel">{state === "sending" ? t.sending : buttonLabel || t.send}</span>
        </button>
        {slug ? null : <p className="mt-2 text-sm opacity-65">{t.preview}</p>}
      </div>
    </form>
  );
}
