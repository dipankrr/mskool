import { router } from "expo-router";
import type { Href } from "expo-router";
import { useTranslation } from "react-i18next";

import { useMe } from "../../../hooks/use-me";
import { usePushPrompt } from "../../../hooks/use-push";
import { trpc } from "../../../lib/trpc";
import { childClass, useFamilyChild } from "../../child-context";
import type { FamilyChild } from "../../child-context";
import { FBox, FSkeleton, FSkyError, FSkyHead, FSkyScreen } from "../../ui";
import { SignOutButton } from "../sign-out";
import { ProfileView } from "./view";
import type { ProfileChild } from "./view";

/** Profile: the child on the ID card, the school, the other children, and this login. */
export function FamilyProfile() {
  const { t } = useTranslation("family");
  const { child, children, select, query } = useFamilyChild();
  const { session } = useMe();
  const push = usePushPrompt();
  const studentId = child?.studentId ?? "";
  // The card opens on what the app already has; these fill in when they arrive.
  const details = trpc.portal.children.details.useQuery({ studentId }, { enabled: studentId.length > 0, staleTime: 5 * 60_000 });
  const back = () => (router.canGoBack() ? router.back() : router.replace("/family/home"));

  if (!child) {
    return (
      <FSkyScreen testID="family-profile" hue="blue" top={<FSkyHead testID="profile-back" title={t("profile.title")} onBack={back} />}>
        {query.isError ? (
          <>
            <FSkyError cause={query.error} onRetry={() => void query.refetch()} />
            <SignOutButton cause={query.error} />
          </>
        ) : (
          <FBox style={{ padding: 18 }}>
            <FSkeleton onSky height={300} radius="lg" />
          </FBox>
        )}
      </FSkyScreen>
    );
  }

  const person = (c: FamilyChild): ProfileChild => ({ studentId: c.studentId, name: c.name, firstName: c.firstName, photo: c.photo?.url ?? null, thumb: c.photo?.thumbUrl ?? c.photo?.url ?? null, className: childClass(t, c) });
  return (
    <ProfileView
      child={person(child)}
      rollNumber={child.rollNumber}
      session={child.academicYear.name}
      school={{ name: child.schoolName, logo: child.schoolLogo }}
      details={details.data ?? null}
      loading={details.isPending}
      others={children.filter((c) => c.studentId !== child.studentId).map(person)}
      login={session?.user.username ?? null}
      alertsOff={push.off}
      onAlerts={() => (push.blocked ? push.openSettings() : void push.turnOn())}
      onSwitch={select}
      onAdd={() => router.push("/family/add-child" as Href)}
      onNotices={() => router.push("/family/notices" as Href)}
      onBack={back}
      onRefresh={() => void Promise.all([query.refetch(), details.refetch()])}
      refreshing={query.isRefetching || details.isRefetching}
    />
  );
}
