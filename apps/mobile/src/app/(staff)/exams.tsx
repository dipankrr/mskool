import { useEffect } from "react";

import { openMoreArea } from "../../screens/more/open-area";

/**
 * The old exam list. Exams now live in More › Exams, so this route only
 * forwards there, for links and bookmarks that still point here.
 */
export default function ExamsRoute() {
  useEffect(() => {
    openMoreArea("exams");
  }, []);
  return null;
}
