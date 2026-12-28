import type { SectionKey, SiteSection } from "@repo/contracts";

import type { SectionProps, SiteCtx } from "./context";
import { AboutSectionView, CardGridSectionView, CtaBannerSectionView, HeroSectionView, StatsSectionView } from "./sections/core-sections";
import { ContactSectionView, EnquirySectionView, NoticesSectionView, StepsSectionView, TableSectionView } from "./sections/info-sections";
import { GRAND_SECTIONS } from "./sections/grand-sections";
import { PAPER_SECTIONS } from "./sections/paper-sections";
import { FacultySectionView, FaqSectionView, GallerySectionView, MessageSectionView, TestimonialsSectionView } from "./sections/people-sections";

/**
 * Section key → component (ADR-041 §1). Mirrors SECTION_SCHEMAS in
 * @repo/contracts: a new kind of section is an entry in both.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SECTION_SCHEMAS has checked each content before it gets here
type SectionComponent = (props: SectionProps<any>) => React.ReactElement;

export const SECTION_REGISTRY: Record<SectionKey, SectionComponent> = {
  hero: HeroSectionView,
  stats: StatsSectionView,
  about: AboutSectionView,
  cardGrid: CardGridSectionView,
  gallery: GallerySectionView,
  faculty: FacultySectionView,
  faq: FaqSectionView,
  contact: ContactSectionView,
  ctaBanner: CtaBannerSectionView,
  notices: NoticesSectionView,
  message: MessageSectionView,
  testimonials: TestimonialsSectionView,
  steps: StepsSectionView,
  table: TableSectionView,
  enquiry: EnquirySectionView,
};

export function renderSection(section: SiteSection, index: number, site: SiteCtx, prev?: SectionKey, key?: string) {
  const Component = (site.look === "grand" ? GRAND_SECTIONS : site.look === "paper" ? PAPER_SECTIONS : SECTION_REGISTRY)[section.key];
  if (!Component) return null;
  return (
    // data-section-index is how the editor's canvas knows what was clicked.
    // It keeps the place in the saved list, hidden sections counted.
    <div key={key ?? index} id={section.id || undefined} data-section-index={key ?? index} className="scroll-mt-24">
      <Component content={section.content} site={site} index={index} prev={prev} />
    </div>
  );
}
