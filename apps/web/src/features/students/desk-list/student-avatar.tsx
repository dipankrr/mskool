"use client";

import { useState } from "react";

import { cn } from "@/lib/utils";

import { avatarHue, initials } from "./format";
import type { RosterRow } from "./types";

/**
 * The row's face: the photo when there is one, else initials on the child's
 * own hue. `flagMissing` draws the mockup's amber ring, the "no photo yet" cue.
 * A photo that fails to load falls back to the initials, never a blank circle.
 */
export function StudentAvatar({
  name,
  photo,
  flagMissing,
  missingLabel,
}: {
  name: string;
  photo: RosterRow["photo"];
  flagMissing: boolean;
  missingLabel: string;
}) {
  const src = photo?.thumbUrl ?? photo?.url;
  const [failed, setFailed] = useState<string | null>(null);

  if (src && failed !== src) {
    return (
      <img
        src={src}
        alt=""
        width={34}
        height={34}
        loading="lazy"
        onError={() => setFailed(src)}
        className="size-[34px] flex-none rounded-full bg-neutral-tint object-cover outline outline-1 -outline-offset-1 outline-black/10"
      />
    );
  }

  return (
    <span
      className={cn(
        "grid size-[34px] flex-none place-items-center rounded-full text-[12.5px] font-semibold tracking-[0.01em]",
        avatarHue(name),
        flagMissing && "shadow-[0_0_0_1.5px_var(--card),0_0_0_3px_#F4C38C]",
      )}
      title={flagMissing ? missingLabel : undefined}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}
