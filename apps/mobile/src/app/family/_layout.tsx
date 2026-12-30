import { useEffect } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Redirect, Stack } from "expo-router";

import { loadSavedLanguage } from "../../family/i18n";
import { FamilyChildProvider } from "../../family/child-context";
import { FamilyThemeProvider, useFamilyTheme } from "../../family/theme";
import { useMe } from "../../hooks/use-me";
import { setWebDialogLook } from "../../lib/web-dialog";

/**
 * Family shell guard: a signed-in login that owns at least one child. Other
 * sessions route to their own entry. Guards are navigation only; every
 * family read checks ownership on the server.
 */
export default function FamilyLayout() {
  const { session, sessionPending, isFamily, mustChangePassword, isFetched } = useMe();

  useEffect(() => {
    void loadSavedLanguage();
  }, []);

  if (sessionPending || (session && !isFetched)) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }
  if (!session) return <Redirect href="/login" />;
  if (mustChangePassword) return <Redirect href="/change-password" />;
  if (!isFamily) return <Redirect href="/" />;

  return (
    <FamilyThemeProvider>
      <FamilyChildProvider>
        <FamilyStack />
      </FamilyChildProvider>
    </FamilyThemeProvider>
  );
}

function FamilyStack() {
  const { color, sky, font } = useFamilyTheme();
  useEffect(
    () =>
      setWebDialogLook({
        accent: sky.button.blue.bg,
        onAccent: sky.button.blue.fg,
        cancel: sky.button.soft.bg,
        onCancel: sky.button.soft.fg,
        ink: sky.ink,
        muted: sky.soft,
        buttonRadius: sky.button.radius,
        bold: font("skyBold"),
        semibold: font("skySemibold"),
        regular: font("skyRegular"),
      }),
    [sky, font],
  );
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.canvas } }}>
      {/* From the board its paper has already grown into the page; from anywhere else it slides in as usual. */}
      <Stack.Screen name="notice/[id]" options={({ route }) => ({ animation: (route.params as { lift?: string } | undefined)?.lift ? "none" : "default" })} />
    </Stack>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
