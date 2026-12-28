import { Text } from "react-native";
import type { StyleProp, TextProps, TextStyle } from "react-native";

import { useFamilyTheme } from "../theme";
import type { Tone, TypeVariant } from "../theme";
import { useFit } from "./use-fit";

export type TextColor = "ink" | "inkSoft" | "muted" | "faint" | "onAccent" | "highlight" | Tone;

const NUMERIC: TypeVariant[] = ["number", "numberHero"];

/**
 * The one way family text renders. Screens pick a `variant` and a `color`
 * role; size, weight, font file, line height and tracking all come from the
 * theme for the current language's script.
 */
export function FText({
  variant = "body",
  color = "ink",
  align,
  tint,
  tabular = false,
  style,
  children,
  ...rest
}: Omit<TextProps, "style"> & {
  variant?: TypeVariant;
  color?: TextColor;
  align?: "auto" | "left" | "center" | "right";
  /** For kit components only: a colour taken from their own theme block. */
  tint?: string;
  /** Figures of one width, for amounts and marks that stand in a column. */
  tabular?: boolean;
  /** Layout only (margins, flex). Never colours or sizes. */
  style?: StyleProp<TextStyle>;
}) {
  const theme = useFamilyTheme();
  const fitted = useFit(rest.adjustsFontSizeToFit === true && rest.numberOfLines === 1, theme.type[variant].size, rest.minimumFontScale ?? 0.6);
  const fg =
    tint ??
    (color in theme.tone
      ? theme.tone[color as Tone].fg
      : theme.color[color as Exclude<TextColor, Tone>]);
  return (
    <Text
      ref={fitted}
      {...rest}
      style={[
        theme.text(variant),
        { color: fg, textAlign: align },
        tabular || NUMERIC.includes(variant) ? { fontVariant: ["tabular-nums"] } : null,
        style,
      ]}
    >
      {children}
    </Text>
  );
}
