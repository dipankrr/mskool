import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { ThemedText } from "../../components/themed-text";
import { useActiveContext } from "../../hooks/use-active-context";
import { formatClock } from "../../lib/format";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { gradient } from "../../theme/gradient";
import { fontFamily, radius, spacing } from "../../theme/tokens";
import { metres, staffDaysCopy as c } from "./copy";
import { dayName, timeOf } from "./data";
import type { MyDay } from "./data";
import { LocationHelp } from "./location-help";
import { plusMinutes } from "./logic";
import { useCheckIn } from "./use-check-in";
import type { CheckInStep } from "./use-check-in";
import { Big, Field, Refusal, Sheet } from "./ui";

const t = c.here;
const LOOK = {
  ask: ["#0E6E86", "#2595B0"],
  good: ["#0B6B3A", "#2A9660"],
  wait: ["#4438A8", "#6E5BE0"],
  late: ["#A34A06", "#D67E2C"],
  plain: ["#3B475C", "#647189"],
  bad: ["#9B1F15", "#D0483C"],
} as const;

const nowInIndia = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(11, 16);

function startLine({ startsAt, startsFrom }: NonNullable<MyDay["checkIn"]>, late: boolean): string {
  const at = formatClock(startsAt);
  if (startsFrom === "group") return (late ? t.late : t.starts)(at);
  return (late ? t.lateFrom : t.startsFrom)(at, startsFrom);
}

/** What the card says. Pure, and tested: one question or one answer, never both (K2, K3, K10). */
export function hereWords(day: MyDay, now: string): { look: keyof typeof LOOK; title: string; sub: string | null; button: string | null } {
  const { state, latest, checkIn } = day;
  const at = latest && latest.state !== "refused" ? t.at(timeOf(latest.at)) : null;
  if (latest?.state === "waiting") return { look: "wait", title: t.sent(timeOf(latest.at)), sub: t.waiting, button: null };
  switch (state.kind) {
    case "present":
      return { look: "good", title: t.present, sub: at ?? t.byOffice, button: null };
    case "on_duty":
      return { look: "good", title: t.duty, sub: at ?? t.byOffice, button: null };
    case "late":
      return { look: "late", title: c.status.late, sub: [[state.minutes ? t.lateBy(state.minutes) : null, at && latest?.due ? c.due(formatClock(latest.due.at)) : null].filter(Boolean).join(", "), at ?? t.byOffice].filter(Boolean).join(". "), button: null };
    case "worked_off":
      return { look: "good", title: t.worked, sub: at ?? t.byOffice, button: null };
    case "absent":
      return { look: "bad", title: t.absent, sub: t.absentSub, button: null };
    case "half":
      return { look: "plain", title: t.half, sub: [state.half ? c.halfOff[state.half] : null, at].filter(Boolean).join(". "), button: null };
    case "leave":
      return { look: "plain", title: t.onLeave, sub: day.leaveName ? c.leaveName(day.leaveName) : null, button: checkIn ? t.button : null };
    case "off":
      return { look: "plain", title: t.off(day.off.name), sub: checkIn ? t.offSub : null, button: checkIn ? t.button : null };
    default: {
      if (latest?.state === "refused") return { look: "bad", title: t.refused, sub: latest.refusal ? t.refusedWhy(latest.refusal) : null, button: t.again };
      const late = checkIn !== null && now > plusMinutes(checkIn.startsAt, checkIn.spareMinutes);
      return { look: late ? "late" : "ask", title: t.notYet, sub: checkIn ? startLine(checkIn, late) : null, button: checkIn ? t.button : null };
    }
  }
}

/**
 * The card at the top of a staff member's Home (frames 12 to 16). Only there
 * when the school lets staff check in, so a school that marks its own staff
 * never sees it.
 */
export function HereCard() {
  const { organizationId } = useActiveContext();
  const orgId = organizationId ?? "";
  const today = trpc.staffAttendance.my.today.useQuery({ organizationId: orgId }, { enabled: Boolean(organizationId), staleTime: 60_000, retry: false });
  const here = useCheckIn(orgId);
  const day = today.data;
  if (!day?.checkIn) return null;
  // A plain day off isn't worth the top of the screen unless they came in.
  if (day.state.kind === "off" && !day.latest && !day.off.name && !here.kept) return null;

  const busy = here.step.at === "finding" || here.step.at === "sending";
  const words = here.kept
    ? { look: "wait" as const, title: t.keptTitle(timeOf(here.kept.tappedAt)), sub: t.keptSub, button: null }
    : hereWords(day, nowInIndia());
  const [from, to] = LOOK[words.look];
  return (
    <>
      <Pressable
        accessibilityRole={words.button ? "none" : "button"}
        accessibilityLabel={words.button ? undefined : `${words.title}. ${c.mine.title}`}
        disabled={Boolean(words.button)}
        onPress={() => router.push("/my-attendance")}
        style={[styles.card, gradient(`linear-gradient(120deg, ${from}, ${to})`)]}
        testID="here-card"
      >
        <View style={styles.blob} />
        <ThemedText variant="caption" color={colors.onBandMuted} style={styles.kicker}>
          {dayName(day.today)}
        </ThemedText>
        <ThemedText variant="title" color={colors.onAccent} style={styles.title} accessibilityLiveRegion="polite">
          {words.title}
        </ThemedText>
        {words.sub ? (
          <ThemedText variant="body" color="rgba(255, 255, 255, 0.88)">
            {words.sub}
          </ThemedText>
        ) : null}
        {words.button ? (
          <Pressable accessibilityRole="button" accessibilityState={{ busy }} disabled={busy} onPress={here.tap} style={({ pressed }) => [styles.button, pressed ? styles.dim : null]} testID="im-here">
            {busy ? <ActivityIndicator color={from} /> : <AppIcon name="place" size={21} color={from} />}
            <ThemedText variant="name" color={from} style={styles.buttonText}>
              {here.step.at === "finding" ? t.finding : here.step.at === "sending" ? t.sending : words.button}
            </ThemedText>
          </Pressable>
        ) : null}
        {here.kept ? (
          <Pressable accessibilityRole="button" hitSlop={10} onPress={here.sendKept} style={styles.link} testID="send-kept">
            <ThemedText variant="bodyStrong" color={colors.onAccent}>
              {t.sendNow}
            </ThemedText>
          </Pressable>
        ) : null}
      </Pressable>
      <StepSheets step={here.step} onClose={here.close} onAgain={here.tap} onSend={here.sendAnyway} />
    </>
  );
}

function StepSheets({ step, onClose, onAgain, onSend }: { step: CheckInStep; onClose: () => void; onAgain: () => void; onSend: (note: string) => void }) {
  if (step.at === "trouble") return <LocationHelp why={step.why} onClose={onClose} onAgain={onAgain} />;
  if (step.at === "far") return <FarSheet distance={step.distance} onClose={onClose} onAgain={onAgain} onSend={onSend} />;
  if (step.at === "failed") {
    return (
      <Sheet title={t.failTitle} onClose={onClose} testID="check-in-failed" footer={<Big title={c.close} tone="plain" onPress={onClose} />}>
        <Refusal text={step.message} />
        <ThemedText variant="meta" style={styles.ask}>
          {t.ask}
        </ThemedText>
      </Sheet>
    );
  }
  return null;
}

/** Too far from the gate (frame 15). It can still be sent, with a word about where they are. */
function FarSheet({ distance, onClose, onAgain, onSend }: { distance: number; onClose: () => void; onAgain: () => void; onSend: (note: string) => void }) {
  const [note, setNote] = useState("");
  return (
    <Sheet
      title={t.farTitle}
      sub={t.farSub(metres(distance))}
      onClose={onClose}
      testID="far-sheet"
      footer={
        <>
          <Big title={t.send} icon="send" onPress={() => onSend(note)} testID="far-send" />
          <Big title={t.tryAgain} icon="place" tone="plain" onPress={onAgain} testID="far-again" />
        </>
      }
    >
      <Field label={t.where} placeholder={t.wherePh} value={note} maxLength={255} onChangeText={setNote} testID="far-note" />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, padding: spacing.xl, marginBottom: spacing.md, overflow: "hidden", gap: 3 },
  blob: { position: "absolute", right: -50, top: -70, width: 210, height: 210, borderRadius: 105, backgroundColor: "rgba(255, 255, 255, 0.10)" },
  kicker: { textTransform: "uppercase", letterSpacing: 0.7 },
  title: { fontSize: 29, letterSpacing: -0.8 },
  button: { marginTop: spacing.lg, minHeight: 58, borderRadius: radius.full, backgroundColor: colors.surface, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm },
  buttonText: { fontSize: 18, fontFamily: fontFamily.semibold },
  link: { marginTop: spacing.md, minHeight: 32, alignSelf: "flex-start", justifyContent: "center" },
  dim: { opacity: 0.8 },
  ask: { marginTop: spacing.md },
});
