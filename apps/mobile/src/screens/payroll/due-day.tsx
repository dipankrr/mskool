import { useState } from "react";

import { Field, Pills } from "../staff-days/ui";
import { payrollCopy as c } from "./copy";
import { digitsOnly } from "./logic";

const t = c.settings;

/** When a month is added: the 1st, the 5th, the 10th, or any day up to the 28th. */
export function DueDay({ value, onChange }: { value: string; onChange: (digits: string) => void }) {
  const quick = ["1", "5", "10"];
  const [other, setOther] = useState(!quick.includes(value));
  return (
    <>
      <Pills
        value={other ? "other" : value}
        onChange={(v) => {
          setOther(v === "other");
          if (v !== "other") onChange(v);
        }}
        options={[...quick.map((v) => ({ value: v, label: v === "1" ? t.dayOf(1) : t.dayOf(Number(v)).replace(" of the next month", "") })), { value: "other", label: t.other }]}
        testIDPrefix="day"
      />
      {other ? <Field label={t.otherLabel} keyboardType="number-pad" value={value} onChangeText={(v) => onChange(digitsOnly(v).slice(0, 2))} error={readDay(value) === null ? t.otherLabel : null} testID="due-day" /> : null}
    </>
  );
}
export const readDay = (text: string): number | null => {
  const n = Number(text);
  return Number.isInteger(n) && n >= 1 && n <= 28 ? n : null;
};
