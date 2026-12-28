import { useState } from "react";
import { useLocalSearchParams } from "expo-router";

import "../../i18n";
import { FamilyThemeProvider } from "../../theme";
import { PushOffCard } from "../notifications/prompt";
import { NotificationsView } from "../notifications/view";
import type { InboxItem } from "../notifications/view";
import { AddChildView } from "../add-child";
import { HomeAlone } from "../home";
import { ProfileView } from "./view";
import type { Details, ProfileChild } from "./view";

/**
 * Dev-only: Profile and Notifications on sample data.
 * `?case=` profile, siblings, bare, long, loading, inbox, seen, inbox-many, inbox-empty, inbox-loading,
 * add, no-children, no-connection.
 */
export function FamilyProfilePreview() {
  const { case: name = "profile" } = useLocalSearchParams<{ case?: string }>();
  if (name === "add") return <FamilyThemeProvider><AddChildView onRedeem={async () => 1} onBack={noop} /></FamilyThemeProvider>;
  if (name.startsWith("no-")) return <FamilyThemeProvider><HomeAlone night={false} space={40} error={name === "no-children" ? null : new Error("offline")} onRetry={noop} onAdd={noop} /></FamilyThemeProvider>;
  return <FamilyThemeProvider>{name.startsWith("inbox") || name === "seen" ? <Inbox key={name} name={name} /> : <Profile key={name} name={name} />}</FamilyThemeProvider>;
}

const noop = () => undefined;
const face = (n: number) => `https://i.pravatar.cc/300?img=${n}`;
const ADITI: ProfileChild = { studentId: "1", name: "Aditi Sharma", firstName: "Aditi", photo: face(5), thumb: face(5), className: "Class 7 B" };
const ROHAN: ProfileChild = { studentId: "2", name: "Rohan Sharma", firstName: "Rohan", photo: null, thumb: null, className: "Class 3 A" };
const LONG: ProfileChild = { studentId: "3", name: "Aishwaryalakshmi Venkataraman Subramaniam", firstName: "Aishwaryalakshmi", photo: null, thumb: null, className: "Class 11 Commerce B" };
const DETAILS: Details = {
  admissionNumber: "SPS-2041",
  dateOfBirth: "2014-08-12",
  bloodGroup: "O+",
  classTeacher: { name: "Ms Roy", photo: { id: "t", url: face(9), thumbUrl: face(9) } as never },
  school: { phone: "033 2456 7890", address: "14 Lake Road, Kolkata 700029" },
};

function Profile({ name }: { name: string }) {
  const [id, setId] = useState(name === "long" ? "3" : "1");
  const all = name === "siblings" ? [ADITI, ROHAN] : name === "long" ? [LONG, ROHAN] : [ADITI];
  const child = all.find((c) => c.studentId === id) ?? ADITI;
  const bare = name === "bare";
  return (
    <ProfileView
      child={bare ? { ...ADITI, photo: null, thumb: null } : child}
      rollNumber={bare ? null : "12"}
      session="2026-27"
      school={{ name: name === "long" ? "Sri Ramakrishna Vidyamandir Higher Secondary School" : "Sunrise Public School", logo: null }}
      details={name === "loading" ? null : bare ? { ...DETAILS, bloodGroup: null, classTeacher: null, school: { phone: null, address: null } } : DETAILS}
      loading={name === "loading"}
      others={all.filter((c) => c !== child)}
      login="9800012345"
      alertsOff={name === "siblings"}
      onAlerts={noop}
      onSwitch={setId}
      onAdd={noop}
      onNotices={noop}
      onBack={noop}
    />
  );
}

const NOW = new Date(2026, 11, 17, 18, 30);
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();
const row = (id: string, category: string, title: string, body: string, updatedAt: string, studentId = "1") => ({ id, category, title, body, updatedAt, studentId, firstName: "Aditi", link: "/family/home" }) as unknown as InboxItem;
const ITEMS = [
  row("1", "results", "Aditi's Unit test 2 result is out", "Open the app to see it.", at(17, 18, 5)),
  row("2", "homework", "2 new homework for Aditi", "Revise chapter 4, Lesson 6 quiz", at(17, 14, 10)),
  row("3", "attendance", "Rohan was marked absent today", "Marked absent on 17 Dec. Contact the school if this is wrong.", at(17, 9, 20), "2"),
  row("4", "homework", "Aditi's homework is checked", "Exercise 4.1", at(16, 16, 40)),
  row("5", "fees", "Payment received for Rohan", "The school has recorded your fee payment. Open to see the receipt.", at(16, 11, 5), "2"),
  row("6", "school", "School closed on 25 Dec", "Christmas.", at(14, 10)),
  row("7", "attendance", "Aditi came late today", "Marked late on 14 Dec.", at(14, 8, 30)),
];

function Inbox({ name }: { name: string }) {
  return (
    <NotificationsView
      items={name === "inbox-loading" ? null : name === "inbox-empty" ? [] : ITEMS}
      seenAt={name === "seen" ? at(17, 18, 20) : at(16, 20)}
      now={NOW}
      faces={name === "inbox-many" ? new Map([ADITI, ROHAN].map((c) => [c.studentId, { name: c.name, photo: c.thumb }])) : null}
      notice={name === "seen" ? <PushOffCard onSettings={noop} /> : null}
      onNotices={noop}
      failed={null}
      more={null}
      onMore={noop}
      onOpen={noop}
      onRetry={noop}
      onBack={noop}
    />
  );
}
