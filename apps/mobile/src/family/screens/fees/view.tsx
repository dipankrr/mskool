import { useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { Glyph } from "../../art";
import { billOf, feeCard, feesTop, sessionMoney } from "../../lib/fees";
import type { FeeSummary, FeesTop } from "../../lib/fees";
import { useFamilyTheme } from "../../theme";
import { FAvatar, FBox, FMascot, FMenu, FSheet, FSkyButton, FSkyScreen, FTap, FText } from "../../ui";
import type { FMenuItem } from "../../ui";
import { BillCard, FeeCard, PaymentsCard, WaitingCard } from "./cards";
import { FeesHero, hueOf } from "./parts";
import { MonthDetail, ReceiptDetail } from "./sheet";
import type { ReceiptActions } from "./sheet";
import { useFeeWords } from "./use-fee-words";

/** What the sheet shows. */
export type FeesOpen = { kind: "month"; month: string } | { kind: "receipt"; id: string };

export type FeesSibling = { id: string; name: string; photo: string | null; /** Null while it loads or when it failed: the class shows instead. */ top: FeesTop | null; className: string };

/**
 * Family Fees, drawn. It has no queries of its own, so the preview can show
 * every situation. The top says what to pay, the first card what it is made
 * of; the fee card and the payments are the record.
 */
export function FeesView({
  data,
  today,
  child,
  childItems = [],
  siblings = [],
  onChild,
  statement,
  receipt,
  notice,
  onRefresh,
  refreshing,
  bottomSpace,
  opened = null,
}: {
  data: FeeSummary;
  today: string;
  /** The child's name on the control; null when the family has one child. */
  child: string | null;
  childItems?: FMenuItem[];
  siblings?: FeesSibling[];
  onChild: (studentId: string) => void;
  statement: { busy: boolean; error: boolean; share: () => void };
  receipt: ReceiptActions;
  notice?: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  bottomSpace?: number;
  opened?: FeesOpen | null;
}) {
  const { t } = useFeeWords();
  const { t: tf } = useTranslation("family");
  const { sky } = useFamilyTheme();
  const [menu, setMenu] = useState<number | null>(null);
  const picker = useRef<View>(null);
  const [visible, setVisible] = useState(opened !== null);
  // Kept while the sheet slides away, so it does not go blank first.
  const [open, setOpen] = useState<FeesOpen | null>(opened);
  const show = (next: FeesOpen) => {
    setOpen(next);
    setVisible(true);
  };

  const { top, bill, cells, money } = useMemo(
    () => ({
      top: feesTop(data, today),
      bill: data.settling ? null : billOf(data, today),
      cells: data.settling ? [] : feeCard(data, today),
      money: sessionMoney(data),
    }),
    [data, today],
  );
  const hue = hueOf(top);
  const waiting = data.settling ? [] : data.payments.filter((p) => p.status === "pending");
  const empty = top.kind === "settling" || top.kind === "unset";
  const cell = open?.kind === "month" ? cells.find((c) => c.month === open.month) : undefined;
  const payment = open?.kind === "receipt" ? data.payments.find((p) => p.id === open.id) : undefined;
  const openMonth = (month: string) => show({ kind: "month", month });
  const openPayment = (id: string) => show({ kind: "receipt", id });

  return (
    <>
      <FSkyScreen
        testID="family-fees"
        hue={hue}
        onRefresh={onRefresh}
        refreshing={refreshing}
        bottomSpace={bottomSpace}
        top={
          <View>
            <View style={styles.head}>
              <FText variant="skyTitle" tint={sky.white} accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.1} style={styles.grow}>
                {tf("tabs.fees")}
              </FText>
              {child ? (
                <View ref={picker} collapsable={false} style={styles.shrink}>
                  <FTap
                    testID="fees-child"
                    label={child}
                    hint={t("switchChild")}
                    onPress={() => picker.current?.measureInWindow((_x, y, _w, height) => setMenu(y + height + 4))}
                    style={[styles.child, { borderRadius: sky.round.button, backgroundColor: sky.inset }]}
                  >
                    <FText variant="skyNoteStrong" tint={sky.white} numberOfLines={1} maxFontSizeMultiplier={1.2} style={styles.shrink}>
                      {child}
                    </FText>
                    <Glyph name="down" size={16} color={sky.white} />
                  </FTap>
                </View>
              ) : null}
            </View>
            {notice}
            <FeesHero top={top} session={data.academicYear.name} replayKey={data.student.id} />
          </View>
        }
      >
        <View style={styles.stack}>
          {empty ? (
            <FBox testID={`fees-${top.kind}`} style={styles.empty}>
              <FMascot size={132} mood="calm" />
              <FText variant="skyRow" tint={sky.ink} align="center">
                {t(top.kind === "unset" ? "empty.unset" : "empty.settling")}
              </FText>
            </FBox>
          ) : null}
          {bill ? <BillCard bill={bill} data={data} cells={cells} onMonth={openMonth} /> : null}
          {waiting.length > 0 ? <WaitingCard payments={waiting} data={data} onPayment={openPayment} /> : null}
          {siblings.map((s) => (
            <SiblingRow key={s.id} sibling={s} onPress={() => onChild(s.id)} />
          ))}
          {cells.length > 0 ? <FeeCard cells={cells} money={money} data={data} onMonth={openMonth} /> : null}
        </View>
        {data.payments.length > 0 ? <PaymentsCard data={data} onPayment={openPayment} /> : null}
        {empty ? null : (
          <>
            <FSkyButton testID="fees-statement" look="soft" icon="download" label={t("statement")} loading={statement.busy} onPress={statement.share} style={styles.gap} />
            {statement.error ? (
              <FText variant="skyNote" tint={sky.hue.red.fg} align="center" style={styles.failed} accessibilityLiveRegion="polite">
                {t("documentFailed")}
              </FText>
            ) : null}
          </>
        )}
      </FSkyScreen>
      <FMenu
        testID="fees-child-menu"
        side="right"
        open={menu !== null}
        top={menu ?? 110}
        hue={hue}
        onClose={() => setMenu(null)}
        items={childItems}
        onPick={(id) => {
          setMenu(null);
          onChild(id);
        }}
      />
      <FSheet onSky visible={visible} onDismiss={() => setVisible(false)}>
        {cell ? <MonthDetail cell={cell} data={data} onPayment={openPayment} /> : null}
        {payment ? <ReceiptDetail payment={payment} actions={receipt} /> : null}
      </FSheet>
    </>
  );
}

/** The other child, and what is due for them. Tapping shows their fees. */
function SiblingRow({ sibling, onPress }: { sibling: FeesSibling; onPress: () => void }) {
  const { t, format, date } = useFeeWords();
  const { sky } = useFamilyTheme();
  const { top } = sibling;
  const note = !top
    ? sibling.className
    : top.kind === "pay"
      ? top.note.kind === "by"
        ? t("sibling.payBy", { amount: format.money(top.amount), date: date(top.note.date) })
        : top.note.kind === "late" || top.note.kind === "lateMonths" || top.note.kind === "lateSince"
          ? t("sibling.late", { amount: format.money(top.amount) })
          : t("sibling.pay", { amount: format.money(top.amount) })
      : t(top.kind === "full" ? "top.allPaid" : top.kind === "unset" ? "top.unset" : top.kind === "settling" ? "top.settling" : "top.nothing");
  return (
    <FBox testID={`fees-sibling-${sibling.id}`} label={`${sibling.name}, ${note}`} onPress={onPress} style={styles.sibling}>
      <FAvatar name={sibling.name} photo={sibling.photo} size={40} />
      <View style={styles.grow}>
        <FText variant="skyRow" tint={sky.ink} numberOfLines={1}>
          {sibling.name}
        </FText>
        <FText variant="skyNote" tint={sky.soft} numberOfLines={1}>
          {note}
        </FText>
      </View>
      <Glyph name="right" size={18} weight={2.4} color={sky.soft} />
    </FBox>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, paddingHorizontal: 4 },
  child: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: 13 },
  stack: { gap: 12 },
  gap: { marginTop: 12 },
  failed: { marginTop: 8 },
  empty: { alignItems: "center", gap: 14, paddingTop: 26, paddingBottom: 28, paddingHorizontal: 30 },
  sibling: { flexDirection: "row", alignItems: "center", gap: 13, minHeight: 68, paddingLeft: 18, paddingRight: 16, paddingVertical: 8 },
});
