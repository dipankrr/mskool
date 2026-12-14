/**
 * An id made on the phone: one per tap or press of Save, so sending it again on
 * a bad network is the same act and not a second one. It only has to be unique,
 * never secret.
 */
export function newId(random: () => number = Math.random): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(random() * 16));
  hex[12] = 4;
  hex[16] = 8 + (hex[16]! % 4);
  const s = hex.map((n) => n.toString(16)).join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}
