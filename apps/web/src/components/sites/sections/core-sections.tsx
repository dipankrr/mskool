import type { AboutSection, CardGridSection, CtaBannerSection, HeroSection, StatsSection } from "@repo/contracts";

import { linkProps, siteWords, type SectionProps, type SiteCtx } from "../context";
import { CloudDivider, DoodleArrow, DoodleSparkle, DoodleStar } from "../decor";
import { Arch, Ctas, cycle, markColor, Photo, PRE, Section, SectionHeader, SOFT } from "../parts";
import { SiteImage } from "../site-image";

/** The opening, the numbers, and the sections most sites are made of (ADR-041, ADR-101). */

// ── Hero ────────────────────────────────────────────────────────────────────

const HERO_LAYOUT = { playful: "collage", classic: "cover", modern: "split", grand: "collage" } as const;

export function HeroSectionView(props: SectionProps<HeroSection>) {
  const photos = (props.content.images ?? []).filter((p) => p.url);
  const layout = props.content.layout ?? HERO_LAYOUT[props.site.look];
  if (layout === "cover" && photos.length > 0) return <CoverHero {...props} photos={photos} />;
  if (layout === "split") return <SplitHero {...props} photos={photos} />;
  if (props.site.look === "grand") return <ArcadeHero {...props} photos={photos} />;
  return <CollageHero {...props} photos={photos} />;
}

type HeroProps = SectionProps<HeroSection> & { photos: HeroSection["images"] };
/** The photo's own place in the saved list, since empty ones are skipped. */
const photoPath = (content: HeroSection, photo?: { url: string }) =>
  photo ? `images.${(content.images ?? []).findIndex((p) => p === photo)}.url` : undefined;

function Ribbon({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <p data-cpath="ribbon" className="site-ribbon mb-6 inline-block px-5 py-2 text-sm font-bold sm:text-base">
      {text}
    </p>
  );
}

function CollageHero({ content, site, photos }: HeroProps) {
  const playful = site.look === "playful";
  const [one, two] = photos;
  return (
    <section className={`relative overflow-hidden bg-[var(--site-primary)] text-[var(--site-on-primary)] ${playful ? "pb-40 pt-36 sm:pb-48 sm:pt-40" : "py-20 sm:py-28"}`}>
      {playful ? (
        <>
          <DoodleSparkle className="site-float absolute left-[8%] top-32 hidden size-9 opacity-90 lg:block" />
          <DoodleStar className="site-float-slow absolute left-[16%] top-52 hidden size-5 opacity-70 lg:block" color="#FDFBF0" />
          <DoodleSparkle className="site-float-slow absolute right-[10%] top-28 hidden size-7 opacity-80 lg:block" color="#FDFBF0" />
          <DoodleStar className="site-float absolute right-[18%] top-56 hidden size-5 opacity-90 lg:block" />
        </>
      ) : null}
      <div className="relative mx-auto max-w-6xl px-4 md:px-6">
        <div className="mx-auto max-w-4xl text-center">
          <Ribbon text={content.ribbon} />
          <h1 data-cpath="title" className="site-heading text-[2.5rem] sm:text-6xl md:text-7xl">{content.title}</h1>
          {content.subtitle ? (
            <p data-cpath="subtitle" className="mx-auto mt-6 max-w-[60ch] text-base leading-relaxed opacity-90 sm:text-lg">{content.subtitle}</p>
          ) : null}
          <div className="relative">
            <Ctas site={site} ctas={content.ctas} on="primary" className="mt-9 justify-center" />
            {playful && (content.ctas?.length ?? 0) > 0 ? (
              <DoodleArrow className="absolute -left-6 -top-10 hidden w-24 -scale-x-100 lg:block" color="#F5B301" />
            ) : null}
          </div>
        </div>
        {one ? (
          <div className={`relative mx-auto mt-14 grid max-w-4xl items-end gap-5 sm:mt-20 sm:gap-7 ${two ? "grid-cols-5" : "grid-cols-1"}`}>
            {two ? (
              <Photo site={site} src={two.url} alt={two.alt} i={1} cpath={photoPath(content, two)} className="site-tilt-l col-span-2" imageClass="aspect-[7/8]" priority />
            ) : null}
            <Photo site={site} src={one.url} alt={one.alt} i={0} cpath={photoPath(content, one)} className={`site-tilt-r ${two ? "col-span-3" : "mx-auto w-full max-w-3xl"}`} imageClass="aspect-[4/3]" priority />
          </div>
        ) : null}
      </div>
      {playful ? <CloudDivider className="absolute bottom-[-1px] left-0" /> : null}
    </section>
  );
}

/** The grand opening: the words, and one or two arched windows standing on the floor of the section. */
function ArcadeHero({ content, site, photos }: HeroProps) {
  const [one, two] = photos;
  return (
    <section className="site-hall relative overflow-hidden bg-[var(--site-primary)] text-[var(--site-on-primary)]">
      <div className={`mx-auto grid max-w-6xl gap-x-12 gap-y-14 px-4 pt-32 md:px-6 lg:min-h-[min(94svh,860px)] lg:pt-28 ${one ? "lg:grid-cols-[1.02fr_1fr]" : ""}`}>
        <div className={`site-enter self-center lg:pb-20 ${one ? "" : "pb-24"}`}>
          <Ribbon text={content.ribbon} />
          <h1 data-cpath="title" className="site-heading text-[2.75rem] sm:text-6xl xl:text-[5rem]">{content.title}</h1>
          {content.subtitle ? <p data-cpath="subtitle" className="mt-6 max-w-[48ch] text-lg leading-relaxed opacity-85 sm:text-xl">{content.subtitle}</p> : null}
          <Ctas site={site} ctas={content.ctas} on="primary" className="mt-10" />
        </div>
        {one ? (
          <div className={`flex items-end gap-7 self-end sm:gap-9 ${two ? "" : "justify-center"}`}>
            <Arch src={one.url} alt={one.alt} cpath={photoPath(content, one)} className={`site-rise-1 ${two ? "flex-[1.55]" : "w-full max-w-[480px]"}`} ratio="aspect-[3/4.4]" priority />
            {two ? <Arch src={two.url} alt={two.alt} cpath={photoPath(content, two)} className="site-rise-2 flex-1" ratio="aspect-[3/4.7]" priority /> : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

function CoverHero({ content, site, photos }: HeroProps) {
  const photo = photos[0]!;
  const left = site.look === "classic" || site.look === "grand";
  return (
    <section className="relative isolate flex min-h-[min(86svh,760px)] items-end overflow-hidden bg-[var(--site-primary)] text-white">
      <div data-cpath={photoPath(content, photo)} className="absolute inset-0 -z-10">
        <SiteImage src={photo.url} alt={photo.alt} width={2000} height={1200} priority sizes="100vw" className="h-full w-full object-cover" />
        <div className="absolute inset-0 bg-[linear-gradient(to_top,color-mix(in_srgb,var(--site-primary)_94%,black)_4%,color-mix(in_srgb,var(--site-primary)_62%,transparent)_48%,color-mix(in_srgb,var(--site-primary)_22%,transparent))]" />
        {/* The grand menu is white on the photo itself, so a bright sky needs some shade. */}
        {site.look === "grand" ? <div className="absolute inset-x-0 top-0 h-44 bg-[linear-gradient(to_bottom,color-mix(in_srgb,var(--site-primary)_85%,transparent),transparent)]" /> : null}
      </div>
      <div className={`mx-auto w-full max-w-6xl px-4 pb-16 pt-40 md:px-6 md:pb-24 ${left ? "" : "text-center"}`}>
        <Ribbon text={content.ribbon} />
        <h1 data-cpath="title" className={`site-heading max-w-[18ch] text-[2.6rem] sm:text-6xl md:text-[4.25rem] ${left ? "" : "mx-auto"}`}>{content.title}</h1>
        {content.subtitle ? (
          <p data-cpath="subtitle" className={`mt-5 max-w-[56ch] text-base leading-relaxed text-white/90 sm:text-lg ${left ? "" : "mx-auto"}`}>{content.subtitle}</p>
        ) : null}
        <Ctas site={site} ctas={content.ctas} on="primary" className={`mt-8 ${left ? "" : "justify-center"}`} />
      </div>
    </section>
  );
}

function SplitHero({ content, site, photos }: HeroProps) {
  const [one, two] = photos;
  const playful = site.look === "playful";
  return (
    <section className={`relative overflow-hidden bg-[var(--site-surface)] ${playful ? "pb-36 pt-36" : "pb-16 pt-10 sm:pb-24 sm:pt-16"}`}>
      <div className={`mx-auto grid max-w-6xl items-center gap-10 px-4 md:px-6 lg:gap-16 ${one ? "lg:grid-cols-[1.05fr_1fr]" : ""}`}>
        <div>
          <Ribbon text={content.ribbon} />
          <h1 data-cpath="title" className="site-heading text-[2.6rem] text-[var(--site-primary)] sm:text-6xl lg:text-[4.1rem]">{content.title}</h1>
          {content.subtitle ? (
            <p data-cpath="subtitle" className={`mt-6 max-w-[52ch] text-base leading-relaxed sm:text-lg ${SOFT}`}>{content.subtitle}</p>
          ) : null}
          <Ctas site={site} ctas={content.ctas} className="mt-9" />
        </div>
        {one ? (
          <div className={two ? "grid grid-cols-6 grid-rows-6 gap-4" : ""}>
            <Photo site={site} src={one.url} alt={one.alt} cpath={photoPath(content, one)} className={two ? "col-span-6 row-span-4 sm:col-span-5" : ""} imageClass={two ? "aspect-[4/3]" : "aspect-[4/5] sm:aspect-[5/6]"} priority />
            {two ? (
              <Photo site={site} src={two.url} alt={two.alt} i={2} cpath={photoPath(content, two)} className="z-10 col-span-4 col-start-3 row-span-2 -mt-14 sm:col-span-3 sm:col-start-4" imageClass="aspect-[4/3]" priority />
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

// ── Numbers ─────────────────────────────────────────────────────────────────

export function StatsSectionView({ content, site, prev }: SectionProps<StatsSection>) {
  const playful = site.look === "playful";
  const grand = site.look === "grand";
  const over = playful && prev === "hero";
  const box = playful
    ? "site-card max-w-5xl px-6 py-10 sm:px-10"
    : "max-w-6xl px-4 py-12 md:px-6";
  // Written out, so Tailwind sees each class.
  const columns = ["sm:grid-cols-1", "sm:grid-cols-2", "sm:grid-cols-3", "sm:grid-cols-4", "sm:grid-cols-5", "sm:grid-cols-6"][Math.min(content.items.length, 6) - 1];
  return (
    <section className={`relative z-10 ${playful ? `px-4 ${over ? "-mt-28 sm:-mt-32" : "py-10"}` : site.look === "classic" ? "bg-[var(--site-primary)] text-[var(--site-on-primary)]" : "border-y border-[color-mix(in_srgb,var(--site-ink)_12%,transparent)]"}`}>
      <div className={`mx-auto grid grid-cols-2 gap-x-6 gap-y-10 ${columns} ${box} ${grand ? "site-ledger !py-14 sm:!py-20" : ""}`}>
        {content.items.map((stat, i) => (
          <div key={i} className={site.look === "modern" || grand ? "" : "text-center"}>
            <p data-cpath={`items.${i}.value`} className={`site-heading tabular-nums ${grand ? "text-5xl sm:text-6xl" : "text-4xl sm:text-5xl"}`} style={{ color: playful ? cycle(i) : site.look === "modern" || grand ? "var(--site-primary)" : undefined }}>
              {stat.value}
            </p>
            <p data-cpath={`items.${i}.label`} className="mt-2 text-sm font-semibold opacity-75">{stat.label}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

// ── Text and photos ─────────────────────────────────────────────────────────

export function AboutSectionView({ content, site, index }: SectionProps<AboutSection>) {
  const images = content.images ?? [];
  const [one, two] = images.filter((p) => p.url);
  const path = (p?: { url: string }) => (p ? `images.${images.indexOf(p as (typeof images)[number])}.url` : undefined);
  const grand = site.look === "grand";
  return (
    <Section site={site} index={index}>
      <div className={`grid items-center gap-12 md:gap-16 ${one ? (grand ? "md:grid-cols-[1.25fr_1fr] lg:gap-24" : "md:grid-cols-2") : ""}`}>
        <div className={grand && one ? "md:order-2" : ""}>
          <h2 data-cpath="title" className="site-heading text-3xl text-[var(--site-primary)] sm:text-4xl md:text-[2.75rem]">{content.title}</h2>
          <p data-cpath="body" className={`mt-5 max-w-[60ch] text-base leading-relaxed sm:text-lg ${PRE} ${SOFT}`}>{content.body}</p>
          <Ctas site={site} ctas={content.ctas} className="mt-8" />
        </div>
        {one ? (
          <div className={`relative grid items-end gap-5 ${two ? "grid-cols-2" : ""}`}>
            <Photo site={site} src={one.url} alt={one.alt} i={0} cpath={path(one)} className="site-tilt-l" imageClass={two || grand ? "aspect-[4/5]" : "aspect-[4/3]"} />
            {two ? <Photo site={site} src={two.url} alt={two.alt} i={3} cpath={path(two)} className="site-tilt-r mt-12" imageClass="aspect-[4/5]" /> : null}
          </div>
        ) : null}
      </div>
    </Section>
  );
}

// ── Cards ───────────────────────────────────────────────────────────────────

function CardVideo({ videoId, title, site }: { videoId: string; title: string; site: SiteCtx }) {
  return (
    <a href={`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`} target="_blank" rel="noopener noreferrer" className="group relative block overflow-hidden" aria-label={siteWords(site.lang).watch(title)}>
      <SiteImage src={`https://img.youtube.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`} alt="" width={480} height={360} className="aspect-video w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]" />
      <span className="absolute inset-0 grid place-items-center">
        <span className="grid size-12 place-items-center rounded-full bg-[var(--site-accent)] text-[var(--site-on-accent)] shadow-[0_6px_16px_rgba(0,0,0,0.35)]">
          <svg viewBox="0 0 24 24" className="ml-0.5 size-6 fill-current" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" /></svg>
        </span>
      </span>
    </a>
  );
}

function SiteCard({ card, i, site }: { card: CardGridSection["cards"][number]; i: number; site: SiteCtx }) {
  const color = markColor(site, i);
  const playful = site.look === "playful";
  const media = card.videoId ? (
    <CardVideo videoId={card.videoId} title={card.title} site={site} />
  ) : card.imageUrl ? (
    <SiteImage src={card.imageUrl} alt={card.imageAlt || card.title} width={640} height={480} sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" className="aspect-[4/3] w-full object-cover" />
  ) : null;
  const mediaPath = `cards.${i}.${card.videoId ? "videoId" : "imageUrl"}`;
  return (
    <article data-cpath={`cards.${i}`} className={`site-reveal flex h-full flex-col ${playful && media ? "" : "site-card overflow-hidden"}`}>
      {media ? (
        <div
          data-cpath={mediaPath}
          className={playful ? "site-frame relative" : "relative"}
          style={playful ? { background: color, boxShadow: `0 14px 34px color-mix(in srgb, ${color} 30%, transparent)` } : undefined}
        >
          {media}
          {card.badge ? (
            <span data-cpath={`cards.${i}.badge`} className="site-sticker absolute left-3 top-4 px-3 py-1 text-xs font-bold">{card.badge}</span>
          ) : null}
        </div>
      ) : null}
      <div className={`flex flex-1 flex-col p-6 ${playful && media ? "site-card -mt-3" : ""}`}>
        {card.badge && !media ? (
          <span data-cpath={`cards.${i}.badge`} className="site-tag mb-3 w-fit px-3 py-1 text-xs font-bold" style={{ color }}>{card.badge}</span>
        ) : null}
        <h3 data-cpath={`cards.${i}.title`} className="site-heading text-xl">{card.title}</h3>
        {card.description ? <p data-cpath={`cards.${i}.description`} className={`mt-2.5 text-[15px] leading-relaxed ${PRE} ${SOFT}`}>{card.description}</p> : null}
        {card.bullets && card.bullets.length > 0 ? (
          <ul className="mt-4 space-y-1.5 text-sm">
            {card.bullets.map((b, bi) => (
              <li key={bi} className="flex gap-2">
                <span aria-hidden="true" className="font-bold" style={{ color }}>✓</span>
                <span data-cpath={`cards.${i}.bullets.${bi}`}>{b}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {card.href ? (
          <a {...linkProps(site, card.href)} className="mt-auto inline-flex w-fit items-center gap-1.5 pt-5 text-sm font-bold text-[var(--site-primary)] underline-offset-4 hover:underline">
            {siteWords(site.lang).learnMore} <span aria-hidden="true">→</span>
          </a>
        ) : null}
      </div>
    </article>
  );
}

/** Cards with photos in the grand look: wide and narrow by turns, like a printed prospectus. */
function GrandCards({ content, site, index }: SectionProps<CardGridSection>) {
  const n = content.cards.length;
  return (
    <Section site={site} index={index}>
      <SectionHeader site={site} title={content.title} subtitle={content.subtitle} />
      <div className="mt-12 grid gap-x-6 gap-y-12 sm:mt-16 md:grid-cols-12 md:gap-y-16">
        {content.cards.map((card, i) => {
          const alone = n % 2 === 1 && i === n - 1;
          const wide = i % 4 === 0 || i % 4 === 3;
          return (
            <div key={i} className={`site-plate ${alone ? "md:col-span-12" : wide ? "md:col-span-7" : "md:col-span-5"}`}>
              <SiteCard card={card} i={i} site={site} />
            </div>
          );
        })}
      </div>
    </Section>
  );
}

export function CardGridSectionView({ content, site, index }: SectionProps<CardGridSection>) {
  const n = content.cards.length;
  if (site.look === "grand" && content.cards.some((c) => c.imageUrl || c.videoId)) return <GrandCards content={content} site={site} index={index} />;
  return (
    <Section site={site} index={index}>
      <SectionHeader site={site} title={content.title} subtitle={content.subtitle} />
      <div className={`mt-12 grid grid-cols-1 gap-x-6 gap-y-8 sm:grid-cols-2 ${n === 1 ? "mx-auto max-w-xl sm:grid-cols-1" : n === 2 || n === 4 ? "" : "lg:grid-cols-3"}`}>
        {content.cards.map((card, i) => <SiteCard key={i} card={card} i={i} site={site} />)}
      </div>
    </Section>
  );
}

// ── Call to action ──────────────────────────────────────────────────────────

export function CtaBannerSectionView({ content, site }: SectionProps<CtaBannerSection>) {
  const photo = Boolean(content.imageUrl);
  if (site.look === "grand") {
    return (
      <section className="site-hall relative overflow-hidden bg-[var(--site-primary)] text-[var(--site-on-primary)]">
        <div className={`mx-auto grid max-w-6xl gap-x-16 gap-y-12 px-4 pt-20 md:px-6 md:pt-24 ${photo ? "md:grid-cols-[1.6fr_1fr]" : ""}`}>
          <div className={`self-center md:pb-24 ${photo ? "" : "pb-20"}`}>
            <h2 data-cpath="title" className="site-heading max-w-[16ch] text-4xl sm:text-5xl md:text-6xl">{content.title}</h2>
            {content.subtitle ? <p data-cpath="subtitle" className="mt-5 max-w-[46ch] text-lg leading-relaxed opacity-85">{content.subtitle}</p> : null}
            <Ctas site={site} ctas={content.ctas} on="primary" className="mt-9" />
          </div>
          {content.imageUrl ? <Arch src={content.imageUrl} alt="" cpath="imageUrl" className="mx-auto w-[70%] max-w-[340px] self-end md:w-full" /> : null}
        </div>
      </section>
    );
  }
  return (
    <section className={site.look === "classic" ? "" : "px-4 py-14 md:px-6"}>
      <div className={`relative mx-auto overflow-hidden bg-[var(--site-accent)] text-[var(--site-on-accent)] ${site.look === "classic" ? "" : "site-banner max-w-6xl"}`}>
        {site.look === "playful" ? <DoodleSparkle className="absolute left-8 top-8 size-9 opacity-90" /> : null}
        <div className={`mx-auto grid max-w-6xl items-center gap-10 px-6 py-14 sm:px-12 sm:py-16 ${photo ? "md:grid-cols-[1.2fr_1fr]" : "text-center"}`}>
          <div className="relative">
            <h2 data-cpath="title" className="site-heading text-3xl sm:text-4xl md:text-5xl">{content.title}</h2>
            {content.subtitle ? <p data-cpath="subtitle" className={`mt-4 max-w-[46ch] text-base leading-relaxed sm:text-lg ${photo ? "" : "mx-auto"}`}>{content.subtitle}</p> : null}
            <Ctas site={site} ctas={content.ctas} on="accent" className={`mt-8 ${photo ? "" : "justify-center"}`} />
          </div>
          {photo ? <Photo site={site} src={content.imageUrl} alt="" cpath="imageUrl" className="site-tilt-r" imageClass="aspect-[4/3]" /> : null}
        </div>
      </div>
    </section>
  );
}
