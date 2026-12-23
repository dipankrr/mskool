import type { SiteLanguage } from "@repo/contracts";

import { siteWords } from "./context";

/** A WhatsApp button that stays in the corner. A plain wa.me link (ADR-096). */
export function WhatsappButton({ number, name, lang }: { number: string; name: string; lang: SiteLanguage }) {
  const digits = number.replace(/\D/g, "").replace(/^0/, "");
  if (digits.length < 10) return null;
  const t = siteWords(lang);
  const to = digits.length === 10 ? `91${digits}` : digits;
  return (
    <a
      data-region="chrome"
      data-cpath="whatsapp"
      href={`https://wa.me/${to}?text=${encodeURIComponent(t.whatsappHello(name))}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t.whatsapp}
      className="fixed bottom-5 right-5 z-50 grid size-14 place-items-center rounded-full bg-[#1FA855] text-white shadow-[0_8px_24px_rgba(0,0,0,0.28)] transition-transform hover:scale-105"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-7 fill-current">
        <path d="M12.04 2a9.9 9.9 0 0 0-8.5 14.98L2 22l5.16-1.5A9.93 9.93 0 1 0 12.04 2Zm0 18.1a8.2 8.2 0 0 1-4.18-1.15l-.3-.18-3.06.9.92-2.98-.2-.31a8.2 8.2 0 1 1 6.82 3.72Zm4.5-6.14c-.25-.13-1.46-.72-1.69-.8-.22-.09-.39-.13-.55.12-.17.25-.64.8-.78.97-.15.17-.29.19-.54.06a6.7 6.7 0 0 1-3.34-2.92c-.25-.43.25-.4.72-1.34.08-.16.04-.3-.02-.43-.06-.12-.55-1.34-.76-1.83-.2-.48-.4-.41-.55-.42h-.47c-.17 0-.43.06-.66.31-.22.25-.86.84-.86 2.06 0 1.21.88 2.38 1 2.55.13.16 1.74 2.65 4.2 3.71 1.57.68 2.18.73 2.96.62.48-.07 1.46-.6 1.67-1.18.2-.58.2-1.07.14-1.18-.06-.1-.22-.16-.47-.29Z" />
      </svg>
    </a>
  );
}
