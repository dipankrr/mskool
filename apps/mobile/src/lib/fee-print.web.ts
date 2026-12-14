import { Alert } from "./alert";
import { copy } from "./copy";
import type { PrintableDocument } from "./fee-print";

/**
 * The browser's version of fee-print: no PDF is made here. The API's page goes
 * into a hidden frame and the browser's print window opens on that frame, so
 * the app's own screen never prints. "Save as PDF" in that window is how a
 * browser hands over a file.
 */

let frame: HTMLIFrameElement | null = null;

/** Opens the browser's print window. Closing it without printing isn't a failure. */
export async function printDocument(page: PrintableDocument): Promise<void> {
  // The last page stays until the next one: a phone browser can still be
  // drawing it after `print()` returns.
  frame?.remove();
  const next = document.createElement("iframe");
  frame = next;
  next.setAttribute("aria-hidden", "true");
  next.tabIndex = -1;
  // It holds names people typed in: no script runs in it.
  next.setAttribute("sandbox", "allow-same-origin allow-modals");
  // Off the screen, not hidden: a hidden frame prints blank in some browsers.
  Object.assign(next.style, {
    position: "fixed",
    right: "100%",
    bottom: "100%",
    border: "0",
    width: `${page.width}pt`,
    height: `${page.height}pt`,
  } satisfies Partial<CSSStyleDeclaration>);
  // `load` waits for the page's pictures.
  const loaded = new Promise((resolve) => next.addEventListener("load", resolve, { once: true }));
  next.srcdoc = page.html;
  document.body.append(next);
  await loaded;

  const view = next.contentWindow;
  if (!view) throw new Error(copy.errors.unknown);
  // The browser offers the title as the saved file's name.
  view.document.title = page.fileName.replace(/\.pdf$/i, "");
  await view.document.fonts.ready;
  view.focus();
  view.print();
}

/** Says how to get a PDF out of the print window, then opens it. */
export async function shareDocument(
  page: PrintableDocument,
  _dialogTitle: string,
  words: { title: string; body: string; go: string; cancel: string } = copy.browserPdf,
): Promise<void> {
  const go = await new Promise<boolean>((resolve) => {
    Alert.alert(words.title, words.body, [
      { text: words.cancel, style: "cancel", onPress: () => resolve(false) },
      { text: words.go, onPress: () => resolve(true) },
    ]);
  });
  if (go) await printDocument(page);
}
