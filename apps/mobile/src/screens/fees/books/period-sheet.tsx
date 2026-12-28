import { View } from "react-native";

import { feesBooksCopy as words } from "../../../lib/fees-books-copy";
import { monthNameOf } from "../../../lib/fees";
import { todayIso } from "../../../lib/format";
import { Sheet } from "../report/sheets";
import { monthsOf, type Period } from "./period";
import { PickRow } from "./ui";

type Session = { startDate: string; endDate: string };

/** The button's word for the days shown. */
export const periodLabel = (period: Period): string =>
  period === "today" ? words.today : period === "session" ? words.sessionShort : monthNameOf(period);

/** The same, after "No payments" or "All payments". */
export const periodWhen = (period: Period): string =>
  period === "today" ? words.when.today : period === "session" ? words.when.session : words.when.month(monthNameOf(period));

/** Today, a month of the session, or all of it. */
export function PeriodSheet({ session, value, onPick, onClose, testID }: { session: Session; value: Period; onPick: (next: Period) => void; onClose: () => void; testID: string }) {
  const today = todayIso();
  const running = today >= session.startDate && today <= session.endDate;
  const rows: { id: Period; label: string }[] = [
    ...(running ? [{ id: "today", label: words.today }] : []),
    ...monthsOf(session, today).map((month) => ({ id: month, label: `${monthNameOf(month)} ${month.slice(0, 4)}` })),
    { id: "session", label: words.session },
  ];
  return (
    <Sheet title={words.choosePeriod} onClose={onClose} testID={testID}>
      <View accessibilityRole="radiogroup">
        {rows.map((row) => (
          <PickRow key={row.id} label={row.label} on={row.id === value} onPress={() => onPick(row.id)} testID={`${testID}-${row.id}`} />
        ))}
      </View>
    </Sheet>
  );
}
