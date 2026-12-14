import { Platform } from "react-native";
import type { ViewStyle } from "react-native";

/**
 * A CSS gradient behind a view. Phones take it under React Native's own
 * experimental name, which a browser ignores, leaving white words on a pale page.
 */
export const gradient = (css: string): ViewStyle =>
  Platform.OS === "web" ? ({ backgroundImage: css } as ViewStyle) : { experimental_backgroundImage: css };
