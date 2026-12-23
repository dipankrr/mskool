"use client";

import { useState } from "react";
import { toast } from "sonner";

import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { DeskDialog } from "@/features/academics/desk/ui";
import { Skeleton } from "@/features/fees/desk/ui";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";

import { siteCopy as t } from "./copy";
import { useSiteArgs } from "./use-site";

export type Person = { name: string; designation: string; qualification: string; imageUrl: string };

/** Teachers for the website, from the staff list. Nothing private comes along. */
export function StaffPicker({ room, onClose, onAdd }: { room: number; onClose: () => void; onAdd: (people: Person[]) => void }) {
  const args = useSiteArgs();
  const staff = trpc.publicSite.staffToShow.useQuery(args);
  const add = trpc.publicSite.importStaff.useMutation({ onSuccess: onAdd, onError: (e) => toast.error(errorMessage(e)) });
  const [picked, setPicked] = useState<string[]>([]);
  const [photos, setPhotos] = useState(true);
  const [find, setFind] = useState("");
  const wanted = find.trim().toLowerCase();
  const list = (staff.data ?? []).filter((s) => !wanted || `${s.name} ${s.designation}`.toLowerCase().includes(wanted));
  const toggle = (id: string) => {
    if (!picked.includes(id) && picked.length >= room) return void toast.error(t.staffFull);
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  };
  return (
    <DeskDialog
      title={t.pickStaffTitle}
      body={t.pickStaffBody}
      confirm={t.addStaff(picked.length)}
      pending={add.isPending}
      disabled={picked.length === 0}
      onClose={onClose}
      onSubmit={() => add.mutate({ ...args, staffIds: picked, withPhotos: photos })}
      wide
    >
      <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder={t.searchStaff} aria-label={t.searchStaff} />
      <ul className="max-h-[42svh] overflow-y-auto rounded-[10px] border">
        {staff.isPending ? [0, 1, 2].map((i) => <li key={i} className="p-3"><Skeleton className="h-5" /></li>) : null}
        {staff.isError ? <li className="p-4 text-sm text-danger">{errorMessage(staff.error)}</li> : null}
        {staff.data && list.length === 0 ? <li className="p-4 text-sm text-muted-foreground">{t.noStaff}</li> : null}
        {list.map((s) => (
          <li key={s.id} className="border-b last:border-b-0">
            <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-sunk">
              <Checkbox checked={picked.includes(s.id)} onCheckedChange={() => toggle(s.id)} />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{s.name}</span>
                <span className="block truncate text-[12.5px] text-muted-foreground">{[s.designation, s.qualification].filter(Boolean).join(", ")}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <label className="flex items-center gap-2.5 text-sm">
        <Checkbox checked={photos} onCheckedChange={(on) => setPhotos(Boolean(on))} /> {t.withPhotos}
      </label>
    </DeskDialog>
  );
}
