"use client";

import { toast } from "sonner";

import type { SaveReportCardTemplateInput } from "@repo/contracts";

import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { prepareImage, putToUploadLink } from "@/lib/image-upload";
import { trpc } from "@/lib/trpc/client";

/**
 * REPORT CARD DESIGNS on the web (ADR-080): the school's designs, saving
 * them, design images, and the preview data (one class's live result shaped
 * exactly like published cards).
 */

export function useReportCardDesigns() {
  const { scopeArgs, schoolId } = useActiveContext();
  return trpc.exam.reportCards.list.useQuery(scopeArgs(), { enabled: Boolean(schoolId), staleTime: 30_000 });
}

export function useSaveDesign() {
  const utils = trpc.useUtils();
  const { writeScopeArgs } = useActiveContext();
  const save = trpc.exam.reportCards.save.useMutation({
    onSuccess: async () => {
      await utils.exam.reportCards.list.invalidate();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  return {
    pending: save.isPending,
    submit: async (input: SaveReportCardTemplateInput) => {
      const scope = writeScopeArgs();
      if (!scope) {
        toast.error("Pick a branch first.");
        return null;
      }
      try {
        return await save.mutateAsync({ ...scope, ...input });
      } catch {
        return null;
      }
    },
  };
}

export function useRemoveDesign() {
  const utils = trpc.useUtils();
  const { writeScopeArgs } = useActiveContext();
  const remove = trpc.exam.reportCards.remove.useMutation({
    onSuccess: async () => {
      toast.success("Design removed.");
      await utils.exam.reportCards.list.invalidate();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  return {
    pending: remove.isPending,
    submit: (id: string) => {
      const scope = writeScopeArgs();
      if (scope) remove.mutate({ ...scope, id });
    },
  };
}

/** Uploads a design image; answers its id and a link to show it now. */
export function useUploadDesignImage() {
  const { writeScopeArgs } = useActiveContext();
  const link = trpc.exam.reportCards.assetUpload.useMutation();
  const complete = trpc.storage.complete.useMutation();
  return async (file: File, maxEdge = 2000): Promise<{ id: string; url: string } | null> => {
    const scope = writeScopeArgs();
    if (!scope) {
      toast.error("Pick a branch first.");
      return null;
    }
    const image = await prepareImage(file, maxEdge, file.type === "image/png" ? "png" : "jpeg");
    if (!image) {
      toast.error("That image couldn't be read. Try a JPG or PNG.");
      return null;
    }
    try {
      const ticket = await link.mutateAsync({ ...scope, file: { contentType: image.contentType, sizeBytes: image.sizeBytes } });
      await putToUploadLink(ticket, image);
      const [result] = await complete.mutateAsync({ objectIds: [ticket.objectId] });
      if (!result?.ok) {
        toast.error(result?.reason ?? "That image couldn't be used.");
        return null;
      }
      return { id: ticket.objectId, url: result.image.url };
    } catch (error) {
      toast.error(errorMessage(error));
      return null;
    }
  };
}
