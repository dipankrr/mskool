"use client";

import { toast } from "sonner";

import { btn } from "@/features/fees/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";

import { setupCopy as t } from "./copy";

/** The default is how this school does it: one click settles the step. */
export function LooksRight({ step }: { step: string }) {
  const utils = trpc.useUtils();
  const { scopeArgs, has } = useActiveContext();
  const confirm = trpc.setup.skip.useMutation({
    onSuccess: () => void utils.setup.status.invalidate(),
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (!has("school_settings:update")) return null;
  return (
    <button type="button" className={btn.secSm} disabled={confirm.isPending} onClick={() => confirm.mutate({ ...scopeArgs(), step })}>
      {t.looksRight}
    </button>
  );
}
