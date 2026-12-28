import { SitePageView, siteMetadata, type Params } from "@/components/sites/site-page";

/** The same website on our own address. */
export const generateMetadata = siteMetadata;

/** None are built ahead; each is built on its first visit and kept. */
export function generateStaticParams() {
  return [];
}

export default function Page(props: Params) {
  return <SitePageView {...props} onOwnHost={false} />;
}
