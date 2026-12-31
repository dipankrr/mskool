import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { toFriendlyError } from "../../lib/errors";
import { useFamilyTheme } from "../theme";
import { FBox } from "./f-box";
import { FMascot } from "./f-mascot";
import { FSkyButton } from "./f-sky-button";
import { useFailedBody } from "./f-states";
import { FText } from "./f-text";

/** A card with nothing in it yet: Bookie, a short title, one plain line, maybe a button. */
export function FSkyEmpty({
  title,
  body,
  action,
  onAction,
  testID,
}: {
  title: string;
  body?: string;
  action?: string;
  onAction?: () => void;
  testID?: string;
}) {
  const { sky } = useFamilyTheme();
  return (
    <FBox testID={testID} style={styles.box}>
      <FMascot size={76} mood="calm" />
      <View style={styles.text}>
        <FText variant="skyHeading" tint={sky.ink} align="center">
          {title}
        </FText>
        {body ? (
          <FText variant="skyNote" tint={sky.soft} align="center">
            {body}
          </FText>
        ) : null}
      </View>
      {action && onAction ? <FSkyButton look="soft" fit label={action} onPress={onAction} /> : null}
    </FBox>
  );
}

/** A load failed with nothing saved: Try again, or a calm line when the thing is gone. */
export function FSkyError({ cause, onRetry, testID }: { cause?: unknown; onRetry: () => void; testID?: string }) {
  const { t } = useTranslation();
  const failedBody = useFailedBody();
  if (cause !== undefined && toFriendlyError(cause).kind === "notFound") {
    return <FSkyEmpty testID={testID} title={t("gone.title")} body={t("gone.body")} />;
  }
  return <FSkyEmpty testID={testID} title={t("error.title")} body={failedBody} action={t("retry")} onAction={onRetry} />;
}

const styles = StyleSheet.create({
  box: { alignItems: "center", gap: 16, paddingVertical: 30, paddingHorizontal: 24 },
  text: { gap: 4 },
});
