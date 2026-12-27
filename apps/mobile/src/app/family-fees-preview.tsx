import { Redirect } from "expo-router";

import { FamilyFeesPreview } from "../family/screens/fees/preview";

/**
 * Dev-only: `mskool://family-fees-preview?case=late&open=receipt` shows family
 * Fees on sample data. Release builds redirect home.
 */
export default function FamilyFeesPreviewRoute() {
  if (!__DEV__) return <Redirect href="/" />;
  return <FamilyFeesPreview />;
}
