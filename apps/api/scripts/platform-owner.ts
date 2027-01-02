/**
 * Says who may open the mskool dashboard (ADR-135) — `pnpm platform:owner`.
 *
 *   pnpm platform:owner -- --email you@example.com --name "Your name"   make the login, or mark an existing one
 *   pnpm platform:owner -- --email you@example.com --remove             take it away
 *   pnpm platform:owner -- --list
 *
 * No endpoint can do this: whoever can run it already holds the database. A new
 * login's password is typed here, never passed as an option, so it stays out of
 * the terminal's history.
 */
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";

import { auth } from "@repo/auth";
import { db } from "@repo/db";
import { user } from "@repo/db/schema";
import { eq } from "drizzle-orm";

const MIN_PASSWORD = 12;

/** One reader for both questions: a second one would lose what was typed ahead. */
async function askHidden(questions: string[]): Promise<string[]> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  // Nothing typed is echoed; the questions are written past the reader.
  (rl as unknown as { _writeToOutput: (text: string) => void })._writeToOutput = () => undefined;
  const lines = rl[Symbol.asyncIterator]();
  const answers: string[] = [];
  for (const question of questions) {
    process.stdout.write(question);
    const line = await lines.next();
    process.stdout.write("\n");
    if (line.done) throw new Error("Nothing was typed.");
    answers.push(line.value);
  }
  rl.close();
  return answers;
}

async function main() {
  const { values } = parseArgs({
    args: process.argv.slice(2).filter((arg) => arg !== "--"),
    options: { email: { type: "string" }, name: { type: "string" }, remove: { type: "boolean" }, list: { type: "boolean" } },
  });

  if (values.list) {
    const owners = await db.select({ email: user.email, name: user.name }).from(user).where(eq(user.isSuperAdmin, true));
    console.log(owners.length ? owners.map((o) => `${o.email ?? "(no email)"}  ${o.name}`).join("\n") : "Nobody yet.");
    return;
  }

  const email = values.email?.trim().toLowerCase();
  if (!email) throw new Error("Give --email, or --list to see who has it.");
  const [existing] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));

  if (values.remove) {
    if (!existing) throw new Error(`No login uses ${email}.`);
    await db.update(user).set({ isSuperAdmin: false }).where(eq(user.id, existing.id));
    console.log(`${email} can no longer open the mskool dashboard.`);
    return;
  }

  if (!existing) {
    if (!values.name) throw new Error(`No login uses ${email} yet. Add --name to make one.`);
    const [password = "", again] = await askHidden([`Password for ${email} (at least ${MIN_PASSWORD} characters): `, "Type it again: "]);
    if (password.length < MIN_PASSWORD) throw new Error(`Use at least ${MIN_PASSWORD} characters.`);
    if (again !== password) throw new Error("The two don't match.");
    await auth.api.signUpEmail({ body: { name: values.name, email, password } });
  }
  await db.update(user).set({ isSuperAdmin: true }).where(eq(user.email, email));
  console.log(`${email} can now open the mskool dashboard.`);
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
