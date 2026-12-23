import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { SchoolLogo } from "../../components/school-logo";
import { childClass, useFamilyChild } from "../child-context";
import { FChildSwitcher, FHeader } from "../ui";

/** A family tab's header: the child switcher line, then the tab's title. `trailing` sits at the end of the top line. */
export function FamilyTabHeader({ title, trailing }: { title: string; trailing?: ReactNode }) {
  const { t } = useTranslation("family");
  const { children, child, select, line } = useFamilyChild();
  return (
    <FHeader
      title={title}
      trailing={trailing}
      context={
        child ? (
          <View style={styles.line}>
            <SchoolLogo logo={child.schoolLogo} size={30} radius={9} />
            <View style={styles.grow}>
              <FChildSwitcher
                testID="family-child"
                items={children.map((c) => ({ id: c.studentId, name: c.name, detail: childClass(t, c) }))}
                selectedId={child.studentId}
                onSelect={select}
                line={line}
                sheetTitle={t("switcher.title")}
                switchHint={t("switcher.hint")}
              />
            </View>
          </View>
        ) : null
      }
    />
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", gap: 8 },
  grow: { flexShrink: 1, minWidth: 0 },
});
