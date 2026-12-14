"use client";

import { CopyIcon } from "lucide-react";
import { useState } from "react";

import { DeskDialog, Field, btn, inputClass } from "@/features/academics/desk/ui";

/**
 * "Copy from another branch": choose one, see what comes over, copy. Not there
 * at all when no other branch has anything to copy.
 */
export function CopyBranch({ branches, body, pending, onCopy }: { branches: readonly { id: string; name: string }[] | undefined; body: string; pending: boolean; onCopy: (fromSchoolId: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState("");
  if (!branches?.length) return null;
  const from = picked || branches[0]!.id;
  return (
    <>
      <button type="button" className={btn.secSm} onClick={() => setOpen(true)}>
        <CopyIcon />
        Copy from another branch
      </button>
      {open ? (
        <DeskDialog title="Copy from another branch" body={body} confirm="Copy" pending={pending} onClose={() => setOpen(false)} onSubmit={() => void onCopy(from).then((done) => done && setOpen(false))}>
          <Field label="Branch">
            <select autoFocus className={inputClass} value={from} onChange={(e) => setPicked(e.target.value)}>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </Field>
        </DeskDialog>
      ) : null}
    </>
  );
}
