import { useState } from "react";
import { ActivityIndicator, Platform, StyleSheet, Text, View } from "react-native";
import * as ImagePicker from "expo-image-picker";

import { AppIcon } from "../../components/app-icon";
import { SchoolLogo } from "../../components/school-logo";
import { useActiveContext } from "../../hooks/use-active-context";
import { prepareImage, putToUploadLink } from "../../lib/image-upload";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize } from "../../theme/tokens";
import { FAINT, PAGE } from "./look";
import { ErrorLine, SaveButton, Sheet, sheetStyles } from "./sheets";

/** Add, change or remove the branch's logo (ADR-099). Each choice saves at once. */
export function LogoSheet({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { organizationId, schoolId, branches } = useActiveContext();
  const logo = branches.find((b) => b.id === schoolId)?.logo ?? null;
  const utils = trpc.useUtils();
  const link = trpc.school.logoUpload.useMutation();
  const setLogo = trpc.school.setLogo.useMutation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (!organizationId || !schoolId) return null;
  const scope = { organizationId, schoolId };

  const save = async (objectId: string | null) => {
    await setLogo.mutateAsync({ ...scope, objectId });
    await Promise.all([utils.me.get.invalidate(), utils.fees.printing.get.invalidate()]);
    onSaved();
  };

  const pick = async (from: "camera" | "gallery") => {
    setError(null);
    try {
      if (from === "camera" && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        throw new Error("The camera is turned off for mskool. Turn it on in your phone's settings, or pick from the gallery.");
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 1, exif: false };
      const result = from === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      const asset = result.canceled ? null : result.assets[0];
      if (!asset) return;
      setBusy(true);
      // Anything but a JPEG may have a see-through background, which only PNG keeps.
      const image = await prepareImage(asset.uri, asset.width, asset.height, 800, asset.mimeType === "image/jpeg" ? "jpeg" : "png");
      const ticket = await link.mutateAsync({ ...scope, file: { contentType: image.contentType, sizeBytes: image.sizeBytes } });
      await putToUploadLink(ticket, image);
      await save(ticket.objectId);
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setError(null);
    setBusy(true);
    try {
      await save(null);
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title="School logo" line="Square works best." onClose={() => (busy ? undefined : onClose())} testID="sheet-logo">
      <View style={styles.pick}>
        <SchoolLogo
          logo={logo}
          size={120}
          radius={26}
          fallback={
            <View style={styles.none}>
              <AppIcon name="camera" size={34} color={FAINT} />
            </View>
          }
        />
        {busy ? <ActivityIndicator color={colors.accentDeep} style={styles.busy} /> : null}
      </View>
      <View style={sheetStyles.two}>
        {Platform.OS === "web" ? null : (
          <View style={styles.flex}>
            <SaveButton label="Take a photo" disabled={busy} onPress={() => void pick("camera")} testID="sheet-logo-camera" />
          </View>
        )}
        <View style={styles.flex}>
          <SaveButton label={logo ? "Change" : "From gallery"} disabled={busy} onPress={() => void pick("gallery")} testID="sheet-logo-gallery" />
        </View>
      </View>
      {logo ? (
        <View style={styles.remove}>
          <SaveButton label="Remove logo" tone="red" disabled={busy} onPress={() => void remove()} testID="sheet-logo-remove" />
        </View>
      ) : null}
      <ErrorLine error={error} />
      <Text style={styles.foot}>Shows in the app for staff and families, and prints on receipts, report cards, admit cards, slips and ID cards.</Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pick: { alignItems: "center", justifyContent: "center", paddingTop: 8, paddingBottom: 16 },
  none: { width: 120, height: 120, borderRadius: 26, borderWidth: 2, borderColor: "#D0D5DD", backgroundColor: PAGE, alignItems: "center", justifyContent: "center" },
  busy: { position: "absolute" },
  remove: { marginTop: 10 },
  foot: { marginTop: 14, fontFamily: fontFamily.regular, fontSize: fontSize.fine, lineHeight: 18, color: colors.muted },
});
