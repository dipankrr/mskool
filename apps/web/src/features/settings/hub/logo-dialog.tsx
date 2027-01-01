"use client";

import { branchTitle } from "@repo/contracts/branch-name";
import { ImageIcon } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { SchoolLogo } from "@/components/school-logo";
import { Spinner } from "@/components/ui/spinner";
import { btn } from "@/features/academics/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { cn } from "@/lib/utils";
import { errorMessage } from "@/lib/errors";
import { prepareImage, putToUploadLink } from "@/lib/image-upload";
import { trpc } from "@/lib/trpc/client";

import { hubCopy as t } from "./copy";
import { PanelDialog } from "./ui";

const c = t.logo;

/** Add, change or remove the branch's logo (ADR-099). Each choice saves at once. */
export function LogoDialog({ onClose }: { onClose: () => void }) {
  const { schoolId, schools } = useActiveContext();
  const school = schools.find((s) => s.id === schoolId);
  const [busy, setBusy] = useState(false);
  if (!school) return null;
  return (
    <PanelDialog title={t.rows.logo} onClose={() => (!busy ? onClose() : undefined)}>
      <p className="mb-4 text-muted-foreground">{c.body(branchTitle(schools, school.id))}</p>
      <LogoPicker schoolId={school.id} busy={busy} setBusy={setBusy} />
      <p className="mt-4 text-[13px] text-muted-foreground">{c.hint}</p>
    </PanelDialog>
  );
}

/** The logo with its buttons, for one branch. `small` sits inside a form, where it still saves at once. */
export function LogoPicker({ schoolId, busy, setBusy, small }: { schoolId: string; busy: boolean; setBusy: (busy: boolean) => void; small?: boolean }) {
  const { organizationId, schools } = useActiveContext();
  const school = schools.find((s) => s.id === schoolId);
  const utils = trpc.useUtils();
  const link = trpc.school.logoUpload.useMutation();
  const setLogo = trpc.school.setLogo.useMutation();
  const input = useRef<HTMLInputElement>(null);
  if (!school) return null;
  const scope = { organizationId, schoolId };

  const run = async (work: () => Promise<string | null>) => {
    setBusy(true);
    try {
      await setLogo.mutateAsync({ ...scope, objectId: await work() });
      await Promise.all([utils.me.invalidate(), utils.fees.printing.invalidate(), utils.exam.reportCards.invalidate(), utils.setup.status.invalidate()]);
      toast.success(t.savedFor(branchTitle(schools, school.id)));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const onFile = (file: File) =>
    run(async () => {
      // Anything but a JPEG may have a see-through background, which only PNG keeps.
      const image = await prepareImage(file, 800, file.type === "image/jpeg" ? "jpeg" : "png");
      if (!image) throw new Error(c.unreadable);
      const ticket = await link.mutateAsync({ ...scope, file: { contentType: image.contentType, sizeBytes: image.sizeBytes } });
      await putToUploadLink(ticket, image);
      return ticket.objectId;
    });

  return (
    <>
      <div className={cn("flex items-center", small ? "gap-3.5" : "gap-5")}>
        <SchoolLogo
          url={school.logo?.url}
          className={small ? "size-16 rounded-2xl p-1" : "size-28 rounded-3xl p-2"}
          fallback={
            <span className={cn("grid shrink-0 place-items-center bg-sunk text-faint shadow-[inset_0_0_0_1.5px_#D0D5DD]", small ? "size-16 rounded-2xl" : "size-28 rounded-3xl")}>
              <ImageIcon className={small ? "size-6" : "size-9"} />
            </span>
          }
        />
        <div className="flex flex-wrap gap-2">
          <button type="button" className={small ? btn.secSm : btn.pri} disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <Spinner /> : null}
            {school.logo ? c.change : c.choose}
          </button>
          {school.logo ? (
            <button type="button" className={small ? btn.ghostSm : btn.ghost} disabled={busy} onClick={() => void run(async () => null)}>
              {c.remove}
            </button>
          ) : null}
        </div>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        aria-label={c.choose}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void onFile(file);
        }}
      />
    </>
  );
}
