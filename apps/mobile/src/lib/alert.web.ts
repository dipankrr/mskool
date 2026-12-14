import type { AlertButton } from "react-native";

import { copy } from "./copy";
import { openWebDialog } from "./web-dialog";

/** The same call as React Native's `Alert.alert`, as a browser dialog. */
export const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[]): void {
    const shown = buttons?.length ? buttons : [{ text: copy.common.ok }];
    openWebDialog({
      title,
      message,
      buttons: shown.map((button) => ({
        label: button.text ?? copy.common.ok,
        tone: button.style,
        onPress: () => button.onPress?.(),
      })),
    });
  },
};
