import { useEffect, useEffectEvent } from "react";
import type { DateTimePickerProps } from "@expo/ui/community/datetime-picker";

import { copy } from "../lib/copy";
import { localDateToIso } from "../lib/format";
import { openWebDialog } from "../lib/web-dialog";
import { colors } from "../theme/brand-admin";
import { fontFamily, fontSize, radius, spacing, touch } from "../theme/tokens";

const two = (n: number) => String(n).padStart(2, "0");

/**
 * The browser's own date or time input in a small dialog. It behaves like
 * Android's: it opens on mount, Done reports the value, Cancel reports a
 * dismissal, and the caller unmounts it on either.
 */
export function DateTimePicker({
  value,
  mode = "date",
  minimumDate,
  maximumDate,
  onValueChange,
  onDismiss,
}: DateTimePickerProps) {
  const dismissed = useEffectEvent(() => onDismiss?.());
  const picked = useEffectEvent((raw: string) => {
    const next = new Date(value);
    if (mode === "time") {
      const [hours, minutes] = raw.split(":").map(Number);
      next.setHours(hours!, minutes!, 0, 0);
    } else {
      const [year, month, day] = raw.split("-").map(Number);
      next.setFullYear(year!, month! - 1, day!);
    }
    onValueChange?.({ nativeEvent: { timestamp: next.getTime(), utcOffset: -next.getTimezoneOffset() } }, next);
  });
  const makeInput = useEffectEvent(() => {
    const input = document.createElement("input");
    input.required = true;
    input.setAttribute("aria-label", mode === "time" ? copy.forms.timeNotSet : copy.forms.dateNotSet);
    input.dataset.testid = "picker-input";
    if (mode === "time") {
      input.type = "time";
      input.value = `${two(value.getHours())}:${two(value.getMinutes())}`;
    } else {
      const min = minimumDate ? localDateToIso(minimumDate) : "1900-01-01";
      const max = maximumDate ? localDateToIso(maximumDate) : "2999-12-31";
      const start = localDateToIso(value);
      input.type = "date";
      input.min = min;
      input.max = max;
      // Opened with nothing chosen it starts on today, which may be out of range.
      input.value = start < min ? min : start > max ? max : start;
    }
    return input;
  });

  useEffect(() => {
    const input = makeInput();
    Object.assign(input.style, {
      boxSizing: "border-box",
      width: "100%",
      minHeight: `${touch.comfortable}px`,
      padding: `0 ${spacing.md}px`,
      border: `1px solid ${colors.inputLine}`,
      borderRadius: `${radius.sm}px`,
      backgroundColor: colors.input,
      color: colors.ink,
      accentColor: colors.accent,
      font: `${fontSize.callout}px ${fontFamily.semibold}`,
    });
    const { buttons, close } = openWebDialog({
      title: input.type === "time" ? copy.forms.timeNotSet : copy.forms.dateNotSet,
      content: input,
      buttons: [
        { label: copy.common.cancel, tone: "cancel", onPress: () => dismissed(), testID: "picker-cancel" },
        { label: copy.forms.done, onPress: () => picked(input.value), testID: "picker-done" },
      ],
    });
    const done = buttons[1]!;
    const check = () => {
      done.disabled = !input.validity.valid;
      done.style.opacity = done.disabled ? "0.5" : "1";
    };
    const openCalendar = () => {
      // Refused when the browser wants a fresh tap; the input still works.
      try {
        input.showPicker();
      } catch {}
    };
    input.addEventListener("input", check);
    input.addEventListener("click", openCalendar);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !done.disabled) done.click();
    });
    check();
    openCalendar();
    return close;
  }, []);

  return null;
}
