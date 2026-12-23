"use client";

import type { PublicSiteContent } from "@repo/contracts";
import { ExpandIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { PageHead } from "@/features/academics/desk/ui";
import { btn, Card, Skeleton } from "@/features/fees/desk/ui";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";

import { siteCopy as t } from "./copy";
import { SiteFrame } from "./site-frame";
import { buildSite, TEMPLATES, type SiteTemplate } from "./templates";
import { useFacts, useSiteArgs } from "./use-site";

/** No website yet: pick a style, already wearing the school's own name. */
export function StartSite({ onMade, canEdit }: { onMade: () => Promise<unknown>; canEdit: boolean }) {
  const args = useSiteArgs();
  const facts = useFacts();
  const [name, setName] = useState<string | null>(null);
  const [big, setBig] = useState<SiteTemplate | null>(null);
  const [making, setMaking] = useState<string | null>(null);
  const create = trpc.publicSite.create.useMutation();
  const school = name ?? facts.data?.orgName ?? "";

  const samples = useMemo(() => {
    const out: Record<string, PublicSiteContent> = {};
    if (facts.data) for (const tpl of TEMPLATES) out[tpl.id] = buildSite(tpl, facts.data, school, true);
    return out;
  }, [facts.data, school]);

  async function use(tpl: SiteTemplate) {
    if (!facts.data || making) return;
    setMaking(tpl.id);
    try {
      await create.mutateAsync({ ...args, preset: tpl.id, presetVersion: tpl.version, content: buildSite(tpl, facts.data, school) });
      await onMade();
    } catch (error) {
      toast.error(errorMessage(error));
      setMaking(null);
    }
  }

  return (
    <div>
      <PageHead title={t.startTitle} sub={<span className="block max-w-[68ch]">{t.startBody}</span>} />
      {facts.isError ? (
        <p className="text-sm text-danger">{errorMessage(facts.error)} <button type="button" className={btn.link} onClick={() => void facts.refetch()}>{t.retry}</button></p>
      ) : (
        <>
          <label className="mb-5 grid max-w-md gap-1.5 text-[13px] font-semibold">
            {t.startName}
            <Input value={school} maxLength={200} disabled={facts.isPending || !canEdit} onChange={(e) => setName(e.target.value)} />
          </label>
          <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {TEMPLATES.map((tpl) => (
              <li key={tpl.id}>
                <Card className="flex h-full flex-col overflow-hidden">
                  <button type="button" onClick={() => setBig(tpl)} disabled={!facts.data} aria-label={`${t.startPreview}: ${t.templates[tpl.id]![0]}`} className="group relative block w-full border-b">
                    {samples[tpl.id] ? <SiteFrame className="pointer-events-none aspect-[4/3] w-full" content={samples[tpl.id]!} width={1280} title={t.templates[tpl.id]![0]} /> : <Skeleton className="aspect-[4/3] rounded-none" />}
                    <span className="absolute right-2.5 bottom-2.5 grid size-8 place-items-center rounded-lg bg-foreground/80 text-white opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"><ExpandIcon className="size-4" /></span>
                  </button>
                  <div className="flex flex-1 flex-col gap-3 p-4">
                    <div>
                      <h2 className="text-[15px] font-semibold">{t.templates[tpl.id]![0]}</h2>
                      <p className="mt-0.5 text-[13px] text-muted-foreground">{t.templates[tpl.id]![1]}</p>
                    </div>
                    {canEdit ? (
                      <button type="button" className={`${btn.pri} mt-auto w-fit`} disabled={!facts.data || !school.trim() || making !== null} onClick={() => void use(tpl)}>
                        {making === tpl.id ? <Spinner /> : null}
                        {making === tpl.id ? t.startMaking : t.startUse}
                      </button>
                    ) : null}
                  </div>
                </Card>
              </li>
            ))}
          </ul>
          <p className="mt-5 max-w-[68ch] text-[13px] text-muted-foreground">{t.startSample}</p>
        </>
      )}
      <Dialog open={big !== null} onOpenChange={(open) => (open ? undefined : setBig(null))}>
        <DialogContent className="flex h-[92svh] flex-col gap-3 p-4 sm:max-w-[min(1240px,96vw)]">
          {big && samples[big.id] ? (
            <>
              <DialogHeader>
                <DialogTitle>{t.templates[big.id]![0]}</DialogTitle>
                <DialogDescription>{t.templates[big.id]![1]}</DialogDescription>
              </DialogHeader>
              <SiteFrame className="min-h-0 flex-1 rounded-[10px] border" content={samples[big.id]!} width={1280} title={t.templates[big.id]![0]!} />
              {canEdit ? <button type="button" className={`${btn.pri} w-fit self-end`} disabled={!school.trim() || making !== null} onClick={() => { const tpl = big; setBig(null); void use(tpl); }}>{t.startUse}</button> : null}
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
