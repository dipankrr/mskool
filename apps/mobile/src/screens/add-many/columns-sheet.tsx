import { StyleSheet, View } from "react-native";
import { DRAFT_FIELDS, type DraftFieldKey } from "@repo/contracts/student-draft";

import { CapsuleButton } from "../../components/capsule-button";
import { FormSheet } from "../../components/form-sheet";
import { SwitchRow } from "../../components/switch-row";
import { copy } from "../../lib/copy";
import { spacing } from "../../theme/tokens";

/**
 * Columns: the core columns always show; the rest show once chosen here or
 * once any row has a value in them.
 */
export function ColumnsSheet({
  extras,
  filled,
  onChange,
  onClose,
}: {
  extras: ReadonlySet<DraftFieldKey>;
  filled: ReadonlySet<string>;
  onChange: (next: Set<DraftFieldKey>) => void;
  onClose: () => void;
}) {
  return (
    <FormSheet
      title={copy.addMany.sheet.columnsTitle}
      onClose={onClose}
      testIDPrefix="add-many-columns-sheet"
      footer={
        <View style={styles.footer}>
          <CapsuleButton title={copy.addMany.edit.done} onPress={onClose} />
        </View>
      }
    >
      {DRAFT_FIELDS.filter((f) => !f.core).map((f) => (
        <SwitchRow
          key={f.key}
          label={f.label}
          value={extras.has(f.key) || filled.has(f.key)}
          disabled={filled.has(f.key)}
          onChange={(on) => {
            const next = new Set(extras);
            if (on) next.add(f.key);
            else next.delete(f.key);
            onChange(next);
          }}
          testID={`add-many-column-${f.key}`}
        />
      ))}
    </FormSheet>
  );
}

const styles = StyleSheet.create({ footer: { gap: spacing.sm } });
