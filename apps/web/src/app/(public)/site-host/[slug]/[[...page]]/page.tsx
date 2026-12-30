import { SitePageView, siteMetadata, type Params } from "@/components/sites/site-page";

/** A school's own address: `{slug}.mskool.in/...` (lib/sites/host-rewrites.mjs). */
export const generateMetadata = siteMetadata;

/** None are built ahead; each is built on its first visit and kept. */
export function generateStaticParams() {
  return [];
}

export default function Page(props: Params) {
  return <SitePageView {...props} onOwnHost={true} />;
}
