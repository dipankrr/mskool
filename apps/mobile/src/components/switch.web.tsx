import { Switch as WebSwitch } from "react-native";
import type { SwitchProps } from "react-native";

import { colors } from "../theme/brand-admin";

/** Only a browser's switch has a separate colour for the knob when it is on. */
const knob = { activeThumbColor: colors.surface };

export function Switch(props: SwitchProps) {
  return (
    <WebSwitch
      trackColor={{ true: colors.accent, false: colors.grabber }}
      thumbColor={colors.surface}
      {...knob}
      {...props}
    />
  );
}
