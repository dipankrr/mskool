import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Line as SvgLine } from "react-native-svg";

import { Glyph } from "../../art";
import { ChequeArt, DuePage, FeeIcon, MethodIcon, WordStamp } from "../../art/fees";
import { headIcon, isPaper } from "../../lib/fees";
import type { FeesTop, Line } from "../../lib/fees";
import { Pop, useCountUp } from "../../motion";
import { useFamilyTheme } from "../../theme";
import type { SkyHue } from "../../theme";
import { FTap, FText } from "../../ui";
import { useFeeWords } from "./use-fee-words";

/** The colour of the sky for what the top says. */
export function hueOf(top: FeesTop): SkyHue {
  if (top.kind === "pay") return top.urgent ? "orange" : "blue";
  return top.kind === "full" || top.kind === "clear" ? "green" : "blue";
}

/** The server's amount to the paisa; it only counts up on the way there. */
function BigAmount({ amount, replayKey }: { amount: string; replayKey: string }) {
  const { format } = useFeeWords();
  const { sky } = useFamilyTheme();
  const target = Number(amount);
  const value = useCountUp(target, { replayKey });
  return (
    <FText
      testID="fees-due-now"
      variant="skyWord"
      tint={sky.white}
      tabular
      numberOfLines={1}
      adjustsFontSizeToFit
      maxFontSizeMultiplier={1.1}
      accessibilityLabel={format.money(amount)}
    >
      {format.money(value === target ? amount : Math.floor(value).toFixed(0))}
    </FText>
  );
}

/** The one main fact: what to pay and by when, or that there is nothing to pay. */
export function FeesHero({ top, session, replayKey }: { top: FeesTop; session: string; replayKey: string }) {
  const { t, format, date, month } = useFeeWords();
  const { sky } = useFamilyTheme();

  const page = (iso: string, alert = false) => <DuePage month={format.month(iso, "short").toUpperCase()} day={format.day(iso)} mark={alert ? "late" : undefined} />;

  let word = "";
  let note = "";
  let art: ReactNode = null;
  if (top.kind === "settling" || top.kind === "unset") {
    word = t(`top.${top.kind}`);
    note = t(top.kind === "unset" ? "top.unsetNote" : "top.settlingNote");
  } else if (top.kind === "waiting") {
    const paper = isPaper(top.payment.paymentMode);
    word = t("top.nothing");
    note = t(paper ? "top.waitingPaper" : "top.waitingOther");
    art = paper ? <ChequeArt /> : null;
  } else if (top.kind === "full") {
    word = t("top.allPaid");
    note = t("top.allPaidNote", { session });
    art = <WordStamp word={t("receipt.stamp")} />;
  } else if (top.kind === "clear") {
    word = t("top.nothing");
    note = top.next ? t("top.next", { amount: format.money(top.next.amount), month: month(top.next.month) }) : t("top.noneDue");
    art = top.next?.date ? page(top.next.date) : null;
  } else {
    const n = top.note;
    note =
      n.kind === "by" || n.kind === "late" || n.kind === "lateSince"
        ? t(`note.${n.kind}`, { date: date(n.date) })
        : n.kind === "lateMonths"
          ? t("note.lateMonths", { count: n.count })
          : n.kind === "returned"
            ? t(n.paper ? "note.returnedPaper" : "note.returnedOther")
            : n.kind === "previous"
              ? t(n.all ? "note.previousAll" : "note.previousSome")
              : "";
    art = n.kind === "returned" && n.paper ? <ChequeArt /> : top.date ? page(top.date, n.kind === "late" || n.kind === "lateMonths" || n.kind === "lateSince") : null;
  }

  return (
    <View style={styles.hero} testID="fees-top">
      <View style={styles.grow}>
        {top.kind === "pay" ? (
          <>
            <FText variant="skyRow" tint={sky.onSkySoft} maxFontSizeMultiplier={1.2}>
              {t("top.toPay")}
            </FText>
            <BigAmount amount={top.amount} replayKey={replayKey} />
          </>
        ) : (
          <FText variant={art ? "skyFigure" : "skyWordSmall"} tint={sky.white} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.1} accessibilityRole="header">
            {word}
          </FText>
        )}
        {note ? (
          <FText variant="skyRow" tint={sky.onSkySoft} numberOfLines={2} maxFontSizeMultiplier={1.3} style={styles.heroNote}>
            {note}
          </FText>
        ) : null}
      </View>
      {art ? <Pop replayKey={`${replayKey}-${top.kind}`}>{art}</Pop> : null}
    </View>
  );
}

/** One line of a bill: a drawing, what it is, and its amount at the end. */
export function BillRow({
  icon,
  name,
  note,
  noteTint,
  amount,
  tint,
  first = false,
  onPress,
  hint,
  testID,
}: {
  icon?: ReactNode;
  name: string;
  note?: string;
  noteTint?: string;
  amount: string;
  tint?: string;
  first?: boolean;
  onPress?: () => void;
  hint?: string;
  testID?: string;
}) {
  const { sky } = useFamilyTheme();
  const inside = (
    <>
      {first ? null : <View style={[styles.rule, { backgroundColor: sky.line, left: icon ? 48 : 0 }]} />}
      {icon ? <View style={styles.icon}>{icon}</View> : null}
      <View style={styles.grow}>
        <FText variant="skyRow" tint={sky.ink} numberOfLines={2}>
          {name}
        </FText>
        {note ? (
          <FText variant="skyNote" tint={noteTint ?? sky.soft} numberOfLines={2}>
            {note}
          </FText>
        ) : null}
      </View>
      <FText variant="skyRowStrong" tint={tint ?? sky.ink} tabular align="right" numberOfLines={1}>
        {amount}
      </FText>
      {onPress ? (
        <View style={styles.go}>
          <Glyph name="right" size={18} weight={2.4} color={sky.soft} />
        </View>
      ) : null}
    </>
  );
  if (!onPress) {
    return (
      <View testID={testID} accessible style={styles.row}>
        {inside}
      </View>
    );
  }
  return (
    <FTap testID={testID} label={[name, note, amount].filter(Boolean).join(", ")} hint={hint} onPress={onPress} style={styles.row}>
      {inside}
    </FTap>
  );
}

/** A bill's heads, what came off, and what was paid. */
export function LineRow({ line, name, first }: { line: Line; name: string; first?: boolean }) {
  const { format } = useFeeWords();
  const { sky } = useFamilyTheme();
  const off = line.amount.startsWith("-");
  const icon =
    line.kind === "head" ? (
      <FeeIcon name={headIcon(line.name ?? "")} />
    ) : line.kind === "concession" || line.kind === "discount" ? (
      <FeeIcon name="discount" />
    ) : line.kind === "lateFee" ? (
      <FeeIcon name="late" />
    ) : line.kind === "paid" ? (
      <MethodIcon mode="cash" />
    ) : line.kind === "previous" ? (
      <FeeIcon name="old" />
    ) : (
      <FeeIcon name="other" />
    );
  return <BillRow first={first} icon={icon} name={name} amount={format.money(line.amount)} tint={off ? sky.hue.green.fg : undefined} />;
}

/** The dashed fold, and the total under it. */
export function TotalRow({ label, amount, struck = false }: { label: string; amount: string; struck?: boolean }) {
  const { format } = useFeeWords();
  const { sky } = useFamilyTheme();
  return (
    <View accessible style={styles.total}>
      <Svg width="100%" height={2} style={styles.dash}>
        <SvgLine x1="0" y1="1" x2="100%" y2="1" stroke={sky.fees.dash} strokeWidth={2} strokeDasharray="6 5" />
      </Svg>
      <FText variant="skyHeading" tint={sky.ink} numberOfLines={1} style={styles.grow}>
        {label}
      </FText>
      <FText variant="skyCount" tint={struck ? sky.soft : sky.ink} tabular align="right" numberOfLines={1} maxFontSizeMultiplier={1.2} style={struck ? styles.struck : undefined}>
        {format.money(amount)}
      </FText>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  hero: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 138, paddingTop: 14, paddingBottom: 24, paddingLeft: 8, paddingRight: 6 },
  heroNote: { marginTop: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 56, paddingVertical: 6 },
  rule: { position: "absolute", top: 0, right: 0, height: 1 },
  icon: { marginLeft: -3 },
  go: { marginLeft: -6, marginRight: -4 },
  total: { flexDirection: "row", alignItems: "baseline", gap: 12, marginTop: 4, paddingTop: 15, paddingBottom: 13 },
  dash: { position: "absolute", top: 0, left: 0 },
  struck: { textDecorationLine: "line-through" },
});
