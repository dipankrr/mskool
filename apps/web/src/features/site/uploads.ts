"use client";

import { useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/errors";
import { prepareImage, putToUploadLink } from "@/lib/image-upload";
import { trpc } from "@/lib/trpc/client";

import { siteCopy as t } from "./copy";
import { useSiteArgs } from "./use-site";

export const IMAGE_TYPES = "image/jpeg,image/png,image/webp";
const AT_ONCE = 3;

/**
 * Photos to the public bucket (ADR-063): the browser shrinks each one, sends
 * it straight to storage, and the server checks it. Returns the links in the
 * order picked; a photo that fails is left out and counted.
 */
export function useUploads() {
  const { organizationId } = useSiteArgs();
  const link = trpc.publicSite.imageUpload.useMutation();
  const ready = trpc.publicSite.imageReady.useMutation();
  const [progress, setProgress] = useState<{ done: number; all: number } | null>(null);

  async function one(file: File): Promise<string> {
    // PNG stays lossless, so a logo keeps its sharp edges.
    const image = await prepareImage(file, 2000, file.type === "image/png" ? "png" : "jpeg");
    if (!image) throw new Error(t.imageUnreadable);
    const ticket = await link.mutateAsync({ organizationId, file: { contentType: image.contentType, sizeBytes: image.sizeBytes } });
    await putToUploadLink(ticket, image);
    return (await ready.mutateAsync({ organizationId, objectId: ticket.objectId })).url;
  }

  async function upload(files: File[]): Promise<string[]> {
    if (files.length === 0) return [];
    setProgress({ done: 0, all: files.length });
    const urls: (string | null)[] = files.map(() => null);
    let next = 0;
    let failure: unknown;
    const worker = async () => {
      while (next < files.length) {
        const i = next++;
        try {
          urls[i] = await one(files[i]!);
        } catch (error) {
          failure = error;
        }
        setProgress((p) => (p ? { ...p, done: p.done + 1 } : p));
      }
    };
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, files.length) }, worker));
    setProgress(null);
    const good = urls.filter((u): u is string => u !== null);
    const lost = files.length - good.length;
    if (lost > 0) toast.error(files.length === 1 ? (failure instanceof Error && failure.message === t.imageUnreadable ? t.imageUnreadable : errorMessage(failure)) : t.uploadFailed(lost));
    return good;
  }

  return { upload, progress };
}
