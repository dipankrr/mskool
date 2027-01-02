# Architecture Decision Record

Append-only log. Never edit an accepted ADR to mean something new — add a superseding
ADR that references it. When `docs/reference/` SQL conflicts with this file, this wins.

---

## ADR-001 — The tenant is the Organization, not the school

**Accepted.** Indian private schools are owned by a Trust/Society that frequently runs
multiple branches. Billing, staff, and academic-year rollout happen at org level.

`organizations` is the top entity; `schools` are branches under it. Every operational
table carries `school_id`; org-wide operations join through it. A staff member can hold
roles at org scope (all branches) or school scope (one branch).

Making the school the tenant would force duplicate accounts per branch and make
cross-branch reporting impossible.

---

## ADR-002 — UUID primary keys, not BIGSERIAL + public_id

**Accepted. Supersedes the hybrid-ID strategy in `docs/reference/sql/`.**

The reference SQL uses `BIGSERIAL id` for FKs plus `public_id UUID` for external
exposure. We use a single `uuid` PK everywhere.

Two ID columns per table means every query must know which one it holds, and a mistake
leaks sequential internal ids (enumerable) or breaks a join. One column, one meaning.
Cost is index size and slightly larger indexes; worth it. Exception: better-auth owns
its own tables (`user`, `session`, `account`, `verification`) and their ids are `text`.
Any FK to a user is therefore `text`, not `uuid`.

---

## ADR-003 — better-auth for authentication only; authorization is ours

**Accepted.** better-auth owns credentials, sessions, and tokens. It does **not** own
roles, permissions, or organizations.

We do not install better-auth's organization plugin. It ships its own `member` table with
its own `role` column; running that beside `role_assignments` means two systems both
answering "what can this user do", drifting apart silently. One source of truth.

---

## ADR-004 — Drop `users` and `user_school_assignments` from the reference SQL

**Accepted. Supersedes reference SQL tables 3 and 4.**

- `users` (with `password_hash`) → better-auth's `user` table. Hand-rolling password
  storage next to a library that does it correctly is indefensible.
- `users.full_name / legal_name / phone / date_of_birth` → move to `staff` and
  `guardians`. better-auth's `user` holds auth fields only.
- `user_school_assignments` → `role_assignments` (from the authz prototype). Its
  `scope_type` + `scope_id` pair expresses org-level and school-level roles uniformly,
  replacing the reference SQL's nullable-`school_id`-plus-CHECK-constraint approach,
  which permits invalid states the type system cannot see.

New tables this forces into existence:

- **`staff`** — the reference SQL has nowhere to put `employee_code`, `designation`,
  or `date_of_joining`.
- **`guardians`** — guardian identity needs a home once guardians are not user rows
  (see ADR-006).

---

## ADR-005 — Two authorization tracks: staff by role, student by ownership

**Accepted.** Staff and students are authorized by different mechanisms.

```
STAFF   → role_assignments → org_role_permissions → can() → DataScope filter
STUDENT → session → student_portal_access → owned studentIds → ownership filter
```

Students get **no** `role_assignments` rows and never invoke `can()`. Reason: every
student has an identical permission set. Storing thousands of rows to express one
invariant, and building a Redis permission cache per student for zero variability, is
pure cost. What a student may see is not configurable, so it is code, not data.

Enforcement: `AuthContext` is a **discriminated union**, not a record with optional
fields.

```ts
type AuthContext =
  | { kind: 'platform_admin' }
  | { kind: 'staff';   userId: string; authz: UserAuthCache }
  | { kind: 'student'; userId: string; studentIds: string[]; activeStudentId: string }
  | { kind: 'system' }   // see ADR-009
```

Discriminated so a student reaching a staff procedure is a **compile error**
(`ctx.auth.activeStudentId` does not exist on the staff variant). With optional fields it
is a runtime check someone forgets in month four.

Where staff and students need the same data, the **service takes a scope discriminator**
as a required argument:

```ts
FeeService.listInstallments(scope:
  | { kind: 'staff';   dataScope: DataScope }
  | { kind: 'student'; studentId: string }
)
```

One query builder, two callers, and the compiler rejects an unfiltered call.

---

## ADR-006 — Guardians have no login; the student account is the family account

**Accepted. Supersedes reference SQL `student_guardians.user_id → users(id)`.**

`student_guardians.user_id` becomes `guardian_id → guardians.id`. Guardians are contact
records, not principals.

Consequence to accept deliberately: the fee and results screens in the student portal are
used by **parents**. Write that UI for an adult, not a nine-year-old. One login per
family; siblings appear under it.

---

## ADR-007 — Student credentials: phone number + password

**Accepted.** Students have no email, so email/password cannot be the credential.

Rejected alternatives:

- **Admission number** — schools re-issue and correct these; a login identifier must
  never be school-mutable. It stays a *display* identifier on documents.
- **OTP** — no per-login SMS cost, and no OTP infrastructure in v1.

Implementation: better-auth's **username plugin**, with the phone number as the
username — not the phoneNumber plugin, which is built around the OTP flows we rejected.

Follow-on details:

- better-auth usernames are globally unique but a phone is not unique across orgs, so
  the stored username is `{org_slug}-{phone}`. The login page resolves the org from
  subdomain or picker; the parent still types only their phone. Judged rare enough to
  accept.
- `user.email` must become nullable. Synthetic emails get mistaken for real ones by a
  notification job eventually.
- No email means no self-service reset. School staff set an initial password at portal
  activation, with `must_change_password` forcing a change on first login. Requires
  `student_portal:activate` and `student_portal:reset_password` in `RESOURCE_ACTIONS`.
- Changing a phone number is changing a credential: own permission, audit row, and
  session revocation. Otherwise it is a quiet account-takeover path. **Deferred, but
  must land before the portal ships.**

---

## ADR-008 — `student_portal_access` join table; drop `students.user_id`

**Accepted. Supersedes reference SQL `students.user_id BIGINT NOT NULL UNIQUE`.**

That constraint contradicts two decisions:

- `NOT NULL` — a student exists from admission day; portal access is activated later.
- `UNIQUE` — one user ↔ one student, but ADR-007 gives a family one phone login, and
  siblings share it. Three children under one number is impossible under `UNIQUE`.

Replaced by:

```
student_portal_access (id, user_id → user.id, student_id → students.id,
                       is_active, granted_at, granted_by)
```

One login → N students → an `activeStudentId` switcher, mirroring the staff
school-switcher. Every `portal.*` query verifies the requested `studentId` is in the
caller's set before filtering. Also handles a parent with children in two branches of
the same org.

---

## ADR-009 — A `system` auth context for payment webhooks

**Accepted.** A student tapping "Pay" must not be what writes
`fee_payments.payment_status = 'cleared'` — that lets the client decide money arrived.

```
1. studentProcedure  read own fee_installments (ownership filter)
2. studentProcedure  create payment intent → gateway (no fee_payments row yet)
3. gateway webhook   kind: 'system' → writes fee_payments + payment_allocations
                     + financial_transactions, row-locks the receipt sequence
```

`{ kind: 'system' }` is authenticated by webhook signature, not session, and is the only
path permitted to write the ledger. Built in Phase 1 rather than discovered in Phase 4.

---

## ADR-010 — Student UI is a route group, not a separate app

**Accepted.** `apps/web/src/app/(admin)/` and `(student)/` — separate layouts, navs, and
`features/` trees, sharing the tRPC client, `components/ui`, build, and deploy.
`middleware.ts` redirects each `kind` to its own root.

A separate app would only pay off with an independent deploy cadence or a different
domain. Neither applies. For a future native app, the generated REST surface
(`trpc-to-openapi`) is already there.

Router namespaces mirror this: `portal.*` for students, `<domain>.*` for staff, so
"is this endpoint student-reachable?" is answerable at a glance.

---

## ADR-011 — Owner is `org_admin` at org scope, not a separate role type

**Accepted.** Owner and Principal are distinct to *sales*, not to the permission system:
an Owner is org-scoped with full access, which `org_admin` at `scope_type='org'` already
expresses exactly. Labelled "Owner" in the UI. `ROLE_TYPES` stays at 8 values.

---

## ADR-012 — `section_teacher_assignments` is the subject-access source of truth

**Accepted.** The authz prototype's README describes a `staff_subject_assignments` table;
reference SQL table 11 `section_teacher_assignments` already carries `user_id`,
`subject_id`, `role`, and date-ranging. Same table. We keep the SQL one and point
`checkSubjectAccess` at it rather than creating a second.

Related overlap, resolved: `section_teacher_assignments.role`
(`ClassTeacher`/`SubjectTeacher`) vs `role_assignments.roleType`
(`class_teacher`/`subject_teacher`). `role_assignments` is the **authorization**
authority; `section_teacher_assignments` records the **timetable/subject** fact. Do not
read the latter to answer a permission question.

Also dropped for the same reason: `attendance_policies.can_mark_roles` and
`can_correct_roles` (reference SQL table 24). `org_role_permissions` owns who may mark
attendance. Two sources of truth for one question is how a permissions bug ships.

---

## ADR-013 — Postgres-only constructs stay, as hand-written migration SQL

**Accepted.** Several reference-SQL constructs cannot be expressed in Drizzle and are
appended to generated migrations by hand:

- `EXCLUDE USING gist` / `USING btree` on `academic_years` (no overlapping years, one
  current year per school) — needs `CREATE EXTENSION btree_gist`
- `DEFERRABLE INITIALLY DEFERRED` on `uq_attendance_daily`
- the three triggers: marks ≤ `max_marks`, lock grading scale on first use, and the
  `DO $$` block applying `trg_set_updated_at` across 25 tables

`generated always as` columns (`fee_installments.balance_amount`,
`fee_payments.total_amount`, `opening_balances.balance_amount`,
`attendance_summary.attendance_percentage`) **are** expressible, via
`.generatedAlwaysAs()`. Keep them. `BIGINT[]` array columns become `uuid[]`.

---

## ADR-014 — Homework deferred

**Accepted.** The authz prototype references `homework` permissions and subject-level
access for it, but no such table exists in the reference SQL. It is a genuine
student-portal feature (`homework`, `homework_submissions`), scheduled after the five
core domains. Recorded so the permission references are understood as forward-looking,
not as a missing table.

---

## ADR-015 — `scope_nodes` denormalises ancestry; the node id IS the entity id

**Accepted.** Two choices made while implementing `@repo/authz` in Phase 1.

Each `scope_nodes` row carries its own `school_id` and `class_id` rather than a
`parent_id`. "Does this school-scoped role cover section 7B?" is then one equality
check — `node.school_id = assignment.scope_id` — instead of a recursive CTE walking to
the root. This runs on every staff request, so the cost matters. The trade is that
re-parenting a node (moving a class between schools) means rewriting its descendants'
denormalised columns; that is a rare administrative act, and a recursive walk on every
request is not.

The node's primary key is also **not** generated: it is the id of the school, class, or
section it represents. A request carrying `sectionId` resolves its scope node directly,
with no lookup to translate entity id → node id. The cost is that `scope_nodes.id` has
no FK to any one table, since it points at three; the compensating rule is hard rule 12
— create the entity and its node in the same transaction, or the entity is invisible to
authorization.

---

## ADR-016 — Cache authorization for 5 minutes, except where it would be dangerous

**Accepted.** A user's assignments and their org's permission matrix are cached in Redis
for 5 minutes, so `can()` is pure and synchronous with no I/O.

This means a revoked role can keep working for up to 5 minutes. That is acceptable for
`student:read`; it is not acceptable for `fee_payment:approve`. So
`SENSITIVE_PERMISSIONS` — financial approvals, publication, and anything that grants
access — bypasses the cache and re-reads from Postgres. Those endpoints are rare enough
that the extra query costs nothing.

Explicit invalidation on role change is the normal path; the 5-minute window is the
failure mode when invalidation is missed, not the expected behaviour. Assignment expiry
is deliberately checked against the current clock on every call rather than filtered at
cache-build time, so a time-boxed delegation cannot outlive its `expires_at` by sitting
in a warm cache entry.

---

## ADR-017 — Two authorization questions: covering a node vs. overlapping it

**Accepted. Refines the `DataScope` contract described in ADR-005.** The client rule that
lists send the org only is superseded by ADR-067: every staff list names its branch.

Authorization asks one of two questions, and the first implementation conflated them.

```
STRICT      "does a grant COVER the node you addressed?"        staffProcedure
            scopeCovers(assignment, node) → ctx.scope: DataScope

PERMISSIVE  "which grants fall INSIDE the node you addressed?"  staffListProcedure
            intersectScopes(requested, granted) → ctx.scopes: DataScope[]
```

Strict is right for mutations and single-resource reads: a section-scoped teacher must
not act at org level, and `scopeCovers` correctly refuses. But it is wrong for lists — a
principal scoped to one branch addresses the *org* node to list schools, does not cover
it, and would get a 403 while trying to see their own branch. The school switcher needs
the permissive question.

Three consequences, each fixing a real defect found in review:

**`getDataScope` is deleted.** It returned the *granting assignment's* scope, so a
class-scoped teacher asking about section 7B received a filter spanning all of class 7
and every row in it. Once `can()` has approved the node, the correct filter is the node's
own scope — `dataScopeFromNode(ctx.node)` — which is always narrower or equal. There is
nothing left for the function to do.

**`getDataScopes` takes the requested scope and clips to it.** It previously returned
every grant held anywhere in the org, and its own docstring instructed callers to OR them
together; doing so on a request addressed at school A emitted rows from school B.
Intersecting first makes that leak structurally impossible rather than a rule to
remember.

**`scopeWhere` throws instead of silently widening.** It matched table columns by name
and skipped any level it could not find. `schools` has no `school_id` column — a school
*is* its id — so the school restriction was quietly dropped and a branch-scoped principal
listed every school in the trust. Columns are now mapped explicitly (`ScopeColumns`), and
a scope that restricts a level the table cannot express raises an error. A loud failure
in development is strictly better than an over-broad result in production, and the remedy
is to write the join.

The two builders stay separate entry points rather than one procedure with a flag.
Permissive with a section-level node degenerates to strict anyway, so the split is not
about mechanism — it is about making "this is a list" an explicit choice at the call
site, so a mutation cannot quietly acquire list semantics.

---

## ADR-018 — Managed Postgres and Redis; pooled and direct connections are different URLs

**Status:** accepted

**Context.** Development has no Docker and no local Postgres, so `localhost:5432` was
never going to work. We use Neon for Postgres and Upstash for Redis.

Neon exposes two hostnames for the same database. The **pooled** one (`-pooler` in the
host) is PgBouncer in transaction mode; the **direct** one is a normal Postgres session.
Transaction pooling is the right default for an API — connections are cheap and
short-lived — but it withholds two things we depend on elsewhere:

1. **Named prepared statements.** postgres.js uses them by default. Under transaction
   pooling the prepare and the execute can land on different backend connections, so
   queries fail with `prepared statement "s1" already exists` — intermittently, only
   under concurrency, looking exactly like a flaky network.
2. **Session-scoped DDL and advisory locks**, which drizzle-kit uses to serialise
   migrations.

**Decision.**

- `DATABASE_URL` is the **pooled** endpoint and is what the app uses. `client.ts` passes
  `prepare: false`, which is mandatory, not tuning. (ADR-122 keeps this, and removes the
  extra round trip it brought.)
- `DIRECT_DATABASE_URL` is the **direct** endpoint and is used by drizzle-kit alone.
  It is **optional** in `packages/db/src/env.ts` and falls back to `DATABASE_URL`:
  a running API never migrates, so requiring it would break a production boot that
  legitimately only has the pooled URL. The fallback is also the correct behaviour on
  any Postgres without a pooler in front of it.
- Redis is Upstash over TLS — `rediss://`, not `redis://`. ioredis needs no other change.

**Consequences.**

- Losing prepared statements costs a little per-query planning. Irrelevant at our scale.
  *(Wrong: with postgres.js it also costs a second round trip on every query with values.
  See ADR-122.)*
- Neon's free tier auto-suspends after ~5 minutes idle; the first query afterwards takes
  roughly half a second. In development that reads as a hang in your own code, which is
  worth knowing before you go hunting for one.
- Upstash bills per command, which raises the stakes on the 5-minute auth cache TTL
  (ADR-016) and on the `buildUserAuthCache` N+1 still open in `docs/TASKS.md`.
- **Hard rule 3's `SELECT … FOR UPDATE` on receipt sequences (Phase 4) is unaffected** —
  row locks live inside a transaction, and transaction pooling keeps a transaction on one
  backend. Worth stating because it is the obvious thing to worry about here.
- If anyone later adds a `docker-compose.yml` for local Postgres, that supersedes this
  ADR rather than sitting alongside it: two sources of truth for connection strings is
  how staging data gets written to a developer's laptop.

---

## ADR-019 — Scope invariants are enforced by CHECK constraints, not convention

**Accepted.** Extends ADR-013 (Postgres-only constructs as hand-written migration SQL)
and ADR-015 (`scope_nodes` denormalises ancestry; the node id IS the entity id).

`packages/authz` already *assumes* two invariants. Until now nothing enforced them:

1. For an org-scoped `role_assignments` row, `scope_id` must equal `organization_id`.
   `scopeCovers()` answers such a grant with `node.organizationId === assignment.scopeId`.
2. A `scope_nodes` row must carry the ancestry its `type` implies — a class node needs
   `school_id`, a section node needs `school_id` and `class_id`.

Both are now `CHECK` constraints appended to `drizzle/0000_*.sql`:
`role_assignments_org_scope_id_matches_org` and `scope_nodes_shape_matches_type`.

**Why the database and not a service guard.** A violating row does not raise an error —
it silently changes an authorization answer. A class node missing `school_id` produces a
`DataScope` whose `schoolId` is `null`, i.e. a filter that spans the entire org: a
class teacher reading every student in the trust. That is indistinguishable from correct
behaviour in logs, and no test that does not specifically construct the malformed row
will catch it. Service-layer guards protect the paths that remember to call them;
a constraint also covers the seed script, a support engineer's manual `UPDATE`, and the
import tooling in Phase 5.

**Cost.** Drizzle does not model these, so they are re-applied by hand if `0000` is ever
regenerated (the usual ADR-013 tax). `pnpm db:verify` exists so that tax is visible
rather than discovered later: it asserts each constraint rejects the row it targets *and*
still accepts the legitimate row that most resembles it — a school-scoped grant, whose
`scope_id` legitimately differs from `organization_id`.

**Deliberately not constrained.** That an org node has no `scope_nodes` row at all
(`orgScopeNode()` synthesises it). The constraint only fixes the *shape* if one is ever
written, because forbidding the row outright would break `insertScopeNode()`, whose
`type` parameter includes `'org'`.

---

## ADR-020 — The seed is an application script in `apps/api`, not a `@repo/db` export

**Accepted.** Follows from the type chain in `AGENTS.md`
(`db → contracts → services → trpc → web`).

`packages/db/src/seed.ts` was the obvious home and is the wrong one. A useful seed needs
three things `@repo/db` cannot reach:

- `@repo/auth`, to create a login. Hard rule 9 — better-auth owns password hashing and
  the paired `account` row, and a hand-rolled `INSERT` into `user` yields an account that
  cannot sign in.
- `@repo/services`, to create a school *and* its `scope_nodes` row in one transaction
  (hard rule 12) and to copy `DEFAULT_ROLE_PERMISSIONS` into a new org.
- `@repo/authz`, to invalidate the auth cache after granting roles.

All three already depend on `@repo/db`. Seeding from inside it would point those arrows
backwards and put a cycle in turbo's graph. The alternative — duplicating the inserts with
raw Drizzle — is worse: the seed would stop exercising the code paths it exists to prove,
and the two copies would drift, with the *seed* being the one that quietly stops
enforcing hard rule 12.

So the seed lives at `apps/api/scripts/seed.ts`, alongside `smoke-authz.ts`. `apps/api` is
already the composition root — the only place that legitimately depends on everything.
`pnpm db:seed` still works from the repo root; it now delegates to `@repo/api`.

**Consequence for `apps/api/tsconfig.json`:** `include` is `["src", "scripts"]`, so these
scripts are type-checked with everything else, and `rootDir` is gone (it would reject
`scripts/` as outside the root). Nothing is lost — builds go through tsup, which has its
own entry points, and `tsc` here only ever runs with `--noEmit`. A seed that silently
stops compiling is a seed nobody runs until the day they need it.

**Cost.** `packages/db` no longer owns any executable data-authoring step, which is mildly
surprising if you go looking there first. `pnpm db:check` and `pnpm db:verify` stay in
`@repo/db`, because both are pure schema/connectivity assertions with no service
dependencies.

---

## ADR-021 — There is no public sign-up; accounts are provisioned

**Status:** accepted

**Context.** `apps/web` shipped a `/register` page wired to `authClient.signUp.email()`.
On a multi-tenant school system that is not a missing feature, it is an open door: anyone
on the internet could mint a `user` row against our better-auth instance. The account
would land with no `role_assignments` and no `student_portal_access`, so `can()` would
deny everything and it could read no data — but it is still an unauthenticated writer
creating rows in our identity table, which is a spam and enumeration surface at best.

Accounts in this product are *issued*, never self-claimed. Staff are invited by an org
admin; students are provisioned from the enrolment record (ADR-006, ADR-007). Both flows
already require an authenticated, authorized actor.

**Decision.** Remove the registration UI, and block the underlying endpoint at the HTTP
edge in `apps/api/src/server.ts`: a middleware mounted before the better-auth handler
answers **404** to anything under `/api/auth/sign-up`. 404 rather than 403 because a 403
confirms the endpoint exists and is merely switched off, which is a hint worth denying;
to a scanner the route simply is not there. It matches on `req.path` with a regex rather
than `app.all("/api/auth/sign-up", …)` — Express 5 changed path matching, and a pattern
that silently fails to match would leave the endpoint open while looking closed. The
prefix covers any sibling route a future better-auth version adds, so an upgrade cannot
quietly reopen registration. It must stay above the better-auth mount; Express matches in
registration order.


**Why not `emailAndPassword.disableSignUp`?** Because better-auth checks that flag inside
the sign-up handler itself, and `auth.api.signUpEmail()` runs that same handler. Setting
it would disable *server-side* provisioning too — breaking `pnpm db:seed` today and the
staff-invite flow tomorrow. Blocking at the transport layer stops the untrusted path (an
HTTP request from a browser) while leaving the trusted path (a server-side function call
by already-authorized code) intact. The distinction we care about is who is asking, and
that is exactly what the two paths encode.

**Consequences.** Deleting the UI alone would not have been enough — the endpoint was the
actual hole, and the page was only the signpost pointing at it. `RegisterUserInput` stays
in `@repo/contracts`: the staff-invite flow will validate the same shape, just behind
`staffProcedure`. There is deliberately no self-service path back in; if we ever want
parent-initiated onboarding it must go through an invitation token, and it supersedes
this ADR explicitly.

---

## ADR-022 — The academic-year invariants live in the database, and `db:verify` is what keeps them honest

**Status:** accepted

**Context.** Two rules about `academic_years` cannot be expressed as a UNIQUE index. A
school must not run two overlapping years — but the collision is between *date ranges*,
not values, so two rows with different names and different start dates are individually
unique and still overlap by five months. And a school must have at most one `is_current`
year, which is a uniqueness rule that applies to only the subset of rows where the flag is
true.

Both are the kind of rule that application code appears to enforce right up until two
requests interleave. "Close the old year, open the new one" is two statements; between
them, a concurrent transaction sees a consistent-looking database and writes the row that
makes it inconsistent. The damage is not theoretical — a student enrolled in two
overlapping years has attendance for a date with two homes and fees assessed twice.

**Decision.** Both become `EXCLUDE` constraints in the migration, per ADR-013's general
rule that Postgres owns invariants Drizzle cannot express:

- `academic_years_no_overlap_excl` — `EXCLUDE USING gist (school_id WITH =, daterange(start_date, end_date, '[]') WITH &&)`.
- `academic_years_one_current_excl` — `EXCLUDE USING btree (school_id WITH =) WHERE (is_current)`.

The range bound is `'[]'`, inclusive at both ends, so a year ending 2026-03-31 and the
next starting 2026-03-31 is a **conflict**, not a clean handover. That is deliberate: a
student cannot be enrolled in two years on the same day. It is also the single most
likely thing for a future edit to get wrong, so `db:verify` asserts that exact boundary
case — rewriting it as `'[)'` fails the run rather than silently permitting a one-day
overlap.

`EXCLUDE … WHERE (is_current)` rather than a partial unique index because the rule reads
as "no two rows may collide", not "this column is a key", and keeping both constraints in
the same idiom means one mental model instead of two.

**A third invariant, and it goes somewhere else.** `end_date >= start_date` is also a
rule about this table, and it is *already* enforced today — but only by accident. The
no-overlap constraint calls `daterange()`, and `daterange()` throws when the lower bound
exceeds the upper. So the row is refused, with a message that names neither the table nor
the rule: *"range lower bound must be less than or equal to range upper bound"*. Two
problems with relying on that. It sends the reader into Postgres internals instead of at
the row they just wrote; and it is incidental, so narrowing or rewriting the EXCLUDE
constraint later removes a guard nobody knew they were depending on.

It is therefore stated explicitly as `academic_years_end_after_start` — but as a Drizzle
`check()` in `schema/academic.ts`, **not** as hand-written SQL. Everything above is
hand-written because drizzle-kit cannot represent it; `check()` it can, so this constraint
appears in a generated migration (`0002`) and survives regeneration like any other column.
The ADR-013 tax is worth paying only where it buys something, and here it buys nothing.

The bound is `>=`, not `>`. A one-day academic year is absurd, but absurd is not the same
as corrupting, and a constraint that refuses rows outside its stated rule is as much a
defect as one that lets bad rows through. `db:verify` asserts the single-day year is
accepted for exactly that reason.

Both need `CREATE EXTENSION IF NOT EXISTS btree_gist`, which the migration does first. A
gist index over scalar `uuid` or `boolean` does not work without it, and the failure
message — *data type uuid has no default operator class for access method gist* — does
not obviously point at a missing extension.

**Consequences.** **drizzle-kit cannot see `EXCLUDE` constraints at all.** This cuts both
ways: it will never drop them on a diff, because it does not know they are there — but a
regenerated `0001` will not contain them either. The block is fenced with a comment in
the SQL saying so. Since a constraint that is trusted but absent is worse than one that
was never written, `pnpm db:verify` queries `pg_constraint` for `contype = 'x'` directly:
their disappearance fails loudly on the next run.

Verification asserts behaviour, not existence. For each constraint there is a rejection
test *and* an acceptance test for the legitimate row that most resembles the rejected one
— the same dates in a different school, a second non-current year. A constraint that is
too broad passes a rejection-only suite while quietly breaking real usage, and the second
school in each pair is what makes over-reach visible.

It also asserts the rejecting constraint **by name**, and the date check is why that
matters rather than being pedantry. An inverted range is refused whether or not
`academic_years_end_after_start` exists, so an assertion that only asked "was this
rejected?" would pass against a database where our rule had never been applied. Comparing
`constraint_name` is what distinguishes *our stated rule fired* from *something fired*.
Postgres evaluates CHECK constraints before exclusion constraints, so the name that comes
back is the specific one, not the daterange error.

One trap this shook out: the "no rows leaked" assertion originally counted all
`organizations`. `pnpm db:seed` legitimately leaves rows there, so that check failed on
any seeded database for a reason having nothing to do with the schema — the sort of
failure that gets a suite ignored. It now keys on the `verify-trust` slug the script
itself inserts, which is the invariant actually worth asserting: nothing *this script*
wrote survived its rollback.


---

## ADR-023 — Only org-level roles see past academic years; everyone else sees the current one

**Status:** superseded by ADR-024.
**Context:** Phase 2 slice 1, `academic.service.ts`. Qualifies ADR-017.
The reasoning below stands except for its third bullet ("It is not a permission"). Wiring
the router revealed that bullet's premise was wrong; ADR-024 replaces the `YearAccess`
mechanism with an `academic_year:read_history` permission and records why. Read ADR-024
for the current rule.

A school accumulates a session every year, and almost nobody working inside it has any
business reading a closed one. A class teacher, a principal, an accountant all work in the
present: their questions are about the children in front of them now. The Trust is the
exception — comparing this year's collections to last year's, or auditing a session after
it closed, is exactly what an org-level role exists to do.

**Decision.** Reads of `academic_years` and `sections` take a `YearAccess` argument.
`all-years` returns everything; `current-only` adds `academic_years.is_current = true` to
the predicate. `yearAccessFor(authCache, orgId)` derives it: a caller holding any
unexpired **org-scoped** assignment in that org gets `all-years`, everyone else
`current-only`.

Four things about the shape, each of which was the alternative considered first:

- **It is a required argument, not an option with a default.** Either default is wrong in
  a way that is invisible at the call site: `all-years` quietly hands a section teacher
  the school's history, `current-only` quietly hides it from the admin who came for it.
  Requiring it means a new read method cannot forget the question exists.
- **It cannot be derived from the `DataScope`, which is the counter-intuitive part.** An
  org admin addressing one school gets `schoolId: <that school>` — *identical* to what a
  principal at that school gets — because a DataScope describes the addressed node, not
  the caller's standing. Deriving from `scope.schoolId === null` would strip the org admin
  of history the moment they opened a branch, and the bug would look like flaky
  permissions. The answer only exists in the caller's assignments.
- **It is not a permission.** `academic_year:read` answers *may you read years*, and both
  roles may. This is about *which rows*, which is what `can()` deliberately does not
  model. Adding an `academic_year:read_history` permission would be the more conventional
  move, and was rejected: permissions are per-org editable (ADR-011), so an admin could
  grant it to a class teacher and silently undo the containment. Row visibility that a
  tenant can toggle is not a rule, it is a preference.
- **The section join is where it actually bites.** Filtering `listAcademicYears` alone is
  theatre — a `current-only` caller with a stale year id from a browser tab or a bookmark
  can still list that year's sections, and from a section id reach its students,
  attendance, and marks. So `listSections` and `getSectionById` join `academic_years` and
  put `is_current` in the predicate, making a non-current id return nothing regardless of
  where it came from. Every later domain reaches its rows through a section or a year, so
  the containment is inherited rather than reimplemented per domain.

**Consequences.** A principal cannot read last year's sections. That is a real
restriction, and the mitigations are deliberate rather than accidental: the current year
is always readable by everyone, `getCurrentAcademicYear` takes no `YearAccess` at all, and
promoting a school to a new session is `setCurrentAcademicYear`, an org-level act. If a
school later needs "the principal may see the year they were principal for", the natural
implementation is a grant with `valid_from` / `valid_to` covering that session rather than
a widening of this rule.

The other half of the trade sits in `atSchoolLevel` / `atClassLevel` in the same file:
ADR-017 makes `scopeWhere` throw when a scope restricts a level the table cannot express,
which would give a class-scoped teacher a 500 for asking which year their school is in.
Those helpers widen the scope before the call, justified by a property of the entity — an
academic year has no class dimension, so "my class's years" and "my school's years" are
the same set, not a narrower one. **That argument does not transfer to students,
attendance, marks, or fees**, all of which have a real class dimension where widening
would hand a class teacher the whole school. The comments there say so at the point
someone would copy them.


---

## ADR-024 — Reading history is a permission (`academic_year:read_history`), asked strict-or-permissive like every other

**Status:** accepted. Supersedes ADR-023.
**Context:** Phase 2 slice 1, wiring `academic.router.ts` onto the service ADR-023 built.

ADR-023 got the *rule* right — most people inside a school work in the present, the Trust
audits the past — and the *mechanism* wrong. It derived year visibility from whether the
caller held any org-scoped assignment, computed by a bespoke `yearAccessFor()` helper
living in the service, deliberately outside the permission system. Connecting it to tRPC
made three faults in that choice concrete rather than hypothetical.

**The rejected-alternative bullet in ADR-023 was answering a question nobody had asked.**
It rejected an `academic_year:read_history` permission on the grounds that an org admin
could then grant it to a class teacher and "silently undo the containment". But that is
true of *every* permission — an admin can grant `student:read` at org scope too — and it
is not a loss of containment, it is the org exercising the per-org editability ADR-011
made a deliberate feature. The thing being protected against was a tenant configuring
their own instance, which is not a threat. Meanwhile the bespoke mechanism had a real cost
the bullet did not weigh: it put an authorization decision somewhere `can()` could not see
it, so the one audit surface that is supposed to answer "who can do what" was blind to it.

**"Org-scoped assignment" was a proxy for the wrong thing, and it excluded the people the
rule is actually about.** Under ADR-023 a principal — school-scoped by definition — could
never read a closed session, not even the one they ran last year. An accountant chasing
last year's unpaid fees, also school-scoped, was locked out of exactly the records the job
requires. The Trust/branch line is not the same line as present/past access, and hard-coding
the first as a stand-in for the second denied history to the roles most likely to need it.
A permission seeded to principal, vice-principal, and accountant (see
`defaultPermissions.ts`) draws the line where it actually falls, and leaves it where a
school can adjust it.

**Decision.** `read_history` becomes a real action on `academic_year` in
`RESOURCE_ACTIONS`. The service no longer knows how the answer is reached: `YearAccess`
and `yearAccessFor()` are deleted, and every year-scoped read
(`listAcademicYears`, `getAcademicYearById`, `listSections`, `getSectionById`) takes a
plain `includeHistory: boolean`. The router computes it and passes it down — services stay
HTTP- and policy-agnostic, which is the type chain's whole point.

**The subtlety is which authorization question the router asks, and it is not one question.**
ADR-017 established that "may you act on this node?" (strict, `can()`) and "what may you see
under it?" (permissive, `getDataScopes()`) are different, and `read_history` inherits the
split intact:

- A **single-year read** addresses that year's node. Strict is right — `ctx.can(READ_HISTORY)`.
- A **list** addresses a parent node (the school, often the org) and asks what is visible
  beneath it. Strict is wrong here for the exact reason ADR-017 gives: a principal holds
  `read_history` at their *branch*, not at the org node they must name to list years across
  the school, so `can()` would deny them a list they are entitled to. The permissive
  question — does any grant in the addressed subtree carry it? — is the correct one:
  `ctx.canWithin(READ_HISTORY)`.

Both are exposed as bound helpers on the staff ctx (`can` on `staffProcedure`, `canWithin`
on `staffListProcedure`), closed over the already-resolved node so a handler cannot ask
about a different one. Asking the strict question on a list was tried first and produced
precisely the false 403 ADR-017 warned about; the bug reproduced ADR-017's own example,
which is what made the fix obvious.

**Consequences.** The `is_current` join in `listSections` / `getSectionById` is unchanged
and remains load-bearing for exactly ADR-023's reason: it is what stops a `includeHistory:false`
caller reaching a closed year's sections with a stale or guessed id, and every later domain
inherits that containment through the section edge. What changed is only *who* gets
`includeHistory: true` and *how the router decides* — the row-level enforcement ADR-023
designed is kept wholesale. `getCurrentAcademicYear` still takes no flag: the current year
is visible to every scope, so there is no question to ask. The mitigation ADR-023 imagined
for "let the principal see the year they ran" — a time-boxed grant — is no longer needed
for the common case, since the permission now covers it directly; it remains the right tool
for genuinely temporary access, such as an external auditor.

---

## ADR-025 — The dev seed keeps the fixture org's permission matrix current; real orgs stay frozen

**Status:** accepted.
**Context:** Phase 2 slice 1, extending `smoke-authz.ts` to prove the
`academic_year:read_history` gate (ADR-024) end to end against the live database.

`org_role_permissions` is a per-org snapshot: `createOrganization` copies
`DEFAULT_ROLE_PERMISSIONS` once, and from then on the org owns its rows — editing the
defaults file never touches an existing org (`defaultPermissions.ts`; the per-org
editability ADR-011 calls a feature). Correct for a real tenant, which may have
deliberately diverged.

Wrong for the **demo fixture**. `demo-trust` was first seeded before ADR-024 added
`academic_year:read_history` (and the class teacher's `academic_year:read`), so its stored
matrix lacked both. The new smoke assertions then failed for a reason that had nothing to
do with the gate: the principal held no `read_history` and the class teacher no `read`, so
each got the wrong answer from correct code. A green run against a stale fixture would be a
false negative; the red run we got is a false alarm that buries the real signal. Either way
the fixture, not the code, was the variable.

**Decision.** `seed.ts` gains `syncDefaultPermissions(orgId)`, run for the demo org on
every seed. It re-derives the `DEFAULT_ROLE_PERMISSIONS` pairs and inserts them with
`onConflictDoNothing`. It is **insert-only**: it backfills what the matrix lacks and never
deletes, so it cannot clobber a deliberate edit and is a no-op on a fresh org that
`createOrganization` already filled.

This does **not** contradict ADR-011. The frozen-snapshot rule governs *real tenants*,
which are never seeded — ADR-020 keeps the seed a dev-only script and it refuses
`NODE_ENV=production`. The fixture is test scaffolding whose whole purpose is to exercise
the current code; keeping it aligned to the defaults is maintenance of scaffolding, not a
change to tenant semantics.

**Consequences.** Adding a permission to `defaultPermissions.ts` now flows into the demo
org the next time anyone seeds, so a smoke test for it works without a manual matrix edit
or a database reset. Real orgs are untouched: whatever drift a live tenant has from the
defaults is theirs to keep. The trade-off is that `demo-trust` can no longer be used to
test *divergence* from the defaults — a test that needs an org which has deliberately
dropped a default permission must create a second org, because this seed re-adds anything
removed.

---

## ADR-026 — Database and service failures become user-facing errors at the transport, not in the service or the client

**Status:** accepted.
**Context:** Phase 2, building the admin console. Follows ADR-022; does not change it.

ADR-022 put the academic-year invariants in the database and said, correctly, that
application code must not re-check them: a SELECT-then-INSERT guard races, and a
constraint does not. Nothing was ever written to handle the *other* half of that bargain.
When Postgres refuses a row, somebody has to say so in words.

Nobody did. There is no `errorFormatter`, and tRPC's default handling of an unknown throw
is to wrap it in an `INTERNAL_SERVER_ERROR` whose message is the original exception's. So
the most likely mistake anyone makes on their first day — entering a session whose dates
overlap the one already there — arrived as HTTP 500 reading *conflicting key value
violates exclusion constraint "academic_years_no_overlap_excl"*. A second failure mode was
worse because it looked like a bug in us: `requireSchoolId` throws a plain `Error`, so a
create that simply forgot to name a branch returned 500 with a paragraph of internal
explanation, when the honest answer is 400 and "choose a branch".

**Decision.** A middleware on both staff builders, `translateErrors` in `trpc.ts`, calling
a pure `translateError()` in `errors.ts`:

- A Postgres error is looked up **by constraint name** and becomes `CONFLICT` with a
  written-out message. Eight names are mapped today, covering every constraint a caller
  can currently trip across `academic_years`, `classes`, `sections` and `schools`.
- A known service `Error` — `requireSchoolId`, `createSection`'s two cross-branch parent
  guards — becomes `BAD_REQUEST` with user-safe wording.
- Everything else becomes `INTERNAL_SERVER_ERROR` with a fixed generic message.

**Why the transport rather than the service.** A constraint name is a database fact; a
`CONFLICT` is a transport fact. The service is the only layer that must know nothing about
either the caller or HTTP — that is what makes it callable from a script, a job, or a test
— so mapping there would mean teaching it about status codes. The transport is where both
facts are already in view.

**Why not in the web client.** Because the routers have two transports. Every procedure
with `.meta({ openapi })` is also a REST endpoint under `/api`, reached by curl, a future
mobile app, or a partner integration, none of which will import our error mapper. Doing it
server-side means one implementation and identical behaviour on both. The web client still
maps *codes* to copy for the cases it owns (expired session, forbidden, offline) — that is
presentation of an outcome, not interpretation of a database failure.

**Why a middleware and not an `errorFormatter`.** The formatter can rewrite the response
shape but not the error code, and the code is what is wrong here: a duplicate name has to
stop being a 500 and start being a 409. The HTTP status is derived from the `TRPCError`
code before any formatter runs.

**Why constraint names and not message text.** The name is ours — written in
`schema/academic.ts` or the `0001` migration — and changing one is a migration somebody
notices. The sentence wrapped around it belongs to Postgres and is localised by
`lc_messages`, so matching on it would make our error handling depend on a server setting
nobody in this repo controls.

Interpolated values (`2025-26`, the code `MAIN`, the overlapped session's dates) come from
the error's DETAIL line, which Postgres omits when the caller lacks SELECT on the indexed
columns. Every message therefore has a second wording that reads correctly without them.
The dates are rendered `DD/MM/YYYY` here rather than as ISO, because these strings are
shown to the user verbatim; and the printed upper bound of a `daterange` is the day *after*
the session ends, so it is decremented — reporting 01/04/2025 for a session ending
31/03/2025 sends someone hunting for a row that does not exist.

**Consequences.** Adding a constraint without adding a map entry degrades rather than
breaks: an unmapped `23505`/`23P01`/`23514` still becomes `CONFLICT`, with generic wording,
because "something already exists" is actionable even when we cannot say what. Any other
SQLSTATE is infrastructure — a dropped connection, a column missing after a bad deploy —
and becomes the generic 500.

**The service-error half is matched on message text, which is exactly what the paragraph
above forbids.** The difference is ownership: those strings are ours, in
`packages/services`, and nothing but a regex connects them to the map. Rewording one drops
it through to the generic 500 — less helpful, still not a leak, which is the right way for
this to fail. A shared error type thrown by services and read here removes the matching
altogether, and is worth introducing the first time a fourth condition needs it; three
entries do not pay for a new cross-package vocabulary.

Because an untranslated failure no longer reaches the client, it is `console.error`'d with
its cause. Without that the change would trade a leak for a blind spot, which is not an
improvement. Deliberate `TRPCError`s pass through untouched — a router's `NOT_FOUND`, the
permission gate's `FORBIDDEN` — so authorization messaging stays where it was decided and
`smoke-authz.ts` still asserts the same codes.

The boundary is the two staff builders, not `protectedProcedure` or `studentProcedure`.
Every write that can trip a constraint is a staff call today, and the other two tracks only
read. When the student portal gains writes, the same middleware goes on that builder; the
mapping is already independent of which builder calls it.

There is no unit-test harness in `@repo/trpc`, so this is verified by tripping the
constraints through `/docs` or curl and confirming a 409 with a human message and a 400 for
a missing branch. `pnpm check-types` cannot see any of it.

**Amendment (authz API-shape refactor, chunk B1).** The permission gate's `FORBIDDEN` now
carries two wordings instead of one: a caller who holds the permission *somewhere* in the
organization but not covering the addressed node gets *"A role you hold has X but not at
this {org|school|class|section}."*, while a caller who does not hold it at all keeps the
plain *"Missing permission: X."* This deliberately narrows this ADR's vagueness principle
for exactly one case, because the two failures have different fixes — a role change versus
an addressing change — and support could not tell them apart. It stays inside the leak
rule: both messages describe only the caller's own grant state, which `/me` already
enumerates for them, so nothing about other tenants or other users is disclosed. Note
that `trpc-to-openapi` puts tRPC error `message`s on the wire verbatim, so REST consumers
see these strings raw; that is acceptable for the same reason. Codes are unchanged
(`FORBIDDEN` either way), so every existing assertion and the web client's kind-mapping
are unaffected.

**Amendment (2026-08-26, security review).** The boundary moves: `translateErrors` now
runs on `protectedProcedure` and `studentProcedure` as well. The original reasoning —
those tracks only read — missed that reading is exactly where infrastructure lives: `/me`
talks to Redis and Postgres on every page load, and an outage there used to hand the
browser the driver's connection error verbatim. The student track is included before its
first router exists so the convention never has to be remembered under pressure later.
The mapping itself is unchanged and independent of which builder calls it; deliberate
`TRPCError`s still pass through untouched, so all existing codes and wordings hold.

---

## ADR-027 — A single-resource endpoint addresses its own resource

**Status:** accepted.

**Context.** Both staff builders derive the *addressed node* from whatever scope fields the
client chose to send — `sectionId ?? classId ?? schoolId ?? organizationId`
(`addressedNodeId`, `trpc.ts`) — and ignore `input.id`. For `byId`, `update` and `deactivate`,
that means authorization is evaluated against **a different node than the row being touched**.
The client must guess which node to name, and the gate checks an answer to a question nobody
asked. Two concrete failures fall out of the decoupling:

- A section-scoped teacher who belongs to Class 6-A is refused `class.byId` for Class 6 unless
  she thinks to name her section in the input — the row is inside her grant, but she addressed
  something else and was judged on that.
- Conversely, a caller may authorize against a node their grant covers while mutating a row
  somewhere else entirely; nothing ties the checked node to the written one.

This was an oversight of assembly, not a decision: no ADR ever weighed "authorize on the
claimed node" against "authorize on the target row". Recording it now so B4 implements a
decision rather than a reflex.

**Decision.** A single-resource endpoint addresses its own resource: when the input carries
`id`, the addressed node IS that id's node. Implemented as an `addressedBy: "id"` option on
the existing `staffProcedure` — not a third builder — which attaches
`staffScopeInput.extend({ id: z.uuid() })` itself, because tRPC middleware only sees input
that was parsed *before* it was attached; the validated id must exist by the time the gate
runs.

`organizationId` deliberately stays in the input. It is what gives `can()`'s cross-tenant
check (`ctx.node.organizationId !== ctx.organizationId`, `can.ts`) something to compare: a
row id from another trust fails it even though the node lookup would have succeeded. If a
later refinement derives the organization from the resolved node instead — dropping
`organizationId` from these inputs — that check becomes vacuous and the surviving tenant
guard is the belt-and-braces comparison in `scopeCovers` (`scope.ts`: assignment org vs node
org). That trade is noted here so whoever makes it makes it knowingly.

**Rejected alternative — keep deriving from scope fields.** It is the status quo that
motivated this ADR: it forces every client to know addressing rules per endpoint (the web
app carries a comment-length explanation per hook), and it authorizes a different node than
the one mutated, which is a correctness hole wearing a usability problem.

**Consequences.** Clients stop sending `schoolId` on update/deactivate calls; REST paths are
unchanged; the smoke matrix's addressing choices stop being part of the contract for these
nine endpoints, and its cells are updated accordingly, one router at a time. `useClass`'s
list-based workaround stays until ADR-028 lands (see there).

---

## ADR-028 — Permissive single-row reads: the row asks the grants, in memory

**Status:** accepted. **Amends ADR-017's read half** — strict stays authoritative for
mutations, and `getDataScopes` clipping stays authoritative for lists. Nothing else in
ADR-017 changes.

**Context.** ADR-017 routed single-resource reads through the strict question with the
addressed node taken from the client's scope fields, then filtered the fetch with that
node's `scopeWhere`. Three things break when the reader's grant sits *below* the table's
shallowest column:

- `classes` has no section column and `schools` has none at all, so a section-scoped teacher
  either trips the loud throw ADR-017 added or needs hand-written widening per service —
  each one an invitation to widen too far.
- The web app already carries the workaround: `useClass` reads `class.list` (permissive,
  widened) and picks the row, because the strict read cannot be addressed reliably (ADR-027).
  A workaround living in application code is a decision made by accident.
- The real question a single-row read asks is not "do you cover a node you named" but "**is
  this row inside one of my grants?**" — a property of the row and the cache, computable
  without asking SQL to express scope at all.

**Decision.** For reads of an existing row, the fetch is filtered by organization alone
(the tenant clip), and authorization is the in-memory coverage test:

```
getDataScopes(cache, permission, dataScopeFromRow(row)).length > 0
```

No `scopeWhere` on the resource table, no per-service widening helper for reads. This reuses
the function ADR-017 built for lists, asked once about one row; the clipping semantics are
already decided and tested there.

**Rejected alternative — stricter single-row reads** (cover-the-named-node only). It blinds
a section teacher to the class she belongs to and the sections she teaches in, which is the
exact defect the frontend workaround papers over. Strictness here buys nothing: the row is
one already-fetched record, not a filter that could over-reach.

**Sub-node grants and `read_history`, decided in writing.** The permissive computation
admits a grant *narrower* than the row's node when the role holds the permission at that
grant — a class-scoped grant answers a school-row question. That is deliberate, and the
codebase already says so: `defaultPermissions.ts` grants `academic_year:read` to the
class-scoped teacher with the comment *"Sees the year list to switch context; without
read_history the switcher offers the current session only."* The principle this fixes:
**the grant limits which school; the permission gates the capability.** Scope narrows where
in the tree you work; it does not silently subtract capabilities the role was given. For the
seeded roles nothing observable changes — `class_teacher` holds no `read_history` at any
scope — but the widening is structural and would otherwise be decided by implementation
accident during B7.

**Reconciling `RESOURCE_MIN_SCOPE`.** The map says `academic_year: "school"`, yet the default
matrix deliberately grants year permissions to class-scoped roles — the map contradicts the
matrix. Resolution, in order:

1. Min-scope stays **advisory**, as its own doc comment states ("Advisory only, never
   enforced in `can()`", `roles.ts`). It exists to hide noise in the permissions editor, not
   to second-grant the matrix.
2. The `academic_year` entry is annotated (not deleted) to say sub-school grants are valid
   for this resource, citing this ADR. Deleting it would also drop academic-year rows from
   `resourcesForScope("section")` editor views; annotating keeps the editor helpful while
   ending the contradiction.
3. **Enforcing min-scope inside `can()` is recorded as rejected.** It contradicts the map's
   stated contract, regresses ADR-024's direction — year visibility moved from scope
   mechanics into permissions precisely because scope-keying locked legitimate users out —
   and would break the seeded, commented session-picker grant.

**Consequences.** B7 replaces the strict-read calls in the academic services with the
coverage test and deletes the per-service widening-for-reads paths; `useClass` drops its
list workaround and returns to `byId`; the smoke matrix flips both subject_teacher cells
deliberately. Mutations and lists are untouched, so A2's other cells hold.







## ADR-029 — Subject-level access is a second fact, checked beside `can()`, never inside it

**Status:** accepted (2026-08-30, owner review — no amendments). Gates slice S4.3: the
implementation chunk moves on this basis.

**Context.** ADR-012 fixed the boundary: `role_assignments` is the **authorization**
authority; `section_teacher_assignments` records the **timetable fact** — "do not read the
latter to answer a permission question." But the scope tree has no subject axis, so `can()`
cannot express the question marks entry actually asks: *may this teacher enter CHEMISTRY
marks in 6-A?* The Phase-1 authorization review left this open and marked it **blocking
marks entry**: a `subject_teacher` scoped to a section can currently write every subject in
it — the Physics teacher can enter Chemistry marks. With S2 landed, the fact table exists,
is populated (seed + fixtures), and carries the `sta_subject_matches_role` CHECK binding
`subject_id` to `subject_teacher` rows only. The check is now implementable; nothing
consumes it yet, so this ADR fixes the mechanism, its failure shape, and its enforcement —
not any endpoint.

**Decision.**

1. **The fact lives in `@repo/services`, on the service that owns the table.**
   `assignmentService.hasSubjectAssignment(organizationId, userId, sectionId, subjectId):
   Promise<boolean>` — org-filtered, open rows only (`effectiveTo IS NULL`), role
   `subject_teacher`. An authz-side implementation is rejected: `@repo/authz` is imported
   by everyone and must stay free of domain tables; a DB query there inverts the dependency
   arrow (the ADR-020 argument, one level down) and would make `can()` impure.

2. **Procedures compose it through the builder, not a hand-rolled second check per
   endpoint.** `staffProcedure(permission, { subjectGate: true })`: the builder requires
   `sectionId` and `subjectId` in the procedure input (runtime-extended per ADR-027's
   mechanism, so omitting them is a validation failure, not a silent skip), and after the
   normal gate runs the assignment fact check. The phase-1 lesson is the rationale — a
   permission bug was found by clicking a link, and subject-content endpoints are exactly
   where a forgotten inline check is invisible. `check:builders` gains the matching static
   rule: a procedure whose permission writes subject-scoped content MUST set `subjectGate`
   (the list starts with `marks:*` writes and lives in `@repo/authz`'s `permissions.ts` —
   the vocabulary home, and the only env-free module the hermetic static guard can import
   without executing the runtime graph; re-exported from `@repo/authz`'s index;
   `homework:*` joins when its slice lands). Derived-section inputs (section resolved
   from a student's enrollment rather than named) are a recorded future amendment, not
   v1: marks entry is section-scoped in the UI, and the client names the section it is
   working in.

3. **Failure mode: NOT_FOUND, generic wording — an unassigned pair is indistinguishable
   from a nonexistent one.** `FORBIDDEN` would confirm the section+subject exist and the
   caller is merely unassigned; probing (section, subject) combinations must reveal
   nothing. The two refusal shapes are therefore: permission missing entirely →
   `FORBIDDEN` by the main gate (unchanged, ADR-017); permission held but no assignment
   fact → `NOT_FOUND` "Resource not found." (the gate's generic wording, not the
   endpoint's own). The teacher's own (section, subject) resolves — the non-vacuity
   control S4.4 pins.

4. **One indexed query per request, no cache.** `section_teacher_assignments_active_idx`
   (partial, `effectiveTo IS NULL`) serves the check. The Redis auth cache caches ROLE
   grants precisely because they are slow-changing; assignment facts are timetable data
   that changes mid-term (a teacher swapped periods must lose access immediately, not in
   five minutes). A short-TTL fact cache is recorded as rejected-for-now — revisit only if
   profiling ever says otherwise.

**The boundary stands, re-affirmed.** `can()` never consults assignments;
`hasSubjectAssignment` never consults roles. The builder composes both in order:
permission first (the FORBIDDEN shapes), fact second (the NOT_FOUND shape). A role grant
without an assignment row is a subject_teacher who teaches nothing here; an assignment row
without the grant is a timetable fact authorization refuses — the existing matrix already
covers that side.

**Rejected alternatives.** Subjects as scope nodes (hard rule 12 names school/class/
section; a subject axis would multiply per-year nodes and re-litigate ADR-011). The check
inside `can()` (inverts `@repo/authz`'s dependency direction; `can()` is deliberately pure
and synchronous). A second fact table (ADR-012 already resolved: one table, the SQL's).
`FORBIDDEN` failure (leaks which assignments exist). Inline per-endpoint checks (a
forgotten one is invisible — the exact failure the builders exist to make unrepresentable).

**Consequences.** S4.2 (the student owner-resolver) lands independently. S4.3 implements
`hasSubjectAssignment` + the `subjectGate` option + unit tests for its pure parts, and
extends `check:builders`. S4.4 pins the denials in integration + smoke: a subject_teacher
scoped to one section is denied the adjacent section's subject AND her own section's
adjacent subject — each indistinguishable from a nonexistent pair — while her own pair
resolves. The Phase-1 leftover "Subject-level access is not enforced" ticks when S4.4
lands. No endpoint consumes the gate yet; the marks slice (Phase 5) MUST use the builder,
and `check:builders` enforces that.

---

## ADR-029a — ADR-029 amendment: the subject fact constrains only the teaching role; permission + scope decide for everyone else

**Accepted (2026-09-11), superseding ADR-029's gate behavior.** The owner found the
original gate's collateral by clicking: an org admin holding `marks:create` (via
`ALL_PERMISSIONS`) opened the marks grid, typed, and was told "This record is no longer
available. It may have been closed or moved." — the UI's NOT_FOUND translation of the
gate's deliberately generic refusal. Nothing was closed; the gate had frozen every
non-teaching holder of the permission out of the entire feature.

**The amended rule (the owner's words, made precise):**

1. *Permission + scope decide.* If the caller holds the gated permission through any
   role other than `subject_teacher` — org_admin, principal, class_teacher, any custom
   role a school invents — the assignment check never applies. Their `DataScope` is the
   bound, exactly as for every other write. No role names are special-cased to bypass;
   the ONE constrained role is the teaching role the timetable fact belongs to.
2. *The union rule wins for dual hats.* A caller who holds the permission through BOTH
   the teaching role and another role passes everywhere their scope covers — more
   authority never means less capability, matching `can()`'s union semantics everywhere
   else. (The initial amendment draft constrained "anyone with subject-scoped
   assignment rows in the section"; the owner rejected that: the admin who also teaches
   Math would have had LESS power in their own section than in every other one.)
3. *The teaching role is constrained by its assignments.* Only `subject_teacher` grants
   are assignment-checked: the (section, subject) must be theirs, open. This is the
   original ADR-029 population — the Physics teacher entering Chemistry marks — and the
   swapped-out teacher whose assignment ended mid-term.

**The refusal is honest now:** `FORBIDDEN` — "You are not the assigned teacher for
this paper." The original's indistinguishable-from-nonexistent `NOT_FOUND` protected
against probing which (section, subject) assignments exist; under the amendment the
only callers reaching the refusal are teaching-role holders being told their OWN fact,
which reveals nothing about anyone else. The web error layer allowlists exactly this
message (its FORBIDDEN branch otherwise hides server wording — resolveNode's
missing-vs-not-yours conflation is load-bearing).

**Default matrix:** principal and vice_principal gain `marks:create` (data, per-org
editable as always) — the "teacher absent, principal enters marks" small-school case.

**UX twin (the bug that exposed all this):** the marks entry grid response now carries
`canEnter`/`canEnterReason` computed by the same `evaluateSubjectGate`; the page renders
read-only with the honest line for callers who cannot save, instead of editable cells
that refuse on typing. A grid that accepts typing but no-ops every save is the BUG-9
pattern wearing a different coat.

**Why not scope-based instead of role-based (the design tried first):** "anyone with
no subject-scoped rows in the section passes" reopens the teacher-swap hole — a
subject_teacher whose assignment ended but whose section-scoped role grant remains has
no rows, and would pass as "non-teaching staff." Keying on the role closes that hole
and matches the owner's framing exactly. The one role-name coupling is on the
CONSTRAINING side (the role whose meaning is the timetable), never on the bypass side.

**Consequences.** `evaluateSubjectGate` (exported from the trpc builders) implements
the rule; the `subjectGate` middleware consumes it; the marks entry read consumes it
for `canEnter`. The smoke's negative proof re-casts on a seeded Math-only teacher
(the demo teacher now teaches both subjects); its class-teacher and principal checks
flip to positives. The old smoke "principal is FORBIDDEN on the autosave" check
passed for a WRONG reason (a revocation experiment left the principal's grants
revoked through the exam section) — the experiment now restores immediately after its
own assertion. Truth table pinned at unit level (35), integration level (the authz
suite's gate describe, re-expectations), conformance level (router-shaped payloads),
and smoke level (HTTP).

## ADR-030 — Attendance records edit in place; the corrections table is dropped for a reason column

**Status:** accepted (2026-08-31, owner decision during Phase 3 planning; implemented in C5).

**Context.** The reference SQL (table 27) carries `attendance_corrections`: an append-only
audit trail where every change inserts a new row and flips the record's `record_status` to
`Corrected`. It is the attendance sibling of hard rule 3's financial ledger. But the two
domains are not equally exposed: money disputes are inevitable and legally load-bearing;
attendance disputes at this product stage are not. The reference itself hedges — five
statuses (`late`, `on_leave`, …) already let a teacher *record* reality rather than a bare
present/absent, which is most of what a corrections flow exists to capture. The five-status
model was already locked for Phase 3; a second table whose only job was to re-describe a
status change the statuses could hold directly was a structure looking for a dispute to
justify it.

**Decision.**

1. **`attendance_corrections` does not exist.** Records edit in place; nothing is appended.
2. **The "why" rides on the record when the editor says it:**
   `attendance_records.correction_reason` varchar(500), nullable. This is a FRONTEND
   convention the backend stores but never enforces — the UI asks for a reason when editing
   a PAST date and does not ask on same-day marking; the backend validates neither rule.
   A reason is data about the edit, not a precondition for it.
3. **The don't-wipe micro-rule is backend-enforced:** an update sent WITHOUT a
   `correctionReason` never clears a stored one (only an explicit reason overwrites). A
   reason-less re-mark of an already-edited row keeps the old note.
4. **The audit-lite trio is backend-owned:** `updatedAt` + `updatedBy` answer "was it
   edited, when, by whom"; `correctionReason` answers "why (if said)". Together they cover
   what a school actually asks of an attendance row; what they cannot answer is the full
   before/after diff.
5. **Hard rule 3 is untouched:** financial transactions remain append-only. This ADR
   creates no exception — attendance records are not money.

**Rejected alternatives.** Keeping the corrections table "for later" (a dead table with
live FKs constrains every query that touches records and has no reader). `record_status`
(`Marked`/`Corrected`/`Voided`) — a lifecycle flag nothing branches on in an edit-in-place
model; Voided would also collide with the double-mark guard (a voided row still occupies
the student/day/period key). Backend-enforced reason-on-past-edit (a "past date" rule
belongs to the school's clock and the UI's question, not to a tenant-agnostic API).

**Consequences.** The history a corrections table would have preserved — the SEQUENCE of
statuses a row passed through — is genuinely lost. If a school ever needs it, the retrofit
is additive: a new append-only table keyed on the record id, populated by the marking
service alongside the in-place edit (the service is the single write path, so the seam is
one place). No migration of existing rows would be required. The deferral is recorded in
the Phase 3 plan's "recorded deferrals" list; the C7 integration suite pins the don't-wipe
rule and the reason-preserving re-mark so the convention cannot silently erode.

## ADR-031 — Result flags (`counts_toward_result`, `is_graded_only`) live on `class_subject_mappings`, not on `subjects`

**Status:** accepted (2026-09-03, owner decision; implemented same day, migration 0009).

**Context.** The reference SQL (table 13) puts both flags on `subjects` with an
inheritance note on `exam_subject_schedules` (table 48): "inherited from subject but can
be overridden per schedule". That answers neither of two real questions. First, the flag
factually answers "does THIS class's Maths count toward the result THIS year?" — Class 1
Maths is commonly activity-based and excluded while Class 4 Maths is a numeric scholastic
subject, and a school can change its mind year to year. A subject-level flag is too
coarse; expressing the difference required duplicating the subject row ("Mathematics
Activity"), the very hack the school-level catalogue exists to prevent. Second, the
schedule-level override is too fine: Term 1's schedule saying `true` and Term 2's saying
`false` leaves the annual rollup (`student_final_results`) without a defined answer —
every reconciliation rule (all terms agree? any? majority?) surprises a school at
report-card time. The reference resolves none of this.

**Decision.**

1. **Both flags move to `class_subject_mappings`** — the per-(year, class, subject)
   template row. Their granularity (differs per class, per year) and lifetime (a change
   for next year is a new year's rows, never a mutation of shared state, per hard rule
   6's philosophy) match the layer exactly.
2. **`exam_subject_schedules` gets NO override columns** — the exam chain reads the
   mapping, and only the mapping. One row per (year, class, subject) means the annual
   computation always reads one unambiguous value. This explicitly supersedes the
   reference SQL's schedule-level override; if section-level variation (6-A activity
   Maths, 6-B numeric) ever proves real, it returns as its own ADR with a defined
   rollup rule.
3. **`category` stays on `subjects` as a CREATION-TIME seed only** — the mapping
   create flow prefills from it (`coscholastic` → excluded/graded-only;
   `scholastic` → counted/numeric), the school edits per class. It is never a read-time
   source: Class 1 Maths is scholastic yet excluded from totals.
4. **The flags are two INDEPENDENT booleans** — all four combinations are legitimate
   (Class 1 Maths: numeric but excluded; Art: counted but graded-only). Never collapse
   them into a mode enum.
5. **Narrow meaning, enforced:** `countsTowardResult = false` means "excluded from
   totals and pass calculation for every student taking this offering". It is NOT the
   CBSE best-5/elective counting rule (per-student selection — an exams-phase
   aggregation policy) and NOT per-student exemption
   (`student_subject_results.is_exempted`). Those mechanisms stay separate.

**Exams-phase obligations** (binding on whoever builds the exam chain; recorded here
because the phase does not exist yet):

- **Snapshot at computation.** Result computation copies both flags into
  `student_subject_results` alongside the existing `pass_marks` / `grading_scale_id`
  snapshots. A mid-year template edit then affects only future computations; Term 1's
  rows keep the values they were computed with.
- **Flip guard.** Once any `student_component_results` exist for a (year, class,
  subject), the mapping's `isGradedOnly` may not change — a mixed numeric/graded year
  would give the final rollup marks *and* a grade for one subject. Service-level, not a
  CHECK (cross-table). Until that table exists the guard is vacuous; write it when the
  exam chain lands.
- **Pass computation skips graded-only subjects** — they have no `pass_marks` to fail
  against; the pass/fail and compartment logic must read the mapping flag before
  comparing.
- **Year rollover copies the flags** — rollover recreates next year's mappings from
  this year's; it copies whole rows, and a test pins that the flags ride along.

**Rejected alternatives.** Keeping the flags on `subjects` (cannot express Class 1 vs
Class 4 without duplicating subject rows, fragmenting marks history). Moving them to the
exam schedule wholesale (hundreds of re-declared facts whose single mis-set value
silently changes a report card's total; and no answer exists before an exam is
scheduled, which report-card layout and the co-scholastic pipeline need). Subject-level
default + nullable per-class override (two sources of truth; every consumer learns a
COALESCE rule — more machinery than a two-flag problem earns).

**Consequences.** Migration 0009 copies each existing mapping's flags from its subject,
so no school's result behaviour changes as a side effect. Nothing consumed the flags
before the move (verified: zero references outside the schema), so no downstream code
changed. DOMAIN.md's report-card note now points at the mapping. When the exams phase
builds `exam_subject_schedules`, it builds WITHOUT the two override columns the
reference SQL shows there.

## ADR-032 — Board-neutral subject typing, and the publication / correction / eligibility model for exams

**Status:** accepted (2026-09-06, owner decision after a full design review; **supersedes ADR-031's storage location** and the reference SQL's subject/area design; implemented from migration 0013 onward).

**Context.** The reference SQL carries a CBSE-flavored 4-value `category` on `subjects`
(scholastic/coscholastic/vocational/language) and a fixed area enum on `coscholastic_assessments`.
Three failures surface under review. First, the vocabulary is CBSE CCE terminology the PRD's
ICSE/state/unaffiliated schools do not share, and behaviorally three of the four values are pure
labels — the real behavior decomposes into the two result flags plus one bit neither the flags nor
the enum captures: *does the subject get examined at all, or is it assessed by term-end grade?*
Second, schools experience subject "types" as report-card **widgets** ("Main Subjects",
"Co-curricular", "Personality") whose membership varies per class per year — the same subject is a
graded activity in class 3 and a marked elective in class 9 — and some schools split an all-scoring
marksheet into several widgets. Third, the design review surfaced independent gaps: mock exams
cannot coexist with the weightage CHECK `(0,100]` + sum-to-100; the subject-level pass mark has a
snapshot column but no config home; `terms.result_mode` conflates "standalone term card" with
"feeds the annual"; graded-only subjects have no entry path; publication was all-or-nothing across
a school; post-publication corrections had no batch story; and attendance eligibility risked
over-enforcement for schools that never hard-detain.

**Decision.**

1. **`subject_types` — school-defined, board-neutral.** New table: `name` (unique per school),
   `counts_toward_result`, `is_graded_only`, `assessment_mode` (`exam` | `term_grade`), `sequence`
   (report-card widget order), `is_active`. `class_subject_mappings` carries `subject_type_id` +
   `is_elective` + sequence. The flags live ON the type — one source of truth, edits lock once any
   referencing (class, year, subject) has assessment data (name/sequence stay editable), and
   reassignment to a type with different `is_graded_only` is the ADR-031 flip-guard flowing through
   the type. **This supersedes ADR-031's storage location** while preserving its principle: two
   independent booleans, never a mode enum, any combination allowed (including counted+graded for
   GPA-mode primary classes). The `category` enum and the `coscholastic_assessments` area enum die;
   a CBSE preset (`subjectTypes.applyPreset`) seeds the standard types; deactivate never delete.

2. **`assessment_mode` — how assessment data enters.** `exam`: full pipeline (schedules,
   components, marks entry; graded-only subjects get an implicit single "Overall" component, grade
   via `grade_obtained`, which the component-results CHECK already permits). `term_grade`: no exam;
   the (class) teacher enters grade + remarks per term in `term_assessments` — the reshaped
   coscholastic table, keyed `(student, term, mapping)` instead of an area enum. Class teacher is
   the default entry role (no subject-teacher assignment exists for areas).

3. **All-gradedOnly classes → GPA branch.** When every counted subject of a class is graded-only
   (lower primary), term/final aggregates are the grade-point average; percentage is suppressed;
   ranks order by GPA; pass/fail counting is skipped.

4. **Exam blueprint rules.** `exams.counts_toward_term_result` (mocks/practice run the full
   pipeline, exempt from the term sum-to-100). `exam_subject_schedules.pass_marks` — the subject
   pass mark configured per exam×class×subject, defaulting to Σ component pass marks (expresses
   "≥50/100 in total" alongside component-level `pass_marks`/`is_mandatory_pass`). Strict coverage
   validation (every counted subject scheduled in every counting exam) — relaxable later only
   additively. Template/config edits refused once assessment data exists. Lifecycle
   Draft→Scheduled→Ongoing→Marks_Entry→Under_Verification→Published→Locked as an explicit
   transition map with preconditions (→Under_Verification: all cohort rows ≥Entered; publish:
   freshness + readiness; exam Published when last class publishes).

5. **Scales.** `grading_scales.is_default` (one per school; per-component override remains the
   ICSE case). Bands are percentages, contiguous 0–100, validated gap/overlap-free.
   `Percentile_Rank` rejected in v1.

6. **Annual policy.** `terms.result_mode` = `weighted` (Σ term% × term weightage, weights sum to
   100) | `last_term` (annual = last term verbatim). Every term ALWAYS gets a standalone result.

7. **Publication.** Per-class `exam_class_publication` records; whole-exam publish is a loop.
   Verification optional: publish requires all cohort rows ≥Entered (no Drafts); Entered rows
   tolerated with a visible warning. New `marks:verify` permission — defaults class teacher /
   VP / principal, subject teacher excluded (no self-verify); schools adjust via roles. The verify
   UI is the review view of the entry grid, not a separate subsystem.

8. **Corrections.** Revision windows on `exam_class_publication` (`published → revision_open →
   re_issued`): during a window, each edit writes its `student_component_result_revisions` row
   first (hard rule 7) but no recompute/re-version; at close, ONE recompute, ranks once, and every
   rank-affected `published_report_cards` row re-versioned (`replaces_version`) atomically. A
   single-mark quick edit is an invisible auto-window of size one: one approval dialog with live
   impact preview. `computed_at` freshness gates publish and re-issue.

9. **Attendance eligibility — advisory only.** `exam_eligibility` never blocks entry or
   publication; it appears once on the readiness screen (below-bar list, one-click allow) and the
   decision + reason are recorded. Recompute on exam state transitions + manually; missing row =
   computed on demand.

10. **Ratified compute rules.** Grace order: must-pass subjects first, then largest deficit,
    never overshooting the pass line, caps respected. Compartment boundary evaluated after grace.
    Decimal library throughout; round half-up only at storage boundaries; percentage from stored
    totals. Resolved pass-policy snapshotted onto term/final results.

11. **Portal & product philosophy.** Admin = efficient ERP; parent = narrative layer rendered
    from published snapshots (type widgets, remarks, attendance ribbon, client-side print incl.
    class-set; server-side PDF deferred). **Rule 8 clarification:** the portal may derive analytics
    from PUBLISHED data only, never unpublished marks. Comparison privacy: aggregates/bands/
    percentiles yes, other students' identities or exact marks never, school-level opt-in. Marks
    entry autosaves per cell (single-row upsert, optimistic `updatedAt`).

12. **Elective seam.** Compute resolves each student's subject set through a resolver. v1 resolver
    = all counted exam-mode mappings of the class (roster from `student_enrollments`). The
    reference's `student_subject_enrollments` (table 23 — the resolved layer: "Exams,
    Attendance-per-subject, and Report Cards always read from here") remains the future source of
    truth; landing it later is additive (tables + resolver swap + backfill of exact Auto rows +
    generation/override workflow). Snapshots already freeze per-student subject lists per compute.

**Consequences.** The schema grows 15 → 17 (`subject_types`, `exam_class_publication` added;
`coscholastic_assessments` reshaped into `term_assessments`; `subjects.category` dropped; no
schedule-level override columns — ADR-031's prohibition stands). `exams` gains
`counts_toward_term_result`; schedules gain `pass_marks`. The reference's `subject_group_id`
columns and table are deferred with the elective machinery. Migration numbering starts at `0013`
(fees ended at `0012`). The owner authorized the build model: complete tested backbone before any
UI; view endpoints designed only with their screens
(`.kilo/plans/1788637674191-phase5-exams.md`).

## ADR-033 — Subject mappings can be ENDED (removed) with a guarded delete

**Context.** ADR-032's era left mappings immutable by design ("no DELETE, ever"): a
wrong mapping was to be structurally corrected, and `isElective` was a flag, not a
tombstone. In practice a wrongly mapped subject lingers in every picker that reads
mappings — the exam papers editor ("Add subject"), term-grade entry, the coverage
gate — and the only fix was the database. Mappings are TEMPLATE data (what this
class takes this year), not the ledger; the immutability stance over-applied the
append-only discipline that hard rule 3 reserves for money and hard rule 7 for
published results.

**Decision.** `subject_mapping:delete` exists and ENDs a mapping (a real row
delete, `assignment.subjectMapping.end` / `endClassSubjectMapping`). One guard
carries the whole decision: a mapping with `term_assessments` rows REFUSES —
those entries FK the mapping directly, so removing it would orphan assessment
data; the record is not the template. Everything else that references the
SUBJECT (exam papers, teaching assignments, computed results) survives by
construction. The principal holds the permission by default. This supersedes the
"no DELETE" comment in the assignment service explicitly.

**Consequences.** No schema change (no `is_active`/`effective_to` column — a
removed mapping can be re-added, which is the honest undo). The class curriculum
section gains a per-row Remove with a confirm dialog stating the consequence.
e2e/conformance pins: end works on a clean mapping; refuses on an entered one.

## ADR-034 — The student/parent-facing surface is mobile-only; the web app is staff-only

**Context.** The Phase 5 portal shipped as a web route group (`apps/web`
`(portal)`: phone sign-in, forced password change, published results,
print). The owner has decided families will never be served a web
frontend — the student/parent surface will be a mobile application.

**Decision.** The web app serves STAFF only. The family-facing product is
mobile, to be built as its own app (natively or cross-platform) in the
monorepo (`apps/mobile`), consuming the SAME API surface that exists
today: `studentProcedure` ownership authorization, the phone-credential
lifecycle (better-auth username plugin, must-change-password,
reset/change-phone), `published_report_cards` as the only
portal-readable store (hard rule 8 — unchanged), and the `portalExam`
router. Nothing backend moves.

**Consequences.** The web `(portal)` route group becomes a STOPGAP — keep
it working until the mobile app exists (it is finished, tested, and is
the living reference for the mobile app's API usage); delete it when the
app ships. Portal attendance/fees slices and any portal IA/
notifications/gamification work move to the MOBILE backlog — the web
stubs stay honest "coming next" placeholders or die with the route
group. The staff-side Portal Access management (activate / reset /
change-phone) is console work and stays on web untouched.

## ADR-035 — Staff logins are provisioned by the org, one password hand-off, forced change at first sign-in

**Context.** The `staff` table exists (ADR-008: employment identity,
`staff.userId` nullable, distinct from `user`), but no staff member can
be created or given a login through the product — the demo seed is the
only writer. Building the Staff & role management slice (contract →
service → router → UI) raises one real design decision: how does a staff
member acquire a credential?

**Decision.**

1. **A staff record and a login are separate acts.** Creating a staff row
   does NOT create a `user`. A login is provisioned later from the staff
   detail page ("Create login"), because a school may employ someone
   before they need console access, and deactivating a staff row must not
   silently decide what happens to a live credential.
2. **Provisioning = initial password + `must_change_password`.** The admin
   who creates the login sets an initial password and hands it to the
   staff member (in person or by phone). The user row is created with
   `mustChangePassword: true`, so the FIRST sign-in is forced through
   better-auth's change-password flow (the ADR-007 rider machinery,
   already proven for the portal). After that hand-off, exactly one
   person knows the credential — the audit trail stays attributable.
   Resetting a login re-arms the flag and revokes every live session,
   identical to the portal's `resetPassword`.
3. **The credential seam is the ONLY writer (hard rule 9).** User rows are
   created with `email: null` (no synthetic emails, ADR-007), the
   username is the `{org_slug}-{employee_code}` shape validated by the
   existing username plugin, and all password/session work goes through
   `@repo/auth/credentials` (`setUserPassword`, `revokeUserSessions`).
4. **Every grant, revoke, and credential act writes `authz_audit_log`** —
   `role_granted` / `role_revoked` (enum values that already exist) for
   assignments, `staff_login_created` / `staff_password_reset` (new enum
   values, one migration) for credentials. The Phase 1 debt "the audit
   table has no writer" closes here, with the first real callers.
5. **Deferred from v1** (recorded, not silently dropped): editing the
   role→permission matrix (`role_permission:update` stays
   display-only — orgs use `DEFAULT_ROLE_PERMISSIONS` until a real
   tenant asks), `staff:export`, staff invite-by-email, deprovisioning
   automation on staff deactivation (the UI warns; the credential stays
   until separately reset).

**Consequences.** Staff CRUD and role assignment follow the established
vertical-slice pattern (`school.router.ts` shape; role assignment
mutations are SENSITIVE permissions, so they bypass the Redis auth cache
and take effect immediately; assignment changes invalidate the affected
user's cache entry). Self-registration stays closed (ADR-021) — the org
is still the only identity issuer. The forced-change flow needs no new
machinery: the flag, the hook that clears it, and the console redirect
all exist from the portal work.

## ADR-036 — The permission matrix is editable, with two hard locks: never the org_admin role, never a role you hold

**Context.** Every org runs on `DEFAULT_ROLE_PERMISSIONS`, seeded once at
provisioning (ADR-011). `role_permission:update` existed in the vocabulary
and the SENSITIVE list from day one with no write path. The staff slice
(ADR-035) shipped the matrix as read-only and deferred editing. The owner
has now asked for it, with one explicit rule of their own: **an admin must
not edit their own role's permissions.**

**Decision.**

1. **Two server-enforced locks, refused with honest words:**
   - **The `org_admin` role is never editable** — it is the bootstrap role.
     An org that can strip it can brick itself: no user could grant anything
     back. The lock is on the ROLE, not the caller, so not even an
     org_admin can edit it.
   - **A caller cannot edit a role they personally hold.** The actor's own
     role types are resolved from their auth cache in the router; a match is
     a BAD_REQUEST naming the fix ("have a colleague make this change"). No
     self-lockout, even accidentally.
2. **Editing is batched, not per-click.** One procedure,
   `role.permissionUpdate`, takes `{ roleType, add: string[], remove:
   string[] }` and applies the whole diff in one call — the UI collects
   checkbox toggles behind a dirty bar and saves once. One mutation for a
   matrix change, one confirm for its blast radius ("every accountant in
   this trust gains 2 and loses 1, immediately"). Added permissions are
   validated with `isPermission` — an invalid permission cannot be named,
   still less stored; the unique index absorbs duplicate adds idempotently.
   `role.permissionReset` restores one role to the shipped defaults — the
   safety hatch, under the same two locks.
3. **Every changed permission writes its own audit row**
   (`permission_added` / `permission_removed` — enum values that existed
   from Phase 1), and the change ends with `invalidateOrgAuthCache(org)`:
   a matrix change affects EVERY holder of the role, so per-user
   invalidation is not enough. `role_permission:update` is SENSITIVE, so
   the gate reads fresh.
4. **The editor's vocabulary is served, not imported.** The web never
   imports `@repo/authz` runtime code; `role.permissionDefaults` returns
   both the org's current matrix rows AND the full catalog
   (resource → actions, grouped by display category) derived from
   `RESOURCE_ACTIONS`/`RESOURCE_CATEGORIES`. The UI renders resources
   grouped by category, each resource's actions as checkboxes.

**Consequences.** The matrix card gains an Edit affordance per editable
role; locked roles explain themselves (bootstrap role / you hold this
role). `syncDefaultPermissions` stays insert-only — editing an org's
matrix makes it DIVERGE from the defaults deliberately, and the "modified"
badge plus reset is how an admin sees and undoes that divergence. Only
org-level roles are editable as data; nobody edits a scope-specific
matrix because there is no such table.

---

## ADR-037 — Global phone identity for family logins (claim, not hand-off)

**Accepted.** Supersedes ADR-007's `{org_slug}-{phone}` username shape for all
*new* family logins (legacy slug usernames keep working until the migration
runbook below is executed — no silent break).

Context from the login review: per-student staff-typed passwords plus a
school-name picker fail on every axis — O(students) admin typing, paper/whisper
hand-off, exact-match picker, one login per org so cross-trust siblings need
two accounts, and `guardians`/`canAccessPortal`/`guardianId` all dead (nothing
reads them).

Decision:

1. **Identity is the 10-digit guardian phone, globally unique**
   (`user.username`, plain `^\d{10}$`). One phone = one `user` across schools
   and trusts. Schools create *links*, never accounts: first sight of digits
   creates the user (locked, no credential), every later sighting attaches
   another `(user → student)` link row. `guardianId` is written on each link
   so father/mother stay distinguishable; shared household digits dedupe to
   one login by the `(userId, studentId)` unique index.
2. **Parents set their own passwords via claim, staff type none.** Pending
   link + `phone + admission-no + DOB` (all already known at home) → sets the
   password. Same trio re-sets it when forgotten (sessions revoked, audit
   row). A second kid is link-only: signed-in parent proves *that* kid's pair
   (`verifyLink`), the password is never touched again. Claim/verify answer
   every mismatch with one uniform refusal (no field hints); abuse control is
   rate-limit only (per phone + per IP, lockout counts) — no breach-list, no
   OTP (cost), no fee-payment step-up (owner call, audit + receipts carry it).
3. **No school picker.** Phone lookup is global, so login is phone +
   password on web and the future app alike — same routers, no subdomain, no
   remembered school name.
4. **Staff lose credential buttons.** `activate/reset with password` and
   `changePhone` stay for legacy rows only; the supported acts are link
   status (pending/active), re-open claim (after ID check) and revoke link
   (`isActive=false` + `revokedAt`, never delete). A global rename by one
   org's staff would hijack other orgs' access, so no staff endpoint touches
   `user.username` at all — phone corrections edit the *guardian* contact and
   re-verify. `canAccessPortal=false` (or student deactivation) hides/revokes
   the link.
5. **Future student self-login** (`name+digits`) shares the same
   `user.username` column (all-digits vs contains-letters are disjoint, no
   prefix, no second column) — reserved, not built.

Non-goals: OTP/passwordless (SMS bill), per-student usernames now, portal web
screens (mobile-only per ADR-034 — the web stopgap only shrinks to phone-only
login), guardian-contact CRUD (no API exists; office verification stays
procedural until it does).

Migration runbook (EXECUTED on dev 2026-10-02 via
`apps/api/scripts/migrate-phone-usernames.ts`: dry-run counts, merge dupes
per digits with guardian backfill, strip to digits, revoke sessions once —
password-preserving, nobody re-claimed; 10 strips, 0 merges). The legacy
`activate/resetPassword/changePhone` stack, the slug fallback, and the
school picker were deleted in the same cutover; no coexistence remains.

---

## ADR-038 — Object storage behind a driver seam; URLs are stable app routes

**Status:** superseded by ADR-063 (2026-11-08); accepted 2026-09-29. First consumers: student photos and ID-card
backgrounds/logos (slice 2a).

**Context.** ID cards need full-card background images, school logos, and a
per-student photo; nothing in the stack stores binary objects yet. The owner is
getting an R2 (Cloudflare) account soon, but v1 must ship before that. Whichever
place the bytes live in, every consumer — an `<img>` tag, the print page, the
future designer — wants a URL that does not change when the backend does.

**Decision.**

1. **One storage service, two seams.** `packages/services/storage.service.ts`
   owns objects; its driver interface is `put / get / delete (+meta)`. Driver A
   (v1) is `postgres`: bytes live in `storage_objects.data` (`bytea`). Driver B
   (`r2`) is *declared, not built*: `STORAGE_DRIVER=r2` fails loudly with a
   named error until the R2 driver lands. The swap is a config flip plus a
   copy-the-bytes migration — no call-site changes, because nothing outside the
   driver knows where bytes live.

2. **Object URLs are stable app routes, never driver URLs.** Objects are served
   at `GET /api/storage/:id` from apps/api — session-authenticated, tenancy
   checked against the object's owning organization via the caller's active
   (non-revoked, unexpired) role assignments. Because every reference
   (`student_photos.object_id`, template `backgroundAssetId`, logo `assetId`)
   stores the *object id*, not a location, migrating to R2 later means copying
   bytes and flipping `STORAGE_DRIVER` — zero URL churn, zero data migration on
   the referencing tables. The route answers `image/*` only and marks responses
   `Cache-Control: private, max-age=31536000, immutable` — object ids are
   uuids, replacement writes a NEW id, so an id's bytes never change.

3. **Uploads are tRPC mutations carrying base64, capped hard.** No multipart
   infrastructure exists and none is needed at photo scale: the client resizes
   (~300×400 JPEG) before upload, the contract caps the base64 at
   ~512 KB of decoded bytes with an `image/jpeg | image/png | image/webp`
   allowlist, and the service re-checks the decoded size. The cap is
   deliberately inside the API's existing 1 MB JSON body limit, so no body-parser
   change rides on this feature. Larger media (PDFs, video) would want real
   object-store direct uploads — an R2-era concern, out of scope.

4. **Photos are one-per-student.** `student_photos` has a unique
   `student_id`; a re-upload upserts and the replaced object's bytes are
   deleted. Storage rows themselves are NOT under hard rule 2 (they are not
   user/student/payment/attendance/result records), and a dead bytes row behind
   a live pointer is worse than a hard delete: `deleteObject` is a real DELETE,
   and only ever called on objects nothing references any more.

**Non-goals / deferrals:** the R2 driver itself (seam only, per §1), public or
signed object URLs (everything is session-authenticated), the school logo
upload surface (the `logo` element accepts an `assetId`; the screen that
uploads a school logo is a 2b+ concern), and any quota/usage accounting.

## ADR-039 — The homework/assignments domain: resolution, snapshots, and the answer-key boundary

Date: 2026-10-03. Status: accepted. Ported from `docs/reference/assignment/06+07`.

The daily homework-diary domain lands as the `homework.*` tRPC namespace (the
`assignment.*` namespace was already taken by the teaching-assignment layer of
Phase 2 — subject mappings and teacher staffing are a DIFFERENT domain; the
shared `homework:*` permission vocabulary predates both). Two slices: A
(settings, rubrics, the assignment lifecycle, submissions, evaluations,
comments, acknowledgements, the family door) and B (question bank, the
per-assignment snapshot, attempts, auto-grading).

**1. The resolution moment.** `assignments` (authored) never reaches a student
directly. Publishing resolves the target sections' ACTIVE enrollments into
`student_assignments` rows with deadlines snapshotted — and that table is THE
authoritative per-student record; every other module (portal, future summary
jobs) reads only it. Resolution happens once, at publish: late joiners do NOT
get rows (the elective/backfill machinery of the reference's
`student_subject_enrollments` does not exist yet — `is_backfilled` /
`counts_toward_stats` are reserved in the schema). Publish-time caps
(`max_assignments_per_day`, weekends) are checked against the class's
EFFECTIVE settings (class override wins WHOLE over the school default — an
override row is a complete config row, not a field patch; a field-by-field
merge would mix the override with stale defaults).

**2. The snapshot and the lock.** Question sets are FROZEN COPIES
(`assignment_questions`), written when attached; editing the bank never
changes a live assignment. The set locks (`assignments.is_locked`) on the
FIRST attempt — after that, not even the author can swap questions. Material
edits to a published assignment (title/body/dates/resources/question set)
snapshot the pre-image into `assignment_revisions` first; drafts edit freely.

**3. The answer-key boundary.** `correct_answer` and option `is_correct`
never cross into a student session. Every family-facing read goes through an
explicit stripping step (`getStudentQuestionSet`), and correctness/marks reach
the family only through the attempt-result view, gated by the assignment's
`show_score` / `show_answers` / `show_explanations` policies (column defaults
are the policy when a school never saved a settings row). This is enforced by
SHAPE, not by discipline: the student read model's schema has no key fields.

**4. Grading.** Auto-grading covers mcq_single/mcq_multi, true_false, numeric
(tolerance), fill_blank (accepted-answer list), match (order-insensitive
pairs); short/long answers and file uploads always flag
`needs_manual_review`. When nothing needs a human, the submitted attempt
writes its own `is_auto` evaluation immediately (the family sees the score at
once); otherwise the teacher's per-answer grades finalize the attempt, and
the evaluation is written through the attempt-scoring policy's selection
(best/latest/first). Evaluations are append-only with `is_current` flipping;
the denormalised columns on `student_assignments` always mirror the current
row. Scores here NEVER feed exams or report cards. Submissions (the
free-form text/file/link channel) are versioned and immutable; the late rule
is exactly two sentences: past `effective_close_at` is never submittable,
past `effective_due_at` only when the policy allows.

**5. Permissions.** `homework:create/update/delete` were already
subject-gated (ADR-029) — the teaching role must hold the (section, subject)
fact; admin roles pass on scope. Two actions joined the vocabulary:
`homework:grade` (evaluating a student — subject-gated for the same reason)
and `homework:comment` (the Q&A threads — conversation, NOT subject content,
so not gated). Settings and rubrics are school configuration and ride the
existing `school_settings:read/update`. Row-addressed subject-gated routes
ALSO carry `sectionId`+`subjectId`, and the service verifies the pair
describes the row — otherwise a teacher's legitimate gate fact on one pair
could edit or grade a stranger's row on another.

**6. Adaptations from the reference SQL** (deviations, all deliberate):
uuid PKs; `organizationId` + `schoolId` on every table for `scopeWhere` (hard
rule 1); file references point at `storage_objects` (ADR-038), not a `files`
table; statuses are pgEnums in lowercase house style; v1 targeting is one
section per assignment at the ROUTER (the `assignment_targets` table already
supports multi-section and individual students); group projects, the
`student_assignment_summary` aggregation job, the background worker (Missing
sweeping, scheduled publishing, reminders), and recurring series remain
schema-only deferrals.

## ADR-040 — The homework sweeper: time-driven transitions without a queue

Date: 2026-10-03. Status: accepted. Amends ADR-039 (implements its recorded
worker deferral).

Three of the homework domain's state changes are TIME-driven, not
event-driven: a `scheduled` assignment must publish when `publish_at`
arrives; rows of a published/closed assignment past `effective_close_at`
must become `missing`; (later) summaries must rebuild. No HTTP request
exists to run them, so a sweeper runs on a fixed interval in the Express
host (`setInterval`, default 60s, `HOMEWORK_WORKER_DISABLED` kill switch —
disabled by default so test suites that build their own late rows and drive
the sweeper function directly never race a live tick).

**Design rules, each bought by a proof:**

1. **The sweeper is domain logic in `@repo/services`**, driven by a dumb
   host loop. The loop owns only the clock, the in-flight guard, and
   graceful shutdown; every transition lives where the domain lives and is
   integration-testable without waiting on a timer.
2. **Idempotency replaces job bookkeeping.** Every transition is a
   set-based `UPDATE ... WHERE state-and-time clause` (and scheduled
   publish re-runs the exact `publishAssignment` service, so clock-publish
   and button-publish are one behavior). Running twice, or after a week of
   downtime, is correct by construction — the database is the queue.
3. **The clock is the database's `now()`**, never the app's: the deadline
   columns were written by Postgres, and N app instances must not disagree
   about "past due".
4. **Mutual exclusion is a REDIS LEASE** (`SET NX PX 4min`), not a Postgres
   advisory lock — this deployment's Postgres sits behind a
   transaction-pooling proxy where session state (advisory locks included)
   is not per-client, which a probe proved before the design was chosen.
   The lease is best-effort BY DESIGN: the sweep is safe to run twice, so a
   Redis outage degrades to a harmless duplicate sweep, never a skipped
   sweep. A dead instance's lease lapses; a slow sweep releases only its
   own holder value.
5. **Human decisions are inviolable.** The Missing sweep's WHERE touches
   only `assigned`/`in_progress` rows of PUBLISHED **or CLOSED**
   assignments (a cancelled assignment's rows are not missed work; a
   teacher-closed window still is) and excludes `is_backfilled` view-only
   rows. An extension that outlives the sweep moves `effective_close_at`
   past the sweep's clock — and `grantExtension` revives a just-missed row
   anyway.
6. **Failures degrade.** A refused scheduled publish (per-day cap, vanished
   section) is logged and retried next tick without poisoning its siblings
   (each publishes in its own transaction, capped per tick). A failed tick
   is logged and retried. `/health` carries the sweeper's heartbeat
   (`lastSweepAt`) because a worker that silently stops is worse than no
   worker.

---

## ADR-041 — The public site engine: section library over published snapshots at `{org-slug}.mskool.in`

Date: 2026-10-05. Status: accepted. First tenant: Ujjwal Kids World
(`ujjwalkidsworld.com` port; content inventory in
`docs/reference/ujjwal-content-inventory.md`).

**Context.** Orgs want a public website at `{org-slug}.mskool.in` without
each becoming a bespoke build. Private-school sites in this market share one
skeleton (hero, stats, programs, campuses, gallery, faculty, FAQ, contact)
and differ in content and skin, not in structure.

**Decision.**

1. **A section library, not per-org sites.** The unit of composition is a
   typed *section* (hero, stats, card-grid, gallery, faculty, faq, contact,
   …) with a Zod content schema in `@repo/contracts` and a React renderer in
   `apps/web/src/components/sites/`. A *preset* ("template") is data: a
   default section order + theme token values. No per-org code is ever
   written; bespoke demand ships as a new section variant or a new preset
   (optionally org-exclusive via the preset's visibility). Section order is
   an ordered array of section keys on the site row — an org drops,
   reorders, or repeats a section without code; a truly new section type is
   new code in the library.

2. **Draft/published split; the public path reads the snapshot only.**
   `org_public_sites` keeps `draft_content` (what the staff editor edits) and
   `published_content` (what `{slug}.mskool.in` serves). Publishing copies
   draft over published wholesale — the public side never reads a
   half-edited state, mirroring hard rule 8's spirit. Unauthenticated
   `publicSite.*` routes read `published_content` ONLY, and never join
   toward staff/student/operational tables.

3. **Faculty is content-copy in v1; opt-in live projection is the declared
   upgrade.** The public router must not query `staff` (an unauthenticated
   reader near operational tables is a leak by accretion). v1 renders
   faculty from the published content list, curated in the editor. When the
   staff module is populated for a tenant, a projection follow-up (a
   whitelisted-column read of `is_public_profile` staff rows) may replace
   the copy; the section's content shape does not change.

4. **The tenant is the site owner (ADR-001).** The site hangs off
   `organizations` (one row per org, slug-keyed), not off schools; a school
   is content inside the site (e.g. the campuses section), which is why the
   `scope_nodes` rule (hard rule 12) does not apply here — nothing here is
   staff-authorizable.

5. **Routing is a middleware rewrite, one Next.js app.** `apps/web/src/middleware.ts`
   maps `{slug}.mskool.in` (and a `?org=slug` dev override) onto the
   `(public)` route group. Wildcard DNS + wildcard TLS are deploy-time
   prerequisites, not code. Unknown slugs render a branded not-found page.

6. **Public media is static, not the ADR-038 store — for now.** ADR-038's
   object route is session-authenticated by design, which an anonymous
   visitor cannot present. v1 ships public-site images as static files under
   `apps/web/public/sites/{slug}/` referenced by URL from the content JSON.
   When ADR-038 grows a public-serving story (signed or public objects), the
   URLs migrate and this clause is superseded — content shape is unaffected.

7. **The staff editor is a `publicsite` domain.** Editing goes through
   `staffProcedure('public_site:edit')`-gated tRPC routes calling
   `PublicSiteService` in `@repo/services` (organizationId is a required
   argument per hard rule 1). `public_site` joins `RESOURCE_ACTIONS`
   (`read`, `edit`, `publish`) so grants stay fine-grained.

**Non-goals / deferrals:** the admission enquiry form (CTA points at
contact/tel until it exists; recorded as its own future domain), the
drag-drop page builder, custom domains, per-branch sites, theme
user-interfaces beyond token fields, and a canvas/free-layout block.

---

## ADR-042 — Object visibility: a public read path inside the ADR-038 store

Date: 2026-10-05. Status: superseded by ADR-063 (2026-11-08). Amends ADR-038 (adds a public read path);
supersedes ADR-041 §6 (public-site media no longer static files).

**Context.** ADR-041 shipped landing-page media as static files under
`apps/web/public/` because ADR-038's object route is session-authenticated and
an anonymous visitor cannot present a session. That decision aged badly within
a day: 150 binaries committed to the repo, and the future site editor has no
upload/delete story, since its media would need the very store the public site
cannot read from.

**Decision.**

1. **`storage_objects.visibility`** (`private` default / `public` enum column).
   A row is never public by accident: the default is private and the flag
   flips only through an explicit write at upload time.
2. **`GET /api/public/storage/:id`** serves ONLY `public` rows, unauthenticated,
   `Cache-Control: public, max-age=31536000, immutable` (ids are never
   re-pointed; replacement mints a new id). A private object and a missing id
   are the same 404 — the route cannot probe existence. Images only, own rate
   limiter so anonymous scraping cannot consume the general limiter's budget.
3. **Public-site media moves into the store.** Site content references URLs of
   the form `/api/public/storage/{id}`; the seed (and later the editor's
   upload flow) puts objects with `visibility: public` and writes the returned
   id into the content JSON. `apps/web/public/sites/` is purged from the repo;
   the files remain on disk only as seed input. ADR-041 §6's static-file
   arrangement is dead.
4. **R2 unchanged.** This is orthogonal to the driver seam: when the R2 driver
   lands, public and private bytes migrate the same way (copy the bytes, flip
   `STORAGE_DRIVER`), and the two routes keep answering.

**Non-goals:** signed URLs with expiry (nothing needs time-boxed access yet),
a public listing/discovery endpoint (never — enumeration is the leak),
per-object ACLs beyond the binary flag.

---

## ADR-043 — The mobile app: one Expo binary, staff shell first, same API surface

Date: 2026-10-12. Status: accepted. Refines ADR-034 (fixes "natively or
cross-platform" to Expo, one binary, two shells); amends ADR-010 (route
groups gain a native counterpart).

**Context.** The owner has set the product direction: a fully mobile-operative
SMS, built staff-side first on Expo, family-side later with a deliberately
different, richer UI. The homework backend (ADR-039/040) is complete with no
client; attendance, fees, exams, and staff backends are complete with a web
console client. The question is how the mobile client is shaped so the whole
admin surface can land on it step by step without rewiring, and the family
surface later without a second app.

**Decision.**

1. **One Expo app, `apps/mobile`, two shells.** `(staff)` (org/branch/session
   context, permission-gated tabs) ships first; `(family)` (child switcher,
   bottom tabs) lands with the family phase. Post-login routing reads
   `me.get`: staff-kind → staff shell, student-kind → family shell. No
   separate staff/family store listings; that split stays available later
   with no backend change.
2. **One additive backend exception: auth.** Mobile consumes the same
   routers — staff namespaces with `organizationId` in inputs, `portal.*`
   under ownership — and imports `type AppRouter` only, exactly like
   `apps/web`. A column rename breaks mobile at compile time. No
   mobile-only endpoints unless a measured performance case forces an
   aggregation; dashboards compose queries client-side. The single exception
   is better-auth transport: the server gains the `expo()` plugin plus the
   app scheme in `trustedOrigins` (additive — web's cookie flow is
   untouched), because native has no cookie jar and the tRPC link must
   attach `authClient.getCookie()` as a `Cookie` header itself.
3. **Login mirrors the web's two doors, minus the dead one.** Staff:
   email + password. Family (with the family shell): ADR-037's phone-only
   claim flow — digits → account-status → password or first-claim trio — no
   school picker, no org slug. Any description of `{org_slug}-{phone}` plus
   picker is stale since the ADR-037 cutover and must not be copied into
   mobile.
4. **Online-only with retry.** No offline queue, no conflict resolution; a
   dead network is a retry state. Money paths keep the web's discipline: no
   optimistic updates, idempotency key per attempt, server receipt as the
   success story.
5. **One token system, two brand packs.** Spacing/type/radius/motion scales
   are shared; `(staff)` resolves a restrained palette, `(family)` a rich
   one, through the same component API. Components promote
   inline → screen-colocated → `components/` only on second use.
6. **i18n keys from day one, English strings only.** `t("domain.key")`
   everywhere; `expo-localization` + `i18next`, `en` fallback, persisted
   override. Later locales add files, never touch screens.
7. **Phases are build order, and endpoint tables are the completion
   record.** Each domain phase ticks every procedure in its namespace
   (staff door in the admin phase; the portal door with the family shell).
   Unticked rows are the resume point. See `docs/MOBILE_PLAN.md`.
8. **Forms are the contracts; rows are the router outputs.** Row shapes from
   `inferRouterOutputs<AppRouter>`; no runtime contract import — mobile
   validates on the server and imports `@repo/contracts` as types only
   (superseded by ADR-048). The wire stays the web's (no superjson:
   timestamps as strings, money as decimal strings).

**Non-goals for the admin build:** timetable (reaffirms the PRD refusal —
no tables exist, only forward-references in comments); push/WhatsApp
delivery (in-app feed first, delivery its own later phase); gateway
payments (read-only fees first; ADR-009 webhook with live keys later);
EAS/store setup and Sentry (at store-build time, not before).

**Consequences.** `apps/web` `(portal)` stays the stopgap until the family
shell ships, then dies per ADR-034. Teachers' "stay on responsive web"
interim stance is superseded: the staff shell is the operative surface.
`EXPO_PUBLIC_*` env discipline mirrors the web's `NEXT_PUBLIC_*` rule
(CONVENTIONS.md).

---

## ADR-044 — Every in-school staff role holds `school:read` by default

Date: 2026-10-18. Status: accepted. Clarifies ADR-011 (defaults vs org-owned
matrix); supports ADR-043 (mobile context).

**Context.** The mobile walk (2026-10-18) found the class-teacher persona
resolving no branch: `me.get`'s `memberships[].schools[]` is computed under
`school:read`, and the teacher roles did not hold it. The branch chip, the
school-scoped attendance-policy read, and the web Branches list are all the
same read: the identity of the school the caller already works in.
Withholding it forced a client-side org fallback or a `memberships`
extension — both would route around the scoping model instead of through it.

**Decision.** The DEFAULT matrix grants `school:read` to every operational
in-school role: `class_teacher`, `subject_teacher`, and `librarian` join
`principal`, `vice_principal`, `accountant`, and `staff_coordinator`
(`org_admin` holds it via ALL_PERMISSIONS). Owner direction: "every role in
the school should get school:read." The read stays scope-clipped — a caller
resolves only schools their assignments already reach (a section-scoped
teacher resolves exactly her school) — and the school record is branch
identity (name/code/board/address/contact/logo), not academic or financial
reach. Defaults only: an org may still revoke it per role (ADR-011). One
service adjustment rides with the grant: `organizationService.listSchools`
was the single caller still handing raw class/section-depth scopes to a
school-level table, so the new grant made `me.get` throw for a class teacher;
it now clamps with `atSchoolLevel`, the documented rule for entities with no
class dimension. No router, contract, or client change.

**Consequences.** Class teachers and subject teachers get the branch chip and
branch-scoped reads in the mobile app; the web Branches navigation item
appears for those roles, scoped to their school. Demo fixtures are backfilled
by the seed's INSERT-only `syncDefaultPermissions`; production orgs are
untouched by construction (defaults are copied once at provisioning).

---

## ADR-045 — Mobile server state is never cached by the HTTP layer; offline requests fail honestly

Date: 2026-10-20. Status: accepted. Extends ADR-043 (mobile server state).

**Context.** The attendance management walk (2026-10-19/20) found two
transport-level failures. (1) Expo's native fetch keeps a disk HTTP cache
(`cache/http-cache`); tRPC queries travel as GET, so after a save the
invalidated refetch was answered from the stored body — the DB changed, the
screen kept the old row, and the API never saw the request. (2) React Query's
`onlineManager` (wired to `expo-network`) paused queries while offline: a
screen with no cache showed a skeleton indefinitely, and a paused mutation
would sit on “Saving…” and fire later, after the user thought it failed. The
chunk-2 walk had already flagged the paused-offline path as unverified.

**Decision.** Treat server state as uncacheable by the transport and make
offline behaviour explicit at the request layer:

- the API sets `Cache-Control: no-store` on every `/trpc` response;
- the mobile tRPC link sends a per-request `cache-control: no-store` header
  (belt for entries stored before the API change);
- the mobile `QueryClient` uses `networkMode: "always"` for queries **and**
  mutations. Reads attempt, fail into the existing connection copy + Retry,
  and recover on reconnect; writes fail with the same copy and write nothing.

No offline queue or persistence is introduced: the app is read-only offline.

**Consequences.** Every data screen reuses its existing error/retry state
instead of adding offline UI. A dead-zone request is bounded by the existing
15 s tRPC deadline. The same no-store header protects the web client from
browser HTTP caching of authenticated GETs. A later offline-write feature must
introduce an explicit queue, not remove `networkMode`.

**Alternatives rejected.** Per-screen offline banners (would have left the
paused mutation hazard); `networkMode: "online"` + cached-first UI (no
persistence exists, so there is nothing honest to show).

---

## ADR-046 — Half day is a marked day, never a present day; recent history is one bounded read

Date: 2026-10-23. Status: accepted. Extends ADR-043 (mobile staff surface); it
adds a display bucket to the existing attendance summary and reads the
authoritative `daily_attendance_status` layer.

**Context.** The register walk (2026-10-23) found that half day disappeared from
reports: `attendance_summary` had no half-day bucket, so the UI could count it in
the draft but not explain it in the year view or the student detail. The official
attendance percentage is the exam-eligibility figure and must remain an all-day
number. The same walk needed a paper-register glance at the last few marked days
without issuing one request per student.

**Decision.**

- Add `attendance_summary.days_half_day` as a display bucket. A half day counts
  toward marked days and the present-share denominator, but not toward
  `days_present`; the generated official percentage is unchanged.
- Recompute and backfill the bucket from `daily_attendance_status` only (hard
  rule 5), never from `attendance_records`.
- Expose `attendance.statusHistory` as a staff read (`attendance:read`) for one
  section across an inclusive date range capped at 45 days, scoped through the
  status table's own scope columns. It is read-only and has no student-portal
  counterpart.
- The client folds the response to the last five marked days before the selected
  date; no N+1 requests and no new report surface.
- The same bounded read also supplies the day picker's marked-day dots and one
  student's month map. Both ask for one calendar month at a time and filter to
  the addressed section/student on the client.

**Consequences.** Summary composition and the student detail can name half day
without promoting it to present. The official rate stays comparable across
schools and years. The change is one additive migration plus a bounded read. If
the school later wants half day weighted as 0.5 present for the official rate,
that is a new ADR and a new number, not a reinterpretation of this column.

**Alternatives rejected.** Reusing `days_present` for half day (would inflate the
official rate); a new materialized report table (duplicates the summary read
model); an unbounded history endpoint (a report, not a register glance).

---

## ADR-047 - The staff shell runs in the branch's current session; changing a session is an admin act, not a viewing mode

Date: 2026-10-23. Status: accepted; points 2 and 5 superseded by ADR-066 (mobile
gets web's session picker). Supersedes the global year picker in
`docs/MOBILE_PLAN.md` §6.1; refines ADR-043 (mobile staff shell).

**Context.** The plan inherited the web console's three context switchers
(organization -> branch -> academic year) without asking whether a phone wants
all three. The owner's direction for Step 1 was explicit: "app is app - do
whatever is good for mobile". A phone is a personal working surface used in a
corridor between periods, not a desk console. A teacher's job is today's
register in the session the school is actually running. A global year picker
would (a) invite marking attendance in a closed session, (b) add a fourth piece
of shell state every screen must respect, and (c) imply the app has a
"history browsing" mode it does not have.

**Decision.**

1. The staff shell resolves **organization -> granted branch -> that branch's
   current session** (`academic.year.list`, the row flagged `isCurrent`).
   `academic.year.current` is not called: it demands the caller COVER the
   school node, so a class/section-scoped teacher gets a 403.
2. **There is no user-selectable year in the shell.** The session is a fact the
   More screen displays, not a control.
3. **Branch is selectable only when the grant covers more than one.** A single
   branch renders as a plain line with no chevron; the persisted branch id is a
   convenience, revalidated against `me.get` on every new session.
4. **Changing the current session is an administrative write** in Sessions
   management (`academic.year.setCurrent`), reviewed with a confirm, and lands
   in the next slice - not a personal viewing mode.
5. **History lives inside the surface that needs it.** A read surface that can
   look backwards (attendance calendar, reports, results) carries its own
   bounded year/period control inside that screen, defaulting to the shell's
   current session. No screen invents a second global context.

**Consequences.** Shell state is two ids, not three. Screens no longer need a
"current year != selected year" guard. Web keeps its year picker: a desk
surface, and its own ADR-adjacent choice. Branch and session *management*
(`school.create/update/deactivate`, `academic.year.*` writes) remains in the
Step 1 backlog as an admin surface, gated by permission, not by role name.

**Alternatives rejected.** A year picker in More (the web model) - wrong
affordance for a corridor, and a foot-gun for marking. Hiding the session
entirely - a teacher must be able to see which session she is marking. A
per-screen year chip everywhere - clutters the screens that never look back.

---

## ADR-048 - Mobile imports shared packages as types only; the server is the only validator

Date: 2026-10-23. Status: accepted. Supersedes ADR-043 §8 ("Validation schemas
from `@repo/contracts`").

**Context.** ADR-043 §8 assumed mobile would reuse the web's contracts the way
the web does. The Step 0 foundation spike measured the cost: importing one
runtime contract module into the native bundle pulled the schema graph in -
1616 -> 1834 modules, 4.3 -> 5.3 MB - because `@repo/contracts` is built on
`drizzle-zod` over the Drizzle schema. A phone downloads that on every cold
start; a server-side truth it cannot enforce anyway.

**Decision.** `apps/mobile` may import `@repo/contracts`, `@repo/db`,
`@repo/services` and `@repo/trpc` **only with `import type`**. The one runtime
import is `type AppRouter` from `@repo/trpc`, which erases at build time and
keeps the column-rename type chain intact. Form validation is either local UI
rules (required, lengths, equality, numeric range) or the server's answer; the
server is the only validator. Client-side formatting helpers are ported into
`apps/mobile/src/lib/` with their own unit tests (`format.ts`), never imported
from a server package. tRPC errors map to copy keys in `lib/errors.ts`, so the
server's refusal is the state the user sees.

**Consequences.** No shared validator means no drift between client and server:
the server's rejection is the contract. A helper needed on both sides is either
duplicated deliberately with tests on each side or promoted to a new
client-safe package - and that promotion needs its own measurement, not an
assumption. The bundle stays at foundation size, which is what the spike
proved.

**Alternatives rejected.** Importing contracts and tree-shaking zod (measured:
still pulls the schema graph). A `contracts/client` entry point exposing only
zod-safe schemas (real work, no consumer yet - revisit only if a third client
needs one). Validating on the client and trusting it (ADR-001: never).

---

## ADR-049 - Ledger rows carry a cash effect; offsets mirror every credit; opening balances are paid through the ledger link

Date: 2026-10-26. Status: accepted. Refines ADR-009 and hard rule 3; does not
rewrite any existing ledger row.

**Context.** The mobile fees device walk found three ledger-semantics gaps
(`.kilo/plans/2026-10-26-mobile-fees.md`, gaps 10-12). `financial_transactions`
mixes two kinds of row under one `direction`: cash that arrived or left
(`fee_payment`, `late_fee_charged`, `fee_refund`, `cheque_bounce_charge`) and
movements of what is *owed* (`opening_balance` credit, `waiver_applied` /
`concession_applied` debit). Summing credits as "Money in" counted a
carried-forward receivable as income. A bounce or reversal offset only the
principal, so the late fee frozen on a bounced cheque stayed as income. And no
write could pay an `opening_balances` row: `payment_allocations.installment_id`
is `NOT NULL`, so a carried-forward due could be shown but never collected.

**Decision.**
1. *Cash effect is derived, not rewritten.* Rows are immutable, so existing
   directions stay. `fee.ledger.list` returns each row with
   `cashEffect: "in" | "out" | "none"`: `none` for `opening_balance`,
   `concession_applied` and `waiver_applied`; otherwise `credit` -> `in`,
   `debit` -> `out`. Money in/out totals sum `in`/`out` only. New rows of the
   non-cash types keep the direction they have always had, so history and
   new rows read the same way.
2. *An offset mirrors every credit the payment wrote.* `bounce` and `reverse`
   write the principal debit (as before) **and**, when `late_fee_amount > 0`, a
   second debit of the same type for the late fee. A bounced or reversed
   payment therefore nets to zero cash, late fee included.
3. *Opening balances are paid on an ordinary receipt.* `fee.payment.record`
   accepts `openingBalanceAllocations: [{ openingBalanceId, amount }]` beside
   the installment `allocations` (either may be empty; the total must be
   positive). Inside the same transaction the balance is row-locked (after
   installments, id order), re-checked (same student, the payment's year = the
   year it was carried into, not waived, no more than still owed), its
   `paid_amount`/`status` updated, and one `opening_balance_payment` credit is
   written per portion with `reference_table = 'opening_balances'`,
   `reference_id` = the balance, `receipt_number` = the payment. **That ledger
   row is the payment <-> balance link**: it is append-only, which is exactly
   the immutability `payment_allocations` promises, and the receipt number is
   unique per school. Bounce, reverse and refund find the portions through it
   and re-open them (refunds take installments first, then portions);
   `payment.detail` returns them as `openingBalanceAllocations`. The
   `fee_payment` credit now carries the installment principal only, so the
   two credit types sum to `fee_payments.amount`.
4. *Refunds and offsets act on what a payment still holds.* A payment's lines
   are its installment allocations (by due date, then id) followed by its
   carried-forward portions. A refund takes back greedily in that order, and
   what earlier refunds took is found by replaying their **sum** through the
   same walk (a greedy walk of a total equals the walks of its parts), so a
   second partial refund continues where the first stopped. Bounce, reverse
   and cancel re-open only what each line still holds and debit the principal
   less earlier refunds; a fully refunded payment cannot be bounced or
   reversed (worded refusal).

**Consequences.** No migration: the change ships with the frozen schema and
needs no backfill, because no opening balance was ever paid before. Old
bounced payments that carried a late fee keep their one-sided late-fee credit;
the derived figures are right from this change on, and a one-off offset for
historical bounces is an accountant's correcting entry, not a code path.
A cancelled pending payment is offset too: migration 0031 adds the
`payment_cancelled` transaction type (a debit, `cashEffect` `out`), written by
`cancelPayment` for the principal and the late fee exactly like a bounce. This
reverses ADR-era wording that a cancellation "writes no ledger row": it still
moves no money, but `recordPayment` credits a pending payment at entry, so the
credit must be offset. Payments cancelled before 0031 keep their one-sided
credit (same accountant-correction rule as old bounces).

**Alternatives rejected.** Rewriting `opening_balance` rows to `debit`
(violates hard rule 3, and "debit" means money out, which is just as wrong).
A nullable `opening_balance_id` on `payment_allocations` (cleaner join, but a
schema migration on a shared database for a link the ledger already holds
immutably; revisit if allocation reporting needs a single table). A separate
"collect opening balance" endpoint with its own receipt sequence (two receipts
for one counter visit; duplicates the idempotency and locking discipline).

## ADR-050 - A period's price never depends on when the student joined

Date: 2026-10-26. Status: accepted (owner, "why would rohan pay full year?").
Corrects the generator's split; supersedes the "buckets sum to the annual
amount for every effective date" invariant.

**Context.** `splitIntoBuckets` divided a line's annual amount across the
periods a student attends. A Class 6 child joining in October was billed the
year's ₹12,000 tuition as ₹2,000 a month for six months, while classmates
paid ₹1,000. DOMAIN.md §5 says mid-session admission generates only the
*remaining* installments; it never meant the remaining installments should
carry the whole year. The same compression applied to quarterly, half-yearly
and term-wise lines, and percentage concessions were taken of the chart's
full year, so a 50% scholarship on a joiner could wipe out everything owed.

**Decision.**
1. Each period's share is computed over the whole year (floored, the last
   period absorbing the remainder, so a full-year student still sums to the
   annual amount exactly). A joiner is billed only the periods they attend:
   months from the joining month; quarters/half-years ahead in full and the
   one joined part-way through by months attended (floored); terms that have
   not ended, at the year's weightage share. The joining-month day proration
   (`joining_month_full_charge = false`) prorates the year's monthly rate.
2. `upfront` / `annual` lines stay whole: they are one-time charges
   (admission, annual fees), owed in full whenever the student joins.
3. A student's money is read through one loader (`lineSplits`):
   `base_annual_amount` is what the student is billed, the concession
   apportionment budget is each head's billed amount, and a head-scoped
   percentage concession is a share of that head's billed amount.
4. `installment_number` still counts the student's own buckets from 1, so
   regenerating an assignment made before this change matches its rows
   instead of adding a second set.

**Existing data.** Assignments generated before this change keep their
compressed rows; the insert-only generator never rewrites an installment.
Dev data was corrected by re-billing; a production school would need a
one-off correction of unpaid joiner installments, reviewed before running.

## ADR-051 - A school chooses when dues are created: all at billing, or month by month

Date: 2026-10-26. Status: accepted (owner: "Generate all dues now / Generate
monthly (automatic/manual)").

**Context.** Billing a student wrote the whole session's dues at once. Most
schools work month to month; a year of open dues is cognitive load for the
counter, and a fee change mid-year cannot reach dues already written.

**Decision.**
1. `schools.fee_generation_mode` (migration 0032): `all_now` (default, the
   old behaviour), `monthly_auto`, `monthly_manual`.
2. The generator takes a cut-off (`through`): it computes the student's FULL
   set of buckets and concession shares, then writes only those due on or
   before the cut-off. Left out, the school's mode decides: `all_now` writes
   everything, the monthly modes write up to the end of the current month
   (server date). `"all"` forces everything. Because ADR-050 prices every
   period over the whole year and shares are computed before filtering,
   month-by-month generation gives each due exactly the amount and
   concession it would have had if written at once (integration test).
3. `fees.assignment.generateThrough` brings every active assignment of a
   session (optionally a class) up to a date — the "Generate dues" button.
   `generateInstallments` accepts `through` for one student — "pay ahead".
4. `monthly_auto` schools are swept by an API host loop (`fees-worker.ts`),
   hourly by default, off unless `FEES_WORKER_DISABLED=false`. The sweep is
   idempotent (insert-only generator), so frequency only affects latency, and
   a best-effort Redis lease keeps instances from duplicating work — the
   homework sweeper's pattern (ADR-040).
5. Switching modes never removes or rewrites a due; it changes only what
   later runs write.

**Rejected.** Generating on the 1st only (misses a day of downtime); a
separate cron process (a second deployable for an idempotent fill); writing
future dues as "draft" rows (a second state every read would have to filter).

---

## ADR-052 - A student computes against the paper they sat; a section that does not sit gets no result

Date: 2026-10-30. Status: accepted (owner-directed fix; amends ADR-032 §12's
"v1: every counted mapping applies" to every counted mapping applies to every
student IN THE PAPER'S COHORT).

**Context.** The compute engine resolved each (class, subject) to ONE schedule
with a section-blind `find()` and computed the whole class against it. The
schema and the entry layer were already section-aware — per-section schedule
rows, per-schedule components, per-schedule pass marks — so three legitimate
configurations computed wrongly: different date/time per section, different
max marks per section, different component blueprints per section. Whichever
section's row the query returned first silently zeroed the other's students
(missing rows roll up as 0, failed, and not flagged absent). A section with
no paper for a subject fared the same: a phantom zero-fail that flowed into
term aggregates and could compartment students at final-result time.

**Decision.**
1. THE PARTITION RULE — per (exam, class, subject), an exam's papers are
   either exactly one class-wide row (`section_id` null) or section rows with
   distinct sections. Never both, never a section twice. Refused at
   `schedules.save` with subject names; re-checked defensively at compute
   (rows can predate the validator). The pure rule lives in exams-maths
   (`findSchedulePartitionViolations`), tested hermetically.
2. PER-PAPER COHORTS — each schedule computes against `cohortOf(class, year,
   schedule.sectionId)`; each (student, subject) resolves to the paper whose
   cohort holds the student, and its components, max marks and pass marks.
   Max marks stay normalized: every subject score lands on the 0–100
   weighted scale whatever the paper's raw maximum, so a /80 paper and a
   /100 paper grade and rank comparably. Sectionless students sit class-wide
   papers (their legal state) and carry a class rank, never a section rank.
3. SKIP, NEVER ZERO-FAIL — a student no paper covers for a counted subject
   gets NO `student_subject_results` row; their term aggregate renormalizes
   over the papers they sat (the same choice as `exempt_renormalizes`). The
   card prints only the subjects sat. Recompute deletes stale DRAFT rows for
   uncovered pairs; published rows are frozen and left alone.
4. Consequences accepted: a renormalized student's percentage is not
   denominator-comparable with students who sat everything (rank effects are
   possible); an unsat subject never enters `subjects_failed`, so it cannot
   fail or compartment anyone. "Unsat = fail" would be a future
   `pass_criteria` toggle, not this engine's default.

**Rejected.** Per-section subject rows (the unique index on
student+exam+subject is the term aggregate's contract — one vote per paper);
a section-grain hard coverage gate (a section legitimately not sitting must
stay expressible; an advisory warning on the readiness panel is deferred);
zero-with-absent-flag for non-sitting sections ("absent" accuses a paper the
student was never given).

## ADR-053 - The annual result is a policy applied to term subject scores, not a mode on the term row

Date: 2026-10-30. Status: ACCEPTED - owner-directed ("finish the work"); BUILT.
Supersedes ADR-032 §6 (it documents `weighted | last_term`; the code has always
run `cumulative | terminal`) and replaces `computeFinalResults`.

**Context.** The year's result is driven by `terms.result_mode` and
`terms.weightage` and writes one student-level row, no per-subject annual
result. Read against the code (not run): `terms.weightage` is also the fee
installment share, so one field answers two questions (the mobile term form
calls it "its share of the year's result"); one cumulative term drops every
terminal term from the year; a graded-only class has a null term percentage
that is read as 0% and detained; a student missing one cumulative term row
makes the weights not sum to 100 and the run throws half-way with no
transaction; the class's own pass criteria are ignored (school-level only);
attendance is the LAST term's; `rank_in_class` is never written and there is
no section rank; nothing writes a `term_id IS NULL` published card; and the
term-subject maths exists twice (`computeTermResult`, `assembleSnapshot`) and
already disagrees on exemption and graded-only subjects. Generating the year
is also one sequential-await loop against a remote DB: on device it failed
three times at about two minutes and wrote nothing (cause not yet isolated),
and the term class compute it rests on is measured at 45-75 s for 17 students
(mobile-exams plan, gap 29).

**Decision.**
1. THE POLICY - `annual_result_policies`, one per (school, academic year,
   class-or-default), the `pass_criteria` shape: a school-year default row
   plus class rows, two partial unique indexes. ONE row governs a class (the
   class row, else the default); a class row is a full replacement, never a
   field-by-field merge. Fields: `method` (`weighted | single_term | best_n`),
   `best_n`, `total_display` (`average | sum`; `sum` only with `best_n`),
   `annual_subject_pass_percent` (required), and `use_own_pass_rules` with its
   block (`min_subjects_to_pass`, `mandatory_pass_subject_ids`,
   `compartment_allowed`, `max_subjects_for_compartment`, `min_attendance_pct`,
   same meaning and checks as `pass_criteria`). Terms live in
   `annual_result_policy_terms (policy_id, term_id, weightage)` - exactly the
   included terms. The service validates across rows: `weighted` weights total
   exactly 100.00; `single_term` has one term; `best_n` has 1 <= N <= terms.
2. THREE ENGINES, FIVE LABELS - the UI offers Weighted terms, Average of terms,
   Sum of terms, One term only, Best N terms. They store as: weighted;
   best_n with N = all included terms and `average` display; best_n with N =
   all included terms and `sum` display; single_term; best_n. Every
   term-subject score is already on 0-100, so sum and average are the same
   percentage and differ only in the printed total (240/300 vs 80/100). Every
   engine divides by what it was given and rounds half-up ONCE (the
   `annualWeighted` exact accumulation); best_n ties break by term order;
   fewer than N available averages the available (at least one).
3. THE FEES FIELD STAYS - `terms.weightage` keeps meaning "share of the year's
   fees" and the annual engine never reads it; the mobile copy is relabelled.
   `terms.result_mode` and its enum are dropped (its readers are the old annual
   code and the term form). No data migration: no annual card was ever
   published and the old rows are drafts; a school sets its annual rules once,
   and generate refuses until it has (no silent default).
4. ONE TERM-SUBJECT FUNCTION - `termSubjectScore` in `exams-maths` is the only
   place a term's subject score is derived from exam-grain rows, used by term
   compute, the term card builder and the annual engine. It returns the score,
   the pass verdict (today: every counting exam passed), the grade point and
   whether the subject is scored, exempt or graded-only - a bare number cannot
   reproduce the term pass. No `student_term_subject_results` table: it would
   hold only derived values and add a staleness surface. Revisit if a
   term-trend report needs SQL.
5. THE ANNUAL SUBJECT - read from `student_subject_results` for the class in
   one bulk read, never from `student_term_results` (no subject grain). Per
   ADR-052 a (term, subject) cell exists only if the student sat a paper; no
   row means no paper, never a zero. The engine runs over the cells the
   student has, renormalizes the weights over them, and records that it did
   (`renormalized`, plus every term's nominal and effective weight in
   `source_terms`). A subject passes when its annual percentage is at least
   `annual_subject_pass_percent`; "every term passed" contradicts best_n, and
   "last term passed" ignores the method. No grace is re-applied annually
   (the rescue happened once, at exam grain). Accepted: a mandatory-component
   failure judged at exam grain does not resurface in the annual.
   Graded-only subjects are never aggregated numerically: the annual grade is
   the latest included term's, the per-term grades ride in `source_terms`, and
   the subject never fails. When every counted subject is graded-only the same
   engine runs over grade points (the GPA branch).
6. THE VERDICT - totals over counted, scored subjects; rules from the
   governing row's own block when `use_own_pass_rules`, else the class's
   `pass_criteria` (class row, then default). Same shape as the term result:
   must-pass subjects, minimum subjects (NULL = all), compartment cap.
   `promoted` when passed; `compartment` when allowed and failed <= cap; else
   `detained`. A GPA-branch class has no marks to fail: `promoted`, attendance
   flagged. Attendance is the year's `attendance_summary` `annual` row, null
   when absent. The resolved rules are frozen in `pass_policy_snapshot`.
7. EXEMPTION - a paper the student is excused from entirely (every component
   exempt) is excused at every level: not scored, not failed, out of the
   denominator. This needs the row flag to mean "every component exempt"
   (today `some`) and the term compute and card to honour it. A partial
   exemption keeps following `pass_criteria.exempt_renormalizes`, unchanged.
   Tests pin the current behavior first; only students with a fully-exempt
   paper change.
8. ROWS AND LIFECYCLE - `student_final_subject_results` (student, year,
   subject): annual percentage, grade, grade point, pass, exempt, the
   counted/graded-only snapshots, `renormalized`, `source_terms` jsonb,
   section snapshot, status, computed-at. `student_final_results` gains
   `section_id`, `rank_in_section`, `policy_id`, and `rank_in_class` is
   written. Generate is per class, ONE transaction, set-based (bulk read, bulk
   upserts), ranks (competition, class and section) computed inside it: a
   failure writes nothing, a retry is safe. A class with published annual rows
   is refused; stale DRAFT rows for uncovered pairs are deleted, published rows
   never.
9. READINESS - per class, from the same paper resolver the compute uses
   (extracted from `computeClassResultsTx` unchanged, so they agree by
   construction). Blockers: no governing policy; a student/term/subject the
   resolver says a paper covers but with no computed row; inputs newer than the
   draft. Warnings: renormalized students, subjects with no paper for a
   section, exempt subjects, included terms not yet published. Generate may
   run on computed drafts (it is a preview); PUBLISH needs every included
   term's exams published for the class and a fresh draft.
10. PUBLICATION - class-scoped, explicit, never automatic; one
    `published_report_cards` row with `term_id` NULL (the table's existing
    annual indexes). `reportCardSnapshot` becomes a union discriminated on
    `snapshotVersion`; V1 is never touched. V2 carries the annual subject
    lines with a per-term strip, the term list, totals, verdict, ranks,
    attendance and a one-line policy summary. Every reader (web portal, print,
    mobile card view) must accept both versions BEFORE the first V2 card is
    published.
11. CORRECTIONS AFTER PUBLISH are deferred. Published annual cards stay
    immutable; readiness shows "predates a term correction" by comparing
    computed-at timestamps (no stored flag).
12. PERFORMANCE - annual generation is O(1) queries per class in the student
    count and does not inherit the per-student loop. The term class compute
    (`computeTermResult`: about a dozen queries per student, rerun for every
    student on each class compute) is batched behind pinning tests because the
    year rides on fresh term rows; it is timed before and after and the change
    is kept only if the number moves.

**Rejected.** A persisted term-subject table (4); five engines; per-field
inheritance between the annual policy and `pass_criteria` (a `pass_criteria`
NULL already means "all subjects", so NULL cannot also mean "inherit" - one
switch instead); using `terms.weightage` as default weights; a hard coverage
floor (a late joiner legitimately has fewer terms; flagged, not blocked - a
floor is an additive column later); a `previewFinal` endpoint (a draft generate
is the preview); generating the annual when the last exam publishes.

**Consequences.** Fee billing is untouched. The mobile term form loses the
result-mode field and relabels weightage. Web portal and print need a V2
reader. A renormalized student's percentage is not denominator-comparable with
a full-year student's (the ADR-052 §4 trade, now visible on the row). The
`results.computeFinal` endpoint is retired once the mobile final screen moves
(its only client).

**Built (2026-10-30, branch `feat/mobile-exams-7a`, committed locally, not pushed).**
Migrations 0033 (additive) and 0034 (drops `terms.result_mode` and its enum -
all 394 dev rows held the default). Everything above shipped as written, with
these deliberate differences:
- §7 reads at the term too: a paper excused in ONE exam of a term leaves that
  exam out of the term's weighting (renormalized over the exams sat); the
  SUBJECT is excused only when it is excused in EVERY exam. One existing
  integration expectation ("an exemption in any exam blanks the subject")
  changed with it: a student excused from the second exam now scores the
  first exam's mark (35.00) instead of the old zero's-effect blend (21.00).
- §9 readiness warns, not blocks, on `no_paper_for_section`; the class list
  shows only Not generated / Draft / Published from one grouped read
  (`annual.overview`) - per-class readiness chips would cost a readiness
  call per class.
- Term-grade (areas) subjects stay out of the annual, as they are out of the
  term result; they remain on the term cards.
- §12: the term class compute is now set-based. Measured on the same
  20-student, 3-subject class against the dev database: 63.0 s before, 4.0 s
  after; the second run 64.1 s -> 3.9 s. The year generate never inherited the
  loop. Bulk upserts name only computed columns, so status, ranks and
  publication stamps are never touched.
- The mobile term form lost the result-mode field and calls `terms.weightage`
  "Fee share %"; fee billing is untouched.

**Verified:** 33 + 15 + 13 pure tests; 12 annual + 2 exemption + the existing
18 exam + 8 conformance integration tests against Postgres; mobile 38 suites /
633 tests; `db:verify` passes. **Not walked on a device** (see the 7G build
record in `.kilo/plans/2026-10-26-mobile-exams.md`).

**Amended after first device use (2026-10-30).**
- §5 changes: the year pass mark is OPTIONAL. Left blank (the default) a subject
  passes the year when its year score reaches the pass marks of the papers
  behind it, weighted exactly as the score is (the terms that counted, each by
  its effective weight; renormalized for a missing term; best-N by the terms
  chosen). A value sets one fixed bar for every subject instead. The bar a
  subject was judged against is stored (`student_final_subject_results.pass_mark`)
  so screens say "31 against 40". Migration 0035. Rejected as the default: a
  second mandatory number the school must keep in step with its papers' own.
- The save input names the policy's class `appliesToClassId`, not `classId`:
  the staff builders reserve `classId` for the scope node (a string or absent,
  never null), so the old name made every school-default save fail validation.
- Services throw `ServiceRefusal` (a coded Error, `service-error.ts`) for
  refusals a user should read; the transport passes its code and sentence
  through. Before, every annual refusal reached the phone as a generic 500,
  because plain Errors are only translated when their text matches a regex in
  the transport's list. Other domains should adopt it instead of appending
  regexes.
- Term weights are set with sliders in whole percents (an even split is
  33/33/34), with a live total that must equal 100.
- The Final results list and rule Save were broken on first use (a SQL typo
  and the name collision above); they are now covered by a router-level
  conformance suite that sends the phone's exact payloads.

---

## ADR-054 - Which subjects a class takes is governed by `subject:*`; `subject_mapping:*` is gone

**Context.** The two permission sets split "the school's subjects" from "which
classes take them". In the default matrix no role used the split: org admin and
principal held both full sets, class and subject teachers held both reads. The
one difference was vice principals, with `subject:read` but no
`subject_mapping:read`, and that read as an oversight since they create exams.
The mobile revamp puts both on one screen, where the split would mean checking
two permissions per control for no benefit.

**Decision.** `subject_mapping:*` is removed. Mapping procedures gate on the
matching `subject:*` action, and ending a mapping is `subject:delete` (the
ADR-033 guard is unchanged). Migration 0036 converts saved
`org_role_permissions` rows rather than deleting them.

**Consequences.** Vice principals can now read class subjects. A role an org
granted only `subject_mapping:create` also gains `subject:create`, because the
two can no longer be told apart; that loses the option of letting someone set a
class's subjects without editing the school's list. Cached permission snapshots
hold the old strings until their TTL. Old rows in the authz audit log keep the
old names, which is correct for a history.

---

## ADR-055 - A class subject must have a subject type; a school may name a default

**Context.** The mapping contract left `subjectTypeId` optional, and the mobile
picker offered "School default", which was only a label for "none": no such
default existed. Exams join on the type, so an untyped subject silently dropped
out of exams and results. The mobile edit sheet also opened with blank state, so
saving any edit cleared the type. Web already refused to save without one.

**Decision.** The type is required on create, and an update can no longer clear
it. The service checks the type belongs to the school, closing a gap where a
crafted id from another school could be saved. `subject_types.is_default` adds a
real default, at most one per school, moved by `subjectTypes.makeDefault` as
grading scales do. The picker starts on the default, else the only type, else
nothing. "Result type" is renamed "Subject type" everywhere; both named this one
table.

**Consequences.** The column stays nullable for older rows, which stay out of
exams until someone sets a type; mobile flags them. Retiring the default leaves
the school with none. Migration 0037 makes Main Subjects the default where it
exists. Rejected: filling untyped rows automatically, since a wrong guess puts a
subject in the wrong report-card section.

---

## ADR-056 - A school's first session runs automatically; tenants come from a script

**Context.** Creating a session left it not running, and everything session-based
stayed empty until a second confirm on the edit screen. A new admin hit "no
session" right after creating one. Organizations have no API by design, so a new
tenant needs a developer anyway.

**Decision.** Through the API, creating a session when the school has none
running also makes it running. A later session keeps the separate confirm,
because that switch changes what every colleague sees. `pnpm db:provision`
creates the org with its matrix, the first school, and the admin's login, staff
row and org-level grant, with `must_change_password` set. It creates no session,
since we would have to know each school's dates. The change-password screen
refuses the current password, so the forced change can't be skipped by retyping it.

**Consequences.** The service only does this when asked (`runIfFirst`), so the
seed and test fixtures still create years that aren't running. Schools added
later from Branches get the same first-session behaviour. (Superseded 2026-11-26: staff
sign in by phone since ADR-068, so provisioning now takes `--admin-phone` and prints a
joining code instead of a password; the rest of this paragraph is history.) The default password is
fixed by the owner's choice: until first sign-in, anyone who knows the admin's
email can use it, so credentials should be handed over soon after provisioning.
The same-password check is on the client only; a direct API call could still
reuse the password.

## ADR-057 - Students say whether a child is here; enrollments say what happened

**Context.** `students.status` had six values and only `inactive` was ever written.
`enrollmentStatus` had three values meaning "still studying", and `admitted` versus
`section_assigned` only repeated whether `sectionId` was empty. The two fields could
disagree, and did: students who had left stayed active, and deactivated students stayed
on rosters. Each list chose its own statuses, so a student who left stayed on the
attendance list while the server refused them, which could fail a whole section's save.

**Decision.** `students.status` is `active` or `inactive`: is this child with the school?
`enrollmentStatus` says what happened in that session: `admitted` (class, no section),
`studying`, `completed` (with `promotionStatus` saying how), `graduated`,
`transferred_out`, `withdrawn`, `expelled`. The last four mean the student is inactive,
and a departure records its date, reason and who recorded it.

The enrollment decides. A trigger moves `students.status` when a student's latest
enrollment changes, a second trigger refuses a status that enrollment contradicts, and
`db:verify` checks the data agrees (following ADR-022). A student with no enrollment can
be set directly, which is how someone admitted who never joined is deactivated.
Deactivating closes any open enrollment. Rejoining reopens the same row, because each
student has one per session, and files the earlier departure in `leavingHistory`.

"Currently enrolled" is one definition in the services, not one per list, and
`enrollment.list` leaves out students who left unless asked. Attendance follows the date,
so a student stays on the days before they left. Fee dues list anyone who owes.

The Students tab reads `student.roster`: `students` with the selected year's enrollment
and the latest one attached, and each view a filter on that one query. Whole-school staff
see the register; anyone limited to a class or section sees only students placed there
this year. It shows photos in rows, an owner-approved exception to initials-only lists,
for this tab only.

**Rejected.** Keeping only current students in `student_enrollments`: fees and homework
point at those rows, and they are the only record of past placement (hard rule 6). Rich
statuses on `students`: no busy list needs them, and they would repeat the enrollment.
A separate status for awaiting promotion: that is `completed` with `promotionStatus`
`pending`.

**Deferred.** The promotion system (see `TASKS.md`), which is what will set `completed`
and `graduated`.

---

## ADR-058 - Fees bill from a schedule of periods, not a yearly amount divided

**Supersedes** the yearly-amount parts of ADR-050 and ADR-051, and the refund approval and
held-UPI parts of ADR-049. Full record, with every issue and edge case:
`.kilo/plans/2026-11-01-fees-overhaul.md`.

**Context.** About 90% of schools bill monthly, yet staff entered a monthly fee as a yearly total
that the system then divided. That assumption ran through price entry, due creation, concessions
and the screens. An audit of 34 findings, verified 2026-11-01, plus 14 of our own, found real money
bugs: a late fee charged again on each part payment, a concession that drifted as dues were added,
and a bounce that left a late fee behind. The screens were hard to read on top of that.

**Decision.** The goal is clarity and any fee structure, not fewer features.

- **A fee line has a schedule.** Saving a line builds one `fee_line_periods` row per period: key,
  dates, amount, due date. Rows can be edited or switched off, so April to February, December off
  and April off all work, in any session. `annual_amount` and the division are gone.
- **A due is identified by its period** (`period_key`: `2026-11`, `q:2026-10`, `term:<id>`, `once`),
  unique per assignment and head. Editing months or frequency cannot skip or duplicate a due.
- **A created due never changes.** Structure edits only reach dues not yet created.
- **Timing never changes an amount.** Dues are added automatically each month. "Pause automatic" is
  a switch for a school that wants to add them itself, and a dashboard card appears while any are
  waiting, because a due that doesn't exist yet makes "Due now" read low. "All at once" is not a mode:
  it is a one-time **Create remaining months now** button, run in the background because it goes one
  student at a time, and automatic carries on after it. A created due never changes, so a later fee
  increase doesn't reach months already created, and there is no bulk undo. A student admitted later
  gets dues up to the current month. Totals come from created dues, not from the structure.
- **A due can't be late before it was created.** Once billing has started, a due made after its date
  is due the day it was made.
- **Start billing** is a switch on a structure. It bills that structure's students, and later
  admissions bill themselves. No due is late before Start billing.
- **Several structures per class**, linked to sections; if nothing links, staff pick. Lines can be
  for new students only.
- **Concessions are rules applied per due on the server**, each recording the periods it covers
  when created, so it cannot drift. Voiding gives the money back on dues not yet paid.
- **A late fee is charged once on a due**, on the rule in effect when that due fell due, per month
  (the default) or per fee. Bounce, reversal and cancel undo what that payment charged. It can be
  forgiven at the counter, and `payment.quote` shows it before recording.
- **Discount at collect** sits in its own column on the due, prints on the receipt, is non-cash in
  the ledger and is undone with the payment. It needs a reason and `fee_waiver:create`.
- **One-off charges** (dress, notebooks, a fine) are dues with no fee line and no late fee. Staff say
  what it's for and the amount; the due goes under a hidden fee type, because every due needs one. If
  it's paid on the spot, the charge and its receipt are made in one transaction, so a refused payment
  leaves no charge.
- **Leaving** cancels unpaid dues after the leaving date, in the same transaction. **Rejoining**
  reopens dues from the rejoin date.
- **UPI and card clear immediately.** Cheque, DD and NEFT/RTGS stay pending until confirmed.
- **Refunds go by `fee_refund:create`.** `fee_refund:approve` is gone: no route ever checked it.
  `fee_payment:update`, `:delete`, `:export` and `fee_waiver:read` went for the same reason.
- **A closed session refuses fee writes on the server**, not only in the app.
- **All fee dates are IST.**
- **The dashboard reads SQL aggregates** (`fees.dashboard.*`), one definition per figure. It no
  longer loads a whole school's dues into memory, and screens can't disagree.

Mid-session has no special mode: tick the months left, enter previous dues by hand, set the next
receipt number, start billing. A school may use its real session or a one-day term at its actual
start; the app stays neutral. The attendance calendar generator takes a "start from" date so the
days before a school joined don't count as working days. Exam schedules have no term-range check,
so past papers can be dated freely inside a one-day term.

The schema has no compatibility path (owner, dev mode): 0039 adds and backfills, 0040 drops, 0041
and 0042 tidy permissions, 0043 removes the all-at-once mode and adds the hidden fee type and the
background run, 0044 repairs one-time dues 0039 keyed wrongly.

**Departure from the plan.** Fee months and the due day live per session in `fee_session_settings`,
not on each structure, because a school has one calendar and one due day. Lines start from those
months and can differ.

**Rejected.** A paid-ahead field: rare in India, and staff can waive those months. A mid-session
mode: ticking the months left does the job, with less to get wrong. A new discount permission:
`fee_waiver:create` already means giving money off. A web revamp: web keeps working on the new
model and has no discount, one-off charges, Start billing or carried-forward collection, so it says
so where that matters. Its totals use the same "due now" line as the app.

**Deferred.** Promotion and year-end carry-forward: until promotion ships, entering previous dues
does not close the earlier session's dues, so staff must not collect both. Gateway, receipt PDF,
CSV import of previous dues, class-wide one-off charges, per-student pause on one fee line, web
parity. See section 7 of the plan.

## ADR-059 - Fee documents are HTML from the API, made into PDFs on the phone

**Context.** Fees needs printed papers: receipts at the counter, due notices sent home, lists for
the office, and a no-dues certificate. Many schools only have an A4 printer, some a small thermal
one, and most will send the PDF on WhatsApp. Headings may be in Bengali or Hindi.

**Decision.** The API fills a template and returns finished HTML with a page size
(`fees.document.*`). The phone turns it into a named PDF with `expo-print`, then opens Android's
print screen or the share sheet. Templates live in `packages/services/src/fee-documents/`, so a
layout fix ships with an API deploy and needs no app release, and web can later print the same
HTML. There is no separate PDF machine.

Eight documents: receipt (A4 full, A4 half with two copies or one on the top or bottom half, 58mm
and 80mm thermal), student statement, due notices (1, 2 or 4 per sheet, optional UPI QR), who owes,
day book, cheque list, no-dues certificate, fee structure sheet. A receipt prints what was recorded
on the payment and stamps CANCELLED, BOUNCED or REFUNDED from its status. A long receipt moves to a
full page rather than being cut off. A no-dues certificate is refused while anything is due, now or
later, or a payment is waiting to clear.

A school's own heading lines, footer, signature line, document titles, logo, amount-in-words
switch, usual receipt paper and UPI QR live in `fee_print_settings` (0045), one row per school. The
school's name and address always print from its record. Regional text is what the school types;
labels and figures stay English. The QR is either the school's UPI ID, made into a `upi://pay`
link per student with the amount and admission number, or one uploaded image. Nothing in mskool
hears about a UPI payment; staff record it as usual.

Printing writes nothing to the fee tables. Every read goes through the existing scoped services.

**Checked.** On an Android emulator: 18 notices with a QR each, a logo and Bengali and Hindi
headings made a 312 KB PDF in about 5 seconds; letters joined correctly with the phone's own fonts.
The 58mm receipt fits on one page in Android's print screen.

**Rejected.** Server-made PDFs with Chromium: a separate machine for no gain now. A lightweight PDF
library: Bengali and Hindi need text shaping it may not do. Templates in the app: a layout fix would
need a store release. A duplicate stamp and print log: little use once a PDF can be forwarded.
`expo-updates`: not needed once templates live on the API.

**Deferred.** Direct Bluetooth printing to thermal printers (needs a native library and a printer to
test on). Web printing. A refund voucher, collection report and tuition fee certificate. A gateway
and a QR linked to the system. A numbered, recorded no-dues certificate.

## ADR-060 - The API ships as one self-contained bundle to Hostinger Web Apps

**Context.** There was no deploy path. The monorepo's packages export raw TypeScript
(`@repo/db`, `@repo/services`, `@repo/trpc`), and `apps/api`'s build externalised them, so the
emitted file could only run inside the workspace with a TypeScript loader. The target is a
Hostinger Web App: one managed Node process, built from the repository root. Hostinger deploys an
Express app's whole root including `node_modules`, starts it on incoming traffic, and stops it
after an idle period. It has no Docker, no local Redis and no inbound WebSockets, and caps a
request at 120 seconds. Postgres is Neon, Redis is Upstash, and object bytes already live in
Postgres.

**Decision.** `apps/api` builds with `tsup` into a single `dist/index.mjs` that bundles the
workspace packages and every npm dependency. A `createRequire(import.meta.url)` banner gives
Express's CJS dependencies the `require()` they call lazily. `package.json` `main`/`start` point at
the `.mjs`, and declaration emit is off: nothing consumes `@repo/api` types, and the dts worker
fails on TypeScript 6's `baseUrl` deprecation. Hostinger uses its `Other` application type (the
runtime is still Express) so this Turborepo can select the named `build:hostinger` script instead
of the Express preset's automatic all-workspace `build`. The script first runs `pnpm install
--prod=false --frozen-lockfile`, because Hostinger injects `NODE_ENV=production` into its automatic
install and would otherwise omit the build-time `tsup`, then delegates to `build:api`. It leaves
output empty and runs the root-relative entry `apps/api/dist/index.mjs`. The self-contained
artifact does not depend on the host's deployed workspace layout.

Because the hosting proxy appends to `X-Forwarded-For`, Express resolves the client through
`trust proxy` and writes it to `x-client-ip`; better-auth's limiter reads only that header. Without
it, every user shares one rate-limit bucket.

**Consequences.** The deploy artifact needs no `node_modules` and no TypeScript at runtime; a 6 MB
bundle and its source map are the whole server. Any future native module must be externalised, and
the bundle must be booted after dependency upgrades. Builds install the full monorepo, which is
heavy. Hostinger's idle process suspension means the in-process sweepers are not reliable there;
keep them disabled until a finishing cron entry point exists, or choose an always-on host. The
plan's single process and 120-second request cap are deployment constraints.

**Rejected.** Running `tsx src/index.ts` in production: ships the sources and the full workspace.
`pnpm deploy --prod`: unnecessary once one artifact contains the workspace code. A Dockerfile or
VPS: more operations than this testing stage needs. Relying on raw workspace exports at runtime:
they point at TypeScript source and make the deploy dependent on a host-specific loader/layout.
## ADR-061 - Attendance counts from the day a student joined, and late is a school setting

**Context.** `attendance_summary` divided present days by every working day of the whole period,
from the first day of the session, including days that had not happened yet and days before the
student enrolled. Term results (`minAttendancePct`), the attendance printed on report cards and
exam eligibility all read it, so a student admitted mid-year could fail a term on attendance for
days before she was enrolled, and mid-term eligibility made almost everyone look short. Late was
never counted as present. Separately, an attendance save took about 24 s for 15 students on the
remote database: the save and the summary recompute wrote one row at a time.

**Decision.**
1. A student's working days run from the enrolment date, minus every gap between leaving and
   rejoining (`leaving_history`), and stop on the day they left. Marks dated before the recorded
   enrolment date move the start back to the first mark, so marked days are never outside their
   own denominator. The rules live once, in `attendance-counting.ts` (pure, unit-tested).
2. The stored summary rows keep counting the whole period (the admin "how much of the year is
   done" view), but only over the student's own days. A new `days_attended` column (present, plus
   late when the school counts it) is the generated percentage's numerator; `days_present` stays the
   pure Present bucket.
3. Decisions read the "so far" figure, `attendanceToDate`: the same counts stopped at today (IST).
   Term results, report cards (term and annual), annual results and exam eligibility use it. A
   student with no marks in the period has no figure, never a 0%. The snapshot field
   `attendance.daysPresent` keeps its name and now carries days attended.
4. `attendance_policies.late_counts_as_present` (default true) decides whether late counts.
   Changing it re-counts the school's CURRENT session in the same transaction; closed sessions
   keep the figures they were run with, and published cards keep their printed figures. Mobile
   asks before saving a change; web does not show the setting yet.
5. A save writes in multi-row statements, the summary recompute covers only the saved date's
   month, its term and the year, and the counting inputs are one SQL statement. Each separate query
   inside a transaction costs a full round trip (about 0.2 s remote), and query-builder awaits are
   not pipelined, so the remaining writes go out through `execute` together.
6. Migration 0046 adds the columns; `pnpm attendance:recompute` re-counts every school's current
   session once per environment.

**Consequences.** A 15-student save went from about 24 s to about 2.4 s on the remote database.
Mid-session percentages on staff screens still read low for everyone, by design; families, the
ranking and decisions use the so-far figure. Report cards printed before this keep their old
figure until reissued.

**Rejected.** A separate "so far" figure only for families: report cards and results would keep the
wrong number. A late rule that applies from a date forward: one session would count the same day
two ways. Re-counting closed sessions on a setting change: rewrites decisions already made.

## ADR-062 - Family reads: one child per call, school from the child, narrow shapes

**Context.** The family app (parents and students, one login can cover several children, even in
different schools or organisations) needs attendance, fees and the exam date sheet. The portal
track so far had only the enrolment list, homework and published report cards. Staff services
take a `DataScope` from the session; a family session has no scope, only its owned children.

**Decision.**
1. Every family read takes one `studentId` and starts at `resolvePortalChild`: a child outside
   the login's portal-access list is NOT_FOUND (never FORBIDDEN, so ids cannot be probed), and
   the school, organisation and year come from the child's enrolment (default: the current
   year's, else the latest). Staff services are reused with a scope built from the child's
   school, and any id under the child (a payment) is checked against the child first.
2. Each read has its own hand-written contract in `portal.contract.ts`, never a table-derived or
   staff schema, so a new staff column cannot reach families by default. Parent and student
   logins see exactly the same data.
3. Routes: `portalAttendance.month / overview / ranking`, `portalFees.summary / payment / receipt
   / statement`, `portalExam.schedule.list / detail`. Ownership only, never `can()`.
4. Attendance figures are the "so far" count (ADR-061) from daily status. The ranking ranks the
   child's section, actively enrolled students only, on the shown two-decimal percentage. Ties
   share a rank (1, 2, 2, 4) and are ordered by name; the top list holds everyone ranked 10th or
   better, with full names and no ids or counts. A student needs 15 counted working days for a
   term or the year, and half the school's working days so far for a month. No section means no
   ranking. `attendance_policies.family_ranking_visible` (default on, migration 0047, a mobile
   switch on the marking policy) hides the top list; the child's own rank stays.
5. Fees mirror the admin student fee page: the same totals and months, dues with head names,
   previous dues, concessions with type and amount only (no reason), every payment of the
   session with its status (bounced and cancelled too) and refunded amount; no collector, no
   staff remarks or reversal reasons on screen. Receipt and statement are the counter's printed
   HTML (ADR-059).
6. The date sheet shows exams from `scheduled` onward (mock and class tests included; a draft is
   never shown) with the child's own papers per ADR-052, preferring a section paper over a
   class-wide one, and each paper's parts with max marks. The family state is upcoming, ongoing,
   marks being checked, or results out (the class is published). No eligibility, pass marks,
   weightages or marks.

**Consequences.** Families see the same fee figures as the counter. The ranking is computed per
request from daily status (about 40 students), so no new table. Results and report cards for
families stay on published cards only and are rethought separately.

**Rejected.** Returning staff schemas with fields stripped in the router: one forgotten field leaks.
FORBIDDEN for another family's child: confirms the id exists. First name plus initial in the top
list: the owner chose full names.

## ADR-063 - Object storage: S3-compatible buckets, direct uploads, links issued with the data

**Status:** accepted (2026-11-08, owner design review). Supersedes ADR-038 and ADR-042.

**Context.** Object bytes live in Postgres (`storage_objects.data`, `bytea`) and every image is
served through the API at `/api/storage/:id`. Uploads are base64 inside tRPC mutations, capped at
512 KB. The serving route lets in any user with an active staff role anywhere in the object's
organisation, so families (who have no role assignments) can read nothing and staff can read other
branches' files. Homework tables accept any object id from the same organisation. Two kinds of
reference are invisible to the database: ID-card templates keep asset ids inside canvas JSON, and
public site content stores `/api/public/storage/{id}` URLs. Homework photos and the family app are
about to make images the heaviest data in the system. We are in development: existing objects are
discarded, not migrated.

**Decision.**

1. **Bytes live in S3-compatible object storage; Postgres holds metadata only.** R2 first. Moving to
   S3 or Backblaze B2 must stay a config change plus a byte copy (rclone). No Postgres driver and no
   local emulator: local development and integration tests use a dev bucket.

2. **Portability rules.** One `ObjectStore` interface (`putObject`, `getObject`, `headObject`,
   `deleteObjects`, `copyObject`, `presignPut`, `presignGet`) with one implementation on
   `@aws-sdk/client-s3`; no per-provider classes. Provider differences live only in env: endpoint,
   region, credentials, bucket names, `forcePathStyle`, `PUBLIC_FILES_BASE_URL`. Only what all three
   support: presigned PUT and GET (no POST policies), no ACLs, tagging or versioning. Bucket
   lifecycle rules are a backup, never the only cleanup. SDK checksums are `WHEN_REQUIRED`
   (default CRC32 checksums break R2 and B2). Limits are enforced by our server, never trusted to
   the provider. A check script runs every operation against the configured buckets; it runs before
   any provider switch.

3. **Buckets: one private and one public per environment** (`mskool-{env}-private`,
   `mskool-{env}-public`). Every provider makes a whole bucket public, never a folder, so the bucket
   is the visibility. Each file lives in exactly one bucket, chosen by its purpose. Each environment
   has its own token, scoped to its two buckets and held only by the server. The public bucket is
   served from a custom domain (R2's `r2.dev` is rate-limited and for testing).

4. **Paths.** Raw uploads go to `tmp/{objectId}`. Processed files go to
   `{orgId}/{purpose}/{objectId}/{variant}.{ext}`, for example
   `…/student_photo/9c1e…/display.webp`. Paths never contain school, student, names or admission
   numbers: those change or are personal, and paths are permanent. A path is never overwritten; a
   replacement is a new object id. The row stores the path (a later layout change leaves old rows
   valid). Objects are written with the detected content type and a one-year `immutable`
   `Cache-Control` (`private` or `public` by bucket).

5. **One table, three enums.** `storage_objects`: `id`, `organization_id`, `school_id` (empty for
   organisation-level files), `purpose`, `visibility`, `status`, `parent_id` (the record the file
   was uploaded for: student, assignment, template), `path`, `variants` (for example
   `["display","thumb"]`), `content_type`, `size_bytes` (all variants together, so it matches the
   bill), `width`, `height`, `uploaded_by`, `created_at`, `ready_at`, `attached_at`, `deleted_at`.
   Enums: `storage_purpose`, `storage_object_status` (`pending`, `ready`, `deleted`), and the
   existing `object_visibility`. Indexes on `(organization_id, purpose)` for usage and
   `(status, created_at)` for the sweeper. No uploads table (the row is the upload) and no usage
   table (usage is a `GROUP BY` on this table).

6. **Purposes and the registry.** A purpose names a kind of file and its rules, not the table that
   references it, so it survives domain redesigns:

   | Purpose | Bucket | Versions | Encoding |
   |---|---|---|---|
   | `student_photo` | private | display 600×800 | WebP q80 |
   | `staff_photo` (when its screen lands) | private | display 600×800 | WebP q80 |
   | `id_card_asset` | private | display | lossless WebP/PNG |
   | `fee_print_logo` | private | display | lossless WebP/PNG |
   | `fee_upi_qr` | private | display | lossless PNG (lossy can break a QR) |
   | `site_media` | public | display | WebP q80, lossless for graphics |
   | `homework_teacher_file` | private | display, thumb 320 | WebP q82, lossless for diagrams |
   | `homework_student_file` | private | display 2000 long edge, thumb 320 | WebP q82 |

   The registry in `packages/services` is the only place these rules live: max bytes, accepted
   types, bucket, versions and encoding, optional retention, and `detach(tx, objectIds)`. Who
   may upload for which record is not a storage rule: each domain hands out upload links from its
   own endpoint, behind its own permission gate (a student's photo needs `student:update` on that
   student), and only then calls the storage service. Contracts export the same names as a Zod enum. Adding a purpose is a
   migration (`ALTER TYPE … ADD VALUE`); purposes are named so they rarely need removing.

7. **References are foreign keys, never JSON.** Every column that points at a file is a foreign key
   to `storage_objects` with `onDelete: restrict`, and indexed (Postgres does not index them, and
   the delete check scans every referencing table). New link tables replace the hidden references:
   `id_card_template_assets` and `public_site_media`. Site content stores object ids; the public
   URL is built when the content is read.

8. **Uploads go straight to the bucket.**
   1. The domain's endpoint checks its permission, then `storageService.createUploads({ purpose,
      parent, files })` (one or many files, for bulk photos) checks the purpose's limits, caps uploads in progress
      per organisation, inserts a `pending` row and returns a presigned PUT to `tmp/{id}` (about
      10 minutes, content type and length signed).
   2. The client resizes before upload at high quality (about 0.9) and uploads directly; the API
      never sees the bytes. The web converts HEIC in the browser and refuses it if that fails.
   3. `storage.complete(ids)` accepts only `pending` rows uploaded by the same user in the same
      organisation. It HEADs the object and refuses an oversize file before downloading it,
      detects the type from the bytes (JPEG, PNG, WebP only), and processes with `sharp`:
      `.rotate()` before metadata is dropped, `limitInputPixels`, no animated images, the
      purpose's versions and encoding. It writes the versions, deletes `tmp/{id}` and marks the
      row `ready` with size and dimensions. Processing runs under a small concurrency limit; the
      client uploads a few files at a time.
   4. The domain mutation (`student.setPhoto`, a homework save) attaches with one atomic update:
      `ready`, same purpose and organisation, same uploader, and either not attached or already
      attached to this same `parent_id`. Re-saving a record that deletes and re-inserts its rows
      keeps its files; linking someone else's file is refused. Replace and remove flows mark only
      the ids that disappeared (old minus new) `deleted`, in the same transaction.

9. **Reads: links come with the data.** Domain responses carry an image reference
   `{ id, url, width, height }` (plus `thumbUrl` where a thumbnail exists). The domain read is the
   authorisation: staff by `DataScope`, families by portal ownership (ADR-062). Clients never build
   file URLs. Private links are presigned GETs signed at the start of the current six-hour window
   and valid for 12 hours, so a link is identical within a window (browser cache) and has at least
   six hours left when issued. Public links are `PUBLIC_FILES_BASE_URL` plus the path. Mobile
   renders with `expo-image`, `cacheKey` `{id}:{variant}`, disk cache, and refetches the record when
   an image fails. Server-side reads (fee PDFs) use `getObject` through a small in-memory cache. A
   link already issued keeps working until it expires after access is revoked (at most 12 hours);
   accepted.

10. **One cleanup sweeper,** the third in-process sweeper on the ADR-040 pattern: tick loop, Redis
    lease, `STORAGE_WORKER_DISABLED`, `STORAGE_WORKER_TICK_SECONDS`, `STORAGE_WORKER_BATCH`, and
    `lastSweepAt` with a summary on `/health`. Each tick, in batches:
    1. `pending` rows older than a day: delete the row, its `tmp/` file and any final paths for
       that id (a crash during `complete`).
    2. `ready` rows never attached after a day: delete files and row.
    3. Retention, for purposes with a rule (§11).
    4. `deleted` rows: delete the row first, each under its own savepoint, then the bytes after
       commit. A foreign key refusal means a file in use was marked deleted: log it loudly and
       clear the mark. R2 calls never run inside a transaction.
    5. Weekly: list the buckets, compare with `storage_objects`, report paths no row knows about
       (report only at first; files younger than a day are skipped).

    Deletion is immediate: no grace period and no undo. Bulk mistakes are recovered by re-uploading
    from the school's own files. Under ADR-060's idle suspension the sweeper runs whenever the
    process is up; cleanup is not time-critical, so a delay costs only storage.

11. **Retention is an optional per-purpose rule,** off everywhere for now. When set, `days` comes
    from env (for example `HOMEWORK_STUDENT_FILE_RETENTION_DAYS`; unset means keep), counted from
    upload or from a date the domain supplies (due date, graded date). The sweeper finds attached
    files past their date, calls the purpose's `detach`, and deletes them normally. The record and
    its marks stay; the file shows as expired.

12. **`sharp` is a native module, so it stays out of the bundle.** Per ADR-060 it is externalised
    in `tsup`, declared as an `apps/api` dependency and installed by the Hostinger build's
    `pnpm install`. A real deploy must boot and process an image before the first consumer ships.
    If Hostinger cannot run it, the fallback is client-side encoding with server validation only
    (type from bytes, size, dimensions, no re-encode); files are served from the storage domain,
    never the app's, so an unencoded file cannot reach the app's cookies.

**Endpoint changes (built).** Each domain hands out its own upload link behind its own gate, and
its save processes a just-uploaded file (`storageService.ensureReady`) before linking it, so a
screen makes three calls: link, PUT, save. `storage.complete` stays for screens that need to show
a file before saving (the ID-card designer).
- Student photos: `student.photoUpload` then `student.setPhoto({ id, objectId })`; `removePhoto`
  stays. `student.photo`, roster rows and ID-card card data return `photo` image references.
- Fee printing: `fees.printing.imageUpload({ kind, file })`; `fees.printing.update` links the ids.
- ID-card assets: `idCard.template.assetUpload`; template saves keep `id_card_template_assets` in
  step with the design (new ids linked, dropped ids let go). `template.list` and `byId` return
  `images` keyed by asset id. A gallery clone copies files inside the bucket and links the copies.
- Site media: `publicSite.imageUpload` then `publicSite.imageReady` (checks, links, answers the
  public link). Content stores `storage:{id}` tokens; reads turn them into links and saves turn our
  own links back into tokens, so the editor and site renderer still see plain URLs.
  `public_site_media` holds what the draft or the published site uses.
Removed: `/api/storage/:id`, `/api/public/storage/:id`, every base64 upload input, the `bytea`
column, `sha256` and `STORAGE_DRIVER`. `migrate-site-media.ts` stays as the demo site's media
seed, writing tokens. Web uploads need the bucket's CORS rule: `pnpm storage:cors` sets it from
`CORS_ORIGIN` (`ObjectStore.setCors`, PutBucketCors on every provider). Migration 0050 adds the two
link tables.

**Consequences.** The API never streams files to clients and handles each upload once, in
`complete`. Development needs internet and dev bucket credentials; integration tests skip without
them, and unit tests use an in-memory `ObjectStore`. Build order: the foundation, student photos
(mobile and web), fee images, ID-card assets, public site media, then homework with its revamp.
To verify against real buckets during the build: whether R2 enforces a signed upload length,
past signing dates on R2 and B2, B2's `DeleteObjects`, the checksum settings and `r2.dev`'s limits.
Out of scope: an edge Worker or CDN in front of private files (the link builder is one function, so
adding one later is local), organisation offboarding (delete its prefix), per-organisation quotas.

**Rejected.** Bytes in Postgres: backups and every image read go through the database. An API route
that redirects to the bucket: one API call per image. A Worker now: more to deploy before it is
needed. One bucket per organisation (provider bucket limits) or per purpose (purpose is metadata).
Student ids in paths: replacement reuses the path and caches serve the old photo, and a mis-matched
photo would name the wrong child. A stateless signed upload token instead of the `pending` row:
the sweeper is needed anyway, and without the row a crash leaves files no table knows about. A
seven-day deletion delay with an undo: schools would not ask, and they still have the originals.
MinIO, BullMQ, multipart form uploads (`multer`), on-the-fly image transforms and AVIF (slow to
encode, not shown by older Android phones).

## ADR-064 - Homework rebuilt: types, ways back, a check list, no history

**Status:** accepted (2026-11-08, owner design review of `docs/design/mobile/05-teacher-homework.md`).
Amends ADR-039 (the homework domain) and ADR-040 (its sweeper). Development mode: the homework
tables were dropped and recreated, with no data carried over.

**Context.** ADR-039 ported a full learning-platform model: settings per school and class,
rubrics, series, revision snapshots, versioned submissions, append-only evaluations, extensions,
acknowledgements and a summary table. Teachers use homework daily on a phone, and the owner's
review found the model in the way: the common case (notebooks brought to class, checked on a
list) needed a submission it did not have, files could not be uploaded at all, a teacher had to
create one homework per section, and much of the schema (versions, settings, rubrics) served no
screen. Twelve bugs from the review and seven found later are listed in the brief, §7.

**Decision.**

1. **Five types, each with allowed ways back and grading.** `kind` is homework, practice,
   project, reading or quiz. `comes_back` is ONE value: `brought` (to class), `sent` (photos or
   text in the app), `tick` (the student ticks it), `none`, or `questions` (quiz only).
   `grading_mode` is none, marks, grade or remark (Excellent / Good / Bad, an enum on the child's
   row, not a scale). Grading needs work that comes back. The allowed pairs live in the contract
   (`KIND_COMES_BACK`, `KIND_GRADING`) and the service enforces them; CHECKs guard the rest.
   Reading stores the book in `topic` and the pages in `title`; no new columns per type.
2. **One homework, several sections of one subject.** Targets hold the sections; every child's
   row carries their own section. A subject-gated route gates the first pair and
   `assertSubjectPairs` checks every other section the same way.
3. **The check result lives on the child's row and is overwritten.** `student_assignments` holds
   `check_status` (done, incomplete, not_done, absent), marks, grade, remark, a note the student
   sees, and who checked when. Saving the list is idempotent and makes results visible to the
   student. A quiz writes its total there when fully marked. Statuses: assigned, in_progress,
   submitted, redo, checked, missing. Work brought to class is never marked missing.
4. **No history anywhere.** Dropped: `assignment_settings`, rubrics (three tables and
   `assignment_rubric_scores`), `assignment_series`, `assignment_revisions`,
   `assignment_extensions`, `assignment_evaluations`, `evaluation_files`,
   `assignment_acknowledgements`, `student_assignment_summary`. One submission per child
   (unique), replaced until checked; the teacher's Redo reopens it with a note. One quiz attempt
   per child. A per-child deadline is just the row's effective dates.
5. **Photos only, under ADR-063.** `assignment_files` (the teacher's) and `submission_files`
   (the child's) are foreign keys to `storage_objects`. Each side gets its own upload link
   (`homework.fileUpload`, gated by the pair; `portalHomework.fileUpload`, by the child). A file
   belongs to one record: giving again copies files in the bucket, and every replace, delete or
   undo marks the files that disappeared deleted in the same transaction. Documents (PDF) wait
   until storage accepts them.
6. **Give sends straight away, with Undo.** Undo returns a just-given homework to a draft within
   15 minutes while no child has done anything. A draft that was never given is really deleted.
   Giving to a class with no students is refused. `publish_at` schedules it; the worker gives it.
7. **Reads are built per screen** (`home`, `pairs`, `defaults`, `register.get`, `students.get`,
   `portalHomework.list/get`), and a caller whose only grant is subject_teacher reads only their
   own pairs (`onlySubjectTeacher`). The student sees one of six words (to do, sent, late,
   checked, redo, missed) computed by `studentWord`.
8. **Fixes folded in:** the staff comment list no longer returns every private thread; staff can
   remove comments; private bank questions and their answer keys stay with their author, who can
   retire them; the worker hands in quiz attempts left open at the close time.

**Consequences.** The old mobile homework screens and their `lib/homework*` helpers were removed
and the Homework tab hidden; H2 builds Home, Give and Check on the new API. `ConfirmSheet` moved
to `components/`. Migrations 0051 (drop, and hand the old homework files to the storage sweeper)
and 0052 (create). Not built yet: the student screens, the remaining read models (review queue,
quiz results, reading ticks, class diary, child record, principal view) and notifications.

## ADR-065 - ID cards print from the phone: the Students list in, exact HTML out

**Status:** accepted 2026-11-09.

**Context.** Staff need ID cards from the phone. Designs are made on the web (ADR-038's designer)
and drawn there in React; the phone had no way to print one.

**Decision.**
1. A print icon beside Admit on Students, for whoever holds `id_card:print`. It prints the
   students the list shows: `idCard.print.summary / document` take the list's own view, search,
   filters and sort (`studentRosterInput` without paging), and the API finds every match through
   the roster's own conditions (`rosterQueryParts`, shared with `student.roster`), never the
   phone's loaded pages. Of those, students still studying with a class in the list's session
   print (what `cardData` can describe); the rest are named as left out. Order follows the list.
   Up to 200 cards per PDF, refused with wording above that.
2. ADR-059's pattern: the API renders finished HTML (`packages/services/src/id-card-documents/`,
   a port of the web's card renderer) and the phone makes the PDF with `expo-print`. Photos and
   template images are embedded as data URIs, shrunk on the server to print size, so the PDF never
   waits on a link. Space Grotesk, the web's card font, is embedded (OFL), so text measures the
   same as on the web.
3. Sizes are exact: pages are A4 or the card's size in mm, cards are never scaled to fit, and each
   A4 sheet carries a 50mm check line. What a printer does after that is outside the app.
4. A4 grids are centred on the sheet both ways, so a back printed on the other side lands behind
   its front (a grid pinned to the margin put backs 14mm off). The web print page now centres
   its grid the same way. Card-size pages can only be shared from the phone; an A4 printer would
   enlarge them.
5. The QR keeps the web's value, `<WEB_APP_URL>/students/<id>`. `WEB_APP_URL` is a new optional
   services env var; without it the QR slot prints empty.
6. Gaps between columns and rows (0 to 20mm, default 4) and the sheet's margins, left and right
   and top and bottom set apart (default 8mm, any value the school chooses), are the user's to set,
   on the phone and the web alike, with a live "N cards per sheet" line. The phone remembers them
   per phone, the web per browser. The check line prints only where there is room below the cards.

**Consequences.** Two card renderers exist (web React, server HTML) until the web print page
reads the server HTML too. Template editing stays on the web by owner decision.

**Rejected.** A React Native renderer with a screenshot: a third renderer and fixes that need a
store release. Signed photo links in the HTML: the PDF could be made before they load. A phone
designer: the drag-and-place canvas stays on the web.

---

## ADR-066 - Mobile gets web's session picker: viewing a past session is a choice, not an admin act

Date: 2026-11-09. Status: accepted. Supersedes ADR-047 points 2 and 5 (no year in the
shell; history only inside each screen). ADR-047's point 4 stands.

**Context.** ADR-047 kept one session on the phone, the branch's running one, so that a
teacher could not mark a closed session by mistake. That fits a teacher. It does not fit
the principal or the accountant, who use the phone for last year's dues and results too,
and it meant building a year control into every screen that looks back. The web console
already lets a `read_history` holder choose the session every screen shows. The owner
asked for the same on mobile, including the same write behaviour.

**Decision.**

1. Two different acts. **Making a session the running one** stays an admin write in
   Sessions management (`academic.year.setCurrent`). **Choosing which session to view**
   is a personal setting in More, like the branch.
2. The session row in More is a picker only for a holder of `academic_year:read_history`
   whose branch has more than one session, as on web. Everyone else sees a label. The
   server already returns the running session only to callers without the permission.
3. Every screen works in the chosen session, else the running one. The choice is held
   in memory only, so **every launch opens on the running session** (unlike web, which
   remembers it): nobody comes back days later still in last year. It is dropped when
   no longer in the branch's list, and cleared on a branch or org switch and on sign-out.
4. **Writes are not locked in a past session**, the same as web. The server's only
   refusal is a fee write in a closed session (`assertSessionOpen`).
5. **A past session is never silent.** Web shows it only on its home page; the phone
   does more:
   - the line under each screen's heading starts with the session's name, and More's
     row reads "2025-26 · ⚠️ non running";
   - an amber banner sits above the tab bar on every tab. Its × hides it on that tab
     only; it comes back on the next tab. "Tap to switch back" returns to the running
     session. Screens make room for it through `useTabBarSpace`.
6. **Screens that are about today change shape in a past session.** Home and Homework
   Home hide today's cards (setup, today's class attendance, the to-dos and week strip)
   behind a "Viewing 2025-26" note and keep what follows the session (open exams, the
   session's classes). Attendance opens on the date nearest today inside the session, so
   a past session opens on its last day.
7. Homework's classes (`homework.pairs`) and lists (`homework.list`) pass the chosen
   session. Without it the server falls back to the running session and every session
   respectively.
8. The picker is its own sheet: the running session as a lead card, the others with
   dates and a Closed or Open chip ("Open" is the one a write can still land in), a
   radio for the one viewed, and "Back to the running session" while a past one is
   chosen.

**Consequences.** Shell state is three ids again. A past session can be written to from
the phone by anyone whose permissions allow it, as on web. If that bites, the fix is one
server guard reused across the writes, not a phone-only lock.

**Rejected.** A read-only past session: the owner chose web's behaviour. A year control
inside each history screen (ADR-047 point 5): repeated work, and history scattered.

## ADR-067 - Every staff list names its branch

Date: 2026-11-13. Status: accepted. Supersedes the client rule in ADR-017 ("lists send
`organizationId` only and let the server clip"). ADR-017's two builders and its clipping
stand.

**Context.** A user whose role covers the whole organisation saw every branch's fee heads
on both apps: the fee setup lists mixed rows from all branches, and editing one from
another branch failed. The cause was not authorization. `staffListProcedure` clips the
caller's grants to the node the request names, and the clients named only the org, as
ADR-017 told them to. For a branch principal that is their branch; for an org admin it is
every branch. Lists with a session, class or section in the input came out right only
because those belong to one branch. Three patterns had grown for one concern: send
`schoolId`, filter on the device, or send nothing. Homework's teaching pairs ignored the
branch altogether. The tests had two branches in one org but only asked whether a branch
principal could reach the other branch, never whether a list followed the branch the
user was working in.

**Decision.**

1. **`staffListProcedure` requires `schoolId`.** Every staff list answers for one branch.
   A class or section id may narrow further, and must sit in that branch: a class from
   another branch is the same 403 as a node that does not exist.
2. **Org-wide lists use `orgListProcedure`**, named so the choice is visible: the branch
   list and the role and permission lists. Any future org-wide summary (fees across
   branches, say) is built as its own endpoint on this builder, returning per-branch
   figures. An ordinary list called without a branch never becomes one by accident.
3. **Homework's teaching pairs** are filtered to the named branch, as every other list is.
4. **Clients send the branch on every list** and leave the query off when there is none.
   Device-side `schoolId` filters are removed; sessions and ID card templates come from
   the server already narrowed.
5. **The default branch**, the same on web and mobile: the branch last chosen on this
   device if still reachable, else the user's home branch, else the first branch they
   can reach, else none (the existing no-branch state). The home branch is the branch of
   the user's own staff record; `me` returns it per org as `homeSchoolId`, null when the
   user has no staff record there or records in more than one branch. Web now auto-picks
   like mobile already did.
6. **Links from outside the app** (notifications, shared links) carry `schoolId` and
   switch the app to that branch before opening.
7. A role without `school:read` gets no branch, so no lists. That is the admin's choice
   in the permission matrix; nothing works around it.

**Consequences.** Forgetting the branch on a new list is a type error, not a quiet leak.
Staff working in two branches switch branch to see the other one, including a subject
teacher giving homework. Nobody gets a mixed-branch list. The mobile session list is
fetched per branch, so the first switch to a branch shows a short load. Tests that called
lists with the org only now name the branch.

**Rejected.** The branch in a request header: the query cache keys on the input, so a
branch switch would keep serving the old branch's rows. Keeping it optional with a lint
rule: still "remember to do it", which is what failed. A setting for the default branch:
the staff record already says where someone works; a setting can come later if owners
without one ask.

---

## ADR-068 - Staff sign in by phone; assigning a teacher is what gives the access

**Status:** accepted (owner, 2026-11-14, after the design discussion recorded in
`docs/design/mobile/06-staff-and-teaching.md`). Amends ADR-012 (the assignment table now
writes the matching grants), ADR-035 (staff logins are no longer provisioned with a typed
password) and ADR-029a (the teaching role's fact is keyed on the staff record's login).

**Context.** Teacher assignment fed marks, homework, attendance, Home and Exams, yet it was
set up one section at a time and lived beside a separate, hand-granted "class teacher" /
"subject teacher" role. The two drifted (a role with no classes, classes with no role), the
roles could only be granted branch-wide from the web, and the picker only offered staff who
already had an email login.

**Decision.**

1. **One kind of person, "Teacher".** A teaching assignment is `session · section · subject
   (or class teacher) · staff record · from–to`. Two kinds only (`co_teacher` and
   `activity_teacher` are dropped). Any number of teachers per subject in a section; one
   standing class teacher per section (a partial unique index). Assignments point at the
   **staff record**, so the office can assign before the person has joined.
2. **Assigning is the access (option A).** `can()` is unchanged and still reads only role
   grants. `assignment-access.service` keeps grants in step: any current class teacher row →
   one `class_teacher` grant at the section; any subject row → one `subject_teacher` grant at
   the section (the subject gate still limits which subjects); none → revoked. A substitute's
   end date becomes the grant's `expiresAt`. Every change clears the auth cache. Joining turns
   earlier assignments into grants; leaving ends every assignment. `role.assign` refuses
   hand-made class/subject teacher grants. Ending an assignment is gated on its section.
3. **`effectiveTo` is exclusive.** Ending today sets today; a substitute "until 28 Nov" is
   stored as 29 Nov. A row counts while `effectiveTo` is null or after today.
4. **Class teachers are optional and off by default** (`schools.class_teachers_enabled`).
   A class teacher can enter marks for every subject in their section; the class teacher
   default scope is the section, not the class.
5. **Staff sign in by phone + password.** The login's username is `staff.` + 10 digits; families
   keep the bare digits (ADR-037), so one phone can hold both, with separate passwords. The
   office issues a **joining code** (6 digits, hash only, 7 days, once, 5 wrong tries, a new
   invite revokes the old); the public `/api/staff/account-status` says `password` or `code`
   (unknown numbers get `code`) and `/api/staff/join` sets the password, also the
   forgot-password path. No SMS. Email stays on the staff record as contact only. A staff
   record needs a phone, unique among current staff in the organisation and refused while it is
   current staff anywhere else (no override). Leaving renames the username to
   `left.<staffId>`, ends sessions and grants, and frees the number; the user row stays.
6. **Staff photos** live in `staff_photos` (storage purpose `staff_photo`); the office
   (`staff:update`) or the staff member (their own record) sets one.
7. **Defaults.** VP gets `teacher_assignment:create/read/update`; class teachers can read
   assignments (the read-only grid). Who assigns is a permission, not a fixed role.

**Rejected.** Option C (the permission check reads assignments directly): cleaner, but a
rewrite of the permission core and its tests for the same result on screen. Keeping roles and
assignments separate with warnings (option B): two steps for the office forever. SMS codes:
cost; the office already talks to staff on WhatsApp.

**Consequences.** Migrations 0054–0056 (0056 fills `staff_id` from the login and drops
`user_id`). Existing organisations need the permission backfill (`pnpm db:seed`) and an auth
cache flush for the new defaults. Test harnesses that sign in by email still work because the
seed keeps emails on its users; new staff have none. Not built: fill from contacts (needs a
native module and a new app build), copy assignments to the next session (deferred until
before a school's second session), electives across sections.

## ADR-069 - The attendance calendar keeps a weekly pattern and follows the session's dates

**Status.** Accepted 2026-11-15 (owner review of `prototype/attendance-calendar.html`).

**Context.** The calendar was one row per date, written by a generator whose input (which
weekdays are open) was thrown away. Holidays went in one date at a time. Editing a session's
dates did not touch the calendar: a longer session left days with no entry (teachers refused),
a shorter one left entries outside it that the marking check still accepted. Marks on a day
later turned into a holiday still counted, so a student could show over 100%, and totals were
only re-counted on the next mark.

**Decision.**
1. **Weekly pattern.** `attendance_week_patterns` holds a session's normal week, one row per
   school and session, seven entries (index = `getUTCDay()`), each working / half_day /
   weekend. The generator and the new set-up write it. It fills days the calendar lacks.
2. **Set-up in one call.** `attendance.calendar.setup` saves the pattern, fills missing dates
   from it (from `startFrom` for a school joining mid-session) and writes the holidays and exam
   days on top, in one transaction. The phone's set-up offers four starting lists: last
   session's entries moved forward a year (non-fixed dates flagged to check), a bundled
   national list (festivals flagged; the list needs a yearly update), a pasted import (Excel /
   Sheets cells, CSV lines, or a .ics file), or empty.
3. **Many days at once.** `attendance.calendar.setDays` sets any dates inside the session to
   one type and name. The holiday list is the per-day rows grouped into named runs on the
   client; no range table.
4. **Calendar follows the session.** `academic.year.update` refuses new dates that would drop
   days with attendance, then fills added days from the pattern and deletes calendar rows now
   outside the session. `attendance.calendar.sessionPreview` shows this before saving.
   `fillGaps` and `overview.missing` cover gaps from before this rule.
5. **Marking checks the session's own dates** as well as the calendar row.
6. **A marked day that stops being a school day keeps its marks, uncounted.** Counting only
   counts marks on calendar school days; every calendar write re-counts the summaries of
   everyone marked in the session; the family month map hides such marks. The admin sees
   which sections are affected and confirms once; there is no keep-or-delete choice (owner:
   rare case).
7. **Exam days are indigo**, their own colour, on the phone.

**Rejected.** Pattern on the session row (attendance-only data on a shared table) or on the
attendance policy (one row for all sessions, so a new year's week would rewrite an old one).
Deleting marks on a day turned holiday (not reversible). Photo import of a printed list (owner:
not needed). A file picker for import (needs a native module and a new dev build; paste for now).

**Consequences.** Migration 0057. Calendar writes cost a re-count of the session's marked
students (batched, 300 at a time). Not built: different calendars per class, telling families
about a new holiday, changing the weekly pattern partway through a session, the web calendar
page (unchanged, but bound by the same server rules).

## ADR-070 - Office roles are given on the phone, and can wait for someone to join

**Date:** 2026-11-16. **Status:** accepted (owner, staff roles mockup `prototype/staff-roles.html`, R1-R24).

**Context.** The phone could add a librarian or a principal but not give them access; roles were web-only and a grant needs a login, so nothing could be given before someone joined. A suspension only changed a label, `on_leave` could not be set, and editing a joined person's phone left their sign-in on the old number.

**Decision.**
1. Add staff asks "What do they do here?". Teacher sets `teachesClasses` and gives no role (teacher access stays with Teaching, ADR-068). Office roles show only to holders of `role_assignment:assign`, Org admin only to holders at org level (`me` memberships now carry `orgWidePermissions`). The job title fills from the first office pick until typed over.
2. A role picked for someone without a login waits in `staff_pending_roles` and becomes a normal grant at join, in the picker's name. Leaving or moving branch cancels waiting roles.
3. Suspension switches the sign-in off (`suspended.<staffId>`, sessions end) and keeps roles and classes; lifting it restores the sign-in. Sign-in answers "paused" for a suspended number.
4. On leave is set with `staff.setLeave` (due-back date and note on `staff.status_until/status_note`); it keeps the sign-in.
5. A joined person's phone change moves their sign-in at once, same password.
6. `staff.move` ends the old branch's classes and branch grants; org-wide roles stay.
7. The phone has the full permission editor (ADR-036's calls), with review before save, the self and Org admin locks shown up front, and reset.
8. New reads: a person's history from `authz_audit_log`, roles ending in ±7 days with extend (`role_extended`), and a CSV staff export for `staff:export`.

**Consequences.** Migration 0059. Leave is not audited. The PDF staff list and leave requests are not built.

## ADR-071 - The staff app has three shell surfaces: More for areas, a sidebar for every screen, an account popup for who and where

**Date:** 2026-11-16. **Status:** accepted (owner, mockup `prototype/more-and-sidebar-v2.html`; built and merged the same day). Replaces section 3 of `docs/design/mobile/04-navigation-proposal.md` (the context chip on Home) and that document's description of More.

**Context.** More had grown into one list that mixed identity, the branch and session switchers, and a row per feature; the owner called it "a pile of tabs". Screens with no tab (exam rules, fee setup, attendance setup, bulk photos) were reachable only from inside another screen. The owner asked for More to give the big untabbed areas a proper place, for a sidebar "like the web sidebar" full of quick actions and redirects, and for identity and context to live in a profile popup.

**Decision.**
1. **More is a showcase, not a list.** One card per area that has no tab: Exams, Academics, Staff (a teacher sees Teaching in its place), School. A card shows the area's state from reads the app already has and up to four links into it. It holds no account rows and no switchers.
2. **The sidebar is the map.** It mirrors web's `NAV_GROUPS` (Daily, Academics, Administration) with fold-open items, adds the phone-only screens (Homework, Teaching, Photo day), and has a search over its own lines. It repeats the tabs so it is complete.
3. **A sidebar line is a place or an action.** An action that needs a choice first goes to the screen where the choice is made (Add a section opens Classes and sections). Four list screens accept `?create=1` and open with their add sheet up. Only what needs one particular student, staff member or paper is left out.
4. **Every line is filtered on its own permission hint.** A sub-line never rescues an item the caller cannot open; a group the caller holds nothing in is dropped with its heading. The list is pure (`screens/shell/nav.ts`) and tested.
5. **The sidebar opens from the menu button only.** No edge swipe, so the system back gesture and sideways grids keep working. Back closes it.
6. **The account popup opens from the avatar.** Name, roles, branch (a list when there is more than one, a fact otherwise), session (ADR-066's rules unchanged; a past session shows first, in the caution tone, with one tap back), Profile and access, Change password, Sign out.
7. **Both are mounted once**, in `(staff)/_layout.tsx` through `ShellProvider`; a tab shows `ShellBar` (menu left, avatar right) to reach them.

**Consequences.** Mobile only; no API, contract or schema change. Branch and session switching moved from More to the account popup. `ShellBar` is on Home and More only: Attendance, Students, Homework and Fees have their own headers and are not done. Screens web has and the phone lacks are not listed in the sidebar. Several sidebar lines open the same screen by design. Timetable shows as "Soon" on More and in the sidebar. The sidebar and the account popup were not walked on a device before the merge, and iOS and TalkBack are unchecked.

## ADR-072 - Staff Home is assembled from assignments, permissions and scope, never from a role's name

Date: 2026-11-16. Status: accepted (owner: "implement it, keep it the same as the mockup"). Design: `docs/design/mobile/prototype/staff-home-v5.html`; plan `.kilo/plans/2026-11-16-staff-home.md`.

**Context.** The old Home listed every visible section with its attendance, so a principal scrolled past every class and an accountant saw sections she could do nothing with; fees, approvals and homework never appeared. Roles are fixed in code but each school edits what they may do (ADR-011, ADR-070), and one person often holds several (the org admin who also teaches, a vice principal set up anywhere from teacher to owner). A Home per role name would be wrong for many real accounts. The owner named the two people who are most staff: the teacher with several subjects across several sections, and the org admin who also teaches.

**Decision.**

1. **Three inputs decide every card.** Assignments decide personal work (own sections bring attendance, own subject pairs bring marks and homework, a class-teacher assignment brings "your class"). Permissions decide school-wide areas (approvals, fees, staff, admissions). Scope decides how wide a card looks. No card reads a role type; the old class-card role word (`role-word.ts`) is gone.
2. **A fixed order, where missing parts drop out:** day card (holiday/weekend from the calendar, else the set-up card) → your attendance → waiting on you → school today → you teach → staff → fees → exams → students → coming up. **One time rule:** once the caller's own sections are all marked, "you teach" moves below the school's cards.
3. **Your attendance:** one section is a big card; several are a list, unmarked first with Mark, marked with who marked and when; from six sections the marked ones fold; all marked is one green line. A holiday or weekend replaces it with the day card.
4. **Waiting on you is one list across roles,** most urgent first, tagged Teaching or Admin only for people with both kinds.
5. **All branches is a Home-only switch** for org-scoped staff with two or more branches. It shows dashboard figures only and never changes the active branch; the context stays one branch (about 136 call sites assume it). Tapping a branch card switches the normal branch.
6. **Three new reads, everything else reused.** `home.attendanceToday` (staffListProcedure `attendance:read`): every visible section's day from `daily_attendance_status`, the first marker from `attendance_records.markedBy` (one row per section, provenance only, not the reporting read hard rule 5 forbids), whether a grant covers the whole branch, and the calendar's next days off. `home.myPapers` (protected, like `assignment.mine`): the caller's own subject pairs against open exams. `home.org` (`orgListProcedure("school:read")`, the summary ADR-067 point 2 foresaw): per branch, each figure read only under the caller's grant for it at that branch, null without one; each branch uses its own running session.
7. **Area hues on Home only** (attendance green, homework violet, exams orange, fees blue, students teal, teaching plum, calendar indigo) as labels; red, amber and the tones keep meaning status.

**Consequences.** No schema change. Not in the data, so left out of the mockup's cards: a concession approval queue (concessions are added directly), marks-entry deadlines, the payment-mode split, week trends, absent streaks, birthdays and family sign-ins. Period-wise schools still see daily status. The past-session Home keeps the existing notice. Seen on the Android emulator as an org admin with two branches (branch view and All branches); the teacher views are covered by render tests only.

## ADR-073 - More is a set of area screens behind a pinned top bar

**Date:** 2026-11-16. **Status:** accepted (owner, mockup `prototype/more-v3.html`). Supersedes ADR-071 point 1 (More as showcase cards); the sidebar and the account popup are unchanged.

**Context.** The v2 More was a page of cards, each pushing another screen. The owner wanted the areas without a bottom tab to have "kind of a dedicated screen", with a top menu like Swiggy's.

**Decision.**
1. More shows a pinned bar of areas: Overview, Exams, Academics, Staff (Teaching for someone who teaches but cannot read staff), School. Each is offered only when its read is allowed (`areasFor` in `screens/more/areas.ts`); with one area there is no bar.
2. Overview opens first on a fresh start; within one run of the app More returns to the area last chosen.
3. Each area is a dashboard: a hero in the area's colour, Needs you rows with their own button, up to four doors, then the area's list. Deeper screens still push on top.
4. The bar is tap-only (no pager library). It stays pinned and slims as the page scrolls: pictures fold, names stay.
5. More has no heading row, menu button or avatar; the sidebar and the account popup are reached from Home.
6. Every figure comes from a read that already exists (Home's ADR-072 reads included). Marks progress across classes and papers waiting for verification are not shown.

**Consequences.** Mobile only; no API change. Exams, Academic setup and the staff list also remain as pushed screens, reached from Home and the sidebar. Not seen running on a device or on web before commit (see TASKS).

## ADR-074 - One login is one current staff record in an organisation

**Date:** 2026-11-16. **Status:** accepted (owner: "do whatever is better"). Tightens ADR-068.

**Context.** The demo admin's photo did not show in the top bar. The login had two current staff records in one organisation (seed blocks EMP-ADMIN and DEMO-001), the photo was on one, and "my staff record" picked a row with no order. Nothing in the database forbade it; the app's own flows never create it, but the seed and a test wrote rows directly. Ninety-odd test leftovers had the same shape.

**Decision.**
1. A unique index `staff_org_user_current_uq` on (organisation, user) for current records (active, on leave, suspended). Records of people who have left keep their user and no longer count. Migration 0060.
2. Every lookup from a login to its staff record asks for the current one: the own-photo read, role holders, and the "is staff here" check before a role is given.
3. A second record in another organisation stays possible in the database (the M8 holder test relies on it); ADR-068's refusal of a number that is current staff elsewhere still applies in the app.
4. The seed reuses a login's current record when a later block names it under another code. The staff integration test marks its previous run's record as resigned before making the next.

**Consequences.** Dev data merged on 2026-11-16: the admin keeps EMP-ADMIN (sign-in 9000000007) with the photo and two teaching assignments moved onto it; DEMO-001, DEMO-002 and 91 test leftovers marked resigned, none deleted.

## ADR-075 - The public site is a separate Astro static app, one real page per language

**Date:** 2026-11-16. **Status:** accepted (owner). Mockup `docs/design/landing/landing-v5.html`.

**Context.** The mskool.in landing page was designed as a single HTML file that swapped Hindi and Bengali in with a script. Search engines only saw English, and the repeated phone and gadget markup was being patched by hand. Most visitors are on phones, often cheap ones.

**Decision.**
1. The public site lives in `apps/site`, an Astro static site, separate from the staff web app (`apps/web`) and the API. It imports nothing from `@repo/*` and calls no API.
2. Each language is a real page: English at `/`, Hindi at `/hi/`, Bengali at `/bn/`, linked to each other with `hreflang`. Copy lives in `src/i18n/{en,hi,bn}.ts`; the type check fails if a key is missing in any language.
3. Markup is split into components; the page behaviour (carousel, chips, gadgets, chat, form) is one module, `src/scripts/landing.js`, fed by a small JSON block per page.
4. Icons come from the `@phosphor-icons/web` package (three weights only) and are served by the site itself.
5. Astro 6.4, because Astro 7 needs Node 22.23.4 or newer and the dev machine runs 22.14.

**Consequences.** `pnpm dev` and `pnpm check-types` now include the site. The root `package.json` gains a `pnpm.packageExtensions` entry so `@napi-rs/wasm-runtime` gets its `@emnapi` packages, which the Astro type checker needs under this repo's short store paths. Adding Astro moved a few shared tools up a patch version in the lockfile (lightningcss, postcss, yaml); the repo type check stays green. Fonts still load from Fontshare and Google. The demo form sends nothing and the WhatsApp links stay inert until `src/config.ts` has a number. No hosting is chosen yet.

## ADR-076 - The mobile exam screens: one list in More, a first view per role, one Papers screen

**Context.** The staff app had a separate exam list beside More › Exams, an exam screen of tall
paper cards that was the same for every role, and a papers setup split into a section lens, a
sheet and a separate parts screen. Schools hold 2 to 4 exams a session, about 10 at most. The
owner reviewed `docs/design/mobile/prototype/exams-revamp.html` (v1) and `exams-revamp-v2.html`
(v2) on 2026-11-19 and asked for v2, with v1's simple list in More › Exams.

**Decision.**
1. More › Exams is the only exam list: hero, Needs you, then every exam of the session behind
   All / Open / Upcoming / Published chips, then Results & rules. `/exams` only forwards there.
2. The exam screen opens on the view for the caller's job: Papers (the date sheet) before marks
   entry; Overview ("holding it up", with each paper's teacher) for the office during entry; To
   verify for reviewers; My papers for teachers; Results from verification; and Whole exam, a
   subject × section grid, for everyone. Edit, Papers & marking, eligibility and back steps live
   in the ⋮ menu; the footer holds the one next step. A draft or scheduled exam opens as the
   Papers screen itself (owner review, 2026-11-20): editable in place, Save while there are
   changes, the next step once saved. Students with no section are never a grid column or a
   "paper"; one line asks to place them, and their marks still block verification. Inside the
   screens the Exams orange is not used: green for acts, amber for waits, indigo for dates.
3. One read feeds the grid and the holding list: `exam.exam.progress`, a row per paper per section
   counted in students (every part entered / verified), teacher names only with
   `teacher_assignment:read`. `exam.list` gains first and last paper date, class ids and paper count.
4. Papers is one date-ordered list per class. Each paper opens one sheet with Schedule (day,
   start, length, venue, sections) and Marking (parts, totals, must-pass) tabs. Weights follow max
   marks and stay hidden, unless a paper's stored weights already differ, which keeps the column.
5. An empty exam starts by copying an earlier exam (this or last session; dates shifted to a new
   first day in school days, or left empty) or by Start fresh (classes → subjects → one marking).
   Both build drafts on the device and save through the existing `schedules.save` and
   `components.save`; there is no `exam.copyFrom`, because a paper's date is required and
   "copy without dates" must stay a draft until Fill dates gives each one a day.

**Consequences.** Copy is not one transaction: the schedule batch is atomic, then each paper's
parts are a call of their own (as setup already was). Starting verification is disabled while
any paper is open, matching the server's rule that every entry must be in. Results are still
computed from the class screen; computing on its own after verification was not built.

## ADR-077 - Admit cards print from one Print screen, and fee dues are a choice made at print time

**Context.** Schools hand out exam admit cards and many hold them back from students who owe
fees, or send a due notice with them. The owner reviewed
`docs/design/mobile/prototype/print-admit-cards.html` over several rounds on 2026-11-20 and asked
for it to be built exactly as drawn, with the entry on More › Exams for now.

**Decision.**
1. One Print screen on the phone (`/print`). Its title is a menu of document types: admit cards
   here; ID cards, due notices, the who-owes list and no-dues certificates open the screens that
   already print them; report cards are shown as "Later".
2. Admit cards are for one exam, one class and one section (or all sections, for staff who can
   address the class). A class teacher addresses their own section, so the scope is the node they
   name and nothing wider.
3. Nothing about dues is stored. `exam.admitCards.list` works out each student's dues on every
   read: open dues falling due on or before a day, plus open previous-session dues. The day is the
   class's first paper by default; the phone can switch to today or any day and remembers it per
   exam. A parent who pays at the counter is clear on the next read; there is no hold or release.
4. Who prints and what students with dues get are chosen on each print: Everyone / Clear only /
   Dues only / Selected, and Card + notice (one sheet: card on top, notice below) / Amount on the
   card / Card only / Notice only / Hold. Everyone + Hold gives the same pages as Clear only; the
   owner accepted the two ways. Layout (2 or 1 per A4) and an exam-timetable switch are phone
   choices remembered per branch.
5. Fee visibility follows the caller's grants: amounts with `fee_report:read`, a yes/no with
   `fee_payment:read`, nothing otherwise. Notices and the amount line need amounts; the server
   refuses them without it. Printing the cards needs `exam:read`; no new permission.
6. The server draws the pages (ADR-059's pattern): `exam.admitCards.document` returns HTML the
   phone turns into a PDF. It is a mutation only because a ticked list of ids does not fit a GET.
   The page plan (`planAdmitCards`) lives in `@repo/contracts/admit-plan`, plain TypeScript the
   phone runs to count cards, notices and sheets, so the count and the pages always agree.

**Consequences.** An accountant without `exam:read` cannot print admit cards. Instruction lines
and the dues wording are fixed text for now; a per-exam setting for them was proposed and not
built. Seat numbers are not printed; the card uses the class roll number. Printing to a real
printer, iOS and a teacher-only login were not walked.

## ADR-078 - After setup, the exam screen runs Marks, Results and Published on one screen

**Context.** On 2026-11-20 the owner walked SECT-TEST from Marks entry to Publish on the emulator.
It took 7 actions on 4 screens, showed 15 of 19 students "Fail" with no reason (a pass rule asking
for 5 subjects on a 2-subject exam), left banners that contradicted the stage, sorted rolls as text
and opened another term's report card. The owner approved
`docs/design/mobile/prototype/exams-marks-to-publish.html` (sections A-F, decisions recorded in its
notes) and chose the bead track from `exam-stage-lab.html`. Build it exactly as drawn.

**Decision.**
1. People see five stages: Papers, Exam days, Marks, Results, Published. They map to the stored
   states (draft/scheduled, ongoing, marks_entry, under_verification, published/locked). Stages
   stay manual. Marks entry can be opened before the last paper; the screen then counts written
   papers only and shows what is still to be written.
2. The stage is shown as five beads: done beads are solid with a tick, the current bead's ring
   fills with that stage's progress, an overlap (Exam days + Marks) lights two rings. No text line
   under the beads; the progress card below says the numbers.
3. Checking is a per-exam switch, `exams.check_marks`, defaulting from `schools.check_marks_default`
   (off). With it on, Results opens only when every entered mark is verified; with it off, only
   entry has to be complete. Anyone with the verify permission may check, including the teacher
   who entered the paper. Checking happens on the paper's own list, not in a separate stage.
4. One exam screen per role: the office gets the stage, "Needs you", and Papers (an All pill with
   one bar per class, a pill per class with the subject × section grid). A teacher who cannot
   update the exam sees only their own papers. Messages after an action are toasts that leave.
5. Results: one card per class with pass / compartment / fail / absent counts, and at most one
   warning with its fix. A fail always says why (failed subjects with marks, a must-pass subject,
   or a pass rule the exam cannot meet). A rule the exam cannot meet warns and never blocks. The
   class list has a section picker first and is always best first by rank.
6. Results are not yet computed in the background. Each class says whether its results are
   current; out of date shows Recalculate on that card, which runs compute and ranks together.
   A background sweeper and moving the API next to the database are a later decision.
7. Publish shows a summary in students and repeats any warning; "Fix the rule first" is the main
   button when one exists. Published classes offer Cards, Print all and PDF. Corrections show
   each pending change before re-issue. No "families opened" count and no undo for now.
8. Class results return each student's section, failed subjects, attendance and the pass policy
   snapshot so the phone can say why, and recognise compartment and grace.

**Consequences.** Existing exams start with checking off, so their Results open on complete entry
as before the verify stage existed. Roll numbers sort as numbers everywhere they are listed. The
report card opened from an exam shows that exam's term. Remind sends nothing yet: it lists who
has papers left.

## ADR-079 - Results v2: one result engine for exam, term and final results

**Context.** On 2026-11-22/23 the owner and the agent checked today's result chain against real
board rules (KVS 2025-26, ICSE 2027, ISC 2027). It got 6 of 13 board cases right. It can give
wrong totals, fails a 75-scoring student over one weak test, can't express best-of tests, theory
and practical passing over the year, combined subjects (ICSE Science), optional subjects, no
detention, attendance in promotion or a failing grade. Stored results go stale and need
Recalculate. After a long discussion the owner agreed `docs/design/exam-result-rules.md`, which
is the full rule set; this ADR records the architectural choices only.

**Decision.**
1. One pure engine (`packages/services/src/result-engine.ts`) works out exam, term and final
   results from marks when they are opened. Stored computed results stop being the source; the
   published report card stays the frozen copy, and corrections still make new versions.
2. Weightage moves off the exam onto the term or final result's setup. A setup is a list of
   lines (sources, best N, part filter, weight, must-pass), built from five choices: Weighted,
   Average, Add up, One only, Best N. School default plus class override, saved only when changed.
   Defaults: a term is its last exam, a final its last term, shown and confirmed on first publish.
3. Parts (Theory, Practical, Internal) belong to the class subject; papers reference them and copy
   their numbers. Must-pass parts are checked over the whole result, not per exam.
4. Combined subjects are a link from a member's class subject to the combined one, combined per
   source. Only the combined subject counts.
5. Who takes which subject is class subjects plus per-student exceptions both ways, behind one
   lookup that every screen uses. Stream is the section's, with a per-student override.
6. Pass rules are named and reusable; a class has a default and each result picks one or none.
   Promotion is not a separate rule: final passed = promoted, plus the final's "when failed" and
   minimum attendance settings.
7. Subject types have three settings (entered in papers or once per term, number or grade, counts
   or not). "Pass only" is dropped; must-pass lives in the pass rule. Term grades move into the
   normal marks table, carried by an exam ("Term grades go with this exam"); `term_assessments`
   goes. Once per term can be marks as well as a grade, counted or not (Project out of 20); its
   full marks come from the class subject's parts (amended 2026-11-25: the first build forced
   once-a-term subjects to an uncounted grade, against the owner's design).
8. Unlocking a locked exam is allowed with a reason, by `exam:publish`.
9. Writes are one call per user action with a fixed number of queries; tests count them.

**Supersedes** the parts of ADR-031, ADR-032, ADR-053 and ADR-055 that put weightage on the exam,
pass rules on one form per class (and a copy on the annual policy), term pass as "every exam
passed", the term-grade table, and stored results as the source.

**Consequences.** Schema changes are additive first, so the current screens keep working while the
new ones are built; the old result tables and `term_assessments` are removed once nothing reads
them. There is no real school data yet, so nothing needs migrating.

## ADR-080 - Report cards: a student card, a class sheet, and designs made on the web

**Status:** accepted 2026-11-25.

**Context.** A published v2 card (ADR-079) holds each subject's final number, the outcome, ranks,
attendance % and the remark. A real card needs more: the columns behind a subject (Term 1 | Term 2,
PT | Half-yearly), Theory and Practical marks, grade point, the grade key, class highest and
average, attendance days, and other terms printed beside the final. The card's fingerprint covers
ranks, so one corrected mark re-issues the whole class. The phone prints one plain layout. Most of
the first schools are independent, so each has its own card, and many print onto paper they have
already bought. The owner and the agent agreed the choices below on 2026-11-24/25.

**Decision.**
1. The name is **Report card**. A single exam's printout may be titled "Marksheet" by its design.
2. **A card is about one student only.** `published_report_cards` snapshot v3 freezes that
   student's own result:
   - per subject: marks, full marks, %, grade, grade point, pass, grace, absent;
   - the number for each of the result's sources, two levels deep (final → terms → exams);
   - each part's marks;
   - the overall total, %, grade, CGPA, outcome and reasons;
   - attendance days present, working days and %;
   - the class teacher's remark.

   New columns: `class_id` and `section_id`. Names, date of birth, parents and photo are read
   live, so a corrected spelling reaches reprints. `heldReason` and `cardDiffers` are no longer
   frozen. The fingerprint covers only this data, so a correction re-issues one card.
3. **A class sheet per result.** A new table, `published_result_sheets`, has one row per school,
   year, class and result (exam, term or final, keyed like cards). It is versioned with
   `is_current` and `replaces_version`, and records who published it and why. It freezes:
   - the result label and its sources;
   - subjects in print order, with parts and pass %;
   - a copy of the grade key;
   - per subject, the class and section highest, average and number sat;
   - the overall highest and average, and the count of each outcome;
   - per subject, how many students got each grade;
   - every student's class, section and stream rank.

   Every publish writes a new sheet version. A card always shows the class's current sheet, so
   ranks and class figures update without re-issuing cards. Old versions are kept, so what any
   print showed can be reconstructed.
4. **Families never get the whole sheet.** When the family results screen is built, its API returns
   the class figures and only their own child's rank (hard rule 8: published data only). Until
   then sheets are staff-only; a card holds only its student's data, so the portal's card read is
   safe as it is.
5. **Columns on a card come in two kinds.**
   - **The result's sources** explain its total, so they are frozen inside the card.
   - **Other results shown beside it** are read from those results' current published cards: for
     example, Term 1 and Term 2 printed on a final that uses only Term 3. Nothing on the page has
     to add up with them, and a corrected Term 1 reaches the final card.

   An unpublished one prints blank, and the Print screen names it. Designs name these results by
   position ("each term of the year", "Term 2", "each exam of this term"), because term ids
   change every year.
6. **Designs are made on the web only**, in a report card editor built on the ID card editor's
   canvas. Web gets no other exam screens. The preview uses `exam.resultsV2.class`, the same live
   result staff already see. The old web results pages are deleted first, so web builds again.
7. **What a design is.** A design is a list of pages: 1 (one side), 2 (front and back) or, later,
   4 (a folded A3 booklet).
   - **Paper:** A4 by default, A5, Legal, Letter or any size in mm, portrait or landscape, with
     margins.
   - **The header and footer of each page** are free placement in mm. Elements: text with fields,
     logo, student photo, signature images, lines, boxes, background and a verification QR.
   - **The middle is a list of blocks that grow with the class:**
     - marks tables;
     - a co-scholastic table;
     - a result summary;
     - attendance;
     - remarks;
     - the grade key;
     - free text;
     - a spacer;
     - a row container that puts 2–3 blocks side by side.
   - **A marks table can be added more than once, each bound to one result,** so `Subject | T1 |
     T2 | Final` and separate boxes per term are both possible. Each table chooses:
     - its columns (order, labels, widths);
     - attached Total, %, Grade and Result rows;
     - borders (all, outer, horizontal, none);
     - whether the header row and subject names print;
     - flowing or fixed rows (each subject matched to a printed row).

     Side-by-side tables share subject order and row height, and print a blank row for a subject
     one result lacks.
   - **Text shrinks to fit down to a minimum size.** The editor warns per class: it previews the
     class's worst case, the student with the most subjects.
8. **Pre-printed paper.** A scan of the school's sheet can sit behind the design as a guide. It is
   faded and never printed. With no borders, no header, no subject names and fixed rows, only the
   data prints. Printing is at actual size, never "fit to page", with a per-phone nudge in mm and
   a plain-paper test print, as for ID cards.
9. **Languages.** Anek Bangla and Anek Devanagari (OFL) are embedded, subset to the letters used, so
   fixed text can be in Bangla or Hindi; data prints as it was typed. Digits are a per-design
   choice: 0-9, ০-৯ or ०-९.
10. **Saving designs.** Designs are saved in `report_card_templates.layout_config`, a JSON
   document checked by a versioned schema in `@repo/contracts`. Images are stored as storage
   object ids. A new column records which result kinds a design is for; with `applicableClassIds`
   that makes it the default for those classes and kinds. `academic_year_id` stays empty, so a
   design lasts across years. Edits overwrite: a design is styling and is read live. Blank plus
   four starter designs (Classic, Modern, Board style, Pre-printed) are offered to copy.
11. **Printing from the phone's Print screen,** in the "Report cards" slot that today says "Later".
   - Pick a result (only results with a published class are listed), then a class, then Everyone
     or Selected. Held students are left out and named.
   - The class's default design is chosen and can be changed.
   - Two-sided output can be front/back interleaved for duplex printers, or all fronts then all
     backs.
   - The API draws the HTML and the phone makes the PDF (ADR-059, ADR-065): photos are shrunk on
     the server, fonts are subset, and the cards per PDF are capped.
   - The Results screen's "Print cards" button opens this screen already filled in.
12. **Ranks print by default**; each design can turn them off.

**Not in the first build.**
- Folded A3 booklets: 4 pages imposed on A3, short-edge duplex.
- Rules such as "show only if failed".
- A watermarked draft print before publishing.
- Server-made PDFs: only if the phone proves too slow, since a 40-student class on both sides is
  about 80 pages and has not been measured.
- Analytics: built later from sheets and cards, as tables that can always be rebuilt and are never
  the source.

**Consequences.** We are in development with no real cards, so there is no backward
compatibility. Every existing card (version 1 and 2) is deleted, the code for the old shapes goes,
and the demo classes are published again. Two cards printed either side of a correction can show
the same rank: each was true when printed. Build order:
1. Version 3 card and sheet; the phone's plain card reads version 3.
2. Web cleanup.
3. Web editor.
4. Print screen and the school's design on the phone.

## ADR-081 - Attendance counts from the day the school started marking

**Context.** ADR-061 starts a child's working days on their enrolment date. Most first
schools start using the app months into their session. The admit flow sets the enrolment
date from the admission date when one is typed, so a child admitted in 2019 counted every
working day since April, while the school only began marking in November. Every such child
showed about 10–15% attendance on every screen that shows a percentage.

**Decision.** Amends ADR-061 rule 1. A child's working days start at the later of their
enrolment date and the first day the school marked anyone in that session
(`countingStart` in `attendance-counting.ts`, read once in `loadCountingInputs`, which every
attendance figure goes through). No setting: the school's own first marked day is the
start. A school that marked from the session's first day is unaffected.

**Consequences.** A section that falls behind after the school started still shows its
unmarked days, which is right: the school was using the app. Days before the school's first
mark are not working days for anyone, even if the school later back-fills them; back-filling
an earlier day moves the start back with it, since the start is read from the marks. Stored
summaries pick up the rule on the next save in that section. An explicit "started on the
app" date per school can replace the automatic start later if a school needs to override it.

## ADR-082 - Fee hardening: the fee rules, why a due was cancelled, and closing a session

**Amends** ADR-058 (it said editing months or frequency "cannot skip or duplicate a due"; changing
frequency after billing did duplicate them) and ADR-051 (the in-process sweep is no longer the only
way dues get made). Rules, decisions and their status: `docs/design/fee-rules.md`.

**Context.** A review on 2026-11-25 found real money bugs before any school went live: changing a
line from monthly to quarterly after billing billed the same months twice; rejoining part-way
through a period lost it for good; restoring a paused or cancelled fee record lost months; a flat
concession drifted when prices changed; nothing ever moved a session out of "upcoming", so the
closed-session lock never fired; and monthly automatic billing could not run on Hostinger. Most
came from one gap: a due's period can only ever be created once, and nothing remembered why a due
had been cancelled.

**Decision.**

- **The rules are checks.** `fees-integrity.service.ts` reads stored rows and returns every row
  that breaks a fee rule (one live charge per month, net and paid add up, paid matches payments
  after refunds, receipts add up, ledger cash agrees). The random-sequence test runs it after every
  step; `POST /api/cron/fees` runs it daily in production.
- **A cancelled due says why** (`cancel_reason`: staff, left, paused, record_cancelled,
  service_stopped, not_new). Whatever brings a student back reopens only what its own step
  cancelled; a due a person cancelled is never reopened by anything automatic.
- **Back for any part of a period means it is owed.** Leaving cancels never-paid dues whose period
  starts after the leaving date; rejoining reopens "left" dues whose period ends on or after the
  rejoin day. Pausing records a span (`pauses`) and cancels the periods ahead; on restore, periods
  wholly inside the pause are not owed. One-off charges are never cancelled by leaving.
- **How often a fee charges is locked once it has dues.** Price, months and who pays can change.
  A session's start can't move, and it can't get shorter, once billing has started.
- **A flat concession's split is fixed when granted** (`covered_shares`), so the total given never
  drifts.
- **New admission is staff's answer.** `student_enrollments.is_new_admission` from the admit form
  wins over the rule's guess, and can be corrected on the fee page until a new-students-only fee
  has money on it.
- **Sessions move through their statuses.** Making a session current sets it active and the older
  one closing (old fees collectable, nothing new billed). Closing is a person's act: refused while
  a cheque, DD or NEFT payment is pending; it carries each student's unpaid fees into the running
  session as one previous-dues entry and freezes the old year. After closing, a bounce, reversal or
  a refund that makes money owed again reopens the old due (so the closed year stays true) and adds
  the amount to the running session as previous dues linked to the receipt (`source_payment_id`).
  A refund in a closed session can be "money back only" (`reopens_dues = false`). An org admin can
  reopen, with a reason; the carried entries are withdrawn if nothing was paid on them. Every fee
  write checks the session; billing writes also refuse a closing session.
- **Reports use the month a due charges for**; the due date only decides what is late.
- **Production runs from an outside scheduler**: `POST /api/cron/fees` with `CRON_SECRET` runs the
  sweep and the money check, and answers 500 on any failure or broken rule, so the scheduler's
  failure email is the alert.

Smaller fixes in the same change: non-monthly lines default to periods holding a charged month;
settings can update existing lines for periods with no dues; the receipt counter is locked last;
the family receipt leaves out staff remarks; the day book counts a reversed payment on its day and
the reversal on its own day; a one-off charge's date must be in the session and its retry compares
the amount; a dues run checks its class; two session-leading indexes.

**Rejected.** Changing a fee "from a chosen month" (the natural way to change frequency or move
students to another structure part-way): bigger, and no school needs it before launch. Unlocking
frequency with a cancel-and-rebill: risky with part-paid quarters. An `authz_audit_log` row for
reopening: the reason and who did it sit on the session row.

**Consequences.** Leaving now keeps a month the student was there for any part of (it used to
cancel by due date). Retiring a structure students are billed from is refused. Carry-forward
exists only through closing; promotion still doesn't create next year's enrolments. Rejoining
does not prorate the rejoin month even where joining months are prorated. Not walked on a phone
yet: the frequency lock, the new admission choice, the refund choice, closing and reopening.

**Amended (same day, after a year simulation, parallel tests and an outside review;
`docs/design/fee-rules.md` 11.1).**
- **Refunds come off the newest dues first**, not the oldest: giving back part of an advance
  un-pays the months furthest ahead. A refund, bounce or reversal that leaves a due for a period
  the student was wholly away for at nothing paid cancels it ("left" or "paused"); left part paid,
  the rest is written off as a discount (non-cash ledger row). Neither is owed again after a close.
  Leaving or pausing does the same for a period ahead already part paid. The write-off is kept on
  the due (`away_written_off`, migration 0076) and put back by rejoining or restoring.
- **Every fee write share-locks its session row** for the rest of its transaction (`lockSessionRow`);
  Close and Reopen take it for update. A write and Close serialize.
- **A closing session still bills its own remaining months** (the sweep includes it), and Close is
  refused until the session's last day has passed. Making next year current early loses nothing.
  It also takes payments dated after its end, so last year's dues can be collected in April.
- **Reopen needs `org_settings:update`**, which principals don't hold by default (decision 8).
- **The day book is one day's money across sessions.**
- **Restoring a due staff cancelled** (decision 3): `fees.installment.restore` with a note, kept on
  the due (`restored_at`, `restored_by`, `restore_note`, migration 0075). Automatic cancellations
  aren't restored this way; undoing their cause reopens them.
- Reads inside a money transaction use that transaction, never the pool (a pool deadlock at 10
  payments at once). `DB_POOL_MAX` sets the pool; tests run with 1 to catch a stray read.
- 0074 marks sessions that ended before the current one began as closing.

## ADR-083 - Admission slips: a paper for the parent, with the session's fees as a table

**Context.** Schools hand the parent a slip on admission day. In most Indian schools the fees are
the most important part of it, as a table, not a total. Monthly billing raises dues only up to the
current month, so the raised dues alone would show a small, wrong balance.

**Decision.**

- **The server draws it** (ADR-059 pattern): `student.admissionSlip.document` returns HTML; the
  phone makes the PDF with expo-print. `summary` feeds the print sheet; `list` feeds the Print
  screen. All are `student:read` at branch level; another branch's student is not found.
- **The fee table reads the whole session:** opening balances, raised dues (cancelled ones left
  out), then the plan's months not raised yet (`feesBillingService.planFor`). Unraised months show
  the schedule price; a percentage concession only shows once the due is raised.
- **Three fee choices**, picked at print time and remembered on the phone per branch: *Fees at
  admission* (default: today's and paid fees a line each, later months grouped by fee), *Every
  instalment*, *No fees*. Fees need `fee_report:read`; without it only *No fees* is allowed.
- **Paper:** two copies on half A4 (parent copy with the app QR, office copy with "Received by"),
  or one full page. When the table is too long the text shrinks in steps to 8pt, then later
  months are grouped, then the slip moves to a full page (two full pages in two-copy mode); a full
  page merges runs of equal months and carries on to a second page.
- **The QR** opens the app on Google Play (`in.mskool.app`); the sign-in phone is the portal
  guardian's. No photo leaves a box to paste one in.
- **Where:** the admit flow's Done screen (with "collect first" when fees fall due today and nothing
  is paid), the profile's ⋯ menu, and a new "Admission slips" type on the Print screen (admitted
  between two dates, up to 200 per PDF).

## ADR-084 - Add many students: a draft sheet per section, filled by typing, a chatbot or Excel

**Context.** New schools arrive with 300 to 1,500 students on paper registers or in an old
program's Excel file. Admitting them one at a time through the admit form takes days. mskool has
no AI of its own, and the owner does not want one inside the app. Clerks already have ChatGPT,
Gemini or Claude on their phones. Mockup: `docs/design/mobile/prototype/bulk-add-students.html`.

**Decision.**

- **A draft per section, in the database.** `student_draft_rows` holds unsaved rows for one
  section of one session: page and line on the paper, the typed values as text (a draft may hold
  anything, it is checked at save), which values the chatbot was unsure of, and who touched it
  last. A section has at most one draft: its rows. A whole-class draft is only the class's
  section drafts read together. Rows are scratch, not records: saving or discarding a row deletes
  it (hard rule 2 is about students, not drafts).
- **Save is the admit form's save, once per row.** `studentDraft.save` runs
  `admissionService.admit` for each ready row in its own transaction, so admission numbers, the
  enrollment, guardians and family sign-in, and fee billing behave exactly as for one admission.
  A row that fails stays in the draft with the reason. Saved rows leave the draft.
- **Admission numbers.** A typed number (the school's old number) is kept as the admission
  number. Blank gets the next automatic number, which already continues after the highest number
  in the school's format.
- **New admission is a column, never left to the guess.** The start question sets everyone; the
  sheet changes the few that differ. It is passed as `isNewAdmission`, which already wins over
  the "admitted after Start billing" guess (ADR-058). The admission date decides the first billed
  month, as on the admit form.
- **Checks, on the server, on every read of the draft and again at save:** required values (first
  name, last name, birth date, gender), formats (dates, 10-digit phones, known relations), the
  same admission number twice or already taken, the same child twice in the draft, already saved
  (same first name, last name and birth date: `possibleDuplicates`), or in another section's
  draft. A "different child, keep both" answer is stored on the row and clears the soft duplicate
  checks; a taken admission number can never be kept.
- **Guardian.** One per row. Added only with a name and a valid phone, with family sign-in on. A
  name without a phone saves the student without a guardian and says so.
- **Editing saved students in bulk** (`studentDraft.section` / `updateSaved`) reads a section's
  current students into the same sheet and writes changes through the services that own them:
  student fields through `studentService.updateStudent`, roll number on this session's
  enrollment, the primary guardian through `guardianService`. The admission number is not
  editable there.
- **The chatbot.** The phone writes the question for the school and section and opens the
  chatbot; the clerk photographs the register there. The answer ends in one code block:
  a marker line `MSKOOL v1|<school code>|<class-section>|<count>`, a header, then one student per
  line split by `|`, `?` for unsure. The phone reads it from a Paste button (expo-clipboard),
  checks page counts, and stores rows. No image reaches mskool.
- **Photos on draft rows** stay in the phone's memory while the sheet is open and upload through
  the normal photo path after Save. Leaving without Save drops them.
- **Excel** (built 2026-12-07, mockups D3/D4): `studentDraft.template` makes an .xlsx per class or
  section on the server (exceljs): our columns in order with the name first, dropdowns for
  section, gender, relation, New admission and blood group, date cells, an example row, and a
  very-hidden `mskool` sheet holding `MSKOOL v1|classId|sectionId`. `studentDraft.readFile` takes
  a filled .xlsx or .csv as base64 (6 MB body limit on that route only), returns headers, three
  sample values per column, every row as text (dates as dd-mm-yyyy) and a guess per column. Our
  template skips matching and goes straight into the draft; another class's template is flagged.
  Other programs' files get the matching step, guessed from headers then values
  (`guessColumns` in `@repo/contracts/student-draft`); the clerk's matches are remembered per
  school **on the phone** (AsyncStorage), not on the server. Old .xls files are refused with
  "save it as .xlsx". Nothing is stored until the rows go into the draft through `edit`. A
  merged title row counts once, and "Sr No" only gets Admission number when no plain header does.
- **Saving many** (replaced by ADR-124; as built 2026-12-07): one admit is ~70 queries, so `save` runs four families at once
  (one family's children in order, so siblings share one guardian record). Blank admission
  numbers are given out first, in sheet order (`admissionService.nextNumbers`), so the admits
  don't queue on the school's number lock; a number someone takes meanwhile fails that row on the
  unique index and it stays in the draft. The phone sends 12 rows per request and shows
  "Saving 12 of 300…". `edit` writes rows in one statement per 200.
- **Permissions:** everything is `student:create` (the board and draft reads too); bulk edits of
  saved students are `student:update`. All are branch-level.

**Not in this slice:** the web screens (drafts are in the database so web can open them later),
nationality in the sheet (left out on purpose).

## ADR-085 - Primary keys are UUID v7

**Context.** Every primary key was a random v4 UUID (`defaultRandom()`, Postgres
`gen_random_uuid()`). Random keys land anywhere in the primary-key index, so inserts split pages
and the hot part of the index is the whole index. That does not hurt at today's size, but the
big tables (attendance, fee lines, marks) only grow. No production database exists yet, so every
production row can start on the new kind.

**Decision.**

- All 94 generated primary keys default to Postgres 18's built-in `uuidv7()`
  (`` uuid().primaryKey().default(sql`uuidv7()`) ``); migration `0079_uuidv7_primary_keys` changes
  only the column defaults. `scope_nodes.id` still has no default: it copies its entity's id.
- Existing v4 ids stay. Both are the same `uuid` type, so keys, foreign keys, joins and every
  check (zod 4 `z.uuid()`, drizzle-zod, `isUuid` in the storage worker) accept both. Never use
  zod's `z.uuidv4()`.
- **Order by `created_at`, never by `id`.** v7 ids sort by creation time but older v4 rows do
  not, so `id` order is not creation order.
- **Postgres 18 or newer is required.** Dev (Neon) runs 18.7. Create the production Neon
  project on 18; on 17 the migration fails with `function uuidv7() does not exist`.
- better-auth's own tables keep their `text` ids.

**Trade-off.** A v7 id carries its row's creation time (to the millisecond) and has 74 random
bits instead of 122. Anyone who sees an id can read when the row was made. Ids are not secrets
here (every read is authorized), so this is accepted; a value that must be unguessable (a token,
a share link) must not be a v7 primary key.

## ADR-086 - Web attendance desk: the office's view of the day, not a second marking app

**Context.** Most marking happens on the phone. The office uses the web to see the whole school's
day, follow up absentees, print lists, and look after the calendar and policy.

**Decision.**

- Screens: Today, Register, Mark, Reports, Calendar, Settings (policy moved into Settings; the old
  `/attendance/policy` redirects). Marking stays on the web for the office.
- Today has a class/section picker (whole school by default). While any section is unmarked, a
  "which sections are marked" block with a Mark button per unmarked section leads; once all are
  marked, "Here today" leads and the last block becomes the two-week trend. A chip beside the
  heading says "Attendance done" or "N sections not marked". Section tiles use a ring with a %.
- Follow-up rows show message buttons (WhatsApp, app notice) as "coming soon" in place of Call.
- Print: the absentee list and the full list of every student with their mark.
- Where a section was marked from (device) is not shown.
- New reads, all under the caller's no-widening scope and all from `daily_attendance_status`
  (hard rule 5): `attendance.dayList` (every student's day, `awayOnly`, absence runs, 31 days max),
  `attendance.trend` (marked/attended per day), `attendance.monthly` (per section per month, with
  students below 75%). `home.dayBySection` also returns per-status counts.

**Not in this slice:** sending messages, correction history lines, holiday import.

## ADR-087 - School setup hub: checks read from real data, and a first day on mskool

**Context.** A newly signed school gets a login and nothing that tells it what to set up, in what
order, or why a screen is empty. Most schools join partway through a session. The plan is
`.kilo/plans/2026-12-11-onboarding.md`; mockup `docs/design/web/prototype/setup-v4.html`.

**Decision.**

- **Checks, not a wizard.** A server registry of setup steps, grouped by module. Each step works out
  "done" from the school's own records (a class with no fee plan, no teachers yet), so it can never
  disagree with the screens. `setup.status` returns every step with its state: done, to do, next,
  waiting (on another step), using a default, skipped. Only two things are stored: the day-one
  answers and steps skipped on purpose (`school_setup`, `setup_step_skips`, migration 0080).
- **First day on mskool** is `academic_years.on_mskool_from` (null = the session start). The session
  stays real: no squeezed one-day term. Attendance counts from the later of the enrolment date and
  this day. Fee billing for students already there starts at this day, not the session start.
  Screens show the time before it as "before mskool", not as empty months or 0 / 0.
- **Fees taken before mskool** are fee heads listed on the session's fee settings
  (`taken_before_mskool`). Their one-time and per-term lines that start before the first day are
  not billed this session. Which heads is asked in Fee setup, not on day one.
- **Templates** create an editable draft and merge into what exists; they never overwrite, never
  set fee amounts, and are not linked once applied.
- **Students come in through Add many** (ADR-084), extended. No second import screen.
- Attendance before the first day (generated day records from per-term totals, and copying real
  absences from the paper register) is release 2, before a mid-year school's first March.

**Not in this release:** generated attendance, bulk Term 1 marks, "paid up to", promotion and year
end, the mobile hub, our own cross-school progress view.

## ADR-088 - Payroll: just tracking salary payments, with its own ledger

**Context.** Many schools want only one thing from payroll: whose salary is due and who has been
paid. Rules: `docs/design/staff-pay-rules.md` (T1-T12, B1-B13). Mockup:
`docs/design/web/prototype/staff-pay.html`. Full payroll (unpaid days, leave, finalising) is a
later part and builds on these tables.

**Decision.**

- **The month adds itself.** On the school's day (1st of the next month by default, 1 to 28), every
  person with a salary gets a slip for the month that ended. The fees worker and cron do it; the
  first person to open Payroll does it too, so a missed run never leaves a school behind.
- **Attendance never changes pay here.** One month's amount can be changed with a reason. The next
  month goes back to the usual pay.
- **Nobody is guessed.** No salary, paid by the day, or suspended: the person waits in "Not added
  yet" until someone types the figure. A month already added never gains people on its own.
- **PF, ESI, professional tax and TDS are typed amounts.** mskool doesn't work them out or file them.
- **Two kinds of rows.** Slips, old amounts, advances and payments are the working rows.
  `payroll_ledger_entries` is append-only (a database trigger refuses update and delete) and every
  write adds its lines in the same transaction. Salary due = owed at the start + pay added - paid,
  per person. The integration test compares the ledger with the working rows after every step.
- **A payment always belongs to one month** (or to an old amount). Money for several months is split
  oldest first. A wrong payment is cancelled with a reason; nothing is deleted. A repeated save with
  the same batch id records once.
- **Writes are taken one at a time per branch** with an advisory lock.
- **Three permissions**: `payroll:read`, `payroll:manage` (salaries, advances, amounts, settings)
  and `payroll:pay` (record and cancel payments). Only the org admin has them at first. They work for
  a whole branch, never for a class. Nobody but the org admin changes their own pay.
- mskool records payments. It never sends money.

**Not in this part:** full payroll, staff attendance and its calendar, phone check-in, staff seeing
their own slips, payroll on the phone, payroll in the school setup hub.

## ADR-089 - Staff attendance: store the facts, work out the rest

**Context.** The office marks who came, records leave, and staff often work on days students don't.
Rules: `docs/design/staff-pay-rules.md` (A, L and C rows). Mockup:
`docs/design/web/prototype/staff-pay.html`.

**Decision.**

- **Only facts are stored**: a mark somebody made, a leave somebody recorded, a day the office
  changed, a working week from a date. A day off, "not marked", paid or unpaid leave and days left are
  worked out when read (`staff-attendance-maths.ts`). A holiday added late hides the marks under it and
  gives the leave back; taking it away brings both back. There is nothing to recount.
- **The staff calendar is the school calendar plus the office's changes**, not a second copy. A day is
  decided by the first that applies: a staff change for that date, a school holiday, the person's own
  week, their group's week. Two groups: teaching and office. Students' attendance is never touched.
- **A day nobody marked is "not marked", never absent.**
- **Half days and leave are leave records**; everything else is a mark. Coming in on a leave day is a
  mark that speaks for that day, and the rest of the leave stays.
- **Paid days are used oldest first** within the leave year (April to March). Fewer days for someone who
  joined part-way. Earned days don't lapse.
- **Saving a day sends what the screen showed.** If someone else changed it since, nothing is saved and
  they are named; the person then keeps theirs or saves over it. Saves in a branch run one at a time.
- Every mark is also added to `staff_attendance_history`, which a trigger keeps append-only. A changed
  leave is cancelled and written again.
- **Its own permission**, `staff_attendance:read`, `:mark` and `:manage`, for a whole branch only. The
  older `leave:*` is held by teachers for their own requests, so it must not open everyone's leave.
- **Attendance doesn't change pay** while payroll only tracks payments (ADR-088).

**Not in this part:** staff checking in on their phone, staff attendance on the phone, staff asking for
leave, full payroll.

## ADR-090 - Phone check-in: the phone says where, the server decides

**Context.** Some schools want staff to mark themselves on arriving. Some want the office to look first.
Rules: `docs/design/staff-pay-rules.md` (K rows).

**Decision.**

- **One switch per branch, three ways**: off, counts by itself, office checks it first. It can't be on
  before the school's place is saved, on the phone or from a Google Maps link on the web.
- **The phone sends what it read; the server decides.** Distance, lateness and what looks odd are worked
  out on the server (`staff-check-in-maths.ts`). Up to 50 m of the phone's own doubt is forgiven, and a
  reading worse than 200 m is refused.
- **Anything odd waits for the office, in both ways**: too far, another phone, someone else's phone, a
  fake-location app, sent later, a day off, a leave day. Nothing waiting counts until it is answered.
  Saying no needs a reason, and the person goes back to "not marked", never absent.
- **A check-in is its own row** (`staff_check_ins`); what it counts as is an ordinary mark, written by the
  same code as the office's. A mark the office already made stays.
- **Each tap has an id made on the phone**, so sending it twice is one check-in. With no network the tap is
  kept and sent later.
- **One phone per person**, learnt from the first check-in. Approving a new phone makes it theirs.
- **The exact place is not kept.** Only the distance is. Location is read at the tap, never in the
  background.
- Each person reads only their own attendance, leave and slips (`staffAttendance.my.*`, `payroll.my.*`),
  found from their login, with no extra permission.

**Accepted:** a fake-location app that hides itself is not caught. Checking out is not recorded.

## ADR-091 — Full payroll: a draft worked out on every read, then finalised

**Status:** Accepted, 2026-12-14. Builds on ADR-088 and ADR-089.

- The way (track or full) is kept per month. A change counts from the first month that hasn't started.
- A draft is worked out on each read from salaries, attendance and leave. Only what the office types is stored: holds, typed days, suspended pay, this month's advance, one-time lines.
- Finalising copies every line into the slip and locks that month's attendance and leave. It sends the people and total seen, and is refused if they moved. It needs `payroll:pay`; preparing needs `payroll:manage`.
- A final slip is never edited. A mistake goes into the next month as a line. Only the newest month can be reopened, and only while nobody is paid; its slips are voided, not deleted.
- A raise dated in a final month becomes an arrears line in the next one.
- PF, ESI, tax and TDS are typed amounts. mskool doesn't work them out, file them or send money.

## ADR-092 - Phone app updates over the air, and what goes in the first store build

**Context.** A Play Store update can take up to a week to be reviewed. After launch we need to ship fixes
and features faster than that. Native code can only change through a store build, so native modules we
will need soon should be in the first one.

**Decision.**

- **OTA updates with EAS Update (`expo-updates`).** JavaScript and assets ship without a store review.
  The app checks on launch and uses the new bundle on the next launch.
- **Runtime version from the native fingerprint.** An update only reaches builds with the same native
  code, so JS that needs a module a phone doesn't have is never sent to it.
- **Channels match build profiles**: `development`, `preview`, `production`. Every update goes to
  `preview` first, is checked on a phone, then is republished to `production`. After launch, larger
  updates go out with `--rollout-percentage` first.
- **Publish with the scripts only** (`pnpm update:preview`, `pnpm update:production`). They pass
  `--environment`, so the bundle gets the EAS environment's `EXPO_PUBLIC_*` values, never the local
  `.env.local` (which points at localhost).
- **Public build values live in the EAS environments** (`EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SENTRY_DSN`),
  so store builds and OTA updates read the same ones. `SENTRY_AUTH_TOKEN` is a secret there too.
- **Native modules in the first store build**: `expo-updates`, `expo-notifications` (Firebase project
  `mskool`, FCM V1 key uploaded to EAS), `expo-document-picker` (attendance file import, homework file
  quiz, named photos on Android) and Sentry. Bluetooth printing, contacts and a payment SDK wait until
  they are decided; each would add permissions Play asks about.
- **Crash reporting is Sentry behind `src/lib/crash.ts`.** Only that file imports the SDK. It sends
  crashes and errors only: no tracing, no replay, no default PII, account id as the user. Off when no DSN
  is set, so local dev sends nothing. Builds upload source maps; OTA updates don't yet.
- **The image picker's microphone permission is removed** (`microphonePermission: false` and a blocked
  `RECORD_AUDIO`).

**Changes ADR-059.** Its "`expo-updates`: not needed" was only about fee PDF templates. This ADR adds it
for the whole app.

**Accepted.** An update shows a launch late. Each update downloads a few MB (diff patches cut this). An
SDK upgrade or a new native module still needs a store build. iOS is not set up yet.

## ADR-093 - Notifications: one queue in Postgres, an inbox, and Android push through Expo

**Context.** Parents need to hear about absences, homework, fees and results without opening the app,
and staff need a few alerts of their own. The store build already carries `expo-notifications` and a
Firebase key (ADR-092). Hostinger stops idle processes, so nothing can rely on an in-process timer.
Plan of record: `.kilo/plans/2026-11-09-notifications.md`.

**Decision.**

- **One pipeline.** A save writes one `notification_events` row inside its own transaction, under a
  savepoint, so a failed notification never fails the save and a rolled-back save sends nothing. A
  minute tick (`POST /api/cron/tick`, called by an outside scheduler) fans each due event out into
  inbox rows and push rows, sends pushes, reads delivery reports and trims old rows. The queue is a
  Postgres table; rows are claimed with `FOR UPDATE SKIP LOCKED`. No queue service.
- **A kind list in code** (`packages/services/src/notify/kinds.ts`): category, who, delay, grouping,
  a "still valid" check, text and link per kind. Adding a notification is one entry and one `emit`.
- **Two inboxes.** Family rows are one per child, shared by every login that covers the child, and read
  with a "seen up to" time per login. Staff rows are one per user with a read mark per item. Staff see
  the same inbox on the phone and behind a bell on the web desk.
- **No rows for children with no active family login.** Access is checked at fan-out and again just
  before a push is sent.
- **Kept for:** inbox 3 weeks, events 7 days, push deliveries 2 days. Same-kind rows for the same child
  on the same India day are merged ("3 new homework").
- **Push through Expo's relay**, then Firebase. Each category is its own Android channel, so a parent can
  mute one in phone settings; there are no in-app switches at launch. No push 22:00 to 07:00 India time:
  the inbox row appears at once and the push waits until morning.
- **Phones belong to the latest login that registered them** and are switched off at sign-out, not at
  session expiry, so a family whose session lapsed still gets pushes.
- **Only the live server sends** (`PUSH_ENABLED=true`); elsewhere deliveries are marked `skipped`.
- **The tick also runs the homework sweeper**, which had no way to run on Hostinger.
- **Push text never carries marks or amounts**: lock screens are public.

**Accepted.** A push cannot be recalled once sent (homework Undo after the 2-minute wait leaves a pop-up
whose tap shows the homework is gone). Some Android makers delay pushes; the inbox is the record. We can
tell that Firebase took a push, not that the phone showed it. iPhone, category switches, timed reminders
and school notices are later.

## ADR-094 - A branch's own notification text, Bangla dates, and on/off per notification

**Context.** Schools in Bengal want notifications in Bangla, and some want their own wording or fewer
notifications (fee reminders, say). Until now each kind's text was English written in code (ADR-093).
The owner chose editable text per school over built-in Bangla (2026-12-21).

**Decision.**

- **Each kind's text is a template with named fill-ins** (`packages/services/src/notify/text.ts`):
  `{child} was marked absent today`. A kind lists its fill-ins and its cases: one or several items
  ("New homework" / "4 new homework"), refund or reversal, one day or a range. The built-in English is
  each case's default.
- **A branch may replace any case's title and message** (`notification_templates`, one row per school,
  kind and case), from the web desk's Settings → Notifications (`school_settings:update`). No phone
  editor. Text the same as the default is not kept, and Reset deletes the row, so later changes to the
  default reach every branch that never changed it.
- **Fill-ins are checked on save**: only the kind's own names, no stray braces. No kind offers marks or
  money as a fill-in, so a school can't put them on a lock screen through a fill-in. Values are put in
  once, so a homework titled "{child}" prints as typed. If a branch's text comes out with an empty
  title, the default is sent instead.
- **Bangla dates** (`schools.notification_bangla_dates`): the branch's OWN text writes dates, counts and
  "and 3 more" in Bangla (শুক্র, ২৫ ডিসেম্বর; ৪টি). The built-in English stays all English. Done
  with the runtime's own `Intl` (bn-IN); no Bengali calendar.
- **On/off per kind** (`schools.notifications_off`): an event of a kind the branch turned off is
  dropped at fan-out, so nothing reaches the inbox or a phone.
- **Text is chosen at fan-out**, as before; a change reaches the next notification, never one already
  sent. The fan-out reads a branch's settings at most once a minute per server process.
- **Copy from another branch** replaces this branch's text, Bangla dates and on/off with the other's,
  when the person may change settings in both.

**Accepted.** One language per branch, not per parent: a family row is shared by every guardian of the
child. Names, homework titles and exam names stay as the teacher typed them. Grammar that changes with a
name or a number (Bangla case endings, plurals) is the school's to write around.

## ADR-095 - The web desk in Bangla, picked by each person

**Context.** Staff in West Bengal schools asked for the desk in Bangla. Nearly all web text already
sat in typed copy modules (`copy.ts` per area) so that a second language could be added later.
The owner wants Indian, everyday office Bangla, not "pure" Bangla (2026-12-21).

**Decision.**

- **Each person picks** English or বাংলা from the EN / বাং switch in the top bar. Bangla text is Hind Siliguri, headings Anek Bangla; Bangla shows full month names (its short ones end in ঃ). The choice is a browser cookie
  (`mskool-lang`); switching reloads the page. No server or schema change.
- **Every copy module gets a Bangla twin** (`copy.bn.ts`, typed `Translation<…En>`), and
  `pickCopy(en, bn)` (`apps/web/src/lib/i18n.ts`) exports the one for the page under the old
  name, so screens did not change. A missing Bangla line fails the type check.
- **The language is fixed for the life of the page.** That keeps copy as plain constants, read at
  module level too. The server always renders English, so a Bangla page renders in the browser
  only (`LanguageGate`, ADR-120); English pages use the server's HTML.
- **Digits stay Latin** (12,500; 25 ডিসেম্বর): `Intl` runs with `bn-IN-u-nu-latn` (`intlLocale`).
- **Wording** follows `docs/design/web/bangla-copy.md`: English school and action words in Bangla
  letters (ক্লাস, সেকশন, সেভ, অ্যাড), short buttons mostly without করুন, আপনি.
- **Server messages** stay English on the server; the web maps the known ones to Bangla
  (`lib/server-messages.bn.ts`, exact sentences plus patterns). Unknown ones show in English.
- **Paper stays English**: receipts, report cards, admit and ID cards, payslips, slips, printed
  registers, CSV file names. Text read back by code (import headers, chatbot prompts) stays English.

**Accepted.** A Bangla page paints a moment later on first load. The choice follows the browser,
not the account, so two people sharing one computer share it. Month names and some sentences the
server builds in English (fees month labels, setup step facts, tab titles from page metadata) still
show English; a reworded server message falls back to English until the map is updated. Bangla on
paper, if wanted, is a later school setting. The phone app is untouched.

## ADR-096 - Parents' WhatsApp number and email; WhatsApp is a link, not an API

**Context.** WhatsApp is how Indian schools reach parents. Push notifications (ADR-093) reach only
families with the app. The owner wants WhatsApp on the desk and the phone now, without the
WhatsApp Business API: a staff member opens the chat and sends from their own number
(2026-12-21). Some parents keep WhatsApp on a different SIM from the number they give the
school, and the forms had no place for a parent's email.

**Decision.**

- **`guardians.whatsapp_phone`** (nullable, 10 digits). Null means WhatsApp is on `phone`, the
  family login. The service never stores a copy of the phone: a WhatsApp number equal to the
  phone, now or after a phone correction, is saved as null. `guardians.email` (already a column)
  is now on the forms and in `guardian.add`, `guardian.update` and the guardian view.
- **Forms** (web Admission page and profile parent dialog; phone Admit and parent form) show
  "WhatsApp on this number", ticked by default; unticking asks for the other number. Email is
  optional. Add many and the onboarding sheet gain a WhatsApp column (not shown by default); a
  "WhatsApp no" header fills it, and a sheet whose only number is the WhatsApp one uses it as the
  phone.
- **Messages are wa.me links** with the text filled in (`@repo/contracts/whatsapp`:
  `whatsappDigits` picks the WhatsApp number, else the phone, Indian mobiles only; `whatsappLink`
  builds the link). On a phone it opens the WhatsApp app; on a computer WhatsApp Desktop or Web.
  The server sends nothing and records nothing.
- **Where the buttons are.** Every parent Call button has a WhatsApp beside it (web: Dues rows,
  Collect, student fees page, student side panel and its quick actions, profile parent card;
  phone: fees desk header, student sheet, profile family card and action bar, where WhatsApp
  takes SMS's place when the parent has a number). The text is chosen by context: a fees
  reminder (amount, since when) where the family owes, "absent today" on the attendance
  follow-up, else a short hello naming the school and student. Web text follows the desk
  language; the phone's is English.
- **Many at once** (Dues bulk bar, attendance follow-up "WhatsApp all") opens a list with one
  Open chat per family, ticking each one opened, since WhatsApp has no link for many chats.
- Lists that show a parent carry the number to WhatsApp, worked out on the server
  (`mainParents` in `packages/services/src/parent-contact.ts`).

**Accepted.** Nothing shows whether a message was sent or read. It goes from whichever number the
staff member's WhatsApp is on. A parent's WhatsApp and email are staff-kept; the family app does
not show or edit them. Which screens get Share and Reminder buttons is a separate list, decided
with the owner.

---

## ADR-097 - Families join with a code from the school

**Context.** ADR-037 let a parent set (and re-set) the family password with the phone, the
child's admission number and date of birth. Admission numbers run in order and are printed on
ID cards; birthdays are widely known. Anyone with those and the guardian's phone could claim the
login first, or re-set the password and lock the parent out, and only rate limits stood in the
way. Staff already join with an office-issued code (ADR-068). The owner decided on 2026-12-21
that the weak path closes entirely and parents join the same way, with a code that lasts 60 days.

**Decision.** Supersedes part 2 of ADR-037 (the claim with the trio) and `verifyLink`. The rest
of ADR-037 stands: the phone is the global identity, schools create links, staff type no passwords.

- **`family_join_codes`**: one row per code, for one family login (`user_id`) in one
  organisation. 6 digits, only a hash kept, valid **60 days**, works once, dead after 5 wrong
  tries; a new code for the same login in the same organisation revokes the open one.
- **The office sends a code** (`portalAccess.issueCode`, `portal_access:activate`) from a parent's
  row: it makes the link if there is none (pending, as `ensureLink`) and returns the code once,
  with the message and the parent's WhatsApp number (ADR-096) so it goes by WhatsApp. One code
  covers every child that login has at that organisation.
- **Joining**: public `POST /api/portal/join` { phone, code, password }. It switches on every
  pending, unrevoked link of that login to a current child in the code's organisation, sets the
  password (first time, or a re-set that signs out every device), and uses the code. Every miss
  is one sentence. `POST /api/portal/account-status` answers `password` or `code`.
- **Forgotten password and a new child** both use a new code: the password step has "I have a
  code from school"; a signed-in parent can enter a code on the family Profile tab
  (`portalAccess.redeemCode`), which switches on the new child without touching the password.
- **Removed**: `POST /api/portal/claim`, `portalAccess.verifyLink`, and the admission number and
  date of birth fields on the web and phone sign-in.
- Logins that already have a password keep it. Pending links made before this need a code.

**Accepted.** A forgotten password now needs the office. Codes go one at a time from the
parent's row; sending to a whole class and printing the code on the admission slip are later
work. Email codes for parents who have an email are planned next (owner, 2026-12-21): about 10
minutes' life, sent on request, an extra way in beside the office code (which stays, also for
when the mail provider is down).

## ADR-098 - One Settings place that reads and writes through each area's own calls

**Context.** Settings were spread over a dozen pages (School settings group, Attendance,
Fees, Exams, Staff attendance, Payroll), and there was no single place to find one. The owner
approved a Settings hub on 2026-12-21 from two mockups: phone
`docs/design/mobile/prototype/settings.html` (List home) and web
`docs/design/web/prototype/settings-v2.html`. The owner also decided that **every existing
settings page stays** where it is; Settings is one more way in, not a replacement.

**Decision.**

- **No new settings store.** There is no settings table or blob. Each row in Settings reads
  and writes through the procedure its own area already uses (`attendance.policy.*`,
  `fees.settings.*`, `fees.printing.*`, `payroll.updateSettings`,
  `staffAttendance.settings.*`, `exam.defaults.*`, `assignment.setClassTeachers`,
  `notificationText.*`, and so on). So a value changed in Settings and on the area's own page
  is the same value, and permissions are the area's own: a row the caller can't read is
  hidden, a row they can't change is read-only.
- **Web:** `/settings` (home: what needs a look, the caller, ten sections) and
  `/settings/<section>`. The sidebar's "School settings" group becomes one Settings row at the
  foot; its pages (Branches, Sessions, Admission numbers, Notifications, School website,
  School setup) keep their routes and open from Settings rows.
- **Editing:** a switch changes in place; a choice or a number opens a small dialog that says
  in one sentence what the choice will do; larger editors that already exist (fee months,
  late fee, receipts) open inside a dialog as the same component; anything bigger links to
  its page. Work that is not a setting (fee structures, classes, grading scales, card
  designs, roles) is a row that opens its area.
- **Rows with no backend yet are not shown** (a school-wide logo outside receipts, editing
  your own name and phone, which branch the app opens on). They need their own writes first.
- **Phone:** the same sections and rows, opened from the drawer and a Settings chip on More,
  as its own slice.

**Accepted.** The home fires a few small reads (receipt print settings, late fee rules,
check-in place) to find what needs a look; a single summary read can come with the phone
slice if those prove slow on a phone network.

---

## ADR-099 - One school logo per branch, shown everywhere the branch is named

**Context.** The only logo was the one on receipts. Slips, admit cards and salary slips already
borrowed it, report cards read an unused `schools.logo_url`, ID card designs needed their own
upload, and neither app showed a logo at all. The owner wants one logo used everywhere.

**Decision.**

- **The receipt logo is the school's logo.** It stays in `fee_print_settings.logo_object_id`
  (one row per branch), so there is no second copy to disagree and no migration.
- `school.logoUpload` and `school.setLogo` change it, behind `school:update`. The receipt
  printing sheet still can too, behind its own permission.
- `me.get` gives each branch a `logo`, and `portal.children.list` gives each child a
  `schoolLogo`: a signed link, like every private image (ADR-063). Both apps show it and fall
  back to initials or an icon when there is none.
- Report cards print it for a logo element. An ID card logo element with no picture of its own
  prints it; one with its own picture keeps that.

**Accepted.** The school website keeps its own logo: there is one site per organisation, the
logo is per branch, and the site needs a public file. `schools.logo_url` is no longer read.

---

## ADR-100 - Family codes for a class, printed as cut-out slips

**Context.** ADR-097 sends a joining code one parent at a time. At the start of a year the office
needs a whole class at once, on paper, for parents without WhatsApp too. Only a hash of a code is
kept, so a code cannot be printed later: a print has to make new ones. The owner approved this
shape on 2026-12-23.

**Decision.**

- **One slip per family login** (a phone number), naming all its children at the branch. The print
  links those children first (pending), so the one code opens them all.
- **Who gets one:** parents who have not joined, and parents who have but have a new child to add
  (their slip says "Add another child"). Left out: parents who have joined, and parents whose code
  still works. "New codes for the ones who already have one" adds the latter and says how many
  codes stop working.
- **A class print never re-opens a revoked child.** `issueCode` from the parent's own row still can;
  a bulk action must not undo a custody decision.
- **Two people printing the same class** make one set of codes: the login rows are locked and the
  open codes read again before any is made.
- `portalAccess.codeSlips` lists, `portalAccess.printCodeSlips` makes the codes and returns the
  HTML (ADR-059 pattern), both `portal_access:activate` at the branch. Up to 200 slips a print. One audit row per code, marked `printed`.
- **Web: Print > Family codes.** The codes just made stay in the page's memory, because a blocked
  pop-up or a paper jam must not cost a new set of codes. Leaving the page drops them.
- The admission slip now tells parents to ask the office for a joining code. It still told them to
  use the admission number and date of birth, which ADR-097 had closed.

**Added the same day**, asked for by the owner.

- **The look is chosen at print time:** English or Bangla, 4 / 6 / 8 / 10 / 12 slips per A4, black
  and white or colour, whether the slip says what the app shows (homework, attendance, fees,
  results), and a hand-out list for parents to sign, which never carries a code. Remembered in the
  browser, not on the server. App button names stay in English on a Bangla slip, because the app's
  sign-in screen shows them in English. `previewCodeSlips` draws a sheet with made-up families and
  dots, so nobody makes codes to see a layout.
- **Printing again keeps the code.** A print returns the codes it made; the client may send them back
  as `made`. The server prints one again only if it matches the hash of a code that is still open, so
  a made-up code is ignored and the server still stores no readable code.
- **The admission slip carries the code**, on the parent's copy only: `code` is `none`, `new` (parents
  who have not joined; a code already out is left working and the slip says to use it) or
  `replace`. It needs `portal_access:activate`; without it the slip says to ask the office. Left out
  of the input, it means `none`, so an older phone app prints as before.
- **The slips' QR opens `app.mskool.in`**, not Google Play: the Play page is not public while the app
  is in closed testing.

**Accepted.** Printing a class is web only for now. The admission slip itself is English only.

---

## ADR-101 - The school website: templates, an editor on the page, enquiries, and an address per school

**Context.** ADR-041 shipped one school's site and a form-shaped editor: one template, a Save button,
no way to start from nothing, no enquiry form, one page, and no working `{slug}.mskool.in`. The owner
asked on 2026-12-24 for the whole module to be improved, with templates, subdomains and an easier
editor. ADR-041 stands (one row per organization, draft and published copies, sections as data);
this adds to it and closes its "image picker", "enquiry form", "multi-page" and "wildcard" items.

**Decision.**

- **A template is data, not code per school.** Looks (`playful`, `classic`, `modern`) are CSS on
  `[data-look]`; templates pair a look with colours, fonts, sections and words. A new site is
  filled from facts the school already gave (name, branches, phones, classes, board). What we do not
  know is a `[bracket]` to fill in or a hidden section, **never an invented claim**. Changing style
  later keeps every word and photo.
  A fourth look, `grand` (2026-12-25), carries the premium template Skyline. It has its own section
  components (`sections/grand-sections.tsx`, `grand-chrome.tsx`, `grand.css`): a full-screen photo,
  very large type, colour blocks, cards that stack on scroll, and rendered sample pictures
  (`skyline-1..6.webp`). A first try, Arcade (arches, carved lettering), was rejected as dated. An API
  older than this look refuses to save or publish it, so release the API before the web.
  A fifth look, `paper` (2026-12-28), carries the template Copybook: a white exercise-book page on a
  coloured desk, slab lettering, pen drawings and sticky notes. Its opening pins the two newest notices.
  It draws its own opening and cards (`sections/paper-sections.tsx`) and shares the grand look's markup
  for the rest, dressed by `paper.css`. Where a photo is missing it shows a drawing, so it ships no
  sample pictures. The same rule holds: API before web.
- **Editing happens on the page.** Click words to type, hover a section to move, copy, hide or delete
  it. The draft saves itself, one save at a time, with undo and redo. Each save names the version it
  started from (`baseUpdatedAt`); a stale one gets `CONFLICT` and never overwrites.
- **Publishing is checked, not blocked.** Sample pictures, brackets left in and dead links are listed,
  each with Open or Hide. The school may still publish.
- **Up to 10 extra pages**, one level deep, sharing the menu, footer and theme.
- **Hidden means not sent.** `bySlug` strips hidden sections and pages, so they are not in the page source.
- **Links are `https`, `http`, `mailto`, `tel`, `#part` or `/page` only**, checked on write and cleaned on read.
- **Admission enquiries** (`site_enquiries`) come from `publicSite.submitEnquiry`, the only anonymous
  write here: a trap field, a real Indian mobile number, 3 a day per number and a daily limit per
  site, counted under a lock. Staff with `public_site:read` see them, get one grouped notice a day
  (`site.enquiry`), and move them New, Called, Visited, Admitted, Closed. Never deleted. An enquiry is
  not a student; admission stays its own form.
- **Address.** `{slug}.mskool.in` is rewritten to `/site-host/{slug}` by rules in `next.config` (ADR-120); names we use ourselves are
  reserved in `@repo/contracts/site-hosts`. The desk does not open on a school host. Each site has its own
  title, description, share picture, structured data, `sitemap.xml` and `robots.txt`.
- **Pages are cached for ten minutes** (ADR-120) under `public-site:{slug}`; publish and take-offline clear it at once.

**Known limits.** A school's own domain name is still deferred. The phone app has
no website screen. A site slug longer than 63 characters has no subdomain and stays on `web.mskool.in/sites/…`.

---

## ADR-102 - What a WhatsApp to a parent says belongs to the branch, and more places send one

**Context.** ADR-096 put WhatsApp links beside every parent Call button, with the text fixed in code:
the web followed the language of the staff member's own screen, the phone was English only. The owner
asked on 2026-12-24 for the real WhatsApp logo in the app, more places, editable messages and a say in
the language. This replaces ADR-096's "Web text follows the desk language"; the rest of it stands
(links only, sent from the staff member's own number, the server sends and records nothing).

**Decision.**

- **One language per branch**: `schools.parent_message_language` (`en` by default, or `bn`), used by
  everyone at the branch on web and phone. The parent reads it, so the staff member's screen language
  has no say.
- **Eleven messages** in `@repo/contracts/parent-messages`: fees due, fees received, absent, low
  attendance, homework not finished, result, admission done, family code, new password code, enquiry
  reply, and a plain hello. The module imports nothing, so web, phone and server fill them the same way.
- **A branch may write its own**, per message and language, in `parent_message_templates`; only text
  that differs from ours is stored. Fill-ins such as `{child}` are checked on write. A line whose
  optional fill-in is empty is left out. A family code message must keep `{code}`.
  Edited on the web (School settings → WhatsApp messages); the phone can switch the language.
- **While the branch's text is loading or can't be read, the chat opens empty**, not in the wrong
  language. The family code is the exception: it is shown once, so it falls back to our English.
- **Never tell a parent something untrue.** A result goes only to a family that has a card for it
  (`hasCard`), with marks, not held and not changed since. Low attendance is counted on **marked days**
  (`attendanceDays` on the roster: came, marked), not on the desk's session % (ADR-061), which also
  counts days nobody marked: a child who came on 72 of 85 marked days showed 33% there. A bounced or
  cancelled payment has no receipt message. An old receipt never says what is left to pay.
- **Parents for lists that don't carry them** come from `student.parentContacts` (up to 500 students,
  only those the caller may see).
- **New places.** Web: receipts, low attendance report and student attendance sheet, published results
  (one or a list), admission done. Phone: new and old receipts, dues list rows, saved attendance (absent
  families), a student's attendance, checked homework, published results, admission done.

**Not done.** A language per parent. Attaching a PDF: a link cannot carry a file, so the receipt and
report card go through the phone's Share menu. Homework on the web has no checking screen.

---

## ADR-103 - Fees check, correcting old dues, and moving a student to another plan

**Context.** The 2026-12-24 audit found the fees code adding up, but two first-week mistakes had no way
back for more than one student: a price typed wrong, and a child on the wrong plan. It also found states
where nothing is broken and the school still loses money: a child nobody bills, a class with no plan, a
month left unpriced. Design and edge cases: `docs/design/fee-corrections.md`.

**Decision.**

- **Fees check** (`fees.check`) lists those states with who, why and a link to the fix. It only reads. Staff
  can mark one "meant to be like this"; it comes back if the facts change (a fingerprint).
- **A due's price may change after billing**, which replaces ADR-058's "never", through two tools only:
  *Correct their dues* and *Change plan*. Never below what was paid, never in a closed session, and the old
  price, who and when stay on the due. Money received is never touched and the difference is never charged
  or refunded by itself.
- **A fee record holds a list of plans, each from a date** (`plans`), because one record per session is what
  stops double billing. The planner reads each period from the plan that covers its start.
- **A wrong class can be corrected after billing** when the fee choice is made in the same save.
- **The preview is the real change rolled back**, and the save carries the total the person saw. If
  something moved in between, it is refused and shown again.
- **Edits that quietly move money ask first** (`fees.beforeEdit`).

**Rejected.** Cancelling dues and making new ones: a student can have one due per fee per month, and part
payments would have to be moved between them. Repricing by itself when a plan is edited: a price may be
meant for new dues only.

**Added 2026-12-24.** A school that pressed "Create all remaining months" is billed up front for
everyone, including those who join, move or start a service later. Before, a late joiner got one month
at a time in a school that charges the year at once. The hourly run works in groups and answers within
20 seconds (`docs/DEPLOYMENT.md`).

**Not done.** Moving every student of a plan at once. Moving a school to the next session is designed in
`docs/design/next-session.md` and waits for the owner.

---

## ADR-104 - The timetable: typed in, checked by the clock, drafted then published

**Context.** The PRD refused a timetable because generating one for a whole school is a product of its own.
Schools asked for the other half: a place to type the one they have, that stops a teacher being in two
rooms at once. The owner agreed to that, on the web first (mockup:
`docs/design/web/prototype/timetable.html`). This narrows the PRD's refusal and supersedes the
"timetable" non-goal of the mobile admin plan (ADR-043). **Automatic generation is still refused.**

**Decision.**

- **A clash is about the clock, not the period number**: one teacher, two different lessons, overlapping
  times. Morning and day shifts, junior and senior bells are checked together. The rules are one pure
  module, `@repo/contracts/timetable`, that the web grid and the server's publish check both run.
- **School timings** are named sets of seven days (each day its own start, periods and breaks, or no
  school). Every section follows one. A section may have its own version of a single weekday.
- **One draft per branch session, then dated versions.** Publishing copies the draft whole into
  `timetables` + `timetable_lessons` with a start date. Nothing outside the editor reads a draft.
  The running version is the latest one that has started, so the past stays answerable. A timetable with
  a clash can't be published, on any date it covers.
- **Sections that sit together** for some dates are a *group* with a grid of its own; their own grids
  rest and come back after the last date. A single joint lesson is several lessons sharing a `joint_id`.
  Neither is a clash.
- **At most two teachers in a lesson, no rooms, no weekly targets.** Counts are shown, not enforced.
- **The timetable and Teaching stay in step, at publish.** A teacher with periods and no assignment is
  assigned. One whose last period went is asked about, because the assignment is also the access to marks
  and homework. An assignment with no periods is shown as a gap and blocks nothing.
- **Ending an assignment in Teaching takes that teacher off the periods, never the periods away.** The
  running version is not edited: a copy that starts today carries the change. A successor gets the
  periods they are free for; the rest say "no teacher".
- **A subject with running periods can't be taken off a class's list** until they are taken out.
- **Saves are patches on a revision.** Two people editing get a refusal, not a lost change; the same save
  sent twice counts once.

**Rejected.** The timetable inside the attendance `periods` table: it is per section with no weekday, and
marks depend on its rows. The whole timetable as one JSON document: attendance and "who teaches now" need
one section's day, not 1,800 lessons.

**Not done.** Substitutions for a day, rooms, rotating weeks, the phone, and what families see.
"Who takes attendance: from the timetable" is ADR-105.


## ADR-105 - Who marks attendance: one school setting, someone else for some days, and requests

**Context.** Whoever held a teaching assignment in a section could mark it, and nobody else but the office.
Schools differ: some want the first-period teacher, some any teacher, some a list. And a teacher on leave
needs a stand-in without being made a teacher of the section, which would open its marks and homework.

**Decision.**

- **One setting per branch**, `attendance_policies.who_marks`: the section's own teachers (the default, as
  before), whoever has the first period in the timetable (every teacher of the day in a period-wise
  school), any teacher with a class in the branch, or teachers picked per section. Where the timetable or
  the picked list has nobody for a section, its own teachers mark it.
- **The office always may.** Marking is anyone with `attendance:create` over the branch, which principal
  and vice principal now hold as well as the admins.
- **`attendance_markers` holds three things**: a row with no dates is a picked teacher and counts only under
  that choice; a row with dates is someone else for those days and counts under **every** choice; a row
  still `requested` or `declined` gives nothing. Dates end by themselves, no job runs.
- **The save asks the same question as the screen.** `attendanceMarkersService.mayMark` looks at the choice
  first and at dated rows only if that says no. The student list, the day's marks and its periods for
  marking follow it, so a stand-in sees that day's names and nothing else of the section.
- **Teachers ask from the phone's section chooser**, for today, tomorrow or a range, with a reason. The
  office allows or refuses on phone or web. Pushes: a request to the office, the answer to the teacher,
  and a message when they are named or taken off.
- **Reminders and Home follow the rule**: whoever marks that day is reminded, not every teacher.
- **Closing a session deletes its dated rows** and requests. Who marked what stays on the marks.

**Rejected.** A day-long teaching assignment for the stand-in: it opens marks, homework and the student
list, and has to be ended. A second table for stand-ins: two places to ask one question.

**Not done.** Requests from the web; iOS and a real phone are not walked.

## ADR-106 - The web Home: the day at school, from three reads of its own

**Context.** Home on the web was a card with the session's name. The office wants one page that says who is
in, what came in, what is owed, what needs doing and what every class is having now. Mockup:
`docs/design/web/prototype/home.html`, with the day's timetable added.

**Decision.**

- **Three new reads**, because no existing one had the figures: `home.timetable` (the published timetable
  running on a date, with who is away), `home.school` (students and staff now, students at each month's
  end) and `home.fees` (money by day for two months, due dates, each section's month). Everything else
  uses the reads the desks already have, so Home and the desk agree.
- **Permissions decide the page.** Each card needs the permission of the desk it sums up and is left out
  otherwise. Staff counts need `staff:read`; "away" is told only to those who may see staff attendance.
- **Money by day is what cleared, less refunds.** A cheque counts on the day it clears.
- **Only the published timetable shows.** A draft never does. On a day with no school, the next school
  day's timetable shows, and attendance shows the last marked day, both said in the title.
- **Not marked is never read as absent or present.** It is its own part of every bar and tile.
- **Home's reads travel as separate requests** (`ALONE` in `lib/trpc/client.ts`), not in one batch, so a
  slow read holds up only its own card. That is about 18 requests a load instead of 5, against a limit of
  300 a minute per address. Other screens keep batching.

**Not stored, so not shown.** What was owed at the end of past months. The Owed tile shows what is still
owed, by the month it was for.

**Amended 2026-12-25: opening fast.** Home sat behind a chain of requests (who am I, then
the sessions, then the cards) and showed a different placeholder at each step.

- The web client sends calls made together as one streamed request (`httpBatchStreamLink`):
  one session check, and each answer lands when it is ready. Next's own gzip is off,
  because it holds the stream until the end; the host in front compresses.
- The browser keeps `me.get` and the session list from the last visit
  (`features/session/remembered.ts`) and opens with them while fresh ones load. They are
  hints: the server checks every call. Dropped at sign-in, sign-out and on a new build.
- The sign-in check streams in beside the dashboard shell instead of ahead of it. A
  signed-out visitor may see the empty shell for a moment before /login.
- One placeholder, in Home's own shape. The API's pool default is 20, not 10.

## ADR-107 - The timetable on the phone: see everything, make small changes

**Context.** ADR-104 built the timetable on the web. Teachers have only the phone, and the office is often
away from a computer when a class has no teacher.

**Decision.**
- **Seeing it is for everyone with `timetable:read`:** one's own day and week, any class or teacher, the
  whole school at one moment. Home shows a teacher's day, and the office every class this period.
- **Changing it is small changes only:** teacher (one period or all of a subject), subject, swap, free,
  then review and publish. Filling an empty timetable, school timings, sections sitting together and
  copying a day stay on the web.
- **The same draft and the same rules as the web.** Board, edits and the save queue live in
  `@repo/contracts/timetable-board`, `-edits` and `-save` (pure, so mobile may import them at runtime).
- **Home reads the running version, never the draft** (`timetable.get` with `version`): it says where
  people are now. Someone who may not edit gets the running one whatever they ask for.
- **Review compares the draft with what is published.** Classes newly put together, and a class's first
  timetable, count as one change each.
- **No clock on a holiday, or outside the session.**

**Rejected.** A copy of the rules in the app: two sets of clash rules would drift. A whole-week grid of all
classes on a phone: too small to read or tap.

**Not done.** One-day cover for an absent teacher, what families see.

## ADR-108 - Fees check themselves: on every save, and by a second calculation each day

**Status:** built 2026-12-25 on `fix/fees-audit`. Migration 0099 is **not** on the shared database.

**Context.** Real schools will put real money through this. The daily check (ADR-082) finds a
problem up to a day late, and it only asks whether the books agree with each other: a due that was
never made, or made at the wrong price, agrees with itself.

**Decision.**

- **Every fee write goes through `moneySave`** (`fees-guard.ts`). It checks the students the save
  touched, inside the same transaction. It starts in `watch`; `FEES_CHECK_ON_SAVE=block` makes a save
  that breaks a rule fail. A problem that was already there never blocks, and a check that fails or
  is slow never costs a payment.
- **A second calculation runs once a day**, written apart from the biller on purpose. Don't make the
  two share code: the point is that they can disagree.
- **Alerts go to us by email, never to the school** (`fee_alerts`, `RESEND_API_KEY`,
  `ALERT_EMAIL_TO`, `ALERT_EMAIL_FROM`).
- **Questions are refusals with a fixed ending** (`@repo/contracts/fee-questions`): the server says no
  with a question, the app shows it, and a yes sends the same request with one flag.
- **A payment may be dated before its session starts**, a part-paid due may be waived, a waiver may
  be undone, and closing a session first charges what was never charged.
- **Fee tests run on every push**, on a throwaway Postgres in CI.

**Consequences.** A new fee write must use `moneySave` and name its students, or nothing checks it.
A new fee rule goes in the save check if stored rows can show it, and in the second calculation if it
is about what should exist. Rules: `docs/design/fee-rules.md` section 12.

## ADR-109 - One-day cover: laid over the timetable, never written into it

**Context.** A teacher is absent and someone has to take their periods today. Changing the timetable for
that would change every week, and publishing is a change from a date on.

**Decision.**
- **A cover is one row** in `timetable_covers`: class (or classes sitting together), period, date, who is
  away, who takes it. The timetable is not touched. Everything that shows a day lays that day's covers over
  the running lessons with one shared function, `applyCovers` (`@repo/contracts/timetable-cover`).
- **Who is away** comes from staff attendance and leave, half days included. The office can also name
  someone, which marks nobody absent. A name with no cover given is not stored.
- **The office chooses; the app suggests.** Only teachers free by the clock are offered, those who teach the
  class or the subject first, then those with fewer periods and fewer recent covers. "Fill all" uses the
  same suggestions and never gives one teacher two places at once. A shared lesson whose other teacher is
  there needs nobody.
- **Attendance follows.** When the person who marks a section is away, whoever covers their first period
  there may mark it that day, and gets the reminder.
- **Teachers are told after one minute**, one message per day however many periods. Taken back within the
  minute, nobody is told anything.
- **Rows go when the session closes**, like the days of ADR-105.
- **Setting covers needs `timetable:update`.** Seeing them needs `timetable:read`.

**Rejected.** Editing the draft for one day: it would publish for every week. Filling by itself with nobody
looking: the office knows things the app does not.

**Not done.** A printed cover slip, teachers asking for or refusing a cover, what families see.

## ADR-110 - Payroll that is typed late, or pressed twice

**Context.** An audit on 2026-12-25 ran random made-up schools against a separate day-by-day sum. The sums
held. What was missing was real office life: a teacher who left on the 20th is recorded on the 3rd, and a
Save whose reply is lost is pressed again.

**Decision.**

- **The last working day is typed** when someone is marked as left (default today, never after today or
  before joining). Pay stops after it.
- **Days that changed after the pay was fixed are shown, never moved.** `changedBefore` works the last three
  final months out again and lists who now comes to something else: a last day, a joining date, a holiday.
  A tracked month shows the same on itself. Raises are not in it; they add their own arrears (ADR-091).
- **Each row names its fix**: a line on the open month, a new amount on a tracked slip, the unpaid slip of
  someone who left worked out again (the old one is voided), or settle by hand once it is paid.
- **This changes ADR-091's "a final slip is never edited"** in one case: newest final month, person has left,
  nothing paid. There is no later pay to put a correction on.
- **One id per press.** Advances, cash back, one-time lines and old amounts take an id made when the form
  opens, used as the row's own id. The same press again is recorded once; other figures under that id are
  refused with what is on record. Payments already had `batchId`; it now refuses changed figures too.
- **A month follows the pay kind in force in that month**, not the newest one typed.

**Rejected.** Correcting final months by themselves: slips may already be printed and handed over.

**Not done.** Someone who comes back after leaving is paid for the gap too, because only one last day is
kept. A person moved to a branch that has no payroll before the old branch finalises is on nobody's list.

## ADR-111 - Days away, suspensions and moves are kept with their dates

**Context.** The staff row says how someone is now. Pay asks how they were on each day of a month. With only
one leaving date and one status, someone who came back was paid for the gap, a suspension cut the whole month
and was forgotten once lifted, and someone moved to a branch without payroll was paid by nobody.

**Decision.**

- **`staff_breaks`** keeps three kinds of row. `away`: the days between leaving and coming back. `suspended`:
  open until it is lifted or they leave. `moved`: the branch they left and the day. The staff row stays the
  answer to "now"; pay and attendance read the breaks for a date.
- **The office types the dates** (default today): first day back, first day of a suspension, the day it is
  lifted. "They never left" records no break.
- **The old branch still pays** the month of a move, and amounts already waiting, when the new branch has no
  payroll for that month. After that month it pays no salary.
- **A line for corrected days has its own kind, `days`.** Working a month out again drops `arrears` and
  `days` lines made for it, because the month now has them. Lines typed by hand stay. A hand-typed line counts
  against an offered correction only when it goes the same way, so a bonus never hides one.
- **A tracked month honours lines waiting for it.** What is left of a cut bigger than the pay is a new line on
  the next month.
- **Months that never paid someone are named** (`fix: "missed"`), and a final settlement includes a last month
  that was left out and amounts still waiting.

**Backfill.** Migration 0098 opens a row for everyone suspended now (from the audit log's date, or the last
change to the row) and one for each past move. Someone who left and came back before this has no `away` row:
the old leaving date was not kept.

**Not done.** Only the last three final months are looked at. A suspension can't be edited afterwards, only
lifted.

## ADR-112 - Payroll checks itself before it saves

**Context.** Every school starts at once, so there is no trial month in one school to catch a mistake.
A wrong amount has to be stopped by the app, before anybody is paid.

**Decision.**

- **Every pay is worked out twice.** `payroll-check.ts` reads the raw rows itself, counts day by day and
  shares no code with the first sum. They may differ by half a rupee for each printed line, for rounding.
- **A difference stops that person only.** They show as "Pay needs checking" with both amounts and are left out
  of the total. The office holds them and finalises the rest. In a tracked month they are not added. If the
  second sum breaks, that counts as a difference.
- **Every payroll save adds the books up before it is kept.** `payroll-books-check.ts` adds slips, payments,
  advances and the ledger against each other inside the same transaction. A new fault undoes the whole save.
  A fault that was there before is only logged, so an old problem never locks a school out.
- **Both write `[payroll] …` to the server log**, with the school, person and month.
- **A correction that can't be made isn't offered.** When the slip took back from an advance that was closed
  since, the difference is left to settle by hand.
- **A final settlement names pay that was fixed before the days changed**, and by how much. It isn't in the
  total: nothing records whether it was settled by hand.

**Not done.** The second sum takes arrears for a late raise, each day's mark (present, leave, paid or not) and
the unused leave days as given. Nobody is alerted: the log has to be read, or the school calls.

## ADR-113 - Fees already paid: a sheet per class first, then billing

**Status:** built 2026-12-26, in local main. Migration 0100 is on the shared database since 2026-12-27.
**2026-12-28:** in the setup list, old dues and this step sit in **Fees**, after the plans and before
Start billing. "Fees taken before mskool" is no longer offered beside it: two ways to say "already
paid" clash. It shows only for a school that had used it.
**2026-12-28, messy school:** "from when" can still go back to the session's start after billing
(`startEarlier`): the months between are added, no bill already made changes, percentage concessions
reach back by their own dates, and those classes wait for Finished again. The other way is still
refused: it would take bills away. A student moved with unsaved old payments, or out of a class
still being filled, opens the new class's sheet again.
**2026-12-28, three more schools:** money paid ahead makes only the fee it paid for, not every fee due
by that day. A payment with no date never counts as today's cash, also when the school is set up
before its session starts. A bus or other service has its own setup step before this one, and its
fees carry the fee's own name on receipts ("Bus, Route 3 — January 2027").

**Context.** A school joining mid-session has months of money already collected on paper. Billing
first shows every family a wrong amount until someone types all the old receipts in, and it can
charge late fees and send reminders for money that was paid.

**Decision.**

- **The sheet comes before the bills.** Each class has a sheet (`/fees/old`) with the amounts from
  its fee plan. What is typed is a draft (`fee_old_rows`): it is not in collections, receipts, the
  ledger or the family app.
- **Start billing saves one student at a time** (since ADR-123, groups of 25 for students with
  nothing waiting in the sheet): old dues, bills and old payments together, in one
  transaction, and the draft is emptied in it. A dropped connection stops between students, and
  pressing again carries on. Every road to a bill goes through `billOne`, so a student billed some
  other way still gets their draft.
- **Old payments keep their own day and paper receipt number**, tell no parent, and count on the day
  the money came.
- **Until the class is Finished** families see "Your school is adding earlier payments" and no
  amount; there are no reminders and no late fee. Staff see the amount with a note.
- **Never guessed:** whether a student is new, when it changes what they are charged, is asked and
  stops billing until answered. Everything else that looks odd is a question, not a stop.
- **There is no "undo billing".** A finished sheet can be opened again to add more; a wrong payment is
  reversed like any other.
- The rules live in `@repo/contracts/old-fees`, used by both the screen and the server.

**Consequences.** A new fee read that families can see must check `held`. A new road to a bill must
use `billOne` or `billTogether`. "Bulk collect" (many students paying today) is a different feature and is not this.

**Since 2027-01-01:** a school whose first day is after the session start but in that same month is not asked
"from when". Setting that day saves the session start for it (`setFeesStartFor`), and the sheet can still change it
until billing starts. Moving the first day to a later month clears the answer, so the school is asked.

## ADR-114 - The new family look, starting with Attendance

**Context.** The owner found the family app plain and asked for a premium, lightly playful one that
parents still understand at once. Five mockups were agreed (`docs/design/mobile/prototype/student-*-v5.html`,
and `student-home-v6.html`). All five tabs are built. Profile, notifications and sign-in followed (ADR-116).

**Decision.**

- **One look, in one file.** A coloured sky on top that says one thing, white cards below. Every colour
  and size is in `src/family/theme/sky.ts`; shared parts are `FSkyScreen`, `FBox`, `FMenu`, `FAvatar`.
  Screens not rebuilt yet keep the old theme. The tab bar changed for all of them, with the order
  Home, Homework, Attendance, Exams, Fees.
- **One read for the screen.** `portalAttendance.session` returns the whole session, so changing month,
  term or year needs no new request. Only the class ranking is asked for each period.
- **Photos in the class ranking.** A family sees the photo beside a name the ranking already shows.
  Nothing else about another child leaves the server, and the school's switch that hides names hides
  photos too.
- **Unmarked days are said out loud.** A working day nobody marked still counts in the percentage
  (ADR-061 is unchanged), so the screen says how many there were, behind the info button
  beside the counts (owner, 2026-12-27).
- **Words are not in the code.** All text is in `src/family/i18n/en`, so a language is a new folder.
- **Fees come in one read.** `portalFees.summary` sends each payment with what it paid for, so opening a
  receipt or a month asks the server for nothing. The sums on the page are the server's; the app only
  groups them.
- **Exams come in one read, and a held result stays held.** `portalExam.results.session`,
  `results.document` and `schedule.admitCard` replace `results.list` and `results.card`, which ignored a
  result the school had withheld. Hard rule 8 is unchanged: only published cards and sheets are read.
- **A rank gets laurels in the top half only.** Lower down, the place is on the report card and nowhere else.
- **Homework opens on the next day that has any**, in a week of days, and stays there when it is all
  done. Finishing one happens on its own page, never in the list (owner). Work is added, sent and
  changed on that page; changing starts from the pages already sent.
- **Work brought to class is ticked on the phone only.** It counts as done for the family and never
  reaches the teacher, as on Home.
- **Home is about one day.** Today until school ends, then the next school day, with a switch between the
  two. Its classes, homework and things to bring come first; attendance, the last result and fees follow.
  The rules are in `src/family/lib/home.ts`. Home needs only homework to open; any other part that fails
  is left out. The mascot is on Home, the first screen and empty pages, nowhere else.
- **Class averages are rounded for families**, to a whole mark, or one decimal when the paper is out of
  20 or less.

**Consequences.** `month` and `overview` stay for older app builds and Home. Arrival time, the reason
for an absence and asking for leave are in the mockup but not here: they need a teacher side first.
A family can download an admit card even when the school is holding it for dues, because no such hold
is stored. App builds from before this change lose their Exams results, since the old routes are gone.

## ADR-115 - Families see the class's timetable

**Context.** The new Home shows what the next school day needs, and that starts with its classes. ADR-104
kept the timetable for staff and left what families see for later.

**Decision.**

- **One read, `portalTimetable.days`**: a child's classes today and the ten days after, enough to reach
  the next school day over a long weekend. It follows ADR-062: one child, ownership only, the section
  from the child.
- **Only what is published, as it will really run.** The version running on each date, sections that sit
  together on their dates, and that day's cover. The draft and who is away are never sent.
- **A teacher is a name and a photo.** No ids, phone or employee code. The photo is the one the school
  chose for that teacher; a school that has not added one shows a letter.
- **Holidays stay the calendar's.** This read gives the timetable's weekday; the app asks the attendance
  read whether the school is open.
- **A school without a timetable gets an empty list**, and Home leaves the card out.

**Consequences.** A family sees a cover as soon as it is given. A full weekly timetable page for families
can use the same rules later; it is not built.

## ADR-116 - Profile, notifications and sign-in in the family look

**Context.** The five tabs had the new look (ADR-114); the pages around them did not.

**Decision.**

- **Profile opens with the child's ID card**, then the school, the other children and the account.
- **One new read, `portal.children.details`**: admission number, date of birth, blood group, class
  teacher (name and photo), and the branch's phone and address. It follows ADR-062: one owned child,
  `NOT_FOUND` for any other. Guardians' names and phones and the home address are left out, since every
  guardian of the child reads the same thing. The class teacher is sent only when the school uses class
  teachers.
- **Notifications are grouped by day**, and "new" means newer than the last visit. The child's face shows
  only when the family has more than one child here.
- **Families sign in one small step at a time** (`src/family/screens/auth/frame.tsx`): phone number, then
  a password, or a code and a new password, typed once with a button to show it.
- **The first screen and staff sign-in keep their own look** (owner). Both were redrawn and put back.
- **Signing out asks once.** The next sign-in needs the password, and a parent may not remember it.
- **Adding a child is a page, not a sheet**, so the keyboard never covers the code.

**Consequences.** The sign-in rules and routes of
ADR-097 are unchanged.

**Later (2026-12-28).** `portalFees.summary` also sends `totals.lateFeeNow`: today's late fee on the open
late dues, priced by the counter's own `quotePayment`. Before it, the app asked for less than the office did.
The account row shows the phone number the login uses: a login is named after the first child, which read
wrong to a parent.

**Later (2026-12-28), Home's loading.** The phone keeps a family login's last Home (`lib/saved-start.ts`)
and shows it at once on the next open, then replaces it with the server's answer. It is kept for that login
alone (staff keep less, ADR-121), dropped at the end of the month (Home counts this month's days) and deleted on sign-out.
Fees and the bell's count travel as their own requests (`ALONE` in `lib/trpc.tsx`), since a batch answers only
when its slowest read is done; the fees tile holds its place until they land.

## ADR-117 - The monthly fee report

**Context.** The Overview answers "how are fees now". At a month's end the owner and the accountant ask what
that month brought in and what was still owed, on paper, with figures that don't move afterwards.

**Decision.** One read, `fees.dashboard.monthReport` (`fees-report.service.ts`), gives the web page, the phone
screen, the A4 page and the Excel file, so they can't disagree. It is worked out from the receipts and dues each time;
nothing is stored and there is no migration.

- **Received is money in the month it moved.** A refund comes off on the day it was given. A receipt undone later comes
  off in the month it was undone, not the month it was taken, so a finished month keeps its figure.
- **A cheque counts once it clears**, in the month on its receipt. One waiting is shown apart; one that bounced before
  clearing was never counted, and is listed as such.
- **A month's fees use the fee month** (`FEE_MONTH`), after discounts, without let-off dues, at today's price.
- **Owed is what was left on the month's last day**: dues up to that month and last session's balance. The page shows the sum:
  owed at the start, plus the month's fees, less what was paid. A waiting cheque counts as paid here, as it does on the due.
- **A refund comes off the newest due first**, because a refund isn't tied to a due.
- **`fee_report:read`** opens it. A day's receipts also need `fee_payment:read`.

**Limits.** A cheque marked cleared that later bounces leaves its month, because the clearing date isn't kept. The
Overview's "collected this month" takes an undone receipt out of the month it was taken, so the two differ when an earlier
month's receipt is undone. Payments dated before the session starts are in no month. A price change or a let-off
made later does change past months' fees.

**Checked.** `fees-report.integration.test.ts` is a story worked out by hand; `fees-school-fuzz` works the report out a
second way for every month of random schools.

## ADR-118 - Results are worked out twice, and what breaking exams on purpose found

**Context.** Fees and payroll check themselves (ADR-108, ADR-112). Results did not. Building random schools and
pressing things at the same moment found about twenty faults: wrong numbers, exams nobody could finish, saves
that crossed, and input the server took without looking.

**Decision.**

- **A second sum before every publish.** `result-second-look.ts` reads the rows itself and follows
  `docs/design/exam-result-rules.md` in plain numbers. It shares no code with `result-engine.ts`,
  `result-loader.ts` or `exams-maths.ts`, and must not: a mistake in shared code would be in both. It compares
  marks, full marks, percent, grade, pass, total, outcome and rank for every student.
- **`RESULTS_CHECK`** (`results-guard.ts`): `block` (the default) publishes nothing when the two differ,
  `watch` only logs it, `off` skips it. A difference is logged as `[results-check]`. If the check itself
  breaks, the publish goes on: a fault in the checker must not stop a school.
- **Blocking is the default here, unlike fees.** A refused fee save stops the counter. A refused publish costs
  a day, and a wrong report card can't be taken back.
- **`exam_subject_schedules.pass_marks_own`** (migration 0101): the school typed this paper's pass mark, so
  results use it. Otherwise the pass mark follows the parts. Before it, the two could not be told apart and
  results ignored both. Pass marks typed before 0101 count as following the parts; type them again if needed.
- **The exam row is the lock.** Publish, stage changes and paper changes take it; saving, checking and correcting
  marks share it. Closing a class or section locks its row, and placing a child reads it again after writing.
- **Part weights are no longer asked for.** Results never used them; the stored ones follow full marks.

**Consequences.** `results-school-fuzz` builds random schools with every setting and is run for 100+ schools after
any change to results (`RESULTS_FUZZ_SEED`, `RESULTS_FUZZ_MS`). `results-break` holds one test per fault.
Changing a rule means changing it in both sums, on purpose.

**Every kind of school (2026-12-28).** Random was not enough: some settings never met. `results-mixes.ts` lists 25
settings and a fixed set of 82 schools in which every pair of settings that can occur together does. Two sums
agreeing does not prove either follows a school's paper scheme, so `results-real-schools` has eleven schools (CBSE,
KVS, ICSE, ISC, West Bengal, a small private school, grades only, a re-exam) each worked out in the test as its
office would, by hand-written arithmetic for that school. This found four more faults: averages inside averages
rounded at each step (a child could miss a pass line by 0.01), a second paper on another scale rounded part by
part, the average grade point cut off instead of rounded, and nobody ranked when ranking by points on a scale
without them. A new setting goes into `SETTINGS`.

## ADR-119 - Notices, with private replies and approval

**Context.** Schools could remind parents about fees and absences but had no way to say something in their own words.
`announcement:*` permissions had existed since the start with nothing behind them. (118 is left free: two branches both
used 117.)

**Decision.**

- **The notice is the record, the notification only announces it.** `notices` stays for good; the inbox row and the push
  are trimmed as before (ADR-093). Families read old notices from the notice list, not the inbox.
- **Who gets it is worked out when it is read**, from the child's enrolment in the notice's session (`notice_targets`
  holds classes and sections). A child admitted in July sees April's notices, and one who changes section sees the new
  section's. A notice the family has replied to stays visible to them.
- **Writing is checked per class.** A teacher covers sections but not the branch a notice belongs to, so the calls use
  `staffListProcedure` and the service checks every picked class and section against the caller's own scopes. One that
  isn't covered refuses the whole notice. The whole school and staff need a branch-wide right.
- **Subject teachers may write too** (`announcement:create` added; 0102 gives it to existing organisations).
- **Approval is a branch switch, off by default** (`schools.notice_approval`). With it on, a notice from someone without
  branch-wide `announcement:publish` waits. It can be approved, or sent back with a note. An approved notice can't be
  reworded by its writer, only taken back.
- **After it goes out, who gets it can't change**, because phones have already rung. Words, tag, files and replies can;
  the inbox text is changed in place and nobody is alerted twice. Taking it back hides it and removes the inbox rows.
- **"Scheduled" is not stored.** It is a live notice with a later `publish_at`; reads compare the time and the
  notification event carries the same time, so no job has to flip it.
- **Replies are private**: one conversation per child (shared by that child's logins) or per staff member, seen only by
  the writer and those who can publish. The writer can switch them off for each notice. 20 an hour per conversation.
- **A retried Send can't send twice**: `client_key` on the notice and on each message.
- **PDFs** are allowed for `notice_file` only, recognised by their first bytes and stored unchanged.

**Consequences.** One alert per login, even with three children in the school. Alerts still wait for quiet hours, so a
notice sent at 23:00 is in the app at once and rings at 07:00; the write screens say so. There is no "who has read it".
Sharing on WhatsApp opens the staff member's own WhatsApp (ADR-096).

**Migration 0102** must be applied after 0101 (`fix/exams-audit`), or 0101 is skipped.
---

## ADR-120 - The web app is static files

**Context.** Every web page was built on the server for each visit, though nearly all of them are
browser screens that load their data from the API. Three small reads forced it: the language cookie
in the root layout, a session check in the desk, family and login pages, and the host header on
school websites. On Vercel that is a function run per visit; on any host it is slower and dearer.
The owner is on Vercel, may move to Cloudflare, later perhaps a VPS (2026-12-28).

**Decision.**

- **Desk, family and sign-in pages are static files** (`dynamic = "force-static"`). A page with an id
  in its address is built on its first visit and kept. The files hold the shell and skeletons only.
- **The session is checked in the browser.** The desk already sent a refused `me.get` to /login; the
  family pages use `PortalGate`, the login page `SignedInRedirect`. This was never the security
  boundary: the API checks every call.
- **The language is set by a one-line script** from the cookie. For Bangla, `LanguageGate` drops the
  English HTML and draws in the browser, as before (ADR-095). It stays out of the root layout, where
  its Suspense boundary would turn a website's 404 into a 200.
- **School hosts are rewrites in `next.config`** (`lib/sites/host-rewrites.mjs`), not a `proxy.ts`.
  Website pages are kept ten minutes and dropped at once on publish.
- **Links fetch when pointed at** (`components/link.tsx`; lint refuses `next/link`).
- **Less asking:** open pages refresh every 3 minutes, not 1; answers are fresh for 30 seconds.
- **Pictures:** few sizes, kept a month, resized only from our own files.

**Rule.** No page or layout reads `cookies()`, `headers()` or `searchParams`. `next build` must show
no `ƒ` route.

**Accepted.** A signed-out visitor sees the empty shell for a moment before /login. A website of an
organisation we switch off can stay up ten minutes. Live numbers can be three minutes old.

## ADR-121 - The phone app opens without waiting for the server

**Context.** The splash stayed up until `me.get` answered. A sleeping server took 8 to 10 seconds, on a
still picture, and the app looked stuck. ADR-116 had solved this for families only.

**Decision.**

- **Staff open on what the phone already knows**: `me.get` and the branch's sessions, kept by
  `apps/mobile/src/lib/saved-start.ts` for that login alone. No student, fee or attendance numbers are
  kept; they load fresh. The kept permissions only decide what is drawn, and the server checks every request.
- **The copy is deleted** on sign-out, on another login, when the server says the login has no access left
  or must set a password, and it is ignored by any other build of the app, which may expect another shape.
- **A phone with no stored sign-in goes straight to the sign-in screen**, without asking the server.
- **A wait that still happens shows a waiting screen** (`screens/shell/boot-screen.tsx`): 0.7 s after the app
  starts, the splash hands over to a blinking Bookie, then a line of text, then Retry at 15 s. The same
  screen says so when the server can't be reached.

**Accepted.** After a role change, one launch may draw a button the server will refuse, until `me.get`
lands. The first launch after signing in, installing or updating the app still waits.
---

## ADR-122 - One round trip per query

**Status:** accepted on this branch; awaiting the owner's merge

**Context.** ADR-018 turned prepared statements off because of the pooler, and said that
costs only a little planning. With postgres.js it costs much more. For every query that has
values, the driver first sends the text, waits for the database to say what type each value
is, and only then sends the values. That is two round trips. It also means queries started
together inside one transaction still go one by one. The further the API is from the
database, the more this hurts: 80 ms a trip from a PC in India to Neon in Singapore.

**What we tried first: prepared statements.** Neon's pooler supports them now, and a busy
test was clean. But the pooler remembers them. After a column's type was changed, every
query that had used it failed with `cached plan must not change result type`, and **kept
failing after the app reconnected**. A migration could take part of the app down with no
simple way back, so we did not take it.

**Decision.** Keep `prepare: false`. Patch the driver (`patches/postgres@3.4.9.patch`,
option `one_trip`) to send the values with the query. Nothing is remembered on the server.

- Only for plain values: text, numbers, true/false, null. Lists, dates given as `Date` and
  bytes still take two trips, because the driver needs their type to write them.
- Inside a transaction, queries started with `Promise.all` now go out together. Outside one,
  each still waits for its own connection to be free, as before.
- `DB_ONE_TRIP=false` goes back to the driver's own way.

**Consequences.**

- Upgrading `postgres` means redoing the patch. pnpm fails the install if it no longer fits,
  and `db-one-trip.integration.test.ts` fails if it is missing.
- That test also checks that each kind of value gives the same answer both ways, that
  failures still undo the whole transaction, and that a column change is survived.
- Saves that make many queries one after another are still slow far from the database, only
  about half as slow. They need their own fixes.
- Independent reads in one transaction are now worth starting together.

---

## ADR-123 - A class is billed 25 students at a time

**Status:** accepted on this branch; awaiting the owner's merge

**Context.** Start billing saved one student at a time, about 23 trips to the database each. With
the API far from the database, a class of 40 took over a minute even after ADR-122, over several
requests. One at a time had a reason (ADR-113): a dropped connection leaves whole students done
and whole students waiting, and one student's trouble is only theirs.

**Decision.**

- **`billTogether` does what `billOne` does for up to 25 students in one `moneySave`**: all of
  them or none, checked together before it commits. It writes through the same generator.
- **A group that fails is tried in halves**, down to the one student it stops at, who goes through
  `billOne` and gets its reason. Everybody else is billed. Students somebody else billed meanwhile
  are dropped from the group first.
- **Students with old payments waiting in the class sheet still go alone, after the others.** The
  group checks for them again under a lock, so one typed in that second is never missed.
- **The time limit is looked at between groups.** What a request finished stays, and pressing again
  carries on, as before.
- One student (an admission, the hourly run) still uses `billOne`.

**Consequences.**

- The two must give the same rows. `fees-bill-class.integration.test.ts` makes the same random
  school twice, bills one each way and compares everything written. Change one, run it
  (`BILL_CLASS_RUNS=60`).
- 40 students, about 93 ms a trip: 87 s one by one, 5.2 s together.
- A class where most students have old payments waiting is not faster: those are still one by one.

---

## ADR-124 - Students added together are admitted 25 at a time

**Status:** accepted on this branch; awaiting the owner's merge

**Context.** Add many (ADR-084) ran the admit form's save once per row, four families at a time.
Each is about 25 trips to the database, so with the API far from the database 12 students took 30 s.
Two people pressing Save on one draft at once could also admit the same child twice.

**Decision.**

- **`admissionService.admitMany` admits up to 25 students of one class in one transaction**: number,
  student, enrollment, guardian, family sign-in and notices, one trip per step. Each service still
  owns its piece (`createEnrollments`, `addFirstGuardians`, `linkNewStudents`,
  `billManyIfReady`). Billing follows the save and never undoes it, as for one admission.
- **A group that fails is tried in halves** down to the one student it stops at. That row stays in the
  draft with the reason; everybody else is saved.
- **A row leaves the draft in the transaction that admits it.** A second press finds it gone.
- **Blank numbers are given inside that transaction**, under the school's number lock, and skip
  numbers typed on other rows of the request.
- Rows typed at the bottom of a saved sheet use the same save. The admit form still uses `admit`.

**Consequences.**

- `admit` and `admitMany` must write the same rows. `student-add-many.integration.test.ts` makes
  the same random school twice, admits one each way and compares every table
  (`ADD_MANY_RUNS=60`). A new step in `admit` needs its twin in `admitTogether`.
- 40 students with billing on, about 93 ms a trip: 8.6 s.

---

## ADR-125 - Saved students are corrected in groups, and roll numbers by the result

**Status:** accepted on this branch; awaiting the owner's merge

**Context.** The saved sheet (ADR-084) wrote each changed student through the single-student
services, up to about 15 trips each. Two faults came with it. Roll numbers were checked one child at a
time against the numbers as they stood, so two children couldn't swap and a class couldn't move down by
one. And a change to New admission was reported as saved but never stored.

**Decision.**

- **Student fields, guardian corrections and first guardians are saved in groups of 50**, a group that
  fails tried in halves (`inHalves`). One student's refusal still stops only them, and what was saved
  for them before it stays.
- **Roll numbers are judged by how the section ends up** (`enrollmentService.setRollNumbers`).
  Whoever still shares a number keeps their old one and gets the reason.
- **A changed phone still goes through `updateGuardian`**, because it moves the family's sign-in for
  every child of that parent. All of that parent's edits go that way, in the sheet's order; four
  families side by side.
- **New admission is stored on the enrollment while the student isn't billed, and through
  `setNewStudent` once they are**, so their dues follow it.

**Consequences.** `student-edit-many.integration.test.ts` compares the sheet's save with the single
services on random schools (`EDIT_MANY_RUNS=60`).

---

## ADR-126 - A fee plan is copied, and a month priced, in one save

**Status:** accepted on this branch; awaiting the owner's merge

**Context.** "Copy to other classes" was the web screen making each plan, fee and changed month with
its own request, about 100 for ten classes. A failure part-way left a class with half a plan, and
that class then dropped off the list of classes to copy to. Due dates changed by hand were left behind.

**Decision.**

- **`feesService.copyFeeStructure` puts one plan on many classes in one transaction**: every fee,
  month, price and due date, with what was changed by hand. All the classes or none. It refuses a
  class that has a plan already and a plan with a retired fee, and never starts billing.
- **`feesService.updateLinePeriods` saves one month's prices on every fee**, all or none.
- **Changing the charged months or due day reads every line at once and writes at once**, instead of
  several trips for each line. The rules are unchanged.

**Consequences.** `updatePeriod` stays for the phone, which changes one row at a time.

---

## ADR-127 - Exam eligibility, publishing many classes, and previous dues in groups

**Status:** accepted on this branch; awaiting the owner's merge

**Context.** Working out who may sit an exam took three trips a student. Previous dues for a class
were one request a student from the phone. Publishing one class was already in bulk, but the screens
published ready classes one after another.

**Decision.**

- **Eligibility is one insert-or-update for up to 1,000 students.** The numbers are refreshed; an
  override keeps the principal's decision, now decided inside that statement, so an override made in
  the same moment is not lost.
- **`fees.ledger.recordOpeningBalances` takes a class list**, saved 25 at a time, tried in halves when
  a group is refused. The answer names who was not saved and why. The single save runs the same code.
- **The screens publish three classes at once.** Each class stays its own all-or-none publish. Moving
  the exam to Published is decided last, holding the exam's row, so the last of several classes always
  sees the others. The lock is `no key update`: publishes running together each hold a key share on
  that row, and a full lock deadlocks them.

**Consequences.** On the phone, amounts that could not be saved stay typed in; they used to be cleared.

---

## ADR-128 - Class setup saves a whole list in one request

**Status:** accepted on this branch; awaiting the owner's merge

**Context.** The screens added classes, sections, a class's subjects, a subject's classes and a leaving
teacher's handover with one request each. Moving a subject sent one request for every row that shifted.

**Decision.**

- **Classes, class subjects and teacher seats have a `createMany`.** A group goes in together. If
  anything in it is out of the ordinary it is tried in halves, and one left alone goes through the old
  single save, so the rules and the words are the single save's (`togetherOrOne`). The answer names the
  places in the list that failed.
- **`section.createMany` adds the sections of one class, all or none.** The single create uses it.
- **`subjectMapping.order` takes the class's whole list in its new order**, writes only the rows that
  moved, and refuses a list that has changed since it was opened.
- **A handover tells each teacher once**, however many classes they were given, as a published
  timetable does (ADR-104).

**Consequences.** Giving a new staff member several roles is still one request a role: it is one to
three, and each is checked where it is given.

---

## ADR-129 - Homework by role, and when it buzzes

**Status:** accepted on this branch; awaiting the owner's merge

**Context.** One person often holds two roles: a class teacher of 6A who teaches Maths in 7B, a principal
who teaches one section. Homework read their reach as one lump, so some saw too much and some too little.
Messages were sent one per homework at any hour, and a homework due at 8 am told families nothing.

**Decision: who sees and does what.**

- **Reach is kept in two parts**: where a role other than subject teacher reaches (every subject there),
  and the person's own (section, subject) pairs (`splitReach`, `homework-access.ts`). Anyone who teaches
  opens to their own work and can switch to their class or the whole school.
- **A change to the whole homework** (its text, everyone's date, closing it) is for whoever gave it, or
  someone who may act in every class it went to. One class's date can be moved by that class's teacher.
- **`homework.detail.can` and `canCheck`** come from the same rules as the saves, so no button is shown
  that the server would refuse.
- **Questions are either for the class or private.** A private one is read by the child's family and the
  teachers of that child's class. A child who joins a class gets its open homework.
- **When the giver leaves**, messages go to the section's current class teacher and subject teacher.

**Decision: messages.**

- **Night hours are a school setting** (`schools.notification_night_from/to`, 10 pm to 7 am at first; the
  same time twice turns them off). The app's list is updated at once; only the buzz waits.
- **Work not sent is reminded three times**: 6 pm the evening before, 3 hours before, 30 minutes before.
  One that falls at night moves to an hour before the night starts. Work brought to class has none. They
  come from the server, because the phone can't know the work was sent from another phone.
- **Two homework buzzes for one child are at least 10 minutes apart**; what comes sooner joins the next.
- **Results go out once, at 8 pm**, with anything not done. They never carry marks.
- **Teachers**: questions buzz (30 minutes apart), handed-in work is listed without a buzz, one count at
  the due time, and one reminder two days later for work still unchecked.

**Decision: quizzes.**

- **A hidden score never leaves the server**: null in the result, the list and the detail until its rule
  opens. The quiz page says beforehand which rule it is.
- **Marking** (`homework-marking.ts`): both spellings of a Bangla letter, Bangla and English digits and
  extra spaces are the same; a number at the edge of the allowed difference counts. A teacher can change
  any mark, also one the app gave.
- **The clock hands in at the close time**, and it is late only if the last answer was.
- **A bank question is edited by replacing it** (`replaces`). Quizzes already given keep their own copy.
  Its author, or someone who may change school settings, can remove it.

**Consequences.** Migrations 0103 and 0104. A message is always a save's last step, alone: a failed send
rolls back to its savepoint, and would undo anything sent beside it.

---

## ADR-130 - No internet, and mskool not answering

**Status:** accepted, merged 2027-01-01

**Context.** A dead network and a dead server looked the same ("check your connection"), and both looked
like other things: a wrong password, a sign-out, an empty class, "no session set". A server that hung was
noticed only after two full deadlines.

**Decision: one watch per app** (`lib/connection.ts`, the web one is a port; change both).

- **Three states**: `ok`, `offline` (this device), `server` (internet works, mskool doesn't answer). One lost
  request proves nothing: it starts a check of `/health`, and the check decides.
- **Only the API's own JSON counts as an answer.** A host's error page and a Wi-Fi login page do not.
- **A request older than 6 seconds starts the same check**, so a hanging server shows in about 14 seconds.
- **The check repeats only while something is wrong and the app is open**, 3 to 30 seconds apart with some
  chance in it, so phones don't all return at once. Nothing is asked while all is well.
- **TanStack Query's "online" means mskool answers.** Coming back refetches what is on screen.

**Decision: what people see.**

- A strip under the phone app, a chip in the web desk's top bar, and "Back online" for two seconds.
- **What was loaded stays.** A refresh that was lost is not an error; it is old data (`keepShown`).
- **A failed read never says "nothing here".** Draw `ErrorCard` (phone) or `LoadFailed` (web), and take "none"
  only from an answer. A form that saves a whole record never opens on guessed values.
- **Only the server's own answer signs anyone out** or calls a password wrong.
- **Nothing is saved later by itself.** A failed save keeps what was typed and the person presses again. A
  lost save may have reached the server, so repeating it unasked could take a fee twice.

**Consequences.** Every host in front of the API must pass `/health` through (the web desk's rewrite is in
`next.config.mjs`). Working fully offline is not part of this.

## ADR-132 - What prints on a receipt roll, and how

**Status:** accepted, merged 2027-01-01. Adds to ADR-059 and ADR-083.

**Context.** Only the fee receipt had 58mm and 80mm sizes. Its words ran past what the printer's head reaches
(48mm of a 58mm roll, 72mm of an 80mm one), and its greys would have printed as scattered dots.

**Decision.**

- **One set of thermal rules** (`fee-documents/thermal.ts`): words stay inside the head's width, everything is
  solid black, a CANCELLED stamp sits above the receipt instead of across it, and the page height is a
  generous guess from the text, because the roll has no page height but a PDF needs one.
- **The admission slip** has a parent's copy for the roll. Left out: photo, gender, blood group, address,
  occupations, the other parents, the office copy, and the parent's and principal's signatures.
- **The day book** on a roll is the day's totals only. The list of payments stays on A4.
- **The web desk remembers the slip's paper on that computer** (a desk has one printer); the phone already did.

**Consequences.** Printing still goes through the system's print screen, so a Bluetooth or Wi-Fi roll printer
needs its driver on a computer or a print app on Android. In a batch of slips every page is as long as the
longest one, since a PDF has one page size. No roll printer has been tried yet.

**Added the same day.** One student's due notice, from their fee page on web and phone, one strip a
notice. Joining codes: a class's slips on the web Family codes page, one family a strip with no colour
and no list to sign, and one parent's code from the window that has just made it, on web and phone
(`portalAccess.printCodeStrip`). That call takes the code back, checks it against the stored hash and
draws it. It never makes, replaces or cancels a code, and refuses one that no longer works.

**Deferred.** Printing straight from the app over Bluetooth or Wi-Fi; a whole class's due notices on a
roll (the server can, no screen offers it).

## ADR-133 - A fee's breakup is for paper only

**Status:** accepted, merged 2027-01-01. Adds to ADR-059 and ADR-083.

**Context.** Many schools print an admission fee as a long list (registration, library, sports, a development
fund). Making each one a fee would fill the plan, the dues, the ledger and every report with rows nobody
collects one by one.

**Decision.**

- **A breakup is names and amounts under a fee charged once.** A part has no due date, no paid mark, no
  discount and no report. Billing, collecting and balances never read it.
- **The parts make the amount.** With a breakup the amount is the sum and can't be typed, on the fee or on its
  month. The server refuses a total that differs.
- **The line keeps every version** (`fee_structure_lines.breakups`), and a paper looks up the one in force
  when the fee was first paid. A reprinted receipt keeps its old list, and nothing is copied onto dues.
- **A paper shows the parts only if they add up to that due.** Otherwise it prints the fee as one line.
  So a due made before the breakup was typed shows it too, when the amounts agree.
- **Part paid is never split.** The paper shows the whole fee with its parts, then what was paid and what is
  left. It never says which part was paid. A concession is its own row.
- **New students paying more** are two fees: the admission fee for everyone with the breakup, and a second fee
  for new students only. On paper the second is the last row of the same table, under one total.
- **The admission slip can print "Admission fees only"**, with a line saying monthly and other fees are not
  shown. Web and phone remember the choice.
- **The school says which fees those are**: a tick on the fee type, "Part of admission fees"
  (`fee_heads.part_of_admission`), once for the whole branch. Fees only new students pay always print too. With
  nothing ticked on a student's plan, the slip goes by what each once-only fee looks like: it has a breakup, is
  paid, or is due by now. The setup template's Admission Fee comes ticked. A tick per class was refused as
  repeated work, and one fee with two prices because it changes billing.
- **"Add first month's fees"** puts the student's first billed month (tuition, bus, a quarter that starts in it)
  in the same table and total. Never a one-off charge.

**Consequences.** Copying a plan to a class or the next session copies the breakup. In the next-session setup
draft, changing that fee's price drops its breakup, since the parts no longer add up. Long lists pack into two
or three columns to stay on half an A4. Migrations 0105 and 0106.

## ADR-135 - One private page over every school

**Status:** accepted, 2027-01-02. The one deliberate exception to DataScope.

**Context.** Whoever runs mskool had no way to see which schools are stuck in setup, which have gone quiet, or
how many students each organization is billed for.

**Decision.**

- **A separate app, `apps/admin`**, for `admin.mskool.in`. Same API, same database, same login. Nothing about
  it ships in the schools' web desk.
- **Open only to accounts marked `isSuperAdmin`**, through `platformProcedure`, which reads the mark from the
  database on every call, so taking it away works at once. No screen can set it: `pnpm platform:owner` does.
- **Read only.** `platform.*` has no mutations, and its queries span all organizations on purpose. They live in
  `platform.service.ts` only, and nothing else may call it.
- **Everything is read live.** No nightly rows and no new tables. Setup is the heavy part, so it loads after the
  table, a couple of schools at a time, for the schools on screen. Saved daily rows were refused while there are
  few schools; the cost is no history, such as "stuck for 12 days".
- **Studying now is the number billed on**: active students in a section, in the current session. By the section
  and not the `studying` mark alone, since some children have a section and are still marked admitted. Active,
  this session and not in a class stand beside it. The 150 minimum is per organization, as on the pricing page.
- **Stuck on** is the open step that the most waiting steps need, then the order of the list. It is not the setup
  page's "next", which is the first open step: a school that is billing isn't stuck on its address.

**Consequences.** `MIN_BILLED` in `apps/admin/src/lib/schools.ts` repeats `MIN_STUDENTS` in
`apps/site/src/pricing.ts`; change both. Closed schools and organizations are left out.

## ADR-136 - School admin and Front desk

**Status:** accepted, built 2027-01-02. Adds to ADR-011 and ADR-070.

**Context.** A branch had no one between the principal and the Org admin who could run money and salaries, and
the person at the front desk had to be given a principal's or an accountant's role to admit a child.

**Decision.**

- **School admin is everything in one branch.** It starts with every permission except the school website and
  the four in `ORG_ONLY_PERMISSIONS`: changing what roles can do, organisation settings, adding and removing
  branches. Those four can't be switched on for it. It is given at a branch, never for the organisation or a class.
- **Front desk admits and answers.** Admit, correct details, place in a class, hand out family codes, print ID
  cards; see attendance, notices and fees. It starts without collecting money: an Org admin switches on
  `fee_payment:create` and that one is enough to take a payment. `fee_report:read` shows one child's dues and the
  school's totals alike, so Front desk sees both.
- **Org admin and School admin (`ADMIN_ROLES`) are given, extended and taken away only by someone who gives
  roles for the whole organisation.** So is their sign-in: a new joining code, a password, a changed phone,
  suspending, leaving, moving branch. Otherwise a principal could become the admin by issuing a code. Their own
  sign-in is still theirs, and a role that is only waiting counts.
- **What every branch shares needs an organisation-wide grant** (`staffProcedure(perm, { orgWide: true })`): the
  role matrix and adding a branch. Before this, anyone holding the permission at one branch could name that
  branch and change it for all.
- **"Student leaving" is its own permission**, `enrollment:delete`, split from `enrollment:update` so the Front
  desk can move a child between sections and not strike one off. Every role that had update keeps it.
- **Nobody but an organisation-wide Org admin changes their own pay.**

**Consequences.** Migration 0108 makes the `role_type` type again, because all waiting migrations share one
transaction and Postgres can't use a value added by ADD VALUE inside it. It gives both roles to every existing
organisation. Code from before it refuses the new names when it reads the role matrix, so it runs together with
the deploy, not ahead of it.
## ADR-131 - Students, classes and setup hold up under misuse

**Status:** accepted on this branch; awaiting the owner's merge

**Context.** On 2027-01-01 students, classes, sections, sessions, terms, subjects, attendance, teachers and
parents were attacked through the real router: wrong values, near-repeats, and two saves at the same moment.
Eight faults were found first, then nine more in the wider pass. Each one is now a test in
`setup-break.integration.test.ts`.

**Decision: checked in the service, under a lock, not by a new database rule.** The live data may already hold
repeats, and a unique index would fail to build on them. So there is no migration.

- **Names and numbers are compared as a person reads them** (`same-name.ts`): "Class 5" and "class  5",
  admission number X100 and x100, roll 07 and 7 are the same. A blank name is no name. A retired subject comes
  back when its name is added again.
- **Dates and numbers must be possible** (`contracts/fields.ts`): real calendar dates, born 1950 or later,
  admitted after birth, Aadhaar 12 digits, a session between 28 days and two years. An old record is only
  judged on what is being changed.
- **Seats and a repeated Aadhaar number only warn.** The school decides; the save goes through.
- **Rejoining** uses the class that was picked, never a retired class, and leaves the roll blank when somebody
  else has it.
- **Exam papers hold their ground**: a class or section can't be retired, a subject taken off, or a session cut
  short while a paper that can still change needs it, also when both saves happen together.

**Decision: attendance.**

- A register read for a section includes the earlier marks of children who moved into it. A mark keeps the
  section it was made in; without this, saving the new section's register turned an old absence into present.
- A day can't be marked before it comes.
- Saves of one register on one day take turns, so the last one wins whole.
- Period-wise, homeroom rule: until the deciding period is marked, the earliest marked period speaks for the
  day. Before, a child present in period 2 was "absent" while period 1 was empty.

**Decision: teachers and parents.**

- Taking a subject off a class ends its teachers' seats there, and the access those seats gave.
- A child's parents change one save at a time (the student row is locked): no double links, never two main
  parents. When the main parent is taken off, the one linked longest becomes the main parent.

**Consequences.** A login that follows a parent's phone still moves after the contact is saved, not in the same
transaction. Repeats already in the data stay until someone edits them.
## ADR-134 - A class can have no pass or fail

**Status:** accepted 2027-01-01. Adds to ADR-118.

**Context.** Nursery, LKG and UKG give marks or grades but nobody passes or fails. "No pass/fail" could only be
picked on one class's one term or final at a time, and no screen offered it for a single exam.

**Decision.**

- **It is a choice of the class for the year** (`class_result_defaults.no_pass_fail`, migration 0107), next to its
  pass rule. It covers every exam, term and the final. A row has a rule or this, never both.
- **The nearest choice wins:** a rule on this class's own result, then the class, then a rule on the result for
  every class, then the school. The school's row can have it too; a class with its own rule still passes and fails.
- **Marks, totals, grades and ranks stay.** Only pass, fail and the reasons go.
- **Asked while setting up**, by tapping classes under Passing. It isn't ticked for anyone: schools differ.
  Later it is in Exam setup, Pass rules, on web and phone. Copying a branch brings it.

**Consequences.** Both result sums know the rule separately. `results-mixes` has it as a setting, so random schools
meet it with every other one.

## ADR-137 - When staff are due comes from the timetable

**Status:** accepted 2027-01-02. Adds to ADR-090 and ADR-104. (135 and 136 are on `main`.)

**Context.** Phone check-in knew one start time for teachers and one for office staff, the same every day. Many
schools run a morning and a day shift, or come early on one or two days, and a teacher may do mornings on some days
and days on others. The published timetable already says all of that.

**Decision.** The first of these that has a time decides:

1. **The person's own time**, for the weekdays that have one. Set for one or many people at once, from today on.
2. **The published timetable**, for teachers, while "Take teachers' times from the timetable" is on (it starts on).
   Due = when the shift starts for the sections they teach that day, not their own first period. With sections in
   both shifts, the earlier. No periods that day: the shift they are in on most days, if it runs that day.
3. **Their group's time**, with weekdays that differ. Office staff always start here.

- **One check-in a day**, also for someone who does both shifts.
- **A one-day cover never changes it**: nobody is late for a period given to them that morning.
- **What decided is kept on the check-in** (`starts_at`, `starts_from`), so a later timetable or setting never
  changes why someone was late.
- **Publishing says whose time changes** before it happens, when phone check-in is on.

**Consequences.** Migration 0109. Late still never cuts pay (rule A6). Nothing records going home.
