import { File } from "expo-file-system";

/** A file this app just made, as a request body with its size. */
export async function openLocalFile(uri: string): Promise<{ body: Blob; sizeBytes: number }> {
  const file = new File(uri);
  return { body: file, sizeBytes: file.size };
}
