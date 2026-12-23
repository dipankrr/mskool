"use server";

import { updateTag } from "next/cache";

import { hasServerSession } from "@/lib/auth-server";

import { siteTag } from "./fetch-public-site";

/** After publish or unpublish: the next visitor gets the new page, not the kept one. */
export async function refreshSite(slug: string): Promise<void> {
  if (!/^[a-z0-9-]{2,100}$/.test(slug) || !(await hasServerSession())) return;
  updateTag(siteTag(slug));
}
