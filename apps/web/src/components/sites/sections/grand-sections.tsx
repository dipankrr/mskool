import type {
  AboutSection, CardGridSection, ContactSection, CtaBannerSection, EnquirySection, FacultySection, FaqSection, GallerySection,
  HeroSection, MessageSection, NoticesSection, SectionKey, StatsSection, StepsSection, TableSection, TestimonialsSection,
} from "@repo/contracts";
import type { CSSProperties, ReactNode } from "react";

import { linkProps, siteWords, type SectionProps, type SiteCtx } from "../context";
import { Ctas, PRE } from "../parts";
import { SiteImage } from "../site-image";
import { EnquiryForm } from "./enquiry-form";
import { GalleryGrid } from "./gallery-grid";

/**
 * THE GRAND LOOK (ADR-101). It shares the other looks' content and nothing of
 * their shape: a full-screen photo, very large type, rounded blocks of
 * colour, cards that stack as you scroll. Styles are in grand.css.
 */

const WRAP = "g-wrap";

/**
 * Type as large as the words allow. A school's name can be 8 letters or 80,
 * and its longest word must still fit a phone.
 */
export function fit(text: string, scale = 1): CSSProperties {
  const n = [...text].length;
  const word = Math.max(1, ...text.split(/\s+/).map((w) => [...w].length));
  const [low, vw, top] = n <= 14 ? [4, 12.5, 12.5] : n <= 26 ? [3.4, 8.6, 8.75] : n <= 48 ? [2.6, 6, 6] : [2.1, 4.4, 4.5];
  return { fontSize: `min(${(142 / word).toFixed(1)}vw, clamp(${low * Math.min(1, scale + 0.1)}rem, ${(vw * scale).toFixed(2)}vw, ${top * scale}rem))` };
}

function Head({ title, subtitle, className = "" }: { title: string; subtitle?: string; className?: string }) {
  return (
    <div className={`g-head ${className}`}>
      <h2 data-cpath="title" className="site-heading g-title">{title}</h2>
      {subtitle ? <p data-cpath="subtitle" className="g-lead">{subtitle}</p> : null}
    </div>
  );
}

function Band({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`g-band ${className}`}><div className={WRAP}>{children}</div></section>;
}

function Arrow({ className = "" }: { className?: string }) {
  return <svg aria-hidden viewBox="0 0 24 24" className={`g-arrow ${className}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 17 17 7M8 7h9v9" /></svg>;
}

// ── Hero ────────────────────────────────────────────────────────────────────

/** True when the opening is a photo the menu can lie on. */
export function heroIsPhoto(content: HeroSection): boolean {
  return (content.layout ?? "cover") === "cover" && (content.images ?? []).some((p) => p.url);
}

function Hero({ content, site }: SectionProps<HeroSection>) {
  const photos = (content.images ?? []).map((p, i) => ({ ...p, path: `images.${i}.url` })).filter((p) => p.url);
  const [one, two] = photos;
  const layout = content.layout ?? "cover";
  const ribbon = content.ribbon ? <p data-cpath="ribbon" className="g-chip">{content.ribbon}</p> : null;
  const title = (scale?: number) => <h1 data-cpath="title" className="site-heading g-name" style={fit(content.title, scale)}>{content.title}</h1>;
  const sub = content.subtitle ? <p data-cpath="subtitle" className="g-hero-sub">{content.subtitle}</p> : null;
  const img = (p: (typeof photos)[number], className = "") => (
    <div data-cpath={p.path} className={`g-photo ${className}`}>
      <SiteImage src={p.url} alt={p.alt} width={2000} height={1300} priority sizes="100vw" />
    </div>
  );

  if (layout === "cover" && one) {
    return (
      <section className="g-cover">
        <div className="g-cover-box">
          {img(one, "g-cover-photo")}
          <div className="g-cover-shade" />
          <div className="g-cover-words">
            <div className="min-w-0">{ribbon}{title()}</div>
            <div className="g-cover-foot">
              {sub}
              <Ctas site={site} ctas={content.ctas} on="primary" />
            </div>
          </div>
        </div>
      </section>
    );
  }
  if (layout === "split" && one) {
    return (
      <section className="g-split">
        <div className="g-split-words">
          <div>{ribbon}{title(0.62)}</div>
          <div>{sub}<Ctas site={site} ctas={content.ctas} className="mt-8" /></div>
        </div>
        {img(one, "g-split-photo")}
      </section>
    );
  }
  return (
    <section className={`g-open ${one ? "" : "g-open-bare"}`}>
      <div className={WRAP}>
        {ribbon}
        {title()}
        <div className="g-open-foot">{sub}<Ctas site={site} ctas={content.ctas} /></div>
        {one ? <div className={`g-open-photos ${two ? "g-two" : ""}`}>{img(one)}{two ? img(two) : null}</div> : null}
      </div>
    </section>
  );
}

// ── Numbers and words ───────────────────────────────────────────────────────

function Stats({ content }: SectionProps<StatsSection>) {
  // One size for all the numbers: the longest decides.
  const len = Math.max(3, ...content.items.map((s) => [...s.value].length));
  return (
    <section className="g-band g-tight">
      <div className={`${WRAP} g-stats`} data-n={Math.min(content.items.length, 6)} style={{ "--len": len } as CSSProperties}>
        {content.items.map((s, i) => (
          <div key={i} className="g-stat site-reveal">
            <p data-cpath={`items.${i}.value`} className="site-heading">{s.value}</p>
            <p data-cpath={`items.${i}.label`}>{s.label}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function About({ content, site }: SectionProps<AboutSection>) {
  const photos = (content.images ?? []).map((p, i) => ({ ...p, path: `images.${i}.url` })).filter((p) => p.url);
  // A short text is set as a statement; a long one stays readable.
  const short = content.body.length <= 320;
  return (
    <Band>
      <div className="g-about">
        <h2 data-cpath="title" className="g-label">{content.title}</h2>
        <div>
          <p data-cpath="body" className={`${short ? "site-heading g-statement" : "g-prose"} ${PRE}`}>{content.body}</p>
          <Ctas site={site} ctas={content.ctas} className="mt-10" />
        </div>
      </div>
      {photos.length > 0 ? (
        <div className={`g-wide ${photos.length > 1 ? "g-two" : ""}`}>
          {photos.slice(0, 2).map((p) => (
            <div key={p.path} data-cpath={p.path} className="g-photo g-drift"><SiteImage src={p.url} alt={p.alt} width={1800} height={1100} sizes="100vw" /></div>
          ))}
        </div>
      ) : null}
    </Band>
  );
}

// ── Cards ───────────────────────────────────────────────────────────────────

type Card = CardGridSection["cards"][number];
function CardWords({ card, i, site }: { card: Card; i: number; site: SiteCtx }) {
  return (
    <div className="g-card-words">
      {card.badge ? <span data-cpath={`cards.${i}.badge`} className="g-chip">{card.badge}</span> : null}
      <h3 data-cpath={`cards.${i}.title`} className="site-heading">{card.title}</h3>
      <div className="g-card-more">
        {card.description ? <p data-cpath={`cards.${i}.description`} className={PRE}>{card.description}</p> : null}
        {card.bullets?.length ? <ul>{card.bullets.map((b, bi) => <li key={bi} data-cpath={`cards.${i}.bullets.${bi}`}>{b}</li>)}</ul> : null}
        {card.href ? <a {...linkProps(site, card.href)} className="g-link">{siteWords(site.lang).learnMore}<Arrow /></a> : null}
      </div>
    </div>
  );
}

function CardGrid({ content, site }: SectionProps<CardGridSection>) {
  const pictured = content.cards.some((c) => c.imageUrl || c.videoId);
  // Stacking suits a few big cards. Many, or cards with only words, make a grid.
  const stack = pictured && content.cards.length <= 6;
  return (
    <Band>
      <Head title={content.title} subtitle={content.subtitle} />
      <div className={stack ? "g-stack" : "g-tiles"}>
        {content.cards.map((card, i) => {
          const src = card.videoId ? `https://img.youtube.com/vi/${encodeURIComponent(card.videoId)}/hqdefault.jpg` : card.imageUrl;
          const photo = src ? <SiteImage src={src} alt={card.videoId ? "" : card.imageAlt || card.title} width={1200} height={900} sizes={stack ? "(min-width: 900px) 55vw, 100vw" : "(min-width: 900px) 33vw, 100vw"} /> : null;
          return (
            <article key={i} data-cpath={`cards.${i}`} className={`g-card ${photo ? "" : "g-card-bare"}`} style={{ "--i": i } as CSSProperties}>
              <CardWords card={card} i={i} site={site} />
              {card.videoId ? (
                <a data-cpath={`cards.${i}.videoId`} href={`https://www.youtube.com/watch?v=${encodeURIComponent(card.videoId)}`} target="_blank" rel="noopener noreferrer" aria-label={siteWords(site.lang).watch(card.title)} className="g-photo g-video">
                  {photo}<svg aria-hidden viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z" fill="currentColor" /></svg>
                </a>
              ) : photo ? <div data-cpath={`cards.${i}.imageUrl`} className="g-photo">{photo}</div> : null}
            </article>
          );
        })}
      </div>
    </Band>
  );
}

// ── People ──────────────────────────────────────────────────────────────────

function Message({ content }: SectionProps<MessageSection>) {
  return (
    <section className="g-inset">
      <div className={`g-message ${content.imageUrl ? "g-has-photo" : ""}`}>
        {content.imageUrl ? <div data-cpath="imageUrl" className="g-photo"><SiteImage src={content.imageUrl} alt={content.name} width={1000} height={1250} sizes="(min-width: 900px) 40vw, 100vw" /></div> : null}
        <div className="g-message-words">
          <h2 data-cpath="title" className="g-label">{content.title}</h2>
          <p data-cpath="body" className={`${content.body.length <= 280 ? "site-heading g-quote" : "g-prose"} ${PRE}`}>{content.body}</p>
          <div>
            <p data-cpath="name" className="text-lg font-semibold">{content.name}</p>
            {content.designation ? <p data-cpath="designation" className="mt-0.5 opacity-70">{content.designation}</p> : null}
          </div>
        </div>
      </div>
    </section>
  );
}

const initials = (name: string) =>
  name.replace(/^(mr|mrs|ms|dr|smt|sri|shri|prof)\.?\s+/i, "").split(/\s+/).slice(0, 2).map((w) => [...w][0] ?? "").join("");

function Faculty({ content }: SectionProps<FacultySection>) {
  return (
    <Band>
      <Head title={content.title} subtitle={content.subtitle} />
      <div className="g-people">
        {content.members.map((m, i) => (
          <article key={i} data-cpath={`members.${i}`} className="site-reveal">
            <div data-cpath={`members.${i}.imageUrl`} className="g-photo g-face">
              {m.imageUrl ? <SiteImage src={m.imageUrl} alt={m.name} width={600} height={750} sizes="(min-width: 900px) 25vw, 50vw" /> : <span aria-hidden className="site-heading">{initials(m.name)}</span>}
            </div>
            <h3 data-cpath={`members.${i}.name`}>{m.name}</h3>
            <p data-cpath={`members.${i}.designation`}>{m.designation}</p>
            {m.qualification ? <p data-cpath={`members.${i}.qualification`}>{m.qualification}</p> : null}
          </article>
        ))}
      </div>
    </Band>
  );
}

function Testimonials({ content }: SectionProps<TestimonialsSection>) {
  return (
    <Band>
      <Head title={content.title} subtitle={content.subtitle} />
      <div className="g-quotes" data-n={Math.min(content.items.length, 3)}>
        {content.items.map((q, i) => (
          <figure key={i} data-cpath={`items.${i}`} className="site-reveal">
            <blockquote data-cpath={`items.${i}.quote`} className={`${q.quote.length <= 180 ? "site-heading g-big" : ""} ${PRE}`}>{q.quote}</blockquote>
            <figcaption>
              <p data-cpath={`items.${i}.name`} className="font-semibold">{q.name}</p>
              {q.relation ? <p data-cpath={`items.${i}.relation`} className="opacity-70">{q.relation}</p> : null}
            </figcaption>
          </figure>
        ))}
      </div>
    </Band>
  );
}

function Gallery({ content, site }: SectionProps<GallerySection>) {
  return (
    <section className="g-band">
      <div className={WRAP}><Head title={content.title} subtitle={content.subtitle} /></div>
      <div className="g-gallery"><GalleryGrid images={content.images} lang={site.lang} /></div>
    </section>
  );
}

// ── Facts ───────────────────────────────────────────────────────────────────

function Steps({ content, site }: SectionProps<StepsSection>) {
  return (
    <Band>
      <Head title={content.title} subtitle={content.subtitle} />
      <ol className="g-steps">
        {content.items.map((s, i) => (
          <li key={i} data-cpath={`items.${i}`}>
            <span aria-hidden className="site-heading">{i + 1}</span>
            <h3 data-cpath={`items.${i}.title`} className="site-heading">{s.title}</h3>
            {s.body ? <p data-cpath={`items.${i}.body`} className={PRE}>{s.body}</p> : null}
          </li>
        ))}
      </ol>
      <Ctas site={site} ctas={content.ctas} className="mt-10" />
    </Band>
  );
}

function Notices({ content, site }: SectionProps<NoticesSection>) {
  const locale = site.lang === "bn" ? "bn-IN-u-nu-latn" : "en-IN";
  const part = (date: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { ...o, timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
  const dated = content.items.some((n) => n.date);
  return (
    <Band className="g-side">
      <Head title={content.title} subtitle={content.subtitle} />
      <ul className="g-rows">
        {content.items.map((n, i) => (
          <li key={i} data-cpath={`items.${i}`} className={dated ? "g-dated" : ""}>
            {dated ? <p className="g-date">{n.date ? <><b className="site-heading">{part(n.date, { day: "numeric" })}</b>{part(n.date, { month: "short", year: "numeric" })}</> : null}</p> : null}
            <div>
              <h3 data-cpath={`items.${i}.title`}>{n.title}</h3>
              {n.body ? <p data-cpath={`items.${i}.body`} className={`g-soft ${PRE}`}>{n.body}</p> : null}
              {n.href ? <a {...linkProps(site, n.href)} className="g-link">{siteWords(site.lang).learnMore}<Arrow /></a> : null}
            </div>
          </li>
        ))}
      </ul>
    </Band>
  );
}

function Faq({ content }: SectionProps<FaqSection>) {
  return (
    <Band className="g-side">
      <Head title={content.title} subtitle={content.subtitle} />
      <div className="g-rows">
        {content.items.map((q, i) => (
          <details key={i} data-cpath={`items.${i}`}>
            <summary><span data-cpath={`items.${i}.question`}>{q.question}</span><i aria-hidden /></summary>
            <p data-cpath={`items.${i}.answer`} className={`g-soft ${PRE}`}>{q.answer}</p>
          </details>
        ))}
      </div>
    </Band>
  );
}

function Table({ content }: SectionProps<TableSection>) {
  return (
    <Band>
      <Head title={content.title} subtitle={content.subtitle} />
      <div className="g-table" tabIndex={0} role="region" aria-label={content.title}>
        <table>
          <thead><tr>{content.columns.map((c, ci) => <th key={ci} scope="col"><span data-cpath={`columns.${ci}`}>{c}</span></th>)}</tr></thead>
          <tbody>
            {content.rows.map((row, ri) => <tr key={ri}>{content.columns.map((_, ci) => <td key={ci}><span data-cpath={`rows.${ri}.${ci}`}>{row[ci] ?? ""}</span></td>)}</tr>)}
          </tbody>
        </table>
      </div>
      {content.note ? <p data-cpath="note" className={`g-soft mt-5 ${PRE}`}>{content.note}</p> : null}
    </Band>
  );
}

function CtaBanner({ content, site }: SectionProps<CtaBannerSection>) {
  return (
    <section className="g-inset">
      <div className={`g-call ${content.imageUrl ? "g-has-photo" : ""}`}>
        <div className="g-call-words">
          <h2 data-cpath="title" className="site-heading" style={fit(content.title, content.imageUrl ? 0.72 : 0.95)}>{content.title}</h2>
          <div>
            {content.subtitle ? <p data-cpath="subtitle" className="g-lead">{content.subtitle}</p> : null}
            <Ctas site={site} ctas={content.ctas} on="accent" className="mt-7" />
          </div>
        </div>
        {content.imageUrl ? <div data-cpath="imageUrl" className="g-photo"><SiteImage src={content.imageUrl} alt="" width={1200} height={1200} sizes="(min-width: 900px) 45vw, 100vw" /></div> : null}
      </div>
    </section>
  );
}

function Enquiry({ content, site }: SectionProps<EnquirySection>) {
  return (
    <section className="g-inset">
      <div className="g-enquiry">
        <Head title={content.title} subtitle={content.subtitle} />
        <EnquiryForm slug={site.slug} lang={site.lang} classes={(content.classes ?? []).filter(Boolean)} buttonLabel={content.buttonLabel} thanks={content.thanks} />
      </div>
    </section>
  );
}

function Contact({ content, site }: SectionProps<ContactSection>) {
  const t = siteWords(site.lang);
  return (
    <Band>
      <Head title={content.title} subtitle={content.subtitle} />
      <div className={`g-contact ${content.mapEmbedUrl ? "g-has-map" : ""}`}>
        <div className="g-contact-facts">
          {content.phones.length > 0 || content.email ? (
            <div>
              <h3 className="g-label">{t.call}</h3>
              {content.phones.map((p, i) => <a key={i} data-cpath={`phones.${i}`} href={`tel:${p.replace(/[^\d+]/g, "")}`} className="site-heading g-phone">{p}</a>)}
              {content.email ? <a data-cpath="email" href={`mailto:${content.email}`} className="g-email">{content.email}</a> : null}
            </div>
          ) : null}
          {content.address ? (
            <div>
              <h3 className="g-label">{t.visit}</h3>
              <p data-cpath="address" className={PRE}>{content.address}</p>
              <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(content.address)}`} target="_blank" rel="noopener noreferrer" className="g-link">{t.directions}<Arrow /></a>
            </div>
          ) : null}
          {content.hours ? <div><h3 className="g-label">{t.hours}</h3><p data-cpath="hours" className={PRE}>{content.hours}</p></div> : null}
        </div>
        {content.mapEmbedUrl ? <iframe src={content.mapEmbedUrl} title={t.map} loading="lazy" referrerPolicy="no-referrer-when-downgrade" /> : null}
      </div>
    </Band>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SECTION_SCHEMAS has checked each content before it gets here
export const GRAND_SECTIONS: Record<SectionKey, (props: SectionProps<any>) => React.ReactElement> = {
  hero: Hero, stats: Stats, about: About, cardGrid: CardGrid, gallery: Gallery, faculty: Faculty, faq: Faq, contact: Contact,
  ctaBanner: CtaBanner, notices: Notices, message: Message, testimonials: Testimonials, steps: Steps, table: Table, enquiry: Enquiry,
};
