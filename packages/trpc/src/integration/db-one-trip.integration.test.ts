import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { db } from "@repo/db";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * The patched driver (ADR-122): a query's values go out with it. Same answers
 * as the driver's own way, and safe where statements used to break: after a
 * column changes type, inside a failed transaction, and with many at once.
 */
type Client = typeof db.$client;
const fromDb = createRequire(createRequire(__filename).resolve("@repo/db"));
const postgres = fromDb("postgres") as (url: string, options: object) => Client;

const url = process.env.DATABASE_URL!;
const open = (one_trip: boolean, max = 1) => postgres(url, { prepare: false, one_trip, max });
const on = open(true);
const off = open(false);
const T = sql.identifier(`zz_one_trip_${randomUUID().slice(0, 8)}`);
// Drizzle sets its own date and json handling on a client: both need it, as in the app.
const make = drizzle(off);
drizzle(on);

beforeAll(async () => {
  await make.execute(sql`create table ${T} (id int primary key, a int, note text)`);
  await make.execute(sql`insert into ${T} select g, g * 10, 'n' || g from generate_series(1, 50) g`);
});
afterAll(async () => {
  await make.execute(sql`drop table if exists ${T}`);
  await Promise.all([on.end(), off.end()]);
});

/** What the app sees: the rows, or the database's error code. */
const answer = (client: Client, text: string, values: unknown[]) =>
  client.unsafe(text, values as never[]).then(
    (rows) => ({ rows: JSON.stringify(rows) }),
    (e: { code?: string }) => ({ code: e.code }),
  );

describe("the driver sends values with the query", () => {
  it("is patched, and on by default", () => {
    expect((on.options as unknown as { one_trip?: boolean }).one_trip).toBe(true);
    if (process.env.DB_ONE_TRIP !== "false") {
      expect((db.$client.options as unknown as { one_trip?: boolean }).one_trip).toBe(true);
    }
  });

  const cases: [string, unknown[]][] = [
    ["select $1::int as v", [42]],
    ["select $1::int as v", ["42"]],
    ["select $1::bigint as v", ["9007199254740993"]],
    ["select $1::bigint as v", [9007199254740993n]],
    ["select $1::numeric(10,2) as v", ["1234.50"]],
    ["select $1::numeric as v", [0.1]],
    ["select $1::text as v", ["it's \"বাংলা\" \\ \n ₹"]],
    ["select $1::text as v", [""]],
    ["select $1::text as v", [null]],
    ["select $1::boolean as v", [true]],
    ["select $1::boolean as v", [false]],
    ["select $1::uuid as v", ["01a2b2e4-5a66-7c1f-aa4e-c50e8ae781ce"]],
    ["select $1::date as v", ["2026-12-30"]],
    ["select $1::timestamptz as v", ["2026-12-30T10:00:00.000Z"]],
    ["select $1::timestamptz as v", [new Date("2026-12-30T10:00:00.000Z")]],
    ["select $1::jsonb as v", ['{"a":[1,"x"],"b":null}']],
    ["select $1::jsonb as v", ['"just text"']],
    ["select $1::time as v", ["09:30"]],
    ["select $1::interval as v", ["2 days"]],
    ["select $1::bigint as v", [-5]],
    ["select 1 as v where 'abc' like $1 and $2 is not null", ["a%", "x"]],
    ["select coalesce($1, 'none') as v", [null]],
    ["select case when $1 then 'y' else 'n' end as v", [true]],
    ["select $1::text[] as v", [["a", "b,c", 'd"e']]],
    ["select $1::int[] as v", [[1, 2, 3]]],
    ["select $1::bytea as v", [Buffer.from("hello")]],
    ["select * from generate_series(1, $1::int) g limit $2", [500, 200]],
    ["select 1 as v where 5 = any($1::int[])", [[4, 5]]],
    ["select $1::int as v", ["not a number"]],
    ["select 1 / $1::int as v", [0]],
    ["select nope from $1", ["x"]],
  ];
  it.each(cases)("%s with %o: the same answer both ways", async (text, values) => {
    expect(await answer(on, text, [...values])).toEqual(await answer(off, text, [...values]));
  });

  it("each query started together in a transaction gets its own answer", async () => {
    const got = await drizzle(on).transaction((tx) =>
      Promise.all(Array.from({ length: 40 }, (_, i) => tx.execute(sql`select a from ${T} where id = ${i + 1}`))),
    );
    expect(got.map((rows) => rows[0]?.a)).toEqual(Array.from({ length: 40 }, (_, i) => (i + 1) * 10));
  });

  it("a failure among queries started together undoes the whole transaction, and the connection still works", async () => {
    const d = drizzle(on);
    await expect(
      d.transaction((tx) =>
        Promise.all([
          tx.execute(sql`update ${T} set a = ${-1} where id = ${1}`),
          tx.execute(sql`insert into ${T} (id, a) values (${2}, ${2})`),
          tx.execute(sql`update ${T} set a = ${-1} where id = ${3}`),
        ]),
      ),
    ).rejects.toThrow();
    const rows = await d.execute(sql`select count(*)::int as n from ${T} where a = ${-1}`);
    expect(rows[0]?.n).toBe(0);
  });

  it("a failed savepoint leaves the rest of the transaction working", async () => {
    const d = drizzle(on);
    const kept = await d.transaction(async (tx) => {
      await tx.execute(sql`update ${T} set note = ${"kept"} where id = ${4}`);
      await tx.transaction((sp) => sp.execute(sql`insert into ${T} (id) values (${4})`)).catch(() => undefined);
      return tx.execute(sql`select note from ${T} where id = ${4}`);
    });
    expect(kept[0]?.note).toBe("kept");
  });

  it("many requests at once, on few connections, never mix answers up", async () => {
    const many = open(true, 5);
    const d = drizzle(many);
    const got = await Promise.all(
      Array.from({ length: 200 }, (_, i) =>
        i % 4 === 0
          ? d.transaction(async (tx) => {
              const [a, b] = await Promise.all([tx.execute(sql`select ${i}::int as v`), tx.execute(sql`select ${i + 1}::int as v`)]);
              return Number(a[0]?.v) + Number(b[0]?.v) - i - 1;
            })
          : d.execute(sql`select ${i}::int as v`).then((r) => Number(r[0]?.v)),
      ),
    );
    await many.end();
    expect(got).toEqual(Array.from({ length: 200 }, (_, i) => i));
  });

  it("keeps working after a migration changes a column's type", async () => {
    const d = drizzle(on);
    const read = () => d.transaction((tx) => tx.execute(sql`select a from ${T} where id = ${5}`));
    for (let i = 0; i < 6; i += 1) await read();
    await make.execute(sql`alter table ${T} alter column a type bigint`);
    expect(Number((await read())[0]?.a)).toBe(50);
  });
});
