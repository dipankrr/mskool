import type { Metadata } from "next";

import { AddManyBoard } from "@/features/students/add-many/board-page";
import { addManyCopy } from "@/features/students/add-many/copy";

export const metadata: Metadata = { title: addManyCopy.title };

export default function AddManyRoute() {
  return <AddManyBoard />;
}
