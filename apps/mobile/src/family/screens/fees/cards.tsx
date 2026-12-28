import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { FeeIcon, MethodIcon, MonthIcon, TickStamp } from "../../art/fees";
import { counts, coverOf, feeMonth, isPaper, isPositive, modeKey, paymentLook } from "../../lib/fees";
import type { Bill, FeePayment, FeeSummary, MonthCell, SessionMoney } from "../../lib/fees";
import { Pop } from "../../motion";
import { useFamilyTheme } from "../../theme";
import { FBox, FBoxLabel, FTap, FText } from "../../ui";
import { BillRow, LineRow, TotalRow } from "./parts";
import { useFeeWords } from "./use-fee-words";

/** "Carried forward from 2025-26" says one thing: which session. */
const sessionIn = (label: string | null) => /\b\d{4}-\d{2}\b/.exec(label ?? "")?.[0];

/** What "to pay" is made of, and where to pay it. Its lines add up to the total. */
export function BillCard({
  bill,
  data,
  cells,
  onMonth,
}: {
  bill: Bill;
  data: FeeSummary;
  /** A due dated outside the session has no month to open. */
  cells: MonthCell[];
  onMonth: (month: string) => void;
}) {
  const { t, format, month, concession, line } = useFeeWords();
  const { sky } = useFamilyTheme();
  const only = bill.heads ? bill.groups[0] : undefined;
  const waiting = only !== undefined && data.payments.some((p) => p.status === "pending" && p.allocations.some((a) => feeMonth(a) === only.month));
  const words = { concession: concession(data), waiting };
  return (
    <FBox testID="fees-bill" style={styles.bill}>
      <FText variant="skyHeading" tint={sky.ink} accessibilityRole="header" style={styles.billTitle}>
        {only && only.span !== null ? t("bill.title", { month: month(only.month, only.span) }) : t("bill.titleMany")}
      </FText>
      {bill.heads?.map((item, i) => <LineRow key={item.key} first={i === 0} line={item} name={line(item, words)} />)}
      {bill.heads ? null : (
        <>
          {bill.previous.map((due, i) => (
            <BillRow
              key={due.id}
              testID="fees-bill-previous"
              first={i === 0}
              icon={<FeeIcon name="old" />}
              name={sessionIn(due.label) ? t("bill.previousOf", { session: sessionIn(due.label) }) : t("bill.previous")}
              note={sessionIn(due.label) ? undefined : (due.label ?? undefined)}
              noteTint={sky.hue.orange.fg}
              amount={format.money(due.amount)}
            />
          ))}
          {bill.groups.map((group, i) => (
            <BillRow
              key={group.month}
              testID={`fees-bill-${group.month}`}
              first={i === 0 && bill.previous.length === 0}
              icon={<MonthIcon label={format.month(group.month, "short")} late={group.late} />}
              name={month(group.month, group.span)}
              note={t(group.late ? "note.lateSince" : "note.by", { date: format.date(group.dueDate) })}
              noteTint={group.late ? sky.hue.orange.fg : undefined}
              amount={format.money(group.amount)}
              hint={t("bill.openMonth")}
              onPress={cells.some((c) => c.month === group.month) ? () => onMonth(group.month) : undefined}
            />
          ))}
          {bill.lateFee ? <BillRow testID="fees-bill-late" icon={<FeeIcon name="late" />} name={t("line.lateFee")} amount={format.money(bill.lateFee)} /> : null}
          {bill.rest ? <BillRow icon={<FeeIcon name="other" />} name={t("line.other")} amount={format.money(bill.rest)} /> : null}
        </>
      )}
      <TotalRow label={t("bill.total")} amount={bill.total} />
      <View accessible style={[styles.stub, { backgroundColor: sky.fees.stub, borderBottomLeftRadius: sky.card.radius, borderBottomRightRadius: sky.card.radius }]}>
        <View style={styles.icon}>
          <FeeIcon name="school" />
        </View>
        <View style={styles.grow}>
          <FText variant="skyRowStrong" tint={sky.ink}>
            {t("bill.office")}
          </FText>
          <FText variant="skyNote" tint={sky.soft}>
            {t("bill.officeNote")}
          </FText>
        </View>
      </View>
    </FBox>
  );
}

/** A payment the bank has not settled yet, so nobody pays twice. */
export function WaitingCard({ payments, data, onPayment }: { payments: FeePayment[]; data: FeeSummary; onPayment: (id: string) => void }) {
  const { t, format, date, cover } = useFeeWords();
  const { sky } = useFamilyTheme();
  const paper = payments.every((p) => isPaper(p.paymentMode));
  return (
    <FBox testID="fees-waiting" style={styles.waiting}>
      <FText variant="skyHeading" tint={sky.ink} accessibilityRole="header" style={styles.billTitle}>
        {t(paper ? "waiting.paper" : "waiting.other")}
      </FText>
      {payments.map((p, i) => (
          <BillRow
            key={p.id}
            first={i === 0}
            icon={<MethodIcon mode={modeKey(p.paymentMode)} />}
            name={cover(coverOf(p, data.dues))}
            note={t("waiting.given", { date: date(p.paymentDate) })}
            amount={format.money(p.totalAmount)}
            onPress={() => onPayment(p.id)}
          />
      ))}
    </FBox>
  );
}

/** Small turns, so the stamps look pressed by hand. */
const TURNS = [-9, 6, -4, 8, -7, 5];

/** The session's months as the school's paper fee card: stamped when paid. */
export function FeeCard({
  cells,
  money,
  data,
  onMonth,
}: {
  cells: MonthCell[];
  money: SessionMoney;
  data: FeeSummary;
  onMonth: (month: string) => void;
}) {
  const { t, format } = useFeeWords();
  const { sky } = useFamilyTheme();
  const across = cells.length > 6 ? 4 : cells.length > 4 ? 3 : cells.length;
  const rows = Array.from({ length: Math.ceil(cells.length / across) }, (_, i) => cells.slice(i * across, (i + 1) * across));
  const sums = [
    { key: "paid", label: t("card.paid"), amount: money.paid },
    ...(money.waiting ? [{ key: "waiting", label: t("card.waiting"), amount: money.waiting }] : []),
    { key: "left", label: t(money.waiting ? "card.leftShort" : "card.left"), amount: money.left },
  ].filter((sum) => isPositive(sum.amount));
  return (
    <FBox testID="fees-card">
      <View style={styles.cardHead}>
        <FText variant="skyHeading" tint={sky.ink} accessibilityRole="header">
          {t("card.title")}
        </FText>
        <FText variant="skyNote" tint={sky.soft} numberOfLines={1}>
          {data.academicYear.name}
        </FText>
      </View>
      <View style={[styles.grid, { borderColor: sky.fees.grid, borderRadius: sky.fees.gridRadius }]}>
        {rows.map((row, r) => (
          <View key={row[0]!.month} style={styles.gridRow}>
            {Array.from({ length: across }, (_, c) => {
              const cell = row[c];
              const edge = { borderColor: sky.fees.grid, borderRightWidth: c < across - 1 ? 1 : 0, borderBottomWidth: r < rows.length - 1 ? 1 : 0 };
              return cell ? <Cell key={cell.month} cell={cell} turn={TURNS[(r * across + c) % TURNS.length]!} edge={edge} paper={isPaper(data.payments.find((p) => p.id === cell.paymentId)?.paymentMode ?? "cheque")} replayKey={data.student.id} onPress={() => onMonth(cell.month)} /> : <View key={`blank-${c}`} style={[styles.cell, edge]} />;
            })}
          </View>
        ))}
      </View>
      <View style={styles.sums}>
        {sums.map((sum) => (
          <View key={sum.key} accessible style={styles.grow}>
            <FText variant="skyNote" tint={sky.soft} numberOfLines={2}>
              {sum.label}
            </FText>
            <FText variant="skyCount" tint={sky.ink} tabular numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>
              {format.money(sum.amount)}
            </FText>
          </View>
        ))}
      </View>
    </FBox>
  );
}

function Cell({ cell, turn, edge, paper, replayKey, onPress }: { cell: MonthCell; turn: number; edge: object; /** A cheque is what is on its way. */ paper: boolean; replayKey: string; onPress: () => void }) {
  const { t, format, month } = useFeeWords();
  const { sky, radius } = useFamilyTheme();
  const { state } = cell;
  const word = t(`card.state.${state}`);
  const foot = state === "paid" ? (cell.paidOn ? format.date(cell.paidOn) : word) : state === "next" ? format.money(cell.amount) : state === "waiting" && paper ? t("card.cheque") : word;
  const active = state === "due" || state === "part" || state === "waiting";
  const tint = state === "late" ? sky.hue.orange.fg : active ? sky.hue.blue.fg : sky.soft;
  const bg = state === "late" ? sky.fees.cell.late : active ? sky.fees.cell.due : undefined;
  return (
    <FTap
      testID={`fees-month-${cell.month}`}
      label={t("card.a11y", { month: month(cell.month, cell.span), state: state === "paid" && cell.paidOn ? t("month.paidOn", { date: format.date(cell.paidOn) }) : word, amount: format.money(cell.amount) })}
      disabled={state === "none" && cell.dues.length === 0}
      onPress={onPress}
      style={[styles.cell, edge, bg ? { backgroundColor: bg } : null]}
    >
      <FText variant="skyNoteStrong" tint={state === "none" ? sky.soft : sky.ink} numberOfLines={1} maxFontSizeMultiplier={1.1}>
        {month(cell.month, cell.span, "short")}
      </FText>
      <View style={styles.mark}>
        {state === "paid" ? (
          <Pop replayKey={replayKey}>
            <TickStamp turn={turn} />
          </Pop>
        ) : state === "waiting" ? (
          <MethodIcon mode={paper ? "cheque" : "neft_rtgs"} />
        ) : state === "next" ? (
          <View style={[styles.ring, { borderRadius: radius.full, borderColor: sky.fees.waitingRing }]} />
        ) : state === "none" ? (
          <View style={[styles.dash, { backgroundColor: sky.fees.grid }]} />
        ) : (
          <View style={[styles.dot, { borderRadius: radius.full, backgroundColor: state === "late" ? sky.fees.dueDot.late : sky.fees.dueDot.due }]}>
            <FText variant={state === "late" ? "skyHeading" : "skyRowStrong"} tint={sky.white} allowFontScaling={false}>
              {state === "late" ? LATE_MARK : cell.dueDate ? format.day(cell.dueDate) : ""}
            </FText>
          </View>
        )}
      </View>
      <FText variant="skySmall" tint={tint} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.1} style={styles.foot}>
        {foot}
      </FText>
    </FTap>
  );
}

/** Drawn, not read: the label says "Late". */
const LATE_MARK = "!";

const SHOWN = 3;

/** The latest payments, whatever became of them. Money that did not stay is struck out. */
export function PaymentsCard({
  data,
  onPayment,
}: {
  data: FeeSummary;
  onPayment: (id: string) => void;
}) {
  const { t, format, cover, outcome } = useFeeWords();
  const { sky } = useFamilyTheme();
  const [all, setAll] = useState(false);
  const list = all ? data.payments : data.payments.slice(0, SHOWN);
  return (
    <>
      <FBoxLabel title={t(data.settling ? "payments.titleSettling" : "payments.title")} />
      <FBox testID="fees-payments">
        {list.map((p, i) => {
          const look = paymentLook(p);
          const title = cover(coverOf(p, data.dues));
          const note = outcome(p);
          const amount = format.money(p.totalAmount);
          return (
            <FTap key={p.id} testID={`fees-payment-${p.id}`} label={t("payments.a11y", { title, amount, note })} onPress={() => onPayment(p.id)} style={styles.payment}>
              {i > 0 ? <View style={[styles.rule, { backgroundColor: sky.line }]} /> : null}
              <View style={styles.icon}>
                <MethodIcon mode={modeKey(p.paymentMode)} />
              </View>
              <View style={styles.grow}>
                <FText variant="skyRow" tint={sky.ink} numberOfLines={2}>
                  {title}
                </FText>
                <FText variant="skyNote" tint={look === "paid" ? sky.soft : look === "waiting" ? sky.hue.blue.fg : sky.hue.orange.fg} numberOfLines={1}>
                  {note}
                </FText>
              </View>
              <FText variant="skyRowStrong" tint={counts(look) ? sky.ink : sky.soft} tabular align="right" numberOfLines={1} style={counts(look) ? undefined : styles.struck}>
                {amount}
              </FText>
            </FTap>
          );
        })}
        {!all && data.payments.length > SHOWN ? (
          <FTap testID="fees-payments-all" onPress={() => setAll(true)} style={[styles.more, { borderColor: sky.line }]}>
            <FText variant="skyNoteStrong" tint={sky.hue.blue.fg}>
              {t("payments.all", { count: data.payments.length })}
            </FText>
          </FTap>
        ) : null}
      </FBox>
    </>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  icon: { marginLeft: -3 },
  bill: { paddingTop: 17, paddingHorizontal: 20 },
  waiting: { paddingTop: 17, paddingHorizontal: 20, paddingBottom: 6 },
  billTitle: { marginBottom: 3 },
  stub: { flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: -20, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 17, borderCurve: "continuous" },
  cardHead: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12, paddingTop: 17, paddingHorizontal: 20, paddingBottom: 4 },
  grid: { marginTop: 8, marginHorizontal: 16, borderWidth: 1, borderCurve: "continuous", overflow: "hidden" },
  gridRow: { flexDirection: "row" },
  cell: { flex: 1, minWidth: 0, minHeight: 98, alignItems: "center", paddingTop: 9, paddingBottom: 9, paddingHorizontal: 3 },
  mark: { height: 40, marginVertical: 3, alignItems: "center", justifyContent: "center" },
  ring: { width: 32, height: 32, borderWidth: 1.5, borderStyle: "dashed" },
  dash: { width: 14, height: 2 },
  dot: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  foot: { alignSelf: "stretch", textAlign: "center" },
  sums: { flexDirection: "row", alignItems: "flex-end", gap: 12, paddingTop: 14, paddingHorizontal: 20, paddingBottom: 16 },
  payment: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 66, paddingHorizontal: 20, paddingVertical: 8 },
  rule: { position: "absolute", top: 0, left: 68, right: 16, height: 1 },
  struck: { textDecorationLine: "line-through" },
  more: { minHeight: 52, alignItems: "center", justifyContent: "center", borderTopWidth: 1 },
});
