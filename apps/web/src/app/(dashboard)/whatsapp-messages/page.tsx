import { Suspense } from "react";

import { WhatsappMessagesPage } from "@/features/settings/desk/whatsapp-messages-page";

export default function Route() {
  return (
    <Suspense>
      <WhatsappMessagesPage />
    </Suspense>
  );
}
