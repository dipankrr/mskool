"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ChevronRightIcon, IndianRupeeIcon, CheckIcon, SmartphoneIcon, StarIcon, UsersRoundIcon } from "lucide-react";
import { toast } from "sonner";

import { LanguageSwitch } from "@/components/shell/language-switch";
import { authCopy as t } from "@/features/auth/copy";
import { hostOf, PHONE_WEB_APP_URL, PLAY_STORE_URL } from "@/features/auth/lib/app-links";
import { copy } from "@/lib/copy";
import { useSessionBoundary } from "@/lib/session-boundary";
import { cn } from "@/lib/utils";

import { Ruler } from "./ruler";
import { FamilySignIn, StaffSignIn } from "./staff-sign-in";

/**
 * The sign-in page. Staff first, because nearly everyone who opens the web
 * desk is office staff: their form is the page. Families (ADR-007) get a
 * smaller second door under it, which swaps the card to the family steps.
 *
 * No "already signed in?" check here. That belongs to the route, not the
 * form: `(auth)/login/page.tsx` mounts `SignedInRedirect` beside it.
 * No sign-up link either: accounts are made by the school (ADR-021).
 */
export function LoginForm() {
  const router = useRouter();
  // The boundary BOTH doors cross. Sign-out clears its own caches, but an
  // expired-session redirect lands here without ever touching the button,
  // and on a shared computer the previous user's tab state is still in
  // memory. Clearing again on the way IN is what makes the pair airtight.
  const clearSessionState = useSessionBoundary();
  const [mode, setMode] = useState<"staff" | "family">("staff");
  const [staffAtStart, setStaffAtStart] = useState(true);

  const signedIn = (to: string) => async () => {
    await clearSessionState();
    toast.success(copy.auth.signedIn);
    router.replace(to);
  };

  // clip, not hidden: a hidden box can still be scrolled, and focusing the code field did, past the ruler.
  return (
    <div className="relative grid min-h-svh overflow-clip lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <BrandPanel />
      {/* On the line between the halves; Bookie stands in front of its bottom end. From 1280px: narrower, it crowds the card. */}
      <Ruler className="pointer-events-none absolute -top-1 left-[calc(52.381%-26px)] z-10 hidden xl:block" />
      <Bookie />

      <main
        className="relative flex min-h-svh flex-col px-5 py-5 sm:px-8"
        style={{ backgroundColor: "var(--canvas-end)", backgroundImage: "var(--canvas-img)" }}
      >
        <header className="flex items-center justify-between">
          <Wordmark className="lg:invisible" />
          <LanguageSwitch className="bg-card/80 backdrop-blur" />
        </header>

        <div className="flex flex-1 flex-col items-center justify-center py-10">
          <div className="w-full max-w-[420px]">
            <div className="rounded-[22px] bg-card p-7 shadow-[0_0_0_1px_rgb(16_24_40/0.07),0_2px_4px_rgb(16_24_40/0.04),0_24px_48px_-16px_rgb(16_24_40/0.18)] sm:p-9">
              {mode === "staff" ? (
                <StaffSignIn onSignedIn={signedIn("/")} onStepChange={setStaffAtStart} />
              ) : (
                <FamilySignIn onSignedIn={signedIn("/portal/results")} onBackToStaff={() => setMode("staff")} />
              )}
            </div>

            {mode === "staff" && staffAtStart ? (
              <button
                type="button"
                onClick={() => setMode("family")}
                className="group mt-4 flex w-full items-center gap-3.5 rounded-2xl border border-white/70 bg-card/60 px-4 py-3.5 text-left backdrop-blur transition-colors hover:bg-card/90"
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-area-fees-tint text-area-fees">
                  <UsersRoundIcon className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-semibold text-foreground">{t.familyDoorTitle}</span>
                  <span className="block text-[12.5px] leading-snug text-muted-foreground">{t.familyDoorBody}</span>
                </span>
                <ChevronRightIcon className="size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </button>
            ) : null}
          </div>
        </div>

        <footer className="text-center text-[12px] text-muted-foreground">{t.footer}</footer>
      </main>
    </div>
  );
}

/**
 * Bookie, the same book as the phone app, peeks up from the bottom across the
 * line between the two halves (owner sketch, 2026-12-21). The left column is
 * 1.1 of 2.1 parts, so the line sits at 52.381%. Wide screens only: below
 * 1280px it would reach the buttons or the card. One small SVG, decoded off
 * the main thread, and the bob is a transform on its own layer.
 */
function Bookie() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute -bottom-[58px] left-[calc(52.381%-150px)] z-20 hidden w-60 xl:block"
    >
      <img
        src="/brand/mascot.svg"
        alt=""
        width={240}
        height={219}
        decoding="async"
        className="w-full animate-[bookie-float_6s_ease-in-out_infinite] drop-shadow-[0_18px_28px_rgb(16_24_40/0.35)] will-change-transform"
      />
    </div>
  );
}

function Wordmark({ className, onDark }: { className?: string; onDark?: boolean }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <img src="/brand/app-icon.svg" alt="" width={36} height={36} className="size-9 rounded-[10px]" />
      <span
        className={cn(
          "font-heading text-[22px] font-semibold tracking-[-0.03em]",
          onDark ? "text-white" : "text-foreground",
        )}
      >
        m<span className={onDark ? "text-sidebar-primary" : "text-primary"}>S</span>kool
      </span>
    </div>
  );
}

/**
 * The left half on wide screens: the desk's own charcoal and mint (the
 * sidebar's colours), the brand doodles, and a glimpse of what is inside.
 */
function BrandPanel() {
  return (
    <aside className="relative hidden overflow-hidden bg-[#111216] text-white lg:flex lg:flex-col">
      <div
        aria-hidden
        className="absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(60% 50% at 0% 0%, rgb(95 211 154 / 0.20), transparent 70%), radial-gradient(55% 55% at 100% 100%, rgb(47 107 255 / 0.24), transparent 70%), radial-gradient(40% 35% at 85% 15%, rgb(242 170 110 / 0.10), transparent 70%)",
        }}
      />
      <div
        aria-hidden
        className="absolute inset-0 bg-white opacity-[0.045]"
        style={{
          maskImage: "url(/brand/doodles.svg)",
          WebkitMaskImage: "url(/brand/doodles.svg)",
          maskSize: "620px",
          WebkitMaskSize: "620px",
        }}
      />

      <div className="relative z-10 flex flex-1 flex-col px-12 py-10 xl:px-16">
        <Wordmark onDark />

        <div className="flex flex-1 flex-col justify-center py-12">
          <h2 className="max-w-[13ch] font-heading text-[44px] leading-[1.04] font-semibold tracking-[-0.03em] xl:text-[52px]">
            {t.heroTitle}
          </h2>
          <p className="mt-5 max-w-[42ch] text-[16px] leading-relaxed text-white/65">{t.heroLead}</p>

          <div className="relative mt-12 h-[214px] max-w-[440px]">
            <Peek
              className="top-0 left-0"
              delay="0ms"
              tone="bg-[#2F9B66]"
              icon={<CheckIcon className="size-[18px]" strokeWidth={3} />}
              title={t.peekAttendance}
              note={t.peekAttendanceNote}
            />
            <Peek
              className="top-[74px] left-[34%]"
              delay="120ms"
              tone="bg-[#2F6BFF]"
              icon={<IndianRupeeIcon className="size-[18px]" strokeWidth={2.5} />}
              title={t.peekFees}
              note={t.peekFeesNote}
            />
            <Peek
              className="top-[148px] left-[8%]"
              delay="240ms"
              tone="bg-[#E8590C]"
              icon={<StarIcon className="size-[17px]" strokeWidth={2.5} />}
              title={t.peekResults}
              note={t.peekResultsNote}
            />
          </div>
        </div>

        <AppLinks />
      </div>

    </aside>
  );
}

/** The phone app: the store listing and the same app in a browser. */
function AppLinks() {
  if (!PLAY_STORE_URL && !PHONE_WEB_APP_URL) return null;
  return (
    <div className="relative z-10">
      <p className="mb-3 text-[12px] font-semibold tracking-[0.08em] text-white/45 uppercase">{t.alsoOnPhone}</p>
      <div className="flex flex-wrap gap-2.5">
        {PLAY_STORE_URL ? (
          <StoreButton href={PLAY_STORE_URL} top={t.playTop} name={t.playName} icon={<PlayMark />} />
        ) : null}
        {PHONE_WEB_APP_URL ? (
          <StoreButton
            href={PHONE_WEB_APP_URL}
            top={t.webAppTop}
            name={hostOf(PHONE_WEB_APP_URL)}
            icon={<SmartphoneIcon className="size-[22px] text-white/90" strokeWidth={1.75} />}
          />
        ) : null}
      </div>
    </div>
  );
}

function StoreButton({ href, top, name, icon }: { href: string; top: string; name: string; icon: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="flex h-[52px] items-center gap-3 rounded-xl border border-white/15 bg-white/[0.06] pr-5 pl-3.5 backdrop-blur-md transition-colors hover:border-white/30 hover:bg-white/[0.11] focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50 focus-visible:outline-none"
    >
      <span className="grid size-7 place-items-center">{icon}</span>
      <span className="leading-none">
        <span className="block text-[11px] text-white/60">{top}</span>
        <span className="mt-1 block text-[15px] font-semibold tracking-[-0.01em]">{name}</span>
      </span>
    </a>
  );
}

/** The four-colour Play triangle. */
function PlayMark() {
  return (
    <svg viewBox="0 0 24 26" className="h-[22px] w-auto" aria-hidden>
      <path d="M1.2.6 13.4 12.9 1.2 25.2c-.4-.3-.7-.8-.7-1.4V2c0-.6.3-1.1.7-1.4Z" fill="#00D7FE" />
      <path d="M17.5 8.8 13.4 12.9 1.2.6c.5-.4 1.3-.5 2-.1l14.3 8.3Z" fill="#00F076" />
      <path d="M17.5 17 3.2 25.3c-.7.4-1.5.3-2-.1l12.2-12.3 4.1 4.1Z" fill="#FF3A44" />
      <path d="m22.4 14.6-4.9 2.4-4.1-4.1 4.1-4.1 4.9 2.8c1.2.7 1.2 2.4 0 3Z" fill="#FFD400" />
    </svg>
  );
}

function Peek({
  className,
  delay,
  tone,
  icon,
  title,
  note,
}: {
  className: string;
  delay: string;
  tone: string;
  icon: React.ReactNode;
  title: string;
  note: string;
}) {
  return (
    <div
      className={cn(
        "absolute flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.07] py-2.5 pr-5 pl-2.5 shadow-[0_12px_32px_-12px_rgb(0_0_0/0.5)] backdrop-blur-md animate-in fade-in slide-in-from-bottom-2 fill-mode-both duration-500",
        className,
      )}
      style={{ animationDelay: delay }}
    >
      <span className={cn("grid size-9 place-items-center rounded-xl text-white", tone)}>{icon}</span>
      <span>
        <span className="block text-[14px] leading-tight font-semibold">{title}</span>
        <span className="block text-[12.5px] leading-tight text-white/60">{note}</span>
      </span>
    </div>
  );
}
