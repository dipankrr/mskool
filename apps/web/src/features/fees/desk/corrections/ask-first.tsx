"use client";

import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import type { FeeEdit } from "@repo/contracts";

import { Shell } from "../student/dialogs";

export type Question = { title: string; body: ReactNode; confirm: string };

/**
 * ASK BEFORE AN EDIT THAT QUIETLY MOVES MONEY. `start` finds out what the edit
 * would do; with nothing to say it saves straight away, otherwise `dialog` asks
 * first. When it can't find out, it says so and saves nothing: press again.
 *
 * `go` throws when it didn't save, after saying why; the question then stays.
 */
export function useAskFirst() {
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [asked, setAsked] = useState<{ question: Question; go: () => Promise<void> } | null>(null);

  const start = async (find: () => Promise<Question | null>, go: () => Promise<void>) => {
    setChecking(true);
    let question: Question | null;
    try {
      question = await find();
    } catch (error) {
      toast.error(errorMessage(error));
      return;
    } finally {
      setChecking(false);
    }
    if (question) setAsked({ question, go });
    else await go().catch(() => undefined);
  };

  const save = async () => {
    if (!asked) return;
    setSaving(true);
    try {
      await asked.go();
      setAsked(null);
    } catch {
      // said by the write itself
    } finally {
      setSaving(false);
    }
  };

  return {
    checking,
    start,
    asking: asked !== null,
    dialog: asked ? (
      <Shell {...asked.question} danger pending={saving} onClose={() => setAsked(null)} onSubmit={() => void save()} />
    ) : null,
  };
}

/** Whom an edit touches and for how much, read fresh. */
export function useBeforeEdit() {
  const { scopeArgs } = useActiveContext();
  const utils = trpc.useUtils();
  return {
    edit: (edit: FeeEdit) => utils.fees.beforeEdit.fetch({ ...scopeArgs(), edit }, { staleTime: 0 }),
    admissionDate: (studentId: string, admissionDate: string | null) =>
      utils.fees.beforeAdmissionDate.fetch({ ...scopeArgs(), studentId, admissionDate }, { staleTime: 0 }),
  };
}
