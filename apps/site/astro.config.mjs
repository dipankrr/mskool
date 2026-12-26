// @ts-check
import { defineConfig } from "astro/config";

// Static site: English at /, Hindi at /hi/, Bengali at /bn/.
export default defineConfig({
  site: "https://mskool.in",
  // CSS goes inside each page (about 13 KB compressed): on a phone, fetching it separately costs a
  // full round trip before anything can be drawn.
  build: { inlineStylesheets: "always" },
  devToolbar: { enabled: false },
});
