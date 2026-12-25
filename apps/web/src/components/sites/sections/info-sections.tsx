import type { ContactSection, EnquirySection, NoticesSection, StepsSection, TableSection } from "@repo/contracts";
import { Clock, Mail, MapPin, Phone } from "lucide-react";
import type { ReactNode } from "react";

import { linkProps, siteWords, type SectionProps } from "../context";
import { Ctas, markColor, PRE, Section, SectionHeader, SOFT } from "../parts";
import { EnquiryForm } from "./enquiry-form";

/** The facts parents come for: notices, how to join, fees, where and how to reach the school. */

export function NoticesSectionView({ content, site, index }: SectionProps<NoticesSection>) {
  const fmt = new Intl.DateTimeFormat(site.lang === "bn" ? "bn-IN-u-nu-latn" : "en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const dated = content.items.some((item) => item.date);
  return (
    <Section site={site} index={index} alt aside>
      <SectionHeader site={site} title={content.title} subtitle={content.subtitle} />
      <ul className="site-card mx-auto mt-10 max-w-4xl divide-y divide-[color-mix(in_srgb,var(--site-ink)_12%,transparent)] overflow-hidden">
        {content.items.map((item, i) => (
          <li key={i} data-cpath={`items.${i}`} className={`grid gap-x-8 gap-y-1 px-6 py-5 ${dated ? "sm:grid-cols-[8rem_1fr]" : ""}`}>
            {dated ? <p className="pt-0.5 text-sm font-semibold tabular-nums text-[var(--site-primary)]">{item.date ? fmt.format(new Date(`${item.date}T00:00:00Z`)) : null}</p> : null}
            <div>
              <h3 data-cpath={`items.${i}.title`} className="font-bold">{item.title}</h3>
              {item.body ? <p data-cpath={`items.${i}.body`} className={`mt-1 text-[15px] leading-relaxed ${PRE} ${SOFT}`}>{item.body}</p> : null}
              {item.href ? <a {...linkProps(site, item.href)} className="mt-2 inline-block text-sm font-bold text-[var(--site-primary)] underline underline-offset-4">{siteWords(site.lang).learnMore}</a> : null}
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function StepsSectionView({ content, site, index }: SectionProps<StepsSection>) {
  return (
    <Section site={site} index={index} alt>
      <SectionHeader site={site} title={content.title} subtitle={content.subtitle} />
      <ol className={`mt-12 grid gap-6 sm:grid-cols-2 ${content.items.length % 3 === 0 ? "lg:grid-cols-3" : content.items.length > 3 ? "lg:grid-cols-4" : ""}`}>
        {content.items.map((item, i) => (
          <li key={i} data-cpath={`items.${i}`} className="site-reveal site-card p-6">
            <span aria-hidden className="site-heading text-4xl" style={{ color: markColor(site, i) }}>{i + 1}</span>
            <h3 data-cpath={`items.${i}.title`} className="mt-3 text-lg font-bold">{item.title}</h3>
            {item.body ? <p data-cpath={`items.${i}.body`} className={`mt-1.5 text-[15px] leading-relaxed ${PRE} ${SOFT}`}>{item.body}</p> : null}
          </li>
        ))}
      </ol>
      <Ctas site={site} ctas={content.ctas} className={`mt-10 ${site.look === "modern" || site.look === "grand" ? "" : "justify-center"}`} />
    </Section>
  );
}

export function TableSectionView({ content, site, index }: SectionProps<TableSection>) {
  return (
    <Section site={site} index={index} aside>
      <SectionHeader site={site} title={content.title} subtitle={content.subtitle} />
      <div className="site-card site-solid mx-auto mt-10 w-full max-w-4xl overflow-x-auto" tabIndex={0} role="region" aria-label={content.title}>
        <table className="w-full border-collapse text-left text-[15px]">
          <thead>
            <tr className="bg-[var(--site-primary)] text-[var(--site-on-primary)]">
              {content.columns.map((c, ci) => <th key={ci} scope="col" className="px-5 py-3.5 font-bold"><span data-cpath={`columns.${ci}`}>{c}</span></th>)}
            </tr>
          </thead>
          <tbody>
            {content.rows.map((row, ri) => (
              <tr key={ri} className="border-t border-[color-mix(in_srgb,var(--site-ink)_12%,transparent)]">
                {content.columns.map((_, ci) => (
                  <td key={ci} className={`px-5 py-3.5 align-top tabular-nums ${ci === 0 ? "font-semibold" : ""}`}><span data-cpath={`rows.${ri}.${ci}`}>{row[ci] ?? ""}</span></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {content.note ? <p data-cpath="note" className={`mx-auto mt-4 max-w-4xl text-sm ${PRE} ${SOFT}`}>{content.note}</p> : null}
    </Section>
  );
}

export function EnquirySectionView({ content, site, index }: SectionProps<EnquirySection>) {
  return (
    <Section site={site} index={index} alt>
      <div className="grid gap-10 lg:grid-cols-[1fr_1.15fr] lg:gap-16">
        <div>
          <h2 data-cpath="title" className="site-heading text-3xl text-[var(--site-primary)] sm:text-4xl md:text-[2.75rem]">{content.title}</h2>
          {content.subtitle ? <p data-cpath="subtitle" className={`mt-4 max-w-[48ch] text-base leading-relaxed sm:text-lg ${PRE} ${SOFT}`}>{content.subtitle}</p> : null}
        </div>
        <EnquiryForm
          slug={site.slug}
          lang={site.lang}
          classes={(content.classes ?? []).filter(Boolean)}
          buttonLabel={content.buttonLabel}
          thanks={content.thanks}
        />
      </div>
    </Section>
  );
}

function ContactCard({ icon, color, title, children }: { icon: ReactNode; color: string; title: string; children: ReactNode }) {
  return (
    <div className="site-card p-6">
      <span className="flex items-center gap-2.5" style={{ color }}>{icon}<h3 className="site-heading text-lg text-[var(--site-ink)]">{title}</h3></span>
      <div className={`mt-3 text-[15px] leading-relaxed ${SOFT}`}>{children}</div>
    </div>
  );
}

export function ContactSectionView({ content, site, index }: SectionProps<ContactSection>) {
  const t = siteWords(site.lang);
  const icon = "size-5";
  return (
    <Section site={site} index={index}>
      <SectionHeader site={site} title={content.title} subtitle={content.subtitle} />
      <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-3">
        {content.address ? (
          <ContactCard icon={<MapPin className={icon} />} color={markColor(site, 0)} title={t.visit}>
            <p data-cpath="address" className={PRE}>{content.address}</p>
            <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(content.address)}`} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block font-bold text-[var(--site-primary)] underline underline-offset-4">{t.directions}</a>
          </ContactCard>
        ) : null}
        {content.phones.length > 0 || content.email ? (<ContactCard icon={<Phone className={icon} />} color={markColor(site, 2)} title={t.call}>
          <ul className="space-y-1">
            {content.phones.map((p, i) => (
              <li key={i}><a data-cpath={`phones.${i}`} href={`tel:${p.replace(/[^\d+]/g, "")}`} className="font-semibold text-[var(--site-ink)] hover:underline">{p}</a></li>
            ))}
          </ul>
          {content.email ? <a href={`mailto:${content.email}`} className="mt-3 inline-flex items-center gap-1.5 break-all font-semibold text-[var(--site-primary)] hover:underline">
            <Mail className="size-4 shrink-0" /> <span data-cpath="email">{content.email}</span>
          </a> : null}
        </ContactCard>) : null}
        {content.hours ? (
          <ContactCard icon={<Clock className={icon} />} color={markColor(site, 3)} title={t.hours}>
            <p data-cpath="hours" className={PRE}>{content.hours}</p>
          </ContactCard>
        ) : null}
      </div>
      {content.mapEmbedUrl ? (
        <div className="site-card site-solid mt-6 overflow-hidden">
          <iframe src={content.mapEmbedUrl} title={t.map} loading="lazy" className="h-80 w-full border-0" referrerPolicy="no-referrer-when-downgrade" />
        </div>
      ) : null}
    </Section>
  );
}
