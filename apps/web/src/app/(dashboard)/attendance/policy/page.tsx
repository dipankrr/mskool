import { redirect } from "next/navigation";

/** The old Rules page lives in Settings now. */
export default function AttendancePolicyRoute() {
  redirect("/attendance/settings");
}
