import { StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";

import { trpc } from "../../../lib/trpc";
import { Glyph } from "../../art";
import { useFamilyChild } from "../../child-context";
import { counts, paymentLook } from "../../lib/fees";
import { useFamilyTheme } from "../../theme";
import { FBox, FSkeleton, FSkyError, FSkyScreen, FTap, FText } from "../../ui";
import { PaymentMark, ReceiptBody } from "./sheet";
import { useFeeDocument } from "./use-fee-document";
import { useFeeWords } from "./use-fee-words";

/** One payment on a page of its own: where a notification leads. Inside Fees the same receipt opens as a sheet. */
export function FamilyPayment() {
  const { t, format, paidBy } = useFeeWords();
  const { t: tc } = useTranslation();
  const { sky } = useFamilyTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { child } = useFamilyChild();
  const studentId = child?.studentId ?? "";
  const query = trpc.portalFees.payment.useQuery({ studentId, paymentId: id ?? "" }, { enabled: studentId.length > 0 && !!id });
  const receipt = useFeeDocument();
  const data = query.data;
  const look = data ? paymentLook(data) : null;
  const back = () => (router.canGoBack() ? router.back() : router.replace("/family/fees"));

  return (
    <FSkyScreen
      testID="family-payment"
      hue={look === null || look === "waiting" ? "blue" : counts(look) ? "green" : "orange"}
      onRefresh={() => void query.refetch()}
      refreshing={query.isRefetching}
      top={
        <View>
          <View style={styles.head}>
            <FTap testID="payment-back" label={tc("back")} onPress={back} style={[styles.back, { borderRadius: sky.round.button, backgroundColor: sky.inset }]}>
              <Glyph name="left" size={21} color={sky.white} />
            </FTap>
            <FText variant="skyTitle" tint={sky.white} accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.1} style={styles.grow}>
              {t("receipt.title")}
            </FText>
          </View>
          <View style={styles.hero}>
            {data ? (
              <>
                <View style={styles.grow}>
                  <FText variant="skyWord" tint={sky.white} tabular numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.1}>
                    {format.money(data.totalAmount)}
                  </FText>
                  <FText variant="skyRow" tint={sky.onSkySoft} numberOfLines={2}>
                    {paidBy(data)}
                  </FText>
                  <FText variant="skyRow" tint={sky.onSkySoft} numberOfLines={1}>
                    {t("receipt.number", { number: data.receiptNumber })}
                  </FText>
                </View>
                <PaymentMark payment={data} size={100} />
              </>
            ) : null}
          </View>
        </View>
      }
    >
      {data ? (
        <FBox testID="payment-receipt" style={styles.box}>
          <ReceiptBody
            payment={data}
            actions={{
              busy: receipt.busy,
              error: receipt.error,
              share: (paymentId) => void receipt.share({ kind: "receipt", studentId, paymentId }, t("receipt.shareTitle")),
              print: (paymentId) => void receipt.print({ kind: "receipt", studentId, paymentId }),
            }}
          />
        </FBox>
      ) : query.isError ? (
        <FSkyError cause={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <FBox style={styles.loading}>
          <FSkeleton onSky height={44} radius="sm" />
          <FSkeleton onSky height={44} radius="sm" />
          <FSkeleton onSky height={50} radius="md" />
        </FBox>
      )}
    </FSkyScreen>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  hero: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 138, paddingTop: 14, paddingBottom: 24, paddingLeft: 8, paddingRight: 6 },
  box: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 20 },
  loading: { padding: 20, gap: 14 },
});
