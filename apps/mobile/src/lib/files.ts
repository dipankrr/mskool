import { Platform } from "react-native";
import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

/**
 * Files going out of the app and spreadsheets coming in. `files.web.ts` is the
 * browser's version: expo-file-system does nothing there.
 */

export type OutFile = {
  name: string;
  mimeType: string;
  /** Apple's name for the type. */
  uti: string;
  content: { base64: string } | { text: string };
};
export type PickedFile = { name: string; base64: string };

const SPREADSHEETS = [
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "text/csv",
  "text/comma-separated-values",
  "application/octet-stream",
];

function write(file: File, content: OutFile["content"]) {
  if ("text" in content) file.write(content.text);
  else file.write(content.base64, { encoding: "base64" });
}

/** Opens the phone's share sheet on the file. */
export async function shareFile(out: OutFile, dialogTitle?: string): Promise<void> {
  const file = new File(Paths.cache, out.name);
  if (file.exists) file.delete();
  file.create();
  write(file, out.content);
  await Sharing.shareAsync(file.uri, { mimeType: out.mimeType, UTI: out.uti, ...(dialogTitle ? { dialogTitle } : {}) });
}

/** Saves the file where the person chooses. False when the phone showed its own sheet, so there is nothing to report. */
export async function saveFile(out: OutFile): Promise<boolean> {
  if (Platform.OS !== "android") {
    // iOS saves through the share sheet's "Save to Files".
    await shareFile(out);
    return false;
  }
  const folder = await Directory.pickDirectoryAsync();
  write(folder.createFile(out.name, out.mimeType), out.content);
  return true;
}

/** An Excel or CSV file, or null when none was chosen. */
export async function pickSpreadsheet(): Promise<PickedFile | null> {
  const picked = await File.pickFileAsync({ mimeTypes: SPREADSHEETS });
  if (picked.canceled) return null;
  return { name: picked.result.name, base64: await picked.result.base64() };
}
