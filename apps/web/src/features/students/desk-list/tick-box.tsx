"use client";

import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox";
import { CheckIcon, MinusIcon } from "lucide-react";

/**
 * The list's tick (mockup `.cb`): 17px, a minus for "some on this page". Its
 * own part rather than ui/checkbox because the header needs the mixed state
 * drawn differently from a full tick. The hit area reaches past the box.
 */
export function TickBox({
  checked,
  indeterminate,
  disabled,
  onToggle,
  label,
}: {
  checked: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  onToggle: () => void;
  label: string;
}) {
  return (
    <CheckboxPrimitive.Root
      checked={checked}
      indeterminate={indeterminate}
      disabled={disabled}
      onCheckedChange={() => onToggle()}
      aria-label={label}
      className="group/tick relative grid size-[17px] place-items-center rounded-[5px] border-[1.5px] border-[#C3C9D3] bg-card text-white outline-none transition-colors duration-100 after:absolute after:-inset-2.5 hover:border-[#98A2B3] focus-visible:ring-[3px] focus-visible:ring-primary/30 disabled:opacity-50 data-[checked]:border-primary data-[checked]:bg-primary data-[indeterminate]:border-primary data-[indeterminate]:bg-primary"
    >
      <CheckboxPrimitive.Indicator keepMounted className="grid place-items-center">
        {indeterminate ? (
          <MinusIcon aria-hidden className="size-[11px]" strokeWidth={3} />
        ) : checked ? (
          <CheckIcon aria-hidden className="size-[11px]" strokeWidth={3} />
        ) : null}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}
