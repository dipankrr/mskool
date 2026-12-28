import { useState } from "react";
import type { ReactNode } from "react";
import { ActivityIndicator, Linking, Modal, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { Image } from "expo-image";
import { useTranslation } from "react-i18next";

import { PhotoPager } from "../../../components/photo-pager";
import { Glyph } from "../../art";
import type { GlyphName } from "../../art";
import { useFamilyTheme } from "../../theme";
import { FTap, FText } from "../../ui";
import type { Page } from "./use-send-photos";

/** The saved copy is showing because the last read failed. */
export function Offline() {
  const { t } = useTranslation();
  const { sky } = useFamilyTheme();
  return (
    <FText variant="skyNoteStrong" tint={sky.white} align="center" style={styles.offline}>
      {t("offline")}
    </FText>
  );
}

/** A page's own bar on the sky: the way back, and what this is. */
export function PageHead({ title, icon = "left", onBack }: { title: string; icon?: "left" | "close"; onBack: () => void }) {
  const { t } = useTranslation();
  const { sky } = useFamilyTheme();
  return (
    <View style={styles.head}>
      <FTap testID="homework-back" label={icon === "close" ? t("close") : t("back")} onPress={onBack} hitSlop={6} style={[styles.round, { backgroundColor: sky.inset, borderRadius: sky.round.button }]}>
        <Glyph name={icon} size={20} weight={2.4} color={sky.white} />
      </FTap>
      <FText variant="skyRowStrong" tint={sky.white} align="center" numberOfLines={1} maxFontSizeMultiplier={1.2} style={styles.grow}>
        {title}
      </FText>
      <View style={styles.round} />
    </View>
  );
}

const URL = /(https?:\/\/[^\s]+)/g;

/** Text a person typed, with any web link tappable. */
export function LinkedText({ children }: { children: string }) {
  const { sky } = useFamilyTheme();
  return (
    <FText variant="skyRow" tint={sky.ink} selectable>
      {children.split(URL).map((part, i) =>
        i % 2 === 1 ? (
          <FText key={i} variant="skyRowStrong" tint={sky.button.soft.fg} onPress={() => void Linking.openURL(part)}>
            {part}
          </FText>
        ) : (
          part
        ),
      )}
    </FText>
  );
}

/** One photo as a tile. `page` numbers it below; the rest is for photos still being sent. */
export type Photo = { id: string; url: string; thumb: string; status?: Page["status"] };

export function PhotoTiles({
  photos,
  numbered = false,
  onRemove,
  onRetry,
}: {
  photos: readonly Photo[];
  /** The child's own pages are "Page 1", a teacher's pictures are not. */
  numbered?: boolean;
  onRemove?: (id: string) => void;
  onRetry?: (id: string) => void;
}) {
  const { t } = useTranslation("homework");
  const { sky } = useFamilyTheme();
  const { photo } = sky.homework;
  const [open, setOpen] = useState<number | null>(null);
  if (photos.length === 0) return null;
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.strip} contentContainerStyle={[styles.tiles, onRemove ? styles.roomForRemove : null]}>
        {photos.map((p, i) => {
          const n = i + 1;
          const failed = p.status === "failed";
          return (
            <View key={p.id}>
              <FTap
                testID={`homework-photo-${i}`}
                label={failed ? t("send.retry", { n }) : t(numbered ? "detail.openPage" : "detail.openPicture", { n })}
                onPress={() => (failed ? onRetry?.(p.id) : setOpen(i))}
                style={[styles.photo, { borderRadius: photo.radius, backgroundColor: photo.bg, borderColor: photo.edge }]}
              >
                <Image source={{ uri: p.thumb }} cachePolicy="disk" recyclingKey={p.id} contentFit="cover" style={StyleSheet.absoluteFill} />
                {p.status === "uploading" || failed ? (
                  <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: failed ? photo.failed : sky.scrim }]}>
                    {failed ? <Glyph name="retry" size={28} weight={2.4} color={sky.white} /> : <ActivityIndicator color={sky.white} />}
                  </View>
                ) : null}
              </FTap>
              {numbered ? (
                <FText variant="skySmall" tint={sky.soft} align="center" maxFontSizeMultiplier={1.2} style={styles.caption}>
                  {t("detail.page", { n })}
                </FText>
              ) : null}
              {onRemove ? (
                <FTap label={t("send.remove", { n })} onPress={() => onRemove(p.id)} hitSlop={9} style={[styles.remove, { borderRadius: sky.round.button, backgroundColor: photo.badge, borderColor: sky.white }]}>
                  <Glyph name="close" size={14} weight={3} color={sky.white} />
                </FTap>
              ) : null}
            </View>
          );
        })}
      </ScrollView>
      {open !== null ? <Viewer photos={photos} start={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

/** Photos full screen, one to a page. */
export function Viewer({ photos, start, onClose }: { photos: readonly Photo[]; start: number; onClose: () => void }) {
  const { t } = useTranslation("homework");
  const { t: tc } = useTranslation();
  const { sky } = useFamilyTheme();
  const [index, setIndex] = useState(start);
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={[styles.grow, { backgroundColor: sky.homework.photo.viewer }]}>
        <PhotoPager photos={photos.map((p) => ({ id: p.id, url: p.url }))} start={start} onIndex={setIndex} />
        <View style={styles.bar}>
          <FText variant="skyRowStrong" tint={sky.white}>
            {t("detail.viewer", { n: index + 1, total: photos.length })}
          </FText>
          <FTap label={tc("close")} onPress={onClose} hitSlop={12} style={styles.round}>
            <Glyph name="close" size={24} color={sky.white} />
          </FTap>
        </View>
      </View>
    </Modal>
  );
}

/** A labelled part of a card. */
export function Part({ label, first = false, children }: { label: string; first?: boolean; children: ReactNode }) {
  const { sky } = useFamilyTheme();
  return (
    <View style={[styles.part, first ? null : { borderTopWidth: 1, borderColor: sky.line }]}>
      <FText variant="skySmall" tint={sky.soft}>
        {label}
      </FText>
      {children}
    </View>
  );
}

/** Short facts side by side: "Due", "Takes", "Marks". */
export function Facts({ facts }: { facts: readonly { label: string; value: string }[] }) {
  const { sky } = useFamilyTheme();
  const { fontScale } = useWindowDimensions();
  const crowded = facts.length > (fontScale > 1.1 ? 2 : 3);
  return (
    <View style={styles.facts}>
      {facts.map((fact, i) => (
        <View key={fact.label} accessible style={i === 0 ? (crowded ? styles.ownLine : styles.firstFact) : null}>
          <FText variant="skySmall" tint={sky.soft} maxFontSizeMultiplier={1.2}>
            {fact.label}
          </FText>
          <FText variant="skyRowStrong" tint={sky.ink} maxFontSizeMultiplier={1.2}>
            {fact.value}
          </FText>
        </View>
      ))}
    </View>
  );
}

/** Camera, Gallery, Type: tall while there is nothing yet, low once there is. */
export function AddButtons({ buttons, low }: { buttons: readonly { key: string; label: string; icon: GlyphName; onPress: () => void }[]; low: boolean }) {
  const { sky } = useFamilyTheme();
  const { add } = sky.homework;
  return (
    <View style={styles.add}>
      {buttons.map((b) => (
        <FTap
          key={b.key}
          testID={`homework-add-${b.key}`}
          label={b.label}
          onPress={b.onPress}
          style={[low ? styles.addLow : styles.addTall, { backgroundColor: sky.button.soft.bg, borderRadius: low ? add.smallRadius : add.radius }]}
        >
          <Glyph name={b.icon} size={low ? 19 : 25} weight={2} color={sky.button.soft.fg} />
          <FText variant="skyNoteStrong" tint={sky.button.soft.fg} numberOfLines={1} maxFontSizeMultiplier={1.15}>
            {b.label}
          </FText>
        </FTap>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  center: { alignItems: "center", justifyContent: "center" },
  offline: { marginTop: 8 },
  head: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48 },
  round: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  strip: { marginHorizontal: -16 },
  tiles: { gap: 12, paddingHorizontal: 16 },
  roomForRemove: { paddingTop: 10 },
  photo: { width: 104, height: 134, overflow: "hidden", borderWidth: 1, borderCurve: "continuous" },
  caption: { marginTop: 5 },
  remove: { position: "absolute", top: -10, right: -10, width: 28, height: 28, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  bar: { position: "absolute", top: 0, left: 0, right: 0, flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 20, paddingTop: 48 },
  part: { gap: 5, paddingVertical: 15 },
  facts: { flexDirection: "row", flexWrap: "wrap", columnGap: 22, rowGap: 10, paddingVertical: 15 },
  firstFact: { flexGrow: 1 },
  ownLine: { width: "100%" },
  add: { flexDirection: "row", gap: 9 },
  addTall: { flex: 1, minHeight: 84, alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 6, borderCurve: "continuous" },
  addLow: { flex: 1, minHeight: 46, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 6, borderCurve: "continuous" },
});
