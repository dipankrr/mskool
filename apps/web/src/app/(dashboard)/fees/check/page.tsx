import { CheckPage } from "@/features/fees/desk/check/check-page";
import { FeesGate } from "@/features/fees/desk/fees-gate";

/** Quiet problems that lose the school money. */
export default function FeesCheckRoute() {
  return (
    <FeesGate permission="fee_structure:read">
      <CheckPage />
    </FeesGate>
  );
}
