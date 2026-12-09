import { redirect } from "next/navigation";

/** Report card designs moved to Print & documents. */
export default function Moved() {
  redirect("/print/designs#report");
}
