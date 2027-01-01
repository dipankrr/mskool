import { createEnv } from "@repo/env";
import { z } from "zod";

// Listed twice on purpose: in the browser only a literal process.env.NEXT_PUBLIC_*
// is replaced with its value (see apps/web/src/env.ts).
export const env = createEnv({ NEXT_PUBLIC_API_URL: z.url() }, { NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL });
