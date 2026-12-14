import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { AppIcon } from "../../components/app-icon";
import { ThemedText } from "../../components/themed-text";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, spacing } from "../../theme/tokens";
import { metres, staffDaysCopy as c } from "./copy";
import { firstName, timeOf, useAttScope, useSave } from "./data";
import type { CheckIn, DayOffChoice, DayPerson } from "./data";
import { Big, CardBox, Face, Field, Hint, Label, Line, Pills, Refusal, Sheet, SmallButton } from "./ui";

const t = c.check;

const reasonsOf = (x: CheckIn) => x.reasons.map((r) => t.reason[r](metres(x.distance), x.phoneOwner)).join(", ");

/** Check-ins waiting for an answer: what is odd, what they wrote, and the two buttons (K4, K14). */
export function ToCheck({ people, dayOffChoice, onRefuse, approving, onApprove }: { people: readonly DayPerson[]; dayOffChoice: DayOffChoice; approving: boolean; onApprove: (ids: string[]) => void; onRefuse: (p: DayPerson) => void }) {
  const { can } = useAttScope();
  return (
    <CardBox>
      {people.map((p, i) => {
        const x = p.checkIn!;
        const has = (r: CheckIn["reasons"][number]) => x.reasons.includes(r);
        const note = has("new_phone")
          ? t.newPhoneNote
          : has("shared_phone")
            ? t.sharedNote
            : has("fake_location")
              ? t.fakeNote
              : has("day_off")
                ? t.offNote(c.choiceDone[dayOffChoice])
                : has("on_leave")
                  ? t.leaveNote
                  : null;
        return (
          <View key={p.staffId} style={[styles.ask, i ? styles.askRule : null]} testID={`check-${p.staffId}`}>
            <View style={styles.askTop}>
              <Face name={p.name} group={p.group} />
              <View style={styles.grow}>
                <ThemedText variant="bodyStrong">{p.name}</ThemedText>
                <ThemedText variant="meta">
                  <ThemedText variant="meta" style={styles.odd} color={colors.tone.caution.fg}>
                    {reasonsOf(x) || metres(x.distance)}
                  </ThemedText>
                  {` · ${timeOf(x.at)}`}
                </ThemedText>
                {x.note ? <ThemedText variant="meta" style={styles.said}>{`"${x.note}"`}</ThemedText> : null}
                {note ? (
                  <ThemedText variant="meta" style={styles.said}>
                    {note}
                  </ThemedText>
                ) : null}
              </View>
            </View>
            {can.mark ? (
              <View style={styles.askButtons}>
                <SmallButton grow title={t.no} disabled={approving} onPress={() => onRefuse(p)} accessibilityLabel={`${t.no}: ${p.name}`} testID={`refuse-${p.staffId}`} />
                <SmallButton grow title={t.yes} icon="check" tone="good" disabled={approving} onPress={() => onApprove([x.id])} accessibilityLabel={`${t.yes}: ${p.name}`} testID={`approve-${p.staffId}`} />
              </View>
            ) : null}
          </View>
        );
      })}
    </CardBox>
  );
}

/** Check-ins with nothing odd about them, approved together (K16). */
export function LooksRight({ people, onRefuse }: { people: readonly DayPerson[]; onRefuse: (p: DayPerson) => void }) {
  const { can } = useAttScope();
  return (
    <CardBox>
      {people.map((p, i) => (
        <Line
          key={p.staffId}
          last={i === people.length - 1}
          leading={<Face name={p.name} group={p.group} />}
          title={p.name}
          sub={t.at(timeOf(p.checkIn!.at), metres(p.checkIn!.distance))}
          onPress={can.mark ? () => onRefuse(p) : undefined}
          accessibilityLabel={`${p.name}, ${t.at(timeOf(p.checkIn!.at), metres(p.checkIn!.distance))}. ${t.no}`}
          right={<AppIcon name="check" size={19} color={colors.accentDeep} />}
        />
      ))}
    </CardBox>
  );
}

const WHYS = ["phone", "place", "other"] as const;

/** No needs a reason, because the person reads it (K14). */
export function RefuseSheet({ person, onClose }: { person: DayPerson; onClose: () => void }) {
  const { scope } = useAttScope();
  const refuse = trpc.staffAttendance.checkIns.refuse.useMutation();
  const { pending, error, save } = useSave(onClose);
  const x = person.checkIn!;
  const [why, setWhy] = useState<(typeof WHYS)[number] | null>(x.reasons.includes("new_phone") || x.reasons.includes("shared_phone") ? "phone" : x.reasons.includes("far") ? "place" : null);
  const [typed, setTyped] = useState("");
  const reason = why === "other" ? typed.trim() : why ? t.whys[why] : "";
  return (
    <Sheet
      title={t.refuseTitle}
      sub={[person.name, timeOf(x.at), reasonsOf(x).toLowerCase() || metres(x.distance)].join(", ")}
      leading={<Face name={person.name} group={person.group} size={46} />}
      onClose={onClose}
      locked={pending}
      testID="refuse-sheet"
      footer={
        <>
          <Big title={t.no} loading={pending} disabled={reason.length < 2} onPress={() => void save(() => refuse.mutateAsync({ ...scope, id: x.id, reason }))} testID="refuse-go" />
          <Big title={c.back} tone="plain" disabled={pending} onPress={onClose} />
        </>
      }
    >
      <Label text={t.why} />
      <Pills onWhite label={t.why} options={WHYS.map((w) => ({ value: w, label: t.whys[w] }))} value={why} onChange={setWhy} testIDPrefix="why" />
      {why === "other" ? <Field label={t.whyOther} value={typed} onChangeText={setTyped} maxLength={255} autoFocus testID="why-text" /> : null}
      <Hint>{t.refuseNote(firstName(person.name))}</Hint>
      <Refusal text={error} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  ask: { padding: spacing.md, gap: spacing.md },
  askRule: { borderTopWidth: StyleSheet.hairlineWidth * 2, borderTopColor: "rgba(16, 24, 40, 0.08)" },
  askTop: { flexDirection: "row", gap: spacing.md + 2 },
  askButtons: { flexDirection: "row", gap: spacing.sm },
  odd: { fontFamily: fontFamily.semibold },
  said: { marginTop: spacing.xs },
});
