import { StepBar } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";

/** Steps between pay years. Hidden while there is only one. */
export function YearBar({ year, years, onYear }: { year: number; years: readonly number[]; onYear: (year: number) => void }) {
  const at = [...years].sort((a, b) => a - b);
  const i = at.indexOf(year);
  if (at.length < 2) return null;
  return <StepBar label={c.year.span(year)} previous="Earlier year" next="Later year" onPrevious={i > 0 ? () => onYear(at[i - 1]!) : null} onNext={i >= 0 && i < at.length - 1 ? () => onYear(at[i + 1]!) : null} />;
}
