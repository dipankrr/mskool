import { redirect } from "next/navigation";

/** Old address, kept so bookmarks land on the new Fees desk. */
export default function OldFeesRoute() {
  redirect("/fees/dues?view=year");
}
