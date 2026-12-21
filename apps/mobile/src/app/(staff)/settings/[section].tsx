import { useLocalSearchParams } from "expo-router";

import { SettingsSectionScreen } from "../../../screens/settings/screens";

/** Thin route (ADR-098): one section, `?row=` lights the row a search found. */
export default function Route() {
  const { section, row } = useLocalSearchParams<{ section: string; row?: string }>();
  return <SettingsSectionScreen key={`${section}|${row ?? ""}`} id={section} row={row ?? null} />;
}
