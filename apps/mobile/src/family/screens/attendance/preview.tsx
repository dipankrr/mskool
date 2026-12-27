import { useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";

import "../../i18n";
import type { DayStatus, DayType } from "../../lib/attendance";
import { FamilyThemeProvider } from "../../theme";
import { FAvatar, FTabBarView, useFamilyTabBarSpace } from "../../ui";
import { AttendanceView, firstChoice } from "./view";
import type { Counts, Ranking, SessionAttendance } from "./types";

/**
 * Dev-only: Attendance on the sample session of the design mockup
 * (`student-attendance-v5.html`), so a screenshot can be held against it.
 * `?day=absent|holiday|unmarked` changes today; `?period=term|year`,
 * `?month=2026-11` open that view; `?names=hidden` hides the class list.
 */
export function FamilyAttendancePreview() {
  const params = useLocalSearchParams<Params>();
  return (
    <FamilyThemeProvider>
      <Preview key={JSON.stringify(params)} params={params} />
    </FamilyThemeProvider>
  );
}

type Params = { day?: string; period?: "month" | "term" | "year"; month?: string; names?: string };

const TODAY = "2026-12-17";
type Mark = "x" | "a" | "l" | "v" | "h" | "u";
const range = (month: number, from: number, to: number, mark: Mark, label?: string) =>
  Array.from({ length: to - from + 1 }, (_, i) => [`2026-${String(month).padStart(2, "0")}-${String(from + i).padStart(2, "0")}`, { mark, label }] as const);
const SPECIAL = new Map<string, { mark: Mark; label?: string }>([
  ...range(4, 1, 1, "x"), ...range(4, 3, 3, "x", "Good Friday"), ...range(4, 9, 9, "l"), ...range(4, 14, 15, "x", "Poila Boishakh"), ...range(4, 22, 22, "a"),
  ...range(5, 1, 1, "x", "May Day"), ...range(5, 8, 8, "a"), ...range(5, 17, 31, "x", "Summer holidays"),
  ...range(6, 1, 4, "x", "Summer holidays"), ...range(6, 9, 10, "v"), ...range(6, 18, 18, "l"),
  ...range(7, 6, 6, "l"), ...range(7, 17, 17, "x", "Rath Yatra"), ...range(7, 22, 22, "a"),
  ...range(8, 4, 4, "x", "Foundation day"), ...range(8, 12, 12, "l"), ...range(8, 15, 15, "x", "Independence Day"), ...range(8, 28, 28, "x", "Raksha Bandhan"),
  ...range(9, 4, 4, "x", "Janmashtami"), ...range(9, 10, 11, "a"),
  ...range(10, 7, 7, "a"), ...range(10, 12, 23, "x", "Puja holidays"), ...range(10, 24, 24, "u"),
  ...range(11, 4, 4, "l"), ...range(11, 9, 11, "x", "Diwali holidays"), ...range(11, 19, 19, "a"), ...range(11, 20, 20, "v"), ...range(11, 27, 27, "h"),
  ...range(12, 3, 3, "a"), ...range(12, 9, 9, "l"), ...range(12, 24, 31, "x", "Winter holidays"),
]);
const STATUS: Record<Exclude<Mark, "x">, DayStatus> = { a: "absent", l: "late", v: "on_leave", h: "half_day", u: "not_marked" };

function sample(today: string): SessionAttendance {
  const days: SessionAttendance["days"] = [];
  for (let month = 4; month <= 12; month += 1) {
    for (let day = 1; day <= new Date(2026, month, 0).getDate(); day += 1) {
      const date = `2026-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      let special = SPECIAL.get(date);
      if (date === TODAY && today !== "present") special = today === "holiday" ? { mark: "x", label: "Founders' Day" } : { mark: today === "absent" ? "a" : "u" };
      const sunday = new Date(2026, month - 1, day).getDay() === 0;
      const off = sunday || special?.mark === "x";
      const dayType: DayType = sunday ? "weekend" : off ? "holiday" : "working";
      const status: DayStatus | null = off || date > TODAY ? null : special ? STATUS[special.mark as Exclude<Mark, "x">] : "present";
      days.push({ date, dayType, label: off ? (special?.label ?? null) : null, enrolled: true, status });
    }
  }
  const count = (from: string, to: string): Counts | null => {
    const list = days.filter((d) => d.date >= from && d.date <= to && d.status && d.status !== "not_marked");
    if (list.length === 0) return null;
    const n = (status: DayStatus) => list.filter((d) => d.status === status).length;
    const attended = n("present") + n("late") + n("half_day");
    return {
      workingDays: list.length,
      daysPresent: n("present"),
      daysAbsent: n("absent"),
      daysLate: n("late"),
      daysHalfDay: n("half_day"),
      daysOnLeave: n("on_leave"),
      daysAttended: attended,
      percentage: ((attended / list.length) * 100).toFixed(2),
    };
  };
  const year = { id: "y", name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31", isCurrent: true };
  const term = (id: string, name: string, startDate: string, endDate: string) => ({ id, name, startDate, endDate, counts: startDate > TODAY ? null : count(startDate, endDate) });
  return {
    academicYear: year,
    asOf: TODAY,
    lateCountsAsPresent: true,
    days,
    months: [4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => {
      const month = `2026-${String(m).padStart(2, "0")}`;
      return { month, counts: count(`${month}-01`, `${month}-31`) };
    }),
    terms: [term("1", "Term 1", "2026-04-01", "2026-08-31"), term("2", "Term 2", "2026-09-01", "2026-12-31"), term("3", "Term 3", "2027-01-04", "2027-03-31")],
    year: count(year.startDate, year.endDate),
  };
}

function sampleRanking(kind: Ranking["period"]["kind"], mine: string, hidden: boolean): Ranking {
  const names = ["Rohan Das", "Mira Sen", "Sara Khan", "Arjun Pal", "Kabir Roy", "Isha Dutta", "Neel Ghosh"];
  const rows = names.map((name, i) => ({ name, percentage: Math.max(80, 100 - i * 1.4).toFixed(2), isYou: false }));
  const all = [...rows, { name: "Aditi Sharma", percentage: mine, isYou: true }].sort((a, b) => Number(b.percentage) - Number(a.percentage));
  const top = all.map((row) => ({ ...row, photo: null, rank: 1 + all.filter((x) => Number(x.percentage) > Number(row.percentage)).length }));
  return {
    period: { kind, from: "2026-12-01", to: "2026-12-31", isRunning: true },
    topVisible: !hidden,
    top: hidden ? [] : top,
    you: { rank: top.find((row) => row.isYou)!.rank, percentage: mine, workingDays: 14, daysAttended: 13, reason: null },
    rankedCount: 38,
    sectionSize: 38,
    minWorkingDays: 1,
  };
}

function Preview({ params }: { params: Params }) {
  const [data] = useState(() => sample(params.day === "unmarked" ? "unmarked" : (params.day ?? "present")));
  const [choice, setChoice] = useState(() => ({ ...firstChoice(data), ...(params.period ? { period: params.period } : null), ...(params.month ? { month: params.month } : null) }));
  const space = useFamilyTabBarSpace();
  const counts = choice.period === "year" ? data.year : choice.period === "term" ? data.terms.find((x) => x.id === choice.termId)?.counts : data.months.find((m) => m.month === choice.month)?.counts;
  return (
    <View style={{ flex: 1 }}>
      <AttendanceView
        data={data}
        choice={choice}
        onChoice={setChoice}
        ranking={sampleRanking(choice.period, counts?.percentage ?? "0.00", params.names === "hidden")}
        className="Class 7 · B"
        me={{ studentId: "s", name: "Aditi Sharma", photo: null, label: null }}
        child={<FAvatar name="Aditi Sharma" size={40} />}
        bottomSpace={space}
      />
      <View style={{ position: "absolute", left: 16, right: 16, bottom: 24 }}>
        <FTabBarView
          activeKey="attendance"
          onPress={() => undefined}
          items={[
            { key: "home", label: "Home", icon: "home" },
            { key: "homework", label: "Homework", icon: "homework" },
            { key: "attendance", label: "Attendance", icon: "attendance" },
            { key: "exams", label: "Exams", icon: "exams" },
            { key: "fees", label: "Fees", icon: "fees" },
          ]}
        />
      </View>
    </View>
  );
}
