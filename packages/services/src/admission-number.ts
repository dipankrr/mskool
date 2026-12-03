/**
 * The next admission number after `previous`: the run of digits at its end
 * goes up by one, keeping the prefix and the zero padding (`ADM-1042` gives
 * `ADM-1043`, `2026/0043` gives `2026/0044`, `099` gives `100`). Nothing to
 * go on (no number yet, or one with no digits at the end) starts at `1`.
 *
 * Pure: the admission service decides which number is "previous" and checks
 * the result is free.
 */
export function incrementAdmissionNumber(previous: string | null | undefined): string {
  const match = /^(.*?)(\d+)$/.exec(previous?.trim() ?? "");
  if (!match) return "1";
  const prefix = match[1] ?? "";
  const digits = match[2] ?? "";

  // Add one by hand, digit by digit, so a long run never loses precision.
  const out = digits.split("");
  let i = out.length - 1;
  while (i >= 0) {
    if (out[i] === "9") {
      out[i] = "0";
      i -= 1;
    } else {
      out[i] = String(Number(out[i]) + 1);
      break;
    }
  }
  const next = i < 0 ? `1${out.join("")}` : out.join("");
  return `${prefix}${next}`;
}

/**
 * Splits a number into the text before its last run of digits and that run
 * (`ADM-0043` → `ADM-` and `0043`). Null when it does not end in digits.
 */
export function splitAdmissionNumber(
  value: string | null | undefined,
): { prefix: string; digits: string } | null {
  const match = /^(.*?)(\d+)$/.exec(value?.trim() ?? "");
  if (!match) return null;
  return { prefix: match[1] ?? "", digits: match[2] ?? "" };
}

/**
 * The number with this prefix and count, the count padded with zeros to
 * `digits` (`ADM-`, 43, 4 → `ADM-0043`). A count wider than `digits` is kept
 * whole, never cut.
 */
export function formatAdmissionNumber(prefix: string, count: bigint, digits: number): string {
  return `${prefix}${count.toString().padStart(digits, "0")}`;
}
