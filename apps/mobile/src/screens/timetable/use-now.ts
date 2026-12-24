import { useEffect, useState } from "react";
import { AppState } from "react-native";

import { minuteNow } from "./logic";

const read = () => {
  const now = Date.now();
  return { date: new Date(now + 5.5 * 3_600_000).toISOString().slice(0, 10), minute: minuteNow(now) };
};

/** Today and the minute at the school (IST), kept true while the screen is open. */
export function useNow(): { date: string; minute: number } {
  const [now, setNow] = useState(read);
  useEffect(() => {
    const tick = () => setNow((old) => {
      const next = read();
      return next.minute === old.minute && next.date === old.date ? old : next;
    });
    const timer = setInterval(tick, 5000);
    const back = AppState.addEventListener("change", (s) => s === "active" && tick());
    return () => {
      clearInterval(timer);
      back.remove();
    };
  }, []);
  return now;
}
