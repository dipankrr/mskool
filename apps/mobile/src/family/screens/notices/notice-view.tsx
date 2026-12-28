import { useState } from "react";
import { ActivityIndicator, Linking, Platform, StyleSheet, TextInput, View } from "react-native";
import { Image } from "expo-image";
import * as WebBrowser from "expo-web-browser";
import { useTranslation } from "react-i18next";

import { Alert } from "../../../lib/alert";
import { Glyph } from "../../art";
import { isoOf } from "../../lib/days";
import { linkParts, REPLY_MAX } from "../../lib/notices";
import type { Notice, NoticeRow } from "../../lib/notices";
import { Enter } from "../../motion";
import { useFamilyTheme } from "../../theme";
import { FBox, FBoxLabel, FSkeleton, FSkyEmpty, FSkyError, FSkyHead, FSkyRow, FSkyScreen, FTap, FText } from "../../ui";
import { Offline, PhotoTiles, Viewer } from "../homework/shared";
import { useHomeworkWords } from "../homework/use-words";
import { HEAD, PAPER_ROOM } from "./lift";
import { NoticeHead, WhoseNotices } from "./parts";
import type { Who } from "./parts";

export type Reply = { body: string; onBody: (body: string) => void; onSend: () => void; sending: boolean; problem: string | null };
type File = Notice["files"][number];

/** One notice, drawn: the paper to read, what was written about it, and the box to write in. */
export function NoticeView({
  notice,
  row,
  now,
  who,
  gone,
  failed,
  stale,
  onRetry,
  onRefresh,
  refreshing,
  reply,
  sent,
  onAll,
  onBack,
}: {
  notice: Notice | null;
  /** Its title, tag and date, which the list can know first. */
  row: NoticeRow | null;
  now: Date;
  who: Who | null;
  gone: boolean;
  failed: { cause: unknown } | null;
  stale: boolean;
  onRetry: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  reply: Reply;
  /** Something was sent on this visit, so the page keeps to its end. */
  sent: boolean;
  onAll: () => void;
  onBack: () => void;
}) {
  const { t } = useTranslation("notices");
  const { sky } = useFamilyTheme();
  const words = useHomeworkWords(now);
  const [toEnd, setToEnd] = useState(false);
  const answered = notice?.messages.at(-1)?.fromSchool === true;

  return (
    <FSkyScreen
      testID="family-notice"
      hue="blue"
      topHeight={HEAD.top + HEAD.bar + HEAD.gap}
      atEnd={sent || toEnd}
      onRefresh={notice ? onRefresh : undefined}
      refreshing={refreshing}
      top={
        <View style={styles.top}>
          <FSkyHead testID="notice-back" title={t("one")} onBack={onBack} end={who ? <WhoseNotices who={who} /> : null} />
          {stale ? <Offline /> : null}
        </View>
      }
      dock={notice?.mayReply ? <ReplyBox reply={reply} /> : null}
    >
      {gone ? (
        <FSkyEmpty testID="notice-gone" title={t("gone.title")} body={t("gone.body")} action={t("gone.action")} onAction={onAll} />
      ) : failed ? (
        <FSkyError cause={failed.cause} onRetry={onRetry} />
      ) : (
        <>
          <FBox testID="notice-paper" style={[styles.paper, notice ? null : styles.waiting]}>
            {row ? (
              <NoticeHead row={row} date={words.when(row.at)} edited={notice?.edited} />
            ) : (
              <Lines widths={["30%", "86%", "54%"]} />
            )}
            {notice && answered && !toEnd ? (
              <FTap testID="notice-see-reply" onPress={() => setToEnd(true)} style={[styles.answered, { backgroundColor: sky.button.soft.bg, borderRadius: sky.segment.radius }]}>
                <Glyph name="chat" size={19} weight={2.1} color={sky.button.soft.fg} />
                <FText variant="skyNoteStrong" tint={sky.button.soft.fg} style={styles.grow}>
                  {t("seeReply")}
                </FText>
                <Glyph name="down" size={18} weight={2.4} color={sky.button.soft.fg} />
              </FTap>
            ) : null}
            {notice ? (
              <Enter>
                <Body text={notice.body} />
                <Files files={notice.files} />
              </Enter>
            ) : (
              <View style={styles.body}>
                <Lines widths={["96%", "100%", "92%", "68%"]} />
              </View>
            )}
          </FBox>
          {notice && notice.messages.length > 0 ? (
            <>
              <FBoxLabel title={t("replies")} />
              <Conversation messages={notice.messages} at={(value) => (isoOf(new Date(value)) === isoOf(now) ? words.time(value) : words.when(value))} />
              {notice.mayReply ? null : (
                <FText testID="notice-replies-off" variant="skyNote" tint={sky.soft} align="center" style={styles.off}>
                  {t("repliesOff")}
                </FText>
              )}
            </>
          ) : null}
          {/* The box below is taller than a button, and grows while it is written in. */}
          {notice?.mayReply ? <View style={styles.room} /> : null}
        </>
      )}
    </FSkyScreen>
  );
}

function Lines({ widths }: { widths: readonly `${number}%`[] }) {
  return (
    <View style={styles.lines}>
      {widths.map((width, i) => (
        <FSkeleton key={i} onSky width={width} height={17} />
      ))}
    </View>
  );
}

/** The school's own words, with web addresses, emails and phone numbers to tap. */
function Body({ text }: { text: string }) {
  const { t } = useTranslation("notices");
  const { sky } = useFamilyTheme();
  const open = (href: string, shown: string) => void Linking.openURL(href).catch(() => Alert.alert(t("openFailed"), t("linkFailed", { address: shown })));
  return (
    <FText testID="notice-body" variant="skyRead" tint={sky.ink} selectable style={styles.body}>
      {linkParts(text).map((part, i) =>
        part.href ? (
          <FText key={i} variant="skyRead" tint={sky.button.soft.fg} accessibilityRole="link" onPress={() => open(part.href!, part.text)} style={styles.link}>
            {part.href.startsWith("tel:") ? part.text.replace(/ /g, "\u00a0") : part.text}
          </FText>
        ) : (
          part.text
        ),
      )}
    </FText>
  );
}

const photoOf = (file: File) => ({ id: file.objectId, url: file.url, thumb: file.thumbUrl ?? file.url });
/** A tall poster is not cut, and a very wide picture still has some height. */
const shapeOf = (file: File) => (file.width && file.height ? Math.min(2.2, Math.max(0.6, file.width / file.height)) : 4 / 3);

function Files({ files }: { files: readonly File[] }) {
  const { t } = useTranslation("notices");
  const { sky } = useFamilyTheme();
  const [large, setLarge] = useState(false);
  if (files.length === 0) return null;
  const photos = files.filter((f) => f.kind === "photo");
  const pdfs = files.filter((f) => f.kind === "pdf");
  const single = photos.length === 1 ? photos[0]! : null;
  const openPdf = (file: File) => {
    // A phone shows a PDF in its own browser's reader; a browser in a new tab.
    const opening = Platform.OS === "web" ? Linking.openURL(file.url) : WebBrowser.openBrowserAsync(file.url);
    opening.catch(() => Alert.alert(t("openFailed"), t("openFailedBody")));
  };
  return (
    <View testID="notice-files" style={styles.files}>
      {single ? (
        <>
          <FTap testID="notice-photo" label={t("photo")} onPress={() => setLarge(true)} style={[styles.photo, { aspectRatio: shapeOf(single), borderRadius: sky.homework.field.radius, backgroundColor: sky.homework.photo.bg }]}>
            <Image source={{ uri: single.url }} cachePolicy="disk" recyclingKey={single.objectId} contentFit="cover" transition={160} style={StyleSheet.absoluteFill} />
          </FTap>
          {large ? <Viewer photos={[photoOf(single)]} start={0} onClose={() => setLarge(false)} /> : null}
        </>
      ) : photos.length > 1 ? (
        <View style={styles.strip}>
          <PhotoTiles photos={photos.map(photoOf)} />
        </View>
      ) : null}
      {pdfs.length > 0 ? (
        <View style={styles.pdfs}>
          {pdfs.map((file, i) => (
            <FSkyRow key={file.objectId} testID={`notice-pdf-${i}`} role="link" first={i === 0} icon="file" color="red" title={file.name} note={t("pdf")} end={<Glyph name="right" size={18} color={sky.zero} />} onPress={() => openPdf(file)} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function Conversation({ messages, at }: { messages: Notice["messages"]; at: (value: string) => string }) {
  const { sky } = useFamilyTheme();
  const { bubble } = sky.homework;
  return (
    <FBox testID="notice-messages" style={styles.messages}>
      {messages.map((m, i) => {
        const before = messages[i - 1];
        // The family is one side of it: another parent's message stands with one's own, under their name.
        const named = !m.mine && !(before && before.fromSchool === m.fromSchool && !before.mine && before.authorName === m.authorName);
        const fill = m.fromSchool ? bubble.theirs : m.mine ? bubble.mine : sky.notices.family;
        return (
          <View key={m.id} accessible style={[m.fromSchool ? styles.theirs : styles.ours, i > 0 ? styles.gap : null]}>
            {named ? (
              <FText variant="skySmall" tint={sky.ink} style={styles.name}>
                {m.authorName}
              </FText>
            ) : null}
            <View
              style={[
                styles.bubble,
                { backgroundColor: fill, borderRadius: bubble.radius },
                m.fromSchool ? { borderTopLeftRadius: bubble.corner } : { borderBottomRightRadius: bubble.corner },
              ]}
            >
              <FText variant="skyRow" tint={m.mine && !m.fromSchool ? sky.white : sky.ink} selectable>
                {m.body}
              </FText>
            </View>
            <FText variant="skyTiny" tint={sky.soft} style={styles.name}>
              {at(m.at)}
            </FText>
          </View>
        );
      })}
    </FBox>
  );
}

function ReplyBox({ reply }: { reply: Reply }) {
  const { t } = useTranslation("notices");
  const theme = useFamilyTheme();
  const { sky } = theme;
  const { field, inputShadow } = sky.homework;
  const blocked = !reply.body.trim() || reply.sending;
  return (
    // Solid under the fade above it, so the page never shows through the words.
    <View style={[styles.box, { backgroundColor: sky.ground }]}>
      <FText testID="notice-reply-note" variant="skySmall" tint={reply.problem ? sky.hue.red.fg : sky.soft} accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.3} style={styles.note}>
        {reply.problem ?? t("private")}
      </FText>
      <View style={styles.write}>
        <TextInput
          testID="notice-reply-input"
          value={reply.body}
          onChangeText={reply.onBody}
          placeholder={t("write")}
          placeholderTextColor={field.placeholder}
          multiline
          maxLength={REPLY_MAX}
          editable={!reply.sending}
          accessibilityLabel={t("write")}
          style={[theme.text("skyRow"), styles.input, { color: sky.ink, backgroundColor: sky.white, borderRadius: field.radius, boxShadow: inputShadow }]}
        />
        <FTap
          testID="notice-reply-send"
          label={t("send")}
          disabled={blocked}
          state={{ busy: reply.sending }}
          onPress={reply.onSend}
          style={[styles.send, { backgroundColor: sky.button.blue.bg, borderRadius: field.radius, opacity: blocked && !reply.sending ? 0.5 : 1 }]}
        >
          {reply.sending ? <ActivityIndicator color={sky.white} /> : <Glyph name="up" size={24} color={sky.white} />}
        </FTap>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  top: { paddingBottom: HEAD.gap },
  paper: { ...PAPER_ROOM, paddingBottom: 22 },
  waiting: { minHeight: 420 },
  lines: { gap: 13 },
  body: { marginTop: 18 },
  link: { textDecorationLine: "underline" },
  answered: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 46, paddingHorizontal: 14, paddingVertical: 8, marginTop: 16 },
  files: { gap: 14, marginTop: 20 },
  photo: { width: "100%", overflow: "hidden", borderCurve: "continuous" },
  strip: { marginHorizontal: -4 },
  pdfs: { marginHorizontal: -16, marginBottom: -10 },
  messages: { padding: 18 },
  ours: { alignItems: "flex-end" },
  theirs: { alignItems: "flex-start" },
  gap: { marginTop: 14 },
  name: { paddingHorizontal: 4, marginVertical: 4 },
  bubble: { maxWidth: "88%", paddingHorizontal: 16, paddingVertical: 11, borderCurve: "continuous" },
  off: { marginTop: 14 },
  room: { height: 44 },
  box: { flex: 1, minWidth: 0, marginHorizontal: -16, paddingHorizontal: 16, paddingTop: 2 },
  note: { paddingHorizontal: 6, paddingBottom: 8 },
  write: { flexDirection: "row", alignItems: "flex-end", gap: 10 },
  input: { flex: 1, minHeight: 54, maxHeight: 140, paddingHorizontal: 18, paddingVertical: 14 },
  send: { width: 54, height: 54, alignItems: "center", justifyContent: "center" },
});
