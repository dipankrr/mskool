import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { Column } from "../../art";
import { useFormat } from "../../i18n/format";
import { useFamilyTheme } from "../../theme";
import { FAvatar, FBox, FBoxLabel, FTap, FText } from "../../ui";
import type { Ranking } from "./types";

type Row = Ranking["top"][number];
type Me = { name: string; photo: string | null };

const SHOWN = 6;
const GAP = 10;
const SIDE = 10;
const PLACES = ["rank.first", "rank.second", "rank.third"] as const;
const photoOf = (row: Row) => row.photo?.thumbUrl ?? row.photo?.url ?? null;
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/**
 * The class for the chosen period: the first three on a podium, the rest
 * below, the child's own row in green wherever it falls. When the school
 * hides the list, only the child's own rank shows.
 */
export function ClassRanking({ ranking, title, me }: { ranking: Ranking; title: string; me: Me }) {
  const { t } = useTranslation("attendance");
  const { sky } = useFamilyTheme();
  const format = useFormat();
  const [all, setAll] = useState(false);
  const [wide, setWide] = useState(0);
  const column = Math.max(0, (wide - 2 * SIDE - 2 * GAP) / 3);
  const { you, top } = ranking;

  if (you.rank === null && top.length === 0) {
    return (
      <>
        <FBoxLabel title={title} />
        <FBox testID="attendance-ranking" style={styles.plain}>
          <FText variant="skyRow" tint={sky.soft}>
            {you.reason === "too_few_days"
              ? t("rank.reason.too_few_days", { count: ranking.minWorkingDays ?? 0 })
              : you.reason
                ? t(`rank.reason.${you.reason}`)
                : ""}
          </FText>
        </FBox>
      </>
    );
  }

  // Three or more: a podium. Fewer: plain rows, since two steps look broken.
  const podium = top.length >= 3 ? top.slice(0, 3) : [];
  const rest = top.slice(podium.length);
  const room = SHOWN - podium.length;
  const shown = all || rest.length <= room ? rest : rest.slice(0, room);
  const mineShown = [...podium, ...shown].some((row) => row.isYou);
  const mine = !mineShown && you.rank !== null && you.percentage !== null ? { rank: you.rank, percentage: you.percentage } : null;

  return (
    <>
      <FBoxLabel title={title} note={you.rank !== null ? t("rank.headline", { rank: you.rank, count: ranking.rankedCount }) : undefined} />
      <FBox testID="attendance-ranking" style={styles.box}>
        {podium.length ? (
          <View style={styles.podium} onLayout={(e) => setWide(e.nativeEvent.layout.width)}>
            {[1, 0, 2].map((at) => {
              const row = podium[at]!;
              const place = (Math.min(row.rank, 3) - 1) as 0 | 1 | 2;
              const step = sky.podium[place];
              return (
                <View key={at} style={styles.place} accessible accessibilityLabel={`${row.rank}, ${row.name}, ${format.percent(row.percentage)}`}>
                  <FText variant="skyNoteStrong" tint={row.isYou ? sky.you.bg : sky.ink} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                    {firstName(row.name)}
                  </FText>
                  <FAvatar name={row.name} photo={photoOf(row)} size={54} ring={step.ring} />
                  <View style={[styles.step, { height: step.height }]}>
                    <View style={StyleSheet.absoluteFill}>
                      {column > 0 ? <Column place={place} width={column} height={step.height} /> : null}
                    </View>
                    <FText variant="skyTitle" tint={sky.white} allowFontScaling={false} style={{ marginTop: column * 0.36 + 2 }}>
                      {t(PLACES[place])}
                    </FText>
                    <FText variant="skyNoteStrong" tint={step.fg} allowFontScaling={false}>
                      {format.percent(row.percentage)}
                    </FText>
                  </View>
                </View>
              );
            })}
          </View>
        ) : null}
        {shown.map((row, i) => (
          <RankRow key={`${row.rank}-${row.name}-${i}`} rank={row.rank} name={row.name} photo={photoOf(row)} percentage={row.percentage} you={row.isYou} />
        ))}
        {mine ? <RankRow rank={mine.rank} name={me.name} photo={me.photo} percentage={mine.percentage} you /> : null}
        {shown.length < rest.length ? (
          <FTap testID="attendance-ranking-all" onPress={() => setAll(true)} style={styles.more}>
            <FText variant="skyNoteStrong" tint={sky.hue.blue.fg}>
              {t("rank.showAll", { count: top.length })}
            </FText>
          </FTap>
        ) : null}
        {!ranking.topVisible || (ranking.period.isRunning && you.rank !== null) ? (
          <FText variant="skyNote" tint={sky.soft} style={styles.note}>
            {ranking.topVisible ? t(`rank.running.${ranking.period.kind}`) : t("rank.hidden")}
          </FText>
        ) : null}
      </FBox>
    </>
  );
}

function RankRow({ rank, name, photo, percentage, you }: { rank: number; name: string; photo: string | null; percentage: string; you: boolean }) {
  const { sky } = useFamilyTheme();
  const format = useFormat();
  const ink = you ? sky.you.fg : sky.ink;
  return (
    <View
      testID={you ? "attendance-ranking-you" : undefined}
      accessible
      style={[styles.row, you ? { backgroundColor: sky.you.bg, borderRadius: sky.you.radius, borderCurve: "continuous" } : null]}
    >
      <FText variant="skyNoteStrong" tint={you ? sky.you.fg : sky.soft} align="center" style={styles.rank}>
        {String(rank)}
      </FText>
      <FAvatar name={name} photo={photo} size={36} ring={you ? sky.white : undefined} />
      <FText variant={you ? "skyRowStrong" : "skyRow"} tint={ink} numberOfLines={1} style={styles.grow}>
        {name}
      </FText>
      <FText variant="skyRowStrong" tint={ink}>
        {format.percent(percentage)}
      </FText>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  plain: { padding: 18 },
  box: { padding: 6 },
  podium: { flexDirection: "row", alignItems: "flex-end", gap: GAP, paddingHorizontal: SIDE, paddingTop: 16 },
  place: { flex: 1, alignItems: "center", gap: 10 },
  step: { alignSelf: "stretch", alignItems: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 11, minHeight: 54, paddingLeft: 8, paddingRight: 14 },
  rank: { width: 26 },
  more: { height: 48, alignItems: "center", justifyContent: "center" },
  note: { paddingHorizontal: 14, paddingTop: 8, paddingBottom: 10 },
});
