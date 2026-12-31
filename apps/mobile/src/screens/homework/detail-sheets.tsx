import { useState } from "react";
import { StyleSheet, View } from "react-native";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { CapsuleButton } from "../../components/capsule-button";
import { FormSheet } from "../../components/form-sheet";
import { Notice } from "../../components/notice";
import { ThemedText } from "../../components/themed-text";
import { ErrorCard } from "../../components/error-card";
import { useActiveContext } from "../../hooks/use-active-context";
import { copy } from "../../lib/copy";
import { toFriendlyError } from "../../lib/errors";
import { localDateToIso } from "../../lib/format";
import { dueInstant, duePresets, formatDue, sectionLabel, type GiveKind } from "../../lib/homework";
import { trpc } from "../../lib/trpc";
import { Chip, DueChips } from "./pickers";
import { spacing } from "../../theme/tokens";

type Detail = inferRouterOutputs<AppRouter>["homework"]["byId"];
const text = copy.homework.detail;

/** The day a sheet opens on: the homework's own, or the next school day once that has gone. */
function firstDay(hw: Detail): string {
  const due = new Date(hw.dueAt);
  return due > new Date() ? localDateToIso(due) : duePresets(kindOf(hw), localDateToIso(new Date()))[0]!.day;
}


/** A due date and time: the type's presets, any other day, and the time, on one row. */
export function DuePicker({
  kind,
  day,
  onDay,
  time,
  onTime,
}: {
  kind: GiveKind;
  day: string;
  onDay: (d: string) => void;
  time: string;
  onTime: (t: string) => void;
}) {
  const today = localDateToIso(new Date());
  return (
    <View>
      <DueChips presets={duePresets(kind, today)} day={day} onDay={onDay} time={time} onTime={onTime} minimumDate={today} />
      <ThemedText variant="meta" style={styles.when}>
        {formatDue(dueInstant(day, time))}
      </ThemedText>
    </View>
  );
}

const timeOf = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

const kindOf = (hw: Detail): GiveKind => (hw.kind === "quiz" ? "homework" : hw.kind);

/**
 * Move the due date for every class, or only one (frame 26). On closed
 * homework it is how work is taken again, for everyone. Someone who does not
 * reach every class moves only their own.
 */
export function MoveDueSheet({ hw, onClose, onSaved }: { hw: Detail; onClose: () => void; onSaved: () => void }) {
  const { organizationId } = useActiveContext();
  const reopening = hw.status === "closed";
  const movable = hw.sections.filter((s) => s.canMove || hw.can.moveDueForAll);
  const [day, setDay] = useState(() => firstDay(hw));
  const [time, setTime] = useState(timeOf(new Date(hw.dueAt)));
  const [only, setOnly] = useState<string | null>(hw.can.moveDueForAll ? null : (movable[0]?.sectionId ?? null));
  const move = trpc.homework.moveDue.useMutation({ onSuccess: onSaved });
  return (
    <FormSheet
      visible
      title={reopening ? text.reopen : text.moveTitle}
      onClose={onClose}
      testIDPrefix="hw-move-sheet"
      footer={
        <View style={styles.footer}>
          {move.isError ? <Notice tone="critical" message={toFriendlyError(move.error).message} /> : null}
          <CapsuleButton
            title={reopening ? text.reopenSave : text.moveSave}
            onPress={() =>
              move.mutate({
                organizationId: organizationId ?? "",
                id: hw.id,
                sectionId: hw.sections.find((s) => s.sectionId === only && s.canMove)?.sectionId ?? hw.can.updateSectionId ?? "",
                subjectId: hw.subjectId,
                dueAt: dueInstant(day, time),
                ...(only ? { onlySectionId: only } : {}),
              })
            }
            loading={move.isPending}
            disabled={move.isPending}
            style={styles.stretch}
            testID="hw-move-save"
          />
        </View>
      }
    >
      <View style={styles.body}>
        <DuePicker kind={kindOf(hw)} day={day} onDay={setDay} time={time} onTime={setTime} />
        <ThemedText variant="meta">{reopening ? text.reopenBody : text.moveBody}</ThemedText>
        {hw.sections.length > 1 && !reopening ? (
          <View>
            <ThemedText variant="sectionLabel" style={styles.fieldLabel}>
              {text.moveOnly}
            </ThemedText>
            <View style={styles.chips}>
              {hw.can.moveDueForAll ? <Chip label={text.moveAll} on={only === null} onPress={() => setOnly(null)} /> : null}
              {movable.map((s) => (
                <Chip
                  key={s.sectionId}
                  label={sectionLabel(s.className, s.sectionName)}
                  on={only === s.sectionId}
                  onPress={() => setOnly(s.sectionId)}
                />
              ))}
            </View>
          </View>
        ) : null}
      </View>
    </FormSheet>
  );
}

/** Give the same homework to other classes of the subject (frame 27). */
export function GiveAgainSheet({ hw, onClose, onSaved }: { hw: Detail; onClose: () => void; onSaved: () => void }) {
  const { organizationId, schoolId, academicYear } = useActiveContext();
  // The viewed session's classes (ADR-066); the server already refuses a class from another session.
  const pairs = trpc.homework.pairs.useQuery({
    schoolId: schoolId ?? "",
    organizationId: organizationId ?? "",
    ...(academicYear ? { academicYearId: academicYear.id } : {}),
  });
  const given = new Set(hw.sections.map((s) => s.sectionId));
  const options = (pairs.data?.find((p) => p.subjectId === hw.subjectId)?.sections ?? []).filter((s) => !given.has(s.sectionId));
  const [picked, setPicked] = useState<string[]>([]);
  const [day, setDay] = useState(() => duePresets(kindOf(hw), localDateToIso(new Date()))[0]!.day);
  const [time, setTime] = useState(timeOf(new Date(hw.dueAt)));
  const again = trpc.homework.giveAgain.useMutation({ onSuccess: onSaved });
  const labels = options
    .filter((s) => picked.includes(s.sectionId))
    .map((s) => sectionLabel(s.className, s.sectionName))
    .join(", ");
  return (
    <FormSheet
      visible
      title={text.againTitle}
      onClose={onClose}
      testIDPrefix="hw-again-sheet"
      footer={
        <View style={styles.footer}>
          {again.isError ? <Notice tone="critical" message={toFriendlyError(again.error).message} /> : null}
          <CapsuleButton
            title={text.againSave(labels)}
            onPress={() => 
              again.mutate({
                organizationId: organizationId ?? "",
                id: hw.id,
                sectionId: hw.can.createSectionId ?? "",
                subjectId: hw.subjectId,
                toSectionIds: picked,
                dueAt: dueInstant(day, time),
              })
            }
            loading={again.isPending}
            disabled={picked.length === 0 || again.isPending}
            style={styles.stretch}
            testID="hw-again-save"
          />
        </View>
      }
    >
      <View style={styles.body}>
        <ThemedText variant="meta">{text.againBody}</ThemedText>
        {pairs.isError ? <ErrorCard flat cause={pairs.error} onRetry={() => void pairs.refetch()} testID="hw-again-error" /> : null}
        {pairs.isSuccess && options.length === 0 ? <Notice tone="neutral" message={text.againNone} /> : null}
        <View style={styles.chips}>
          {options.map((s) => {
            const on = picked.includes(s.sectionId);
            return (
              <Chip
                key={s.sectionId}
                label={`${sectionLabel(s.className, s.sectionName)} · ${s.studentCount}`}
                on={on}
                onPress={() => setPicked((all) => (on ? all.filter((x) => x !== s.sectionId) : [...all, s.sectionId]))}
                testID={`hw-again-${s.sectionId}`}
              />
            );
          })}
        </View>
        {options.length ? <DuePicker kind={kindOf(hw)} day={day} onDay={setDay} time={time} onTime={setTime} /> : null}
      </View>
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.lg },
  footer: { gap: spacing.sm },
  stretch: { alignSelf: "stretch" },
  fieldLabel: { marginBottom: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: spacing.sm },
  when: { marginTop: spacing.xs },
});
