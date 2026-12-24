import { defineConfig } from "vitest/config";

/**
 * The integration suite: real Postgres (DATABASE_URL from the root .env,
 * supplied by the dotenv wrapper in the script), fake Redis socket.
 *
 * One file against one database — parallel workers would contend over the
 * shared fixture, so fileParallelism is off and timeouts are generous enough
 * for a cloud database round-trip per query.
 */
export default defineConfig({
  test: {
    include: ["src/integration/**/*.test.ts"],
    fileParallelism: false,
    // A fee save that breaks a rule is refused, so every test also tests the check
    // on every save: it must stay quiet through all of them.
    env: { FEES_CHECK_ON_SAVE: "block" },
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
