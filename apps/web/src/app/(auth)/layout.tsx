import type { ReactNode } from "react";

import { LanguageGate } from "@/components/language-gate";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return <LanguageGate>{children}</LanguageGate>;
}
