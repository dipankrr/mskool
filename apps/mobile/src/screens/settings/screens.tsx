import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { router, type Href } from "expo-router";

import { AppIcon } from "../../components/app-icon";
import { SchoolLogo } from "../../components/school-logo";
import { useActiveBranchName, useActiveContext, useActiveOrganizationName } from "../../hooks/use-active-context";
import { useMe } from "../../hooks/use-me";
import { usePermissions } from "../../hooks/use-permissions";
import { logout } from "../../lib/auth";
import { thrownMessage } from "../../lib/errors";
import { roleLabel } from "../../lib/labels";
import { trpc } from "../../lib/trpc";
import { colors } from "../../theme/brand-admin";
import { fontFamily, fontSize, spacing } from "../../theme/tokens";
import { WHITE, BAND_MUTED, BAND_WASH, FAINT, HUE, INDEX, SECTIONS, TRY, searchIndex, sectionTitle, type IndexRow, type SectionId } from "./look";
import { Card, Dot, GroupHead, NeedCard, SettingsScreen, Tile, type Need } from "./parts";
import { SECTION_BODY, schoolRule } from "./sections";
import { ChoiceSheet, SaveButton } from "./sheets";

const SECTION_ICON = Object.fromEntries(SECTIONS.map((s) => [s.id, s.icon])) as Record<string, (typeof SECTIONS)[number]["icon"]>;

function openRow(row: Pick<IndexRow, "id" | "section">) {
  router.push(`/settings/${row.section}?row=${row.id}` as Href);
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

/** What a school has left half done: the amber card on the home. */
function useNeeds(): Need[] {
  const { organizationId, schoolId, branches } = useActiveContext();
  const { has } = usePermissions();
  const school = branches.find((b) => b.id === schoolId);
  const scope = { organizationId: organizationId ?? "", schoolId: schoolId ?? "" };
  const on = Boolean(organizationId && schoolId);
  const rules = trpc.fees.structure.listLateFeeRules.useQuery(scope, { enabled: on && has("fee_structure:update") });
  const staff = trpc.staffAttendance.settings.page.useQuery(scope, { enabled: on && has("staff_attendance:manage"), retry: false });
  const needs: Need[] = [];
  if (school && !school.logo && has("school:update")) needs.push({ id: "logo", label: "School logo", value: "Not added", onPress: () => openRow({ id: "logo", section: "school" }) });
  if (rules.data && !schoolRule(rules.data as Parameters<typeof schoolRule>[0])) needs.push({ id: "lateFee", label: "Late fee", value: "Not set", onPress: () => openRow({ id: "lateFee", section: "fees" }) });
  if (staff.data && staff.data.checkIn.way !== "off" && !staff.data.checkIn.place) needs.push({ id: "place", label: "School location", value: "Not set", onPress: () => openRow({ id: "place", section: "staff" }) });
  return needs;
}

/** The sections a caller can open: the same reads each section asks for. */
function useShown() {
  const { has } = usePermissions();
  const any = (...p: string[]) => p.some(has);
  return SECTIONS.filter((s) => {
    switch (s.id) {
      case "attendance":
        return has("attendance:read");
      case "fees":
        return has("fee_structure:read");
      case "exams":
        return has("exam:read");
      case "print":
        return any("id_card:manage", "report_card:read");
      case "staff":
        return any("staff_attendance:read", "staff:read", "role_permission:read");
      case "payroll":
        return has("payroll:read");
      case "notif":
        return any("school_settings:update", "public_site:read");
      default:
        return has("school:read");
    }
  });
}

/* ---------------------------------- home ---------------------------------- */

export function SettingsHomeScreen() {
  const { me } = useMe();
  const { organizationId } = useActiveContext();
  const school = useActiveOrganizationName();
  const branch = useActiveBranchName();
  const { schoolId, branches, select } = useActiveContext();
  const [picking, setPicking] = useState(false);
  const here = branches.find((b) => b.id === schoolId);
  const many = branches.length > 1;
  const needs = useNeeds();
  const shown = useShown();
  const name = me?.user.name ?? "";
  const membership = me?.memberships.find((m) => m.organization.id === organizationId) ?? null;
  const roles = Array.from(new Set(membership?.roleTypes ?? [])).map(roleLabel);
  const warnSections = new Set(needs.map((n) => INDEX.find((r) => r.id === n.id)?.section));
  return (
    <SettingsScreen
      title="Settings"
      big
      testID="settings-home"
      band={
        <>
          <View style={styles.schl}>
            <SchoolLogo
              logo={here?.logo}
              size={40}
              radius={11}
              fallback={
                <View style={styles.cr}>
                  <AppIcon name="school" size={16} color={WHITE} />
                </View>
              }
            />
            <View style={styles.grow}>
              <Text style={styles.schlName} numberOfLines={1}>
                {school ?? ""}
              </Text>
              {branch ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={many ? `${branch}. Switch branch` : branch}
                  disabled={!many}
                  hitSlop={9}
                  onPress={() => setPicking(true)}
                  style={({ pressed }) => [styles.bpill, pressed ? styles.pressed : null]}
                  testID="settings-branch"
                >
                  <View style={styles.bdot} />
                  <Text style={styles.bpillText} numberOfLines={1}>
                    {branch}
                  </Text>
                  {many ? <AppIcon name="chevronDown" size={14} color={WHITE} /> : null}
                </Pressable>
              ) : null}
            </View>
          </View>
          <Pressable accessibilityRole="search" onPress={() => router.push("/settings/search" as Href)} style={styles.find} testID="settings-find">
            <AppIcon name="search" size={20} color={BAND_MUTED} />
            <Text style={styles.findText}>Search settings</Text>
          </Pressable>
        </>
      }
    >
      {picking && organizationId && schoolId ? (
        <ChoiceSheet
          title="Switch branch"
          line="The whole app moves to this branch, not just Settings."
          choices={branches.map((b) => ({ value: b.id, label: b.name, sub: [b.code, b.city].filter(Boolean).join(" · ") || undefined }))}
          current={schoolId}
          onPick={async (id) => select(organizationId, id)}
          onClose={() => setPicking(false)}
          testID="sheet-branch"
        />
      ) : null}
      <NeedCard needs={needs} />
      <GroupHead title="Me" />
      <Card>
        <Pressable accessibilityRole="button" onPress={() => router.push("/settings/me" as Href)} style={({ pressed }) => [styles.me, pressed ? styles.pressed : null]} testID="settings-me">
          <View style={styles.av}>
            <Text style={styles.avText}>{initials(name)}</Text>
          </View>
          <View style={styles.grow}>
            <Text style={styles.meName} numberOfLines={1}>
              {name}
            </Text>
            <Text style={styles.meSub} numberOfLines={1}>
              {roles.length ? roles.join(" · ") : "Password, profile, this phone"}
            </Text>
          </View>
          <AppIcon name="chevronRight" size={18} color={FAINT} />
        </Pressable>
      </Card>
      <GroupHead title="School" />
      <Card>
        {shown.map((s, i) => (
          <Pressable
            key={s.id}
            accessibilityRole="button"
            onPress={() => router.push(`/settings/${s.id}` as Href)}
            style={({ pressed }) => [styles.r, i > 0 ? styles.rule : null, pressed ? styles.pressed : null]}
            testID={`settings-section-${s.id}`}
          >
            <Tile icon={s.icon} hue={HUE[s.id]} />
            <View style={styles.grow}>
              <Text style={styles.n}>{s.title}</Text>
              <Text style={styles.s} numberOfLines={1}>
                {s.sum}
              </Text>
            </View>
            {warnSections.has(s.id) ? <Dot /> : null}
            <AppIcon name="chevronRight" size={18} color={FAINT} />
          </Pressable>
        ))}
      </Card>
      <Text style={styles.ver}>{school ? `mskool · ${school}` : "mskool"}</Text>
    </SettingsScreen>
  );
}

/* --------------------------------- section -------------------------------- */

export function SettingsSectionScreen({ id, row }: { id: string; row?: string | null }) {
  const sid = (id in SECTION_BODY ? id : "school") as SectionId;
  const { me } = useMe();
  const { organizationId } = useActiveContext();
  const [leaving, setLeaving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const name = me?.user.name ?? "";
  const membership = me?.memberships.find((m) => m.organization.id === organizationId) ?? null;
  const roles = Array.from(new Set(membership?.roleTypes ?? [])).map(roleLabel);
  const signOut = () => {
    setLeaving(true);
    setFailed(null);
    logout().catch((error: unknown) => {
      // The session is still live on the server: say so, never pretend.
      setLeaving(false);
      setFailed(thrownMessage(error));
    });
  };
  return (
    <SettingsScreen
      title={sectionTitle(sid)}
      flashId={row ?? null}
      testID={`settings-${sid}`}
      band={
        sid === "me" ? (
          <View style={styles.meBand}>
            <View style={[styles.av, styles.avBig]}>
              <Text style={[styles.avText, styles.avBigText]}>{initials(name)}</Text>
            </View>
            <View style={styles.grow}>
              <Text style={styles.meBandName} numberOfLines={1}>
                {name}
              </Text>
              {roles.length ? (
                <Text style={styles.meBandSub} numberOfLines={2}>
                  {roles.join(" · ")}
                </Text>
              ) : null}
            </View>
          </View>
        ) : undefined
      }
    >
      {SECTION_BODY[sid]()}
      {sid === "me" ? (
        <View style={styles.out}>
          <SaveButton tone="red" label="Sign out" busy={leaving} onPress={signOut} testID="settings-sign-out" />
          {failed ? <Text style={styles.outErr}>{failed}</Text> : null}
        </View>
      ) : null}
      <View style={styles.tail} />
    </SettingsScreen>
  );
}

/* --------------------------------- search --------------------------------- */

export function SettingsSearchScreen() {
  const [q, setQ] = useState("");
  const hits = useMemo(() => searchIndex(q), [q]);
  const typed = q.trim().length > 0;
  return (
    <SettingsScreen
      title="Search settings"
      testID="settings-search"
      band={
        <View style={styles.find}>
          <AppIcon name="search" size={20} color={BAND_MUTED} />
          <TextInput
            autoFocus
            value={q}
            onChangeText={setQ}
            placeholder="Late fee, logo, holidays…"
            placeholderTextColor="rgba(255,255,255,0.8)"
            style={styles.findInput}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            testID="settings-search-input"
          />
          {q ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Clear" onPress={() => setQ("")} style={styles.clr} testID="settings-search-clear">
              <AppIcon name="closeCircle" size={20} color={WHITE} />
            </Pressable>
          ) : null}
        </View>
      }
    >
      {!typed ? (
        <>
          <GroupHead title="Try" />
          <View style={styles.chips}>
            {TRY.map((t) => (
              <Pressable key={t} accessibilityRole="button" onPress={() => setQ(t)} style={styles.chip} testID={`settings-try-${t}`}>
                <Text style={styles.chipText}>{t}</Text>
              </Pressable>
            ))}
          </View>
        </>
      ) : hits.length ? (
        <>
          <GroupHead title={`${hits.length} setting${hits.length > 1 ? "s" : ""}`} />
          <Card>
            {hits.map((h, i) => (
              <Pressable
                key={h.id}
                accessibilityRole="button"
                onPress={() => openRow(h)}
                style={({ pressed }) => [styles.r, i > 0 ? styles.rule : null, pressed ? styles.pressed : null]}
                testID={`settings-hit-${h.id}`}
              >
                <Tile small icon={h.section === "me" ? "person" : SECTION_ICON[h.section]!} hue={HUE[h.section]} />
                <View style={styles.grow}>
                  <Text style={styles.n}>{h.label}</Text>
                  <Text style={styles.path} numberOfLines={1}>
                    {sectionTitle(h.section) + (h.group ? ` · ${h.group}` : "")}
                  </Text>
                </View>
                <AppIcon name="chevronRight" size={18} color={FAINT} />
              </Pressable>
            ))}
          </Card>
        </>
      ) : (
        <View style={styles.none}>
          <Text style={styles.noneB}>{`Nothing called “${q.trim()}”`}</Text>
          <Text style={styles.noneT}>Try a shorter word, like “fee” or “late”.</Text>
        </View>
      )}
      <View style={styles.tail} />
    </SettingsScreen>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.7 },
  schl: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 2, marginBottom: 12 },
  cr: { width: 34, height: 34, borderRadius: 10, backgroundColor: BAND_WASH, alignItems: "center", justifyContent: "center" },
  schlName: { color: WHITE, fontFamily: fontFamily.semibold, fontSize: fontSize.body },
  bpill: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 5, height: 26, paddingHorizontal: 10, borderRadius: 99, backgroundColor: "rgba(255,255,255,0.14)", marginTop: 2, maxWidth: "100%" },
  bdot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#7EE2AE" },
  bpillText: { flexShrink: 1, color: WHITE, fontFamily: fontFamily.medium, fontSize: fontSize.fine },
  find: { height: 44, borderRadius: 14, backgroundColor: BAND_WASH, flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 14, paddingRight: 4 },
  findText: { color: "rgba(255,255,255,0.85)", fontFamily: fontFamily.regular, fontSize: fontSize.callout },
  findInput: { flex: 1, minWidth: 0, height: 44, outlineStyle: "solid", outlineWidth: 0, color: WHITE, fontFamily: fontFamily.regular, fontSize: fontSize.callout },
  clr: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  me: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, paddingLeft: 14, paddingRight: 12 },
  av: { width: 46, height: 46, borderRadius: 23, backgroundColor: "#DCEFE3", alignItems: "center", justifyContent: "center" },
  avText: { color: "#0B5C33", fontFamily: fontFamily.semibold, fontSize: fontSize.callout },
  meName: { fontFamily: fontFamily.semibold, fontSize: fontSize.callout, color: colors.ink },
  meSub: { fontFamily: fontFamily.regular, fontSize: fontSize.fine, color: colors.muted },
  r: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 9, paddingLeft: spacing.lg, paddingRight: 12 },
  rule: { borderTopWidth: 1, borderTopColor: "#E6E9EE" },
  n: { fontFamily: fontFamily.semibold, fontSize: fontSize.body, color: colors.ink, lineHeight: 19 },
  s: { fontFamily: fontFamily.regular, fontSize: fontSize.fine, color: colors.muted, marginTop: 1 },
  path: { fontFamily: fontFamily.regular, fontSize: 12.5, color: colors.muted },
  ver: { textAlign: "center", fontFamily: fontFamily.regular, fontSize: fontSize.caption, color: FAINT, paddingTop: 22, paddingBottom: 6 },
  tail: { height: 20 },
  meBand: { flexDirection: "row", alignItems: "center", gap: 14, marginTop: 6 },
  avBig: { width: 58, height: 58, borderRadius: 29, backgroundColor: "rgba(255,255,255,0.18)" },
  avBigText: { color: WHITE, fontSize: fontSize.title },
  meBandName: { color: WHITE, fontFamily: fontFamily.semibold, fontSize: 18 },
  meBandSub: { color: BAND_MUTED, fontFamily: fontFamily.regular, fontSize: fontSize.small, marginTop: 2 },
  out: { marginTop: 22, marginHorizontal: spacing.lg },
  outErr: { marginTop: 8, color: "#B42318", fontFamily: fontFamily.medium, fontSize: fontSize.fine, textAlign: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: spacing.lg, paddingTop: 4 },
  chip: { height: 36, paddingHorizontal: 14, borderRadius: 99, backgroundColor: WHITE, borderWidth: 1, borderColor: "#E6E9EE", justifyContent: "center" },
  chipText: { fontFamily: fontFamily.medium, fontSize: fontSize.small, color: colors.ink },
  none: { paddingVertical: 40, paddingHorizontal: 30, alignItems: "center" },
  noneB: { fontFamily: fontFamily.semibold, fontSize: fontSize.callout, color: colors.ink, marginBottom: 4, textAlign: "center" },
  noneT: { fontFamily: fontFamily.regular, fontSize: fontSize.body, color: colors.muted, textAlign: "center" },
});
