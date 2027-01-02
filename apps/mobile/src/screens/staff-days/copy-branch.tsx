import { branchTitle } from "@repo/contracts/branch-name";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { useActiveContext } from "../../hooks/use-active-context";
import { spacing } from "../../theme/tokens";
import { staffDaysCopy as c } from "./copy";
import { useSave } from "./data";
import { Big, Hint, Option, Refusal, Sheet, SmallButton } from "./ui";

const t = c.copyBranch;

/** Copy rules from another branch. Not there at all when no other branch has anything to copy. */
export function CopyBranch({ branches, body, onCopy }: { branches: readonly { id: string; name: string }[] | undefined; body: string; onCopy: (fromSchoolId: string) => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  if (!branches?.length) return null;
  return (
    <View style={styles.row}>
      <SmallButton title={t.title} onPress={() => setOpen(true)} testID="copy-branch" />
      {open ? <CopySheet branches={branches} body={body} onCopy={onCopy} onClose={() => setOpen(false)} /> : null}
    </View>
  );
}

function CopySheet({ branches, body, onCopy, onClose }: { branches: readonly { id: string; name: string }[]; body: string; onCopy: (fromSchoolId: string) => Promise<unknown>; onClose: () => void }) {
  const { branches: mine } = useActiveContext();
  const [from, setFrom] = useState(branches[0]!.id);
  const { pending, error, save } = useSave(onClose);
  return (
    <Sheet
      title={t.title}
      onClose={onClose}
      locked={pending}
      testID="copy-branch-sheet"
      footer={
        <>
          <Big title={t.go} loading={pending} onPress={() => void save(() => onCopy(from))} testID="copy-branch-go" />
          <Big title={c.cancel} tone="plain" disabled={pending} onPress={onClose} />
        </>
      }
    >
      <Hint>{body}</Hint>
      <View style={styles.options}>
        {branches.map((b) => (
          <Option key={b.id} title={branchTitle(mine, b.id) || b.name} on={b.id === from} disabled={pending} onPress={() => setFrom(b.id)} testID={`copy-from-${b.id}`} />
        ))}
      </View>
      <Refusal text={error} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", marginTop: spacing.md },
  options: { gap: spacing.sm, marginTop: spacing.md },
});
