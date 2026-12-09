import { redirect } from "next/navigation";

/** ID cards moved to Print & documents; designs are on /print/designs. */
export default function Moved() {
  redirect("/print/id-cards");
}
