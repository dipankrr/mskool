import { Redirect } from "expo-router";

import { FamilyProfilePreview } from "../family/screens/profile/preview";

/**
 * Dev-only: `mskool://family-profile-preview?case=` shows Profile and
 * Notifications on sample data. Release builds redirect home.
 */
export default function FamilyProfilePreviewRoute() {
  if (!__DEV__) return <Redirect href="/" />;
  return <FamilyProfilePreview />;
}
