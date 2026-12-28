import { colors } from "../theme/brand-admin";
import { fontFamily, fontSize, radius, shadow, spacing, touch } from "../theme/tokens";

/**
 * A small dialog for the browser build only; the phone apps use the platform's
 * own. It is the browser's `<dialog>`, drawn above everything else on the page,
 * so it can open over a bottom sheet or a modal without knowing about either.
 */
export type WebDialogButton = {
  label: string;
  tone?: "default" | "cancel" | "destructive";
  onPress?: () => void;
  testID?: string;
};

/** What differs between the staff side and the family side. */
export type WebDialogLook = {
  accent: string;
  onAccent: string;
  cancel: string;
  onCancel: string;
  ink: string;
  muted: string;
  buttonRadius: number;
  bold: string;
  semibold: string;
  regular: string;
};

const staffLook: WebDialogLook = {
  accent: colors.accent,
  onAccent: colors.onAccent,
  cancel: colors.field,
  onCancel: colors.ink,
  ink: colors.ink,
  muted: colors.muted,
  buttonRadius: radius.full,
  bold: fontFamily.bold,
  semibold: fontFamily.semibold,
  regular: fontFamily.regular,
};
let look = staffLook;

/** The family shell sets its own while it is open; the returned function puts the staff look back. */
export function setWebDialogLook(next: WebDialogLook): () => void {
  look = next;
  return () => {
    if (look === next) look = staffLook;
  };
}

type WebDialog = { dialog: HTMLDialogElement; buttons: HTMLButtonElement[]; close: () => void };

let lastId = 0;

/** The page behind goes dark like it does under a sheet; only a stylesheet can reach that, or the focus ring. */
function addStyles() {
  if (document.getElementById("web-dialog-style")) return;
  const style = document.createElement("style");
  style.id = "web-dialog-style";
  style.textContent = `
    dialog.web-dialog::backdrop { background: ${colors.scrim}; }
    dialog.web-dialog :focus-visible { outline: 2px solid ${colors.accentDeep}; outline-offset: 2px; }
  `;
  document.head.append(style);
}

function text(tag: "h2" | "p", value: string, style: Partial<CSSStyleDeclaration>): HTMLElement {
  const node = document.createElement(tag);
  lastId += 1;
  node.id = `web-dialog-${lastId}`;
  node.textContent = value;
  Object.assign(node.style, { margin: "0", whiteSpace: "pre-line", overflowWrap: "anywhere", ...style });
  return node;
}

export function openWebDialog({
  title,
  message,
  content,
  buttons,
}: {
  title: string;
  message?: string;
  /** Sits between the message and the buttons, and takes the first focus. */
  content?: HTMLElement;
  buttons: WebDialogButton[];
}): WebDialog {
  const dialog = document.createElement("dialog");
  dialog.className = "web-dialog";
  dialog.setAttribute("role", "alertdialog");
  Object.assign(dialog.style, {
    boxSizing: "border-box",
    width: `min(400px, calc(100vw - ${spacing.huge}px))`,
    maxHeight: "85vh",
    overflowY: "auto",
    margin: "auto",
    padding: `${spacing.xxl}px`,
    border: "none",
    borderRadius: `${radius.xl}px`,
    backgroundColor: colors.surface,
    boxShadow: shadow.floating,
    // An open sheet turns clicks off for the rest of the page.
    pointerEvents: "auto",
  } satisfies Partial<CSSStyleDeclaration>);

  const heading = text("h2", title, { font: `${fontSize.title}px ${look.bold}`, color: look.ink });
  dialog.setAttribute("aria-labelledby", heading.id);
  dialog.append(heading);
  if (message) {
    const body = text("p", message, {
      font: `${fontSize.body}px/1.4 ${look.regular}`,
      color: look.muted,
      marginTop: `${spacing.sm}px`,
    });
    dialog.setAttribute("aria-describedby", body.id);
    dialog.append(body);
  }
  if (content) {
    content.style.marginTop = `${spacing.lg}px`;
    dialog.append(content);
  }

  const close = () => {
    window.removeEventListener("keydown", onKeyDown, true);
    if (dialog.open) dialog.close();
    dialog.remove();
  };
  const press = (button: WebDialogButton) => {
    close();
    // Same tick as the click: a browser only opens a file chooser from a click.
    button.onPress?.();
  };

  // Escape is the cancel button. Caught before the page sees it, or a sheet
  // underneath would close as well.
  const escape = buttons.find((b) => b.tone === "cancel") ?? (buttons.length === 1 ? buttons[0] : undefined);
  function onKeyDown(event: KeyboardEvent) {
    const dialogs = document.querySelectorAll("dialog[open]");
    if (event.key !== "Escape" || dialogs[dialogs.length - 1] !== dialog) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    // Sheets close on the key coming back up; this press was ours.
    window.addEventListener("keyup", (up) => up.stopImmediatePropagation(), { capture: true, once: true });
    if (escape) press(escape);
  }
  window.addEventListener("keydown", onKeyDown, true);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    if (escape) press(escape);
  });
  // A sheet underneath reads these as a tap or a focus outside it, and closes.
  for (const type of ["pointerdown", "focusin"]) {
    dialog.addEventListener(type, (event) => event.stopPropagation());
  }

  // Two sit side by side with the action last; more are stacked with cancel last.
  const stacked = buttons.length > 2;
  const cancels = buttons.filter((b) => b.tone === "cancel");
  const actions = buttons.filter((b) => b.tone !== "cancel");
  const ordered = stacked ? [...actions, ...cancels] : [...cancels, ...actions];
  const row = document.createElement("div");
  Object.assign(row.style, {
    display: "flex",
    flexDirection: stacked ? "column" : "row",
    gap: `${spacing.sm}px`,
    marginTop: `${spacing.xxl}px`,
  });
  const nodes = ordered.map((button) => {
    const node = document.createElement("button");
    node.type = "button";
    node.textContent = button.label;
    if (button.testID) node.dataset.testid = button.testID;
    const [fill, ink] =
      button.tone === "cancel"
        ? [look.cancel, look.onCancel]
        : button.tone === "destructive"
          ? [colors.tone.critical.bg, colors.tone.critical.fg]
          : [look.accent, look.onAccent];
    Object.assign(node.style, {
      flex: stacked ? "none" : "1 1 0",
      minHeight: `${touch.comfortable}px`,
      padding: `${spacing.sm}px ${spacing.lg}px`,
      border: "none",
      borderRadius: `${look.buttonRadius}px`,
      font: `${fontSize.body}px ${look.semibold}`,
      backgroundColor: fill,
      color: ink,
      cursor: "pointer",
    });
    node.addEventListener("click", () => press(button));
    row.append(node);
    return node;
  });
  dialog.append(row);

  addStyles();
  document.body.append(dialog);
  dialog.showModal();
  // Cancel first, so a stray Enter never confirms.
  if (content) content.focus();
  else nodes[escape ? ordered.indexOf(escape) : 0]?.focus();
  return { dialog, buttons: nodes, close };
}
