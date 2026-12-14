import { useCallback, useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { useMe } from "../../../hooks/use-me";
import { trpc } from "../../../lib/trpc";
import { wholeSchool, type Place } from "../roster-logic";

const keyOf = (userId: string, schoolId: string, yearId: string) =>
  `mskool.students.place.${userId}.${schoolId}.${yearId}`;

/**
 * The class and section the list is on. It opens where this person left it on this
 * phone; the first time, on the section they are class teacher of, else the whole
 * school. Sections belong to a session, so each branch and session keeps its own,
 * and so does each person signing in on a shared phone.
 */
export function usePlace({
  organizationId,
  schoolId,
  yearId,
  enabled,
}: {
  organizationId: string | null;
  schoolId: string | null;
  yearId: string | null;
  enabled: boolean;
}): { place: Place | null; setPlace: (next: Place) => void } {
  const userId = useMe().me?.user.id;
  const key = enabled && userId && schoolId && yearId ? keyOf(userId, schoolId, yearId) : null;
  const [saved, setSaved] = useState<{ key: string; place: Place | null } | null>(null);

  useEffect(() => {
    if (!key) return undefined;
    let live = true;
    AsyncStorage.getItem(key)
      .then((stored) => {
        const parsed = stored ? (JSON.parse(stored) as Partial<Place>) : null;
        return parsed
          ? { classId: parsed.classId ?? null, sectionId: parsed.sectionId ?? null }
          : null;
      })
      // Unreadable storage just means no remembered class.
      .catch(() => null)
      .then((place) => {
        if (live) setSaved({ key, place });
      });
    return () => {
      live = false;
    };
  }, [key]);

  const loaded = key !== null && saved?.key === key;
  const mine = trpc.assignment.mine.useQuery(
    { organizationId: organizationId ?? "", schoolId: schoolId ?? "" },
    { enabled: loaded && saved.place === null, staleTime: 60_000 },
  );
  const own = mine.data?.find((row) => row.role === "class_teacher");

  const setPlace = useCallback(
    (next: Place) => {
      if (!key) return;
      setSaved({ key, place: next });
      void AsyncStorage.setItem(key, JSON.stringify(next)).catch(() => undefined);
    },
    [key],
  );

  let place: Place | null = null;
  if (loaded) {
    if (saved.place) place = saved.place;
    else if (own) place = { classId: own.classId, sectionId: own.sectionId };
    else if (!mine.isLoading) place = wholeSchool;
  }
  return { place, setPlace };
}
