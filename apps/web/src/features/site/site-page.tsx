"use client";

import { useState } from "react";
import { isTRPCClientError } from "@trpc/client";

import { Spinner } from "@/components/ui/spinner";
import { btn } from "@/features/fees/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";

import { siteCopy as t } from "./copy";
import { SiteEditor, type SiteRow } from "./editor";
import { StartSite } from "./start";
import { useSite } from "./use-site";

/** The school website (ADR-041, ADR-101): pick a style, then edit it. */
export function SitePage() {
  const { has, organizationId } = useActiveContext();
  if (!has("public_site:read")) return <p className="p-8 text-muted-foreground">{t.noAccess}</p>;
  return <Loaded key={organizationId} />;
}

function Loaded() {
  const { has } = useActiveContext();
  const site = useSite();
  const [made, setMade] = useState(0);
  const missing = isTRPCClientError(site.error) && site.error.data?.code === "NOT_FOUND";
  if (site.isPending) return <p className="flex items-center gap-2 p-8 text-muted-foreground"><Spinner /> {t.loading}</p>;
  if (site.isError && !missing) return <p className="p-8 text-sm text-danger">{t.loadFailed} {errorMessage(site.error)} <button type="button" className={btn.link} onClick={() => void site.refetch()}>{t.retry}</button></p>;
  if (missing || !site.data?.draftContent) {
    return <StartSite canEdit={has("public_site:edit")} onMade={async () => { await site.refetch(); setMade((n) => n + 1); }} />;
  }
  return <SiteEditor key={made} site={site.data as SiteRow} />;
}
