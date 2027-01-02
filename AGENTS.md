# AGENTS.md

Entry point for any AI coding agent in this repo. Read it first. It holds only what you
cannot learn from the code: how to work here, hard rules, and pointers.

**mskool** is a multi-tenant SaaS school management system for private schools in India.
Production-grade, not an MVP. **The tenant is the Organization/Trust, NOT the school.** A school is a branch under an org (ADR-001).

---

## Working agreement

- **Read `docs/TASKS.md` before starting, then check git.** Its **Resume here** list says
  what is open. Git says what is merged and pushed (`git status -sb`,
  `git branch --no-merged main`). When the two disagree, git wins: fix the list.
- **Commit, never push.** Commit your own work in small commits, one layer or one concern
  each. The owner shares the working tree, so stage only your own files and hunks, by
  explicit path. Never push; the owner pushes.
- **Keep `docs/TASKS.md` true. This is part of finishing, not optional.**
  - When you finish, merge or drop a piece of work, edit its line in **Resume here**:
    delete it, or rewrite what is left. Do not add a new paragraph on top.
  - Never write branch, merge or push state into the list. Git holds that.
  - Put the full record (gates, what was walked, paths) in the **Done log** or in the plan.
  - If the owner has uncommitted edits in `TASKS.md`, still update it. Change only your own
    lines. Skipping the update because the file is shared is how it went stale before.
- **Record architectural choices in `docs/DECISIONS.md`** as a new ADR. Never silently
  contradict one; supersede it with reasoning. DECISIONS.md beats the raw SQL in
  `docs/reference/`. Each fact lives in one doc; others link to it.

## Hard rules

Breaking these causes data corruption, security holes, or silent history loss.
Rationale in `docs/CONVENTIONS.md`.

1. **Never query an operational table without a tenancy filter.** Staff queries filter by
   `DataScope`; student queries filter by owned `studentId`. Both are *required function
   arguments* so the compiler catches omissions.
2. **Never hard-delete** a user, student, payment, attendance record, or exam result.
   Use `status` / `is_active`.
3. **Never UPDATE `financial_transactions`.** Append-only; corrections are offsetting rows.
4. **Never store money as float.** `decimal(10,2)` in DB, decimal library in code.
5. **Never read `attendance_records` for reporting.** Read `daily_attendance_status`.
6. **Never mutate `student_enrollments` year-over-year.** Promotion inserts a new row.
7. **Never update `student_component_results` after `published`.** Insert a revision row first.
8. **Never expose unpublished marks to students.** Student portal reads
   `published_report_cards` only.
9. **Never implement auth logic by hand.** better-auth owns passwords, sessions, tokens.
10. **UUID v7 primary keys everywhere** (`` uuid().primaryKey().default(sql`uuidv7()`) ``, ADR-085;
    needs Postgres 18). Never `defaultRandom()`; order by `created_at`, not `id`. Except
    better-auth's own tables, whose ids are `text`.
11. **Always `timestamp({ withTimezone: true })`.**
12. **Creating a school/class/section MUST also insert a `scope_nodes` row**, in the same
    transaction. Miss it and every request for that node 403s.
13. **Every staff list names its branch.** `staffListProcedure` requires `schoolId`; only
    lists that are truly org-wide use `orgListProcedure` (ADR-067).

## Two authorization tracks

```
STAFF   →  role_assignments → org_role_permissions → can() → DataScope
           tRPC: staffProcedure('resource:action')     namespace <domain>.*  e.g. fee.list
STUDENT →  session → student_portal_access → owned studentIds
           tRPC: studentProcedure (ownership filter)   namespace portal.*    e.g. portal.fees.list
```

The person who runs mskool has a third track: `platformProcedure`, namespace `platform.*`, read only, over every
organization (ADR-135). Only `apps/admin` calls it. Never give it to a school role.

Students have **no** `role_assignments` rows and never invoke `can()`. Guardians have no
login — the student account is the family account (ADR-005 … ADR-009).

## The type chain — do not break it

```
db → contracts → services → trpc → web/mobile (type-only)
```

`apps/web`, `apps/mobile` and `apps/admin` import only `import type` from `@repo/trpc`, `@repo/db` and
`@repo/services`, never runtime code. The mobile bundle must not pull server-only code
through `@repo/contracts`. `apps/site` (Astro, mskool.in) imports nothing from `@repo`.
Each package's own `env.ts` is the only reader of `process.env`.

## Non-obvious facts

- **`pnpm check-types` is the gate.** Never report a task complete while it fails.
- Root scripts load the root `.env`. `pnpm test:integration` and `pnpm smoke:authz` run
  against that database; `smoke:authz` needs an empty one.
- Run `pnpm check:openapi` after changing API procedures.
- The demo seed needs `--current-session`, or its sessions land in 2025-26.
- **Zod 4**: `z.email()`, not `z.string().email()`. better-auth is authentication only;
  permissions are `packages/authz` (custom RBAC + Redis cache).

## Mobile work

Before changing `apps/mobile`, read the **Mobile implementation contract** at the top of
`docs/MOBILE_PLAN.md`. It is binding. In short: check current docs and the relevant skill
first; never port the web UI; write the journey and screen states before building; give
every web staff workflow a mobile disposition in the parity ledger; handle real states;
walk it on a phone before calling it done.

## Where to look

- `docs/TASKS.md`: Resume here open list, then the Done log.
- `docs/DECISIONS.md`: the ADR log. **Read before changing any architectural choice.**
- `docs/CONVENTIONS.md`: naming, Drizzle patterns, why the hard rules exist.
- `docs/ARCHITECTURE.md`: package boundaries, request lifecycle, env, auth wiring.
- `docs/MOBILE_PLAN.md`: the mobile contract, build order, endpoint tables (ADR-043).
- `docs/DEPLOYMENT.md`: the API on Hostinger, the mobile web build on Vercel.
- `docs/PRD.md` (scope), `docs/DOMAIN.md` (tables and flows), `docs/reference/` (original SQL).
