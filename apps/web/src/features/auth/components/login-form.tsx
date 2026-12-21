"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ChevronRightIcon, IndianRupeeIcon, CheckIcon, StarIcon, UsersRoundIcon } from "lucide-react";
import { toast } from "sonner";

import { LanguageSwitch } from "@/components/shell/language-switch";
import { authCopy as t } from "@/features/auth/copy";
import { copy } from "@/lib/copy";
import { useSessionBoundary } from "@/lib/session-boundary";
import { cn } from "@/lib/utils";

import { FamilySignIn } from "./family-sign-in";
import { StaffSignIn } from "./staff-sign-in";

/**
 * The sign-in page. Staff first, because nearly everyone who opens the web
 * desk is office staff: their form is the page. Families (ADR-007) get a
 * smaller second door under it, which swaps the card to the family steps.
 *
 * No "already signed in?" check here. That belongs to the route, not the
 * form: `(auth)/login/page.tsx` redirects on the server before this renders.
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

  return (
    <div className="grid min-h-svh lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <BrandPanel />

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

      <div className="relative flex flex-1 flex-col px-12 py-10 xl:px-16">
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
      </div>
    </aside>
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
