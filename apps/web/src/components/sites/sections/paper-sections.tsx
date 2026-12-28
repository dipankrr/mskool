import type { CardGridSection, CtaBannerSection, HeroSection, SectionKey } from "@repo/contracts";
import type { CSSProperties } from "react";

import { linkProps, siteWords, type SectionProps } from "../context";
import { DOODLES, type DoodleName } from "../doodle-paths";
import { PRE } from "../parts";
import { SiteImage } from "../site-image";
import { GRAND_SECTIONS } from "./grand-sections";

/**
 * THE COPYBOOK LOOK (ADR-101): a white exercise-book page on a coloured desk,
 * a margin line, slab lettering, pen drawings and sticky notes. The opening
 * and the cards are its own; the other sections share the grand look's markup
 * and get their whole appearance from paper.css.
 */

function Doodle({ name, className = "" }: { name: DoodleName; className?: string }) {
  const d = DOODLES[name];
  return (
    <svg aria-hidden viewBox={d.box} className={`p-doodle ${className}`}>
      <path d={d.pen} pathLength={1} />
      {d.hatch ? <path d={d.hatch} className="p-hatch" /> : null}
    </svg>
  );
}

const longest = (text: string) => Math.max(1, ...text.split(/\s+/).map((w) => [...w].length));

/** The two newest notices, pinned beside the opening. */
function Notes({ site }: Pick<SectionProps<HeroSection>, "site">) {
  const t = siteWords(site.lang);
  const fmt = new Intl.DateTimeFormat(site.lang === "bn" ? "bn-IN-u-nu-latn" : "en-IN", { day: "numeric", month: "long", timeZone: "UTC" });
  return (
    <ul className="p-notes">
      {site.notices!.items.slice(0, 2).map((n, i) => (
        <li key={i} className="p-note">
          {n.date ? <p className="p-note-date">{fmt.format(new Date(`${n.date}T00:00:00Z`))}</p> : null}
          <p className="p-note-title">{n.title}</p>
          <a {...linkProps(site, n.href || site.notices!.href)} aria-label={`${t.learnMore}: ${n.title}`}>{t.learnMore}</a>
        </li>
      ))}
    </ul>
  );
}

function Hero({ content, site }: SectionProps<HeroSection>) {
  const photos = (content.images ?? []).map((p, i) => ({ ...p, path: `images.${i}.url` })).filter((p) => p.url);
  const layout = content.layout ?? "split";
  const shown = photos.slice(0, layout === "collage" ? 2 : 1);
  const ctas = (content.ctas ?? []).map((cta, i) => ({ ...cta, i }));
  const main = ctas.find((c) => c.style !== "secondary") ?? ctas[0];
  const other = ctas.find((c) => c !== main);
  const notes = Boolean(site.notices?.items.length);
  const n = [...content.title].length;
  const size = n <= 14 ? 1.3 : n <= 26 ? 1 : n <= 48 ? 0.8 : 0.6;
  return (
    <section className={`p-sheet p-hero p-lay-${layout} ${notes ? "p-has-notes" : ""}`}>
      <Doodle name="apple" className="p-at-apple" />
      <Doodle name="flower" className="p-at-flower" />
      <Doodle name="pencil" className="p-at-pencil" />
      <div className="p-hero-grid">
        <div className="p-words">
          {content.ribbon ? <p data-cpath="ribbon" className="p-ribbon">{content.ribbon}</p> : null}
          <h1 data-cpath="title" className="site-heading p-name" style={{ "--size": size, "--word": longest(content.title) } as CSSProperties}>{content.title}</h1>
          {content.subtitle ? <p data-cpath="subtitle" className="p-sub">{content.subtitle}</p> : null}
          {main ? (
            <div className={`p-bar ${other ? "" : "p-bar-one"}`}>
              {other ? <a data-cpath={`ctas.${other.i}.label`} {...linkProps(site, other.href)} className="p-bar-text">{other.label}</a> : null}
              <a data-cpath={`ctas.${main.i}.label`} {...linkProps(site, main.href)} className="p-bar-btn">{main.label}</a>
            </div>
          ) : null}
          <div className="p-flight"><Doodle name="loop" /><Doodle name="plane" /></div>
        </div>
        {shown.length > 0 ? (
          <div className={`p-photos ${shown.length > 1 ? "p-two" : ""}`}>
            {shown.map((p) => (
              <div key={p.path} data-cpath={p.path} className="g-photo">
                <SiteImage src={p.url} alt={p.alt} width={1400} height={1500} priority sizes="(min-width: 900px) 42vw, 100vw" />
              </div>
            ))}
          </div>
        ) : (
          <div aria-hidden className="p-still"><Doodle name="star" /><Doodle name="apple" /><Doodle name="book" /><Doodle name="pencil" /></div>
        )}
        {notes ? <Notes site={site} /> : null}
      </div>
    </section>
  );
}

const ON_COVER: DoodleName[] = ["pencil", "plane", "book", "star", "apple", "flower"];

/** Each card is an exercise book: a coloured cover with a name label. */
function Books({ content, site }: SectionProps<CardGridSection>) {
  const t = siteWords(site.lang);
  return (
    <section className="g-band">
      <div className="g-wrap">
        <div className="g-head">
          <h2 data-cpath="title" className="site-heading g-title">{content.title}</h2>
          {content.subtitle ? <p data-cpath="subtitle" className="g-lead">{content.subtitle}</p> : null}
        </div>
        <div className="p-books" data-n={Math.min(content.cards.length, 5)}>
          {content.cards.map((card, i) => {
            const src = card.videoId ? `https://img.youtube.com/vi/${encodeURIComponent(card.videoId)}/hqdefault.jpg` : card.imageUrl;
            const photo = src ? <SiteImage src={src} alt={card.videoId ? "" : card.imageAlt || card.title} width={720} height={820} sizes="(min-width: 900px) 30vw, 100vw" /> : null;
            return (
              <article key={i} data-cpath={`cards.${i}`} className="p-book">
                <div className="p-cover">
                  {card.videoId ? (
                    <a data-cpath={`cards.${i}.videoId`} href={`https://www.youtube.com/watch?v=${encodeURIComponent(card.videoId)}`} target="_blank" rel="noopener noreferrer" aria-label={t.watch(card.title)} className="p-cover-photo g-video">
                      {photo}<svg aria-hidden viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z" fill="currentColor" /></svg>
                    </a>
                  ) : photo ? <div data-cpath={`cards.${i}.imageUrl`} className="p-cover-photo">{photo}</div> : <Doodle name={ON_COVER[i % ON_COVER.length]!} />}
                  <div className="p-label">
                    {card.badge ? <span data-cpath={`cards.${i}.badge`}>{card.badge}</span> : null}
                    <h3 data-cpath={`cards.${i}.title`} className="site-heading">{card.title}</h3>
                  </div>
                </div>
                {card.description ? <p data-cpath={`cards.${i}.description`} className={PRE}>{card.description}</p> : null}
                {card.bullets?.length ? <ul>{card.bullets.map((b, bi) => <li key={bi} data-cpath={`cards.${i}.bullets.${bi}`}>{b}</li>)}</ul> : null}
                {card.href ? <a {...linkProps(site, card.href)} className="g-link">{t.learnMore}</a> : null}
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function Call(props: SectionProps<CtaBannerSection>) {
  return (
    <div className="p-call">
      <GRAND_SECTIONS.ctaBanner {...props} />
      {props.content.imageUrl ? null : <><Doodle name="plane" /><Doodle name="loop" /></>}
    </div>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SECTION_SCHEMAS has checked each content before it gets here
export const PAPER_SECTIONS: Record<SectionKey, (props: SectionProps<any>) => React.ReactElement> = { ...GRAND_SECTIONS, hero: Hero, cardGrid: Books, ctaBanner: Call };
