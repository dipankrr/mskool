import { StyleSheet, View } from "react-native";

import { CapsuleButton } from "../../../components/capsule-button";
import { ChoicePills } from "../../../components/choice-pills";
import { FormSheet } from "../../../components/form-sheet";
import { SelectField } from "../../../components/select-field";
import { copy } from "../../../lib/copy";
import { studentsListCopy as words } from "../../../lib/students-tab-copy";
import { spacing } from "../../../theme/tokens";
import {
  activeFilterCount,
  emptyFilters,
  rosterVisibleViews,
  type RosterFilters,
  type RosterView,
} from "../roster-logic";

/** Filters apply as they're tapped, so the button can say how many are left. */
export function FilterSheet({
  filters,
  onChange,
  onClose,
  counts,
  admissionYears,
  showDues,
  total,
  wholeSchool,
}: {
  filters: RosterFilters;
  onChange: (next: RosterFilters) => void;
  onClose: () => void;
  counts: Record<RosterView, number> | undefined;
  admissionYears: number[];
  showDues: boolean;
  total: string | null;
  /** The counts are for the school, so they only show while the list is too. */
  wholeSchool: boolean;
}) {
  const set = (part: Partial<RosterFilters>) => onChange({ ...filters, ...part });
  return (
    <FormSheet
      title={copy.students.list.filters}
      onClose={onClose}
      testIDPrefix="students-filters"
      footer={
        <View style={styles.actions}>
          <CapsuleButton
            title={copy.students.list.clear}
            variant="secondary"
            size="compact"
            onPress={() => onChange(emptyFilters)}
            disabled={activeFilterCount(filters) === 0}
            testID="students-filters-clear"
            style={styles.action}
          />
          <CapsuleButton
            title={total === null ? copy.students.list.done : words.filters.showTotal(total)}
            size="compact"
            onPress={onClose}
            testID="students-filters-done"
            style={styles.action}
          />
        </View>
      }
    >
      <ChoicePills
        label={words.filters.show}
        value={filters.view}
        options={rosterVisibleViews(filters.view, counts).map((view) => ({
          value: view,
          label: `${words.filters.views[view]}${counts && wholeSchool ? ` (${counts[view]})` : ""}`,
        }))}
        onChange={(view) => set({ view })}
        testIDPrefix="students-view"
      />
      <ChoicePills
        label={copy.studentForm.fields.gender}
        value={filters.gender}
        options={(["male", "female", "other"] as const).map((gender) => ({
          value: gender,
          label: copy.studentForm.genders[gender],
        }))}
        onChange={(gender) => set({ gender: filters.gender === gender ? null : gender })}
        testIDPrefix="students-filter-gender"
      />
      {showDues ? (
        <ChoicePills
          label={words.filters.fees}
          value={filters.hasDues ? "due" : null}
          options={[{ value: "due", label: words.filters.hasDues }]}
          onChange={() => set({ hasDues: !filters.hasDues })}
          testIDPrefix="students-filter-dues"
        />
      ) : null}
      {admissionYears.length > 0 ? (
        <SelectField
          label={copy.students.list.admissionYear}
          valueLabel={filters.admissionYear || copy.students.list.anyYear}
          placeholder={copy.students.list.anyYear}
          options={[
            { id: "", label: copy.students.list.anyYear },
            ...admissionYears.map((year) => ({ id: String(year), label: String(year) })),
          ]}
          currentId={filters.admissionYear}
          onSelect={(admissionYear) => set({ admissionYear })}
          testID="students-filter-year"
        />
      ) : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row", gap: spacing.sm },
  action: { flex: 1 },
});
