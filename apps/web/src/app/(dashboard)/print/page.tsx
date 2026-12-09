import { redirect } from "next/navigation";

/** Print & documents opens on admit cards. */
export default function Moved() {
  redirect("/print/admit-cards");
}
