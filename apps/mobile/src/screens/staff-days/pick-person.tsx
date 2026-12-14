import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { colors } from "../../theme/brand-admin";
import { spacing } from "../../theme/tokens";
import { jobOf, matches } from "./data";
import type { Group } from "./data";
import { Face, Field, Hint, Line, Sheet } from "./ui";

type Choice = { staffId: string; name: string; designation: string | null; employeeCode: string; group: Group; note?: string };

/** One person out of the staff. The search shows only when the list is long enough to need it. */
export function PickPerson({ title, people, onPick, onClose }: { title: string; people: readonly Choice[]; onPick: (staffId: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const shown = people.filter((p) => matches(p, query));
  return (
    <Sheet title={title} onClose={onClose} testID="pick-person">
      {people.length > 8 ? <Field label="Find a person" value={query} onChangeText={setQuery} autoCorrect={false} testID="pick-search" /> : null}
      <View style={styles.list}>
        {shown.map((p, i) => (
          <Line
            key={p.staffId}
            last={i === shown.length - 1}
            leading={<Face name={p.name} group={p.group} />}
            title={p.name}
            sub={p.note ?? jobOf(p)}
            subTone={p.note ? colors.tone.caution.fg : undefined}
            onPress={() => onPick(p.staffId)}
            testID={`pick-${p.employeeCode}`}
          />
        ))}
        {shown.length ? null : <Hint>No one matches. Try another name.</Hint>}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({ list: { marginTop: spacing.sm, marginHorizontal: -spacing.md } });
