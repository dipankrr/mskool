"use client";

import { Popover } from "@base-ui/react/popover";
import { ChevronDownIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * The toolbar's pick buttons and their panels (mockup `.pick` / `.pop`).
 * Click to open, never hover; Esc and an outside click close. `set` paints the
 * button green when it narrows the list.
 */

export const pickClass =
  "inline-flex h-[38px] items-center gap-2 rounded-lg border border-line-strong bg-card px-3 font-semibold whitespace-nowrap text-foreground transition-[border-color,box-shadow,background-color] duration-150 outline-none hover:border-foreground/25 focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-primary/15 data-[popup-open]:border-primary data-[popup-open]:ring-[3px] data-[popup-open]:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line-strong";

export const pickSetClass = "disabled:opacity-100 border-primary/40 bg-primary-tint text-primary-strong [&_svg.lead]:text-primary";

export function DeskPopover({
  open,
  onOpenChange,
  trigger,
  triggerLabel,
  triggerTitle,
  set,
  disabled,
  align = "start",
  popupClassName,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: ReactNode;
  triggerLabel?: string;
  triggerTitle?: string;
  set?: boolean;
  disabled?: boolean;
  align?: "start" | "end";
  popupClassName?: string;
  children: ReactNode;
}) {
  return (
    <Popover.Root open={open} onOpenChange={(next) => onOpenChange(next)}>
      <Popover.Trigger
        disabled={disabled}
        aria-label={triggerLabel}
        title={triggerTitle}
        className={cn(pickClass, set && pickSetClass)}
      >
        {trigger}
        <ChevronDownIcon aria-hidden className="ml-0.5 size-3.5 text-faint" strokeWidth={2.2} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align={align} sideOffset={6} className="z-50">
          <Popover.Popup
            className={cn(
              "rounded-[14px] bg-popover p-2 text-sm text-popover-foreground shadow-pop outline-none",
              "origin-(--transform-origin) transition-[opacity,transform] duration-150 ease-out data-[ending-style]:-translate-y-1 data-[ending-style]:opacity-0 data-[starting-style]:-translate-y-1 data-[starting-style]:opacity-0",
              popupClassName,
            )}
          >
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
