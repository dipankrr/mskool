import { useState } from "react";
import { Linking, StyleSheet } from "react-native";
import { useTranslation } from "react-i18next";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { Alert } from "../../../lib/alert";
import { Glyph } from "../../art";
import { Enter } from "../../motion";
import { useFamilyTheme } from "../../theme";
import { FAvatar, FBox, FBoxLabel, FSkyHead, FSkyRow, FSkyScreen, FText } from "../../ui";
import { SignOutSheet } from "../sign-out";
import { IdCard } from "./id-card";

export type ProfileChild = { studentId: string; name: string; firstName: string; photo: string | null; thumb: string | null; className: string };
export type Details = inferRouterOutputs<AppRouter>["portal"]["children"]["details"];

const PRIVACY = "https://mskool.in/privacy";
const DELETE_ACCOUNT = "https://mskool.in/delete-account";
/** The sky reaches down behind the upper part of the card. */
const BEHIND_CARD = 250;

export function ProfileView({
  child,
  rollNumber,
  session,
  school,
  details,
  loading,
  others,
  login,
  alertsOff,
  onAlerts,
  onSwitch,
  onAdd,
  onNotices,
  onBack,
  onRefresh,
  refreshing,
}: {
  child: ProfileChild;
  rollNumber: string | null;
  session: string;
  school: { name: string; logo: { id: string; url: string } | null };
  details: Details | null;
  loading: boolean;
  others: readonly ProfileChild[];
  /** The phone number this login signs in with. */
  login: string | null;
  alertsOff: boolean;
  onAlerts: () => void;
  onSwitch: (studentId: string) => void;
  onAdd: () => void;
  onNotices: () => void;
  onBack: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
}) {
  const { t } = useTranslation("family");
  const { sky } = useFamilyTheme();
  const [leaving, setLeaving] = useState(false);
  const right = <Glyph name="right" size={20} weight={2.4} color={sky.zero} />;

  const open = (url: string, name: string, failed: string) => void Linking.openURL(url).catch(() => Alert.alert(name, failed));
  const web = (url: string, name: string) => open(url, name, t("profile.linkFailed", { address: url.replace("https://", "") }));

  const teacher = details?.classTeacher ?? null;
  const phone = details?.school.phone ?? null;
  const address = details?.school.address ?? null;

  return (
    <>
      <FSkyScreen
        testID="family-profile"
        hue="blue"
        under={BEHIND_CARD}
        onRefresh={onRefresh}
        refreshing={refreshing}
        top={<FSkyHead testID="profile-back" title={t("profile.title")} onBack={onBack} />}
      >
        <IdCard key={child.studentId} child={child} rollNumber={rollNumber} session={session} school={school} details={details} loading={loading} />

        <FBoxLabel title={t("profile.school")} />
        <FBox testID="profile-school" style={styles.list}>
          <FSkyRow testID="profile-notices" first icon="notice" color="yellow" title={t("profile.notices")} note={t("profile.noticesNote")} end={right} onPress={onNotices} />
          {teacher || phone || address ? (
            <Enter>
              {teacher ? <FSkyRow title={teacher.name} note={t("profile.classTeacher")} lead={<FAvatar name={teacher.name} photo={teacher.photo?.thumbUrl ?? teacher.photo?.url} size={42} />} /> : null}
              {phone ? (
                <FSkyRow
                  testID="profile-call"
                  icon="call"
                  color="green"
                  title={t("profile.callSchool")}
                  note={phone}
                  end={right}
                  onPress={() => open(`tel:${phone.replace(/[^\d+]/g, "")}`, t("profile.callSchool"), t("profile.callFailed", { phone }))}
                />
              ) : null}
              {address ? <FSkyRow icon="pin" color="red" title={t("profile.findSchool")} note={address} /> : null}
            </Enter>
          ) : null}
        </FBox>

        <FBoxLabel title={t("profile.children")} />
        <FBox testID="profile-children" style={styles.list}>
          {others.map((other, i) => (
            <FSkyRow
              key={other.studentId}
              testID={`profile-child-${other.studentId}`}
              first={i === 0}
              title={other.name}
              note={other.className}
              label={t("profile.switchTo", { name: other.name })}
              lead={<FAvatar name={other.name} photo={other.thumb} size={42} />}
              end={right}
              onPress={() => onSwitch(other.studentId)}
            />
          ))}
          <FSkyRow testID="profile-add-child" first={others.length === 0} icon="plus" title={t("addChild.title")} note={t("addChild.subtitle")} end={right} onPress={onAdd} />
        </FBox>

        <FBoxLabel title={t("profile.account")} />
        <FBox testID="profile-account" style={styles.list}>
          {alertsOff ? (
            <FSkyRow
              testID="profile-alerts"
              first
              icon="bell"
              color="yellow"
              title={t("profile.alerts")}
              note={t("profile.alertsBody")}
              end={
                <FText variant="skyNoteStrong" tint={sky.button.soft.fg}>
                  {t("profile.turnOn")}
                </FText>
              }
              onPress={onAlerts}
            />
          ) : null}
          <FSkyRow testID="legal-privacy" role="link" first={!alertsOff} icon="shield" color="violet" title={t("profile.privacy")} end={right} onPress={() => web(PRIVACY, t("profile.privacy"))} />
          <FSkyRow testID="legal-delete-account" role="link" icon="bin" color="red" title={t("profile.deleteAccount")} end={right} onPress={() => web(DELETE_ACCOUNT, t("profile.deleteAccount"))} />
          <FSkyRow testID="family-sign-out" icon="out" color="blue" title={t("profile.signOut")} note={login ? t("profile.signedInWith", { phone: login.replace(/^(\d{5})(\d{5})$/, "$1 $2") }) : null} onPress={() => setLeaving(true)} />
        </FBox>
      </FSkyScreen>
      <SignOutSheet visible={leaving} onDismiss={() => setLeaving(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  list: { paddingVertical: 4 },
});
