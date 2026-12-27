import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useLocalSearchParams } from "expo-router";

import "../../i18n";
import { feesTop } from "../../lib/fees";
import { FamilyThemeProvider } from "../../theme";
import { FTabBarView, useFamilyTabBarSpace } from "../../ui";
import { FeesLoading } from "./index";
import { FEE_CASES, feeSample } from "./sample";
import type { FeeCase } from "./sample";
import { FeesView } from "./view";
import type { FeesOpen } from "./view";

type Params = { case?: string; open?: string };

/**
 * Dev-only: Fees on the sample families of the design mockup
 * (`student-fees-v5.html`), so a screenshot can be held against it.
 * `?case=<name>` picks the situation (the names are in `sample.ts`, plus
 * `loading` and `error`); `&open=receipt` opens the newest payment,
 * `&open=<payment id>` one payment, `&open=month` or `&open=2027-01` a month.
 */
export function FamilyFeesPreview() {
  const params = useLocalSearchParams<Params>();
  return (
    <FamilyThemeProvider>
      <Preview key={JSON.stringify(params)} params={params} />
    </FamilyThemeProvider>
  );
}

const noop = () => undefined;

function Preview({ params }: { params: Params }) {
  const kind = FEE_CASES.find((name) => name === params.case) ?? ("due" satisfies FeeCase);
  const [{ data, today }] = useState(() => feeSample(kind));
  const [rohan, setRohan] = useState(false);
  const space = useFamilyTabBarSpace();

  let opened: FeesOpen | null = null;
  if (params.open === "receipt") opened = data.payments[0] ? { kind: "receipt", id: data.payments[0].id } : null;
  else if (params.open === "month") opened = { kind: "month", month: today.slice(0, 7) };
  else if (params.open) opened = params.open.startsWith("pay") ? { kind: "receipt", id: params.open } : { kind: "month", month: params.open };

  const two = kind === "kids";
  const other = rohan ? "Aditi" : "Rohan";
  return (
    <View style={styles.fill}>
      {params.case === "loading" || params.case === "error" ? (
        <FeesLoading error={params.case === "error" ? new Error("offline") : undefined} onRetry={noop} />
      ) : (
        <FeesView
          key={String(rohan)}
          data={data}
          today={today}
          child={two ? (rohan ? "Rohan, Class 3 A" : "Aditi, Class 7 B") : null}
          childItems={[
            { key: "aditi", label: "Aditi Sharma", note: "Class 7 · B", selected: !rohan },
            { key: "rohan", label: "Rohan Sharma", note: "Class 3 · A", selected: rohan },
          ]}
          siblings={two ? [{ id: other.toLowerCase(), name: other, photo: null, className: "", top: feesTop(data, today) }] : []}
          onChild={(id) => setRohan(id === "rohan")}
          statement={{ busy: false, error: false, share: noop }}
          receipt={{ busy: false, error: false, share: noop, print: noop }}
          onRefresh={noop}
          bottomSpace={space}
          opened={opened}
        />
      )}
      <View style={styles.tabs}>
        <FTabBarView
          activeKey="fees"
          onPress={noop}
          items={[
            { key: "home", label: "Home", icon: "home" },
            { key: "homework", label: "Homework", icon: "homework" },
            { key: "attendance", label: "Attendance", icon: "attendance" },
            { key: "exams", label: "Exams", icon: "exams" },
            { key: "fees", label: "Fees", icon: "fees" },
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  tabs: { position: "absolute", left: 16, right: 16, bottom: 24 },
});
