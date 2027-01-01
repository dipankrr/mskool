"use client";

import { branchTitle } from "@repo/contracts/branch-name";
import { useActiveContext } from "@/features/session/active-context";
import { CopyIcon } from "lucide-react";
import { useState } from "react";

import { copy } from "@/lib/copy";
import { DeskDialog, Field, btn, inputClass } from "@/features/academics/desk/ui";

/**
 * "Copy from another branch": choose one, see what comes over, copy. Not there
 * at all when no other branch has anything to copy.
 */
export function CopyBranch({ branches, body, pending, onCopy }: { branches: readonly { id: string; name: string }[] | undefined; body: string; pending: boolean; onCopy: (fromSchoolId: string) => Promise<boolean> }) {
  const { schools } = useActiveContext();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState("");
  if (!branches?.length) return null;
  const from = picked || branches[0]!.id;
  return (
    <>
      <button type="button" className={btn.secSm} onClick={() => setOpen(true)}>
        <CopyIcon />
        {copy.misc.copyFromBranch}
      </button>
      {open ? (
        <DeskDialog title={copy.misc.copyFromBranch} body={body} confirm={copy.misc.copy} pending={pending} onClose={() => setOpen(false)} onSubmit={() => void onCopy(from).then((done) => done && setOpen(false))}>
          <Field label={copy.misc.branch}>
            <select autoFocus className={inputClass} value={from} onChange={(e) => setPicked(e.target.value)}>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {branchTitle(schools, b.id) || b.name}
                </option>
              ))}
            </select>
          </Field>
        </DeskDialog>
      ) : null}
    </>
  );
}
