import { useState } from "react";
import { router } from "expo-router";
import { isTRPCClientError } from "@trpc/client";
import { useTranslation } from "react-i18next";

import { trpc } from "../../lib/trpc";
import { TickStamp } from "../art/fees";
import { Envelope } from "../art/home";
import { useFamilyChild } from "../child-context";
import { FCodeBoxes } from "../ui";
import { AuthFrame } from "./auth/frame";

/**
 * A child added after the parent joined (ADR-097): the school sends a new
 * code, and the signed-in parent enters it here. The password is untouched.
 */
export function FamilyAddChild() {
  const { query } = useFamilyChild();
  const redeem = trpc.portalAccess.redeemCode.useMutation();
  return (
    <AddChildView
      onRedeem={async (code) => {
        const out = await redeem.mutateAsync({ code });
        await query.refetch();
        return out.added;
      }}
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/family/home"))}
    />
  );
}

/** Uses the code and answers with how many children it brought. */
export function AddChildView({ onRedeem, onBack: back }: { onRedeem: (code: string) => Promise<number>; onBack: () => void }) {
  const { t } = useTranslation("family");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** How many children the code brought; null until it has been used. */
  const [added, setAdded] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (busy) return;
    if (code.length !== 6) return setError(t("addChild.invalid"));
    setError(null);
    setBusy(true);
    try {
      setAdded(await onRedeem(code));
    } catch (cause) {
      const known = isTRPCClientError(cause) && cause.data?.code === "BAD_REQUEST";
      setError(known ? t("addChild.mismatch") : t("addChild.network"));
    } finally {
      setBusy(false);
    }
  }

  if (added !== null) {
    return (
      <AuthFrame
        id="done"
        testID="add-child-done"
        hue="green"
        title={t(added > 0 ? "addChild.doneTitle" : "addChild.alreadyTitle")}
        note={added > 0 ? t("addChild.added", { count: added }) : t("addChild.already")}
        art={<TickStamp size={92} />}
        action={t("addChild.done")}
        onAction={back}
      />
    );
  }
  return (
    <AuthFrame id="code" testID="add-child" title={t("addChild.heading")} note={t("addChild.body")} art={<Envelope width={104} />} busy={busy} onBack={back} action={t("addChild.action")} onAction={() => void submit()}>
      <FCodeBoxes
        testID="add-child-code"
        label={t("addChild.codeLabel")}
        error={error}
        value={code}
        onChange={(value) => {
          setCode(value);
          if (error) setError(null);
        }}
        onDone={() => void submit()}
        editable={!busy}
      />
    </AuthFrame>
  );
}
