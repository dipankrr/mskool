import type { FacultySection, FaqSection, GallerySection, MessageSection, TestimonialsSection } from "@repo/contracts";

import type { SectionProps } from "../context";
import { DoodleBlob, DoodleFace } from "../decor";
import { Arch, cycle, Photo, PRE, Section, SectionHeader, SOFT } from "../parts";
import { SiteImage } from "../site-image";
import { GalleryGrid } from "./gallery-grid";

/** Photos, people and what they say. */

export function GallerySectionView({ content, site, index }: SectionProps<GallerySection>) {
  return (
    <Section site={site} index={index} alt>
      <SectionHeader site={site} title={content.title} subtitle={content.subtitle} />
      <GalleryGrid images={content.images} lang={site.lang} />
    </Section>
  );
}

const initials = (name: string) =>
  name.replace(/^(mr|mrs|ms|dr|smt|sri|shri|prof)\.?\s+/i, "").split(/\s+/).slice(0, 2).map((w) => [...w][0] ?? "").join("");

export function FacultySectionView({ content, site, index }: SectionProps<FacultySection>) {
  const playful = site.look === "playful";
  const grand = site.look === "grand";
  return (
    <Section site={site} index={index}>
      <SectionHeader site={site} title={content.title} subtitle={content.subtitle} />
      <div className="mt-12 grid grid-cols-2 gap-4 sm:gap-6 md:grid-cols-3 lg:grid-cols-4">
        {content.members.map((m, i) => (
          <article key={i} data-cpath={`members.${i}`} className={`site-reveal site-card overflow-hidden ${playful ? "flex flex-col items-center px-4 py-7 text-center" : ""}`}>
            {playful ? (
              <div data-cpath={`members.${i}.imageUrl`} className="relative grid size-28 place-items-center">
                <DoodleBlob className="absolute inset-0" color={cycle(i + 1)} />
                <div className="relative size-20 overflow-hidden rounded-full border-4 border-white bg-white">
                  {m.imageUrl ? (
                    <SiteImage src={m.imageUrl} alt={m.name} width={160} height={160} className="h-full w-full object-cover" />
                  ) : (
                    <span className="grid h-full w-full place-items-center bg-[var(--site-surface)]"><DoodleFace className="size-10" color={cycle(i + 1)} /></span>
                  )}
                </div>
              </div>
            ) : (
              <div data-cpath={`members.${i}.imageUrl`} className={`aspect-[4/5] w-full overflow-hidden ${grand ? "site-arch-cut" : ""} bg-[color-mix(in_srgb,var(--site-primary)_10%,var(--site-surface))]`}>
                {m.imageUrl ? (
                  <SiteImage src={m.imageUrl} alt={m.name} width={480} height={600} sizes="(min-width: 1024px) 25vw, 50vw" className="h-full w-full object-cover" />
                ) : (
                  <span aria-hidden className="site-heading grid h-full place-items-center text-4xl text-[color-mix(in_srgb,var(--site-primary)_55%,transparent)]">{initials(m.name)}</span>
                )}
              </div>
            )}
            <div className={playful ? "mt-5" : grand ? "pt-5" : "p-4 sm:p-5"}>
              <h3 data-cpath={`members.${i}.name`} className="site-heading text-lg">{m.name}</h3>
              <p data-cpath={`members.${i}.designation`} className="mt-1 text-sm font-semibold text-[var(--site-primary)]">{m.designation}</p>
              {m.qualification ? <p data-cpath={`members.${i}.qualification`} className={`mt-1 text-sm ${SOFT}`}>{m.qualification}</p> : null}
            </div>
          </article>
        ))}
      </div>
    </Section>
  );
}

export function FaqSectionView({ content, site, index }: SectionProps<FaqSection>) {
  return (
    <Section site={site} index={index} alt narrow aside>
      <SectionHeader site={site} title={content.title} subtitle={content.subtitle} />
      <div className="mt-10 space-y-3">
        {content.items.map((item, i) => (
          <details key={i} data-cpath={`items.${i}`} className="site-card group px-6 py-1">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-left font-bold marker:hidden [&::-webkit-details-marker]:hidden">
              <span data-cpath={`items.${i}.question`}>{item.question}</span>
              <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center text-2xl leading-none text-[var(--site-primary)] transition-transform duration-300 group-open:rotate-45">+</span>
            </summary>
            <p data-cpath={`items.${i}.answer`} className={`pb-5 text-[15px] leading-relaxed ${PRE} ${SOFT}`}>{item.answer}</p>
          </details>
        ))}
      </div>
    </Section>
  );
}

export function MessageSectionView({ content, site, index }: SectionProps<MessageSection>) {
  const photo = Boolean(content.imageUrl);
  return (
    <Section site={site} index={index} alt>
      <div className={`grid items-start gap-10 md:gap-14 ${photo ? "md:grid-cols-[minmax(0,320px)_1fr]" : "mx-auto max-w-3xl"}`}>
        {photo && site.look === "grand" ? <Arch src={content.imageUrl!} alt={content.name} cpath="imageUrl" className="mx-auto w-[78%] max-w-[320px] md:w-full" /> : photo ? <Photo site={site} src={content.imageUrl} alt={content.name} i={2} cpath="imageUrl" className="site-tilt-l mx-auto w-full max-w-[320px]" imageClass="aspect-[4/5]" width={640} height={800} /> : null}
        <div>
          <h2 data-cpath="title" className="site-heading text-3xl text-[var(--site-primary)] sm:text-4xl">{content.title}</h2>
          <p data-cpath="body" className={`mt-5 max-w-[65ch] ${site.look === "grand" ? "text-lg leading-[1.8] sm:text-xl sm:leading-[1.75]" : "text-base leading-[1.75] sm:text-lg"} ${PRE} ${SOFT}`}>{content.body}</p>
          <p data-cpath="name" className="site-heading mt-7 text-xl">{content.name}</p>
          {content.designation ? <p data-cpath="designation" className={`mt-1 text-sm ${SOFT}`}>{content.designation}</p> : null}
        </div>
      </div>
    </Section>
  );
}

export function TestimonialsSectionView({ content, site, index }: SectionProps<TestimonialsSection>) {
  const n = content.items.length;
  return (
    <Section site={site} index={index}>
      <SectionHeader site={site} title={content.title} subtitle={content.subtitle} />
      <div className={`mt-12 grid gap-6 ${n === 1 ? "mx-auto max-w-2xl" : n === 2 || n === 4 ? "md:grid-cols-2" : "md:grid-cols-2 lg:grid-cols-3"}`}>
        {content.items.map((item, i) => (
          <figure key={i} data-cpath={`items.${i}`} className="site-reveal site-card flex flex-col p-7">
            <blockquote data-cpath={`items.${i}.quote`} className={`text-[17px] leading-relaxed ${PRE}`}>{item.quote}</blockquote>
            <figcaption className="mt-auto pt-6">
              <p data-cpath={`items.${i}.name`} className="font-bold">{item.name}</p>
              {item.relation ? <p data-cpath={`items.${i}.relation`} className={`text-sm ${SOFT}`}>{item.relation}</p> : null}
            </figcaption>
          </figure>
        ))}
      </div>
    </Section>
  );
}
