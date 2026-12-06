import { DRAFT_FIELDS, type DraftFieldKey } from "@repo/contracts/student-draft";

import { CapsuleButton } from "../../components/capsule-button";
import { FormSheet } from "../../components/form-sheet";
import { SwitchRow } from "../../components/switch-row";
import { copy } from "../../lib/copy";

/**
 * Columns: every field, on or off. The core ones start on; the rest start
 * off unless a row already has a value in them.
 */
export function ColumnsSheet({
  visible,
  onToggle,
  onClose,
}: {
  visible: ReadonlySet<string>;
  onToggle: (key: DraftFieldKey, on: boolean, core: boolean) => void;
  onClose: () => void;
}) {
  return (
    <FormSheet
      title={copy.addMany.sheet.columnsTitle}
      onClose={onClose}
      testIDPrefix="add-many-columns-sheet"
      footer={<CapsuleButton title={copy.addMany.edit.done} onPress={onClose} />}
    >
      {DRAFT_FIELDS.filter((f) => f.key !== "name").map((f) => (
        <SwitchRow
          key={f.key}
          label={f.label}
          value={visible.has(f.key)}
          onChange={(on) => onToggle(f.key, on, f.core)}
          testID={`add-many-column-${f.key}`}
        />
      ))}
    </FormSheet>
  );
}
