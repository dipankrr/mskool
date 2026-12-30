import type { ReactNode } from "react";

import { SchoolForNotFound } from "@/components/sites/school-not-found";
import { fetchPublicSite } from "@/lib/sites/fetch-public-site";

export default async function SchoolHostLayout({ children, params }: { children: ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const site = /^[a-z0-9-]{2,100}$/.test(slug) ? await fetchPublicSite(slug).catch(() => null) : null;
  const school = site ? { theme: site.content.theme, language: site.content.language, orgName: site.content.chrome.orgName } : null;
  return <SchoolForNotFound school={school}>{children}</SchoolForNotFound>;
}
