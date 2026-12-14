/** In a browser the address is a `blob:` one, held in memory. */
export async function openLocalFile(uri: string): Promise<{ body: Blob; sizeBytes: number }> {
  const body = await (await fetch(uri)).blob();
  return { body, sizeBytes: body.size };
}
