import { Suspense } from "react";

import { SettingsSectionPage } from "@/features/settings/hub/pages";

export default async function Route({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  return (
    <Suspense>
      <SettingsSectionPage id={section} />
    </Suspense>
  );
}
