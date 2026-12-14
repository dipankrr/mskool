import type { OutFile, PickedFile } from "./files";

/** The browser's version of files: downloads out, a file chooser in. */

function download(out: OutFile) {
  const { content } = out;
  const part =
    "text" in content ? content.text : Uint8Array.from(atob(content.base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([part], { type: out.mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = out.name;
  link.click();
  // The download reads the link after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function shareFile(out: OutFile): Promise<void> {
  download(out);
}

export async function saveFile(out: OutFile): Promise<boolean> {
  download(out);
  return true;
}

export async function pickSpreadsheet(): Promise<PickedFile | null> {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".xlsx,.xls,.csv";
  input.style.display = "none";
  input.dataset.testid = "spreadsheet-input";
  // Safari drops the answer of an input that isn't on the page.
  document.body.append(input);
  try {
    const file = await new Promise<File | null>((resolve) => {
      input.addEventListener("change", () => resolve(input.files?.[0] ?? null));
      input.addEventListener("cancel", () => resolve(null));
      input.click();
    });
    if (!file) return null;
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).replace(/^[^,]*,/, ""));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    return { name: file.name, base64 };
  } finally {
    input.remove();
  }
}
