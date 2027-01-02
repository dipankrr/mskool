# Deployment

**Status (2026-11-05): the API deploy path is built and verified locally. It has not been
deployed to Hostinger yet.** This file covers the API only; web and mobile have their own
builds.

---

## What runs where

| Piece | Where | Why |
|---|---|---|
| API (Express + tRPC + better-auth) | Hostinger **Web App** (Node 22) | A managed Node process, started on incoming traffic and stopped after an idle period. |
| PostgreSQL | Neon | Pooled URL at runtime, direct URL for migrations. |
| Redis | Upstash | Required: the authz cache is read on every authorized request. |
| Object storage | Cloudflare R2 (S3-compatible), metadata in Postgres | One private and one public bucket per environment (ADR-063). |
| Web | Not covered here | See [Web](#web) below. |
| Mobile | EAS / local native build | Talks to the API over HTTPS. |

Do not deploy the API to serverless functions or to a plan without Node.js app support.
The two sweepers live in the API process, and better-auth's webhook mounts need raw bodies.

---

## The build artifact

```bash
pnpm build:api                    # -> apps/api/dist/index.mjs (~6.1 MB + source map)
pnpm --filter @repo/api start     # -> node dist/index.mjs
```

`tsup` bundles **everything** — the `@repo/*` workspace packages and their npm dependencies
— into `index.mjs`. The output needs no `node_modules` beside it and no TypeScript runtime.
That is deliberate: the workspace packages export raw `.ts` source, while the production
entry must run in plain Node without a TypeScript loader. A self-contained artifact also
keeps the same start command portable to another Node host. Hostinger deploys the whole
Express root (including `node_modules`) into `hbuilds/current/nodejs`, but the artifact does
not depend on that layout. See ADR-060.

One dependency stays outside the bundle: `sharp` (ADR-063 image processing) ships a native
binary per platform, so `index.mjs` imports it at runtime from `apps/api`'s `node_modules`, which
the build's `pnpm install` provides on the host. A deploy must boot and process an image before
the first upload feature relies on it.

`dist/server.mjs` is a second library/test entry; Hostinger runs only `index.mjs`. It is
redundant in the hosted process but retained to avoid changing the API package's existing
build surface as part of the deployment change.

---

## Hostinger setup

1. Push `main` to GitHub. Hostinger's GitHub app can read a private repository; one GitHub
   account is allowed per hosting plan.
2. Hostinger dashboard → **Websites → Create site → Web App → Import Git Repository**.
3. Pick the repository and the `main` branch, then set:

   | Setting | Value |
   |---|---|
   | Application type | `Other` (the runtime is Express, but this exposes the API-only build-script selector) |
   | Root directory | `/` or empty (the Turborepo root; the API needs the workspace) |
   | Node.js version | `22` |
   | Build script | `build:hostinger` |
   | Output directory | **Leave empty** (`Other` ignores it when an entry file is set) |
   | Entry file | `apps/api/dist/index.mjs` (entry paths for `Other` are root-relative) |

   Do **not** select Hostinger's `Express` type for this monorepo. That type hides the build
   selector and automatically runs the root `build` script, which intentionally builds
   every app. `Other` with an entry file is still a server process, but lets this site run
   only the API build. Its entry is relative to the repository root. The named
   `build:hostinger` script explicitly performs a non-interactive install with `--prod=false`
   before delegating to `build:api`, because Hostinger injects `NODE_ENV=production` before
   its automatic install and otherwise omits `tsup`, which is correctly a build-only
   dependency. `CI=true` plus `confirmModulesPurge=false` prevents pnpm from prompting when it
   replaces Hostinger's production-only module tree. Hostinger exposes package scripts as a
   selector rather than accepting a free-text command.

4. Add the environment variables below, then deploy.
5. Open the runtime logs if the site shows 503. A missing env var fails at boot with
   `❌ Invalid environment variables`; a port problem shows as `EADDRINUSE`.

The build installs the whole monorepo (including the mobile workspace), so the first build
is slow. Later builds reuse the pnpm store.

### Temporary test deployment

For the first smoke test, use Hostinger's temporary URL and the existing test Neon, Redis
and auth secret. The URL is public even if it is hard to guess, so do this only while the
database contains fake data. Do not share the URL.

```env
NODE_ENV=production
DATABASE_URL=<existing Neon pooled URL>
REDIS_URL=<existing Upstash rediss:// URL>
BETTER_AUTH_SECRET=<existing test secret>
BETTER_AUTH_URL=https://<hostinger-temporary-url>
CORS_ORIGIN=https://<hostinger-temporary-url>
HOMEWORK_WORKER_DISABLED=true
FEES_WORKER_DISABLED=true
DISABLE_RATE_LIMIT=false
```

Do not set `PORT` or `DIRECT_DATABASE_URL`, and do not run a migration or seed merely to
deploy the same code against the already-current test database. Stop the local API while
checking the hosted one so there is one writer and one set of rate-limit observations.

### Environment variables

| Variable | Value | Notes |
|---|---|---|
| `NODE_ENV` | `production` | Excludes Expo dev origins and enables production auth behaviour. |
| `PORT` | **do not set** | Hostinger injects the port it proxies to. The API defaults to 4000 only when it is absent. |
| `DATABASE_URL` | Neon **pooled** URL | Host contains `-pooler`; the client already sets `prepare: false`. |
| `DB_ONE_TRIP` | leave unset | On by default. `false` puts the database driver back to its own way (ADR-122), without a code change. |
| `DIRECT_DATABASE_URL` | Neon **direct** URL | Not read at runtime; keep it out of the running app. Used by migrations from your machine. |
| `BETTER_AUTH_SECRET` | 32 random bytes | Reusing the test secret is acceptable for the temporary test; rotate before a real pilot. |
| `BETTER_AUTH_URL` | `https://api.mskool.in` | Exact public origin, no trailing slash. Secure cookies follow this. |
| `CORS_ORIGIN` | `https://mskool.in` | Comma-separated allowlist. Add the web origin when web is deployed. Native mobile requests send no `Origin`. |
| `REDIS_URL` | `rediss://…` | Upstash TLS URL, not `redis://`. |
| `FEE_WEBHOOK_SECRET` | optional | Omit it and the gateway webhook answers 404. Set it only when a gateway is wired. |
| `HOMEWORK_WORKER_DISABLED` | `true` on Hostinger for now | Hostinger stops idle processes, so an in-process schedule is not reliable. Missing or false means **run**. |
| `HOMEWORK_WORKER_TICK_SECONDS` | omit (default `60`) | Only applies when the worker is enabled. |
| `HOMEWORK_WORKER_PUBLISH_BATCH` | omit (default `50`) | Scheduled publications processed per tick. |
| `FEES_WORKER_DISABLED` | `true` on Hostinger | Same limitation. Monthly dues come from the cron route below instead. Missing or false means **run**. |
| `CRON_SECRET` | a long random string (24+ characters) | Unlocks `POST /api/cron/fees` (ADR-082). Unset, the route answers 404, so monthly automatic dues never get made on Hostinger. |
| `FEES_CHECK_ON_SAVE` | omit (default `watch`) | The money check inside every fee save. `watch`: the save goes through and we are told. `block`: a save that breaks the books is refused. `off`: no check. |
| `RESULTS_CHECK` | omit (default `block`) | Every result is worked out twice before publishing (ADR-118). `block`: if the two differ, nothing is published. `watch`: it publishes and the difference is logged. `off`: no check. |
| `ALERT_EMAIL_TO`, `RESEND_API_KEY` | your address, a Resend key | Where money alerts go. The free plan is enough. Without a domain verified there, Resend only mails the address the account was opened with. Unset: alerts are kept in `fee_alerts` and the daily call answers 500. |
| `ALERT_EMAIL_FROM` | omit until a domain is verified in Resend | Default `mskool alerts <onboarding@resend.dev>`. |
| `FEES_WORKER_TICK_SECONDS` | omit (default `3600`) | Only applies when the worker is enabled. |
| `DISABLE_RATE_LIMIT` | unset | `true` is a test-suite escape hatch; never in production. |
| `STORAGE_ENDPOINT`, `STORAGE_REGION` | the R2 S3 endpoint, `auto` | Another S3-compatible provider takes its own endpoint and region. |
| `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY` | the prod token | Scoped to the two prod buckets only. |
| `STORAGE_PRIVATE_BUCKET`, `STORAGE_PUBLIC_BUCKET` | `mskool-prod-private`, `mskool-prod-public` | |
| `PUBLIC_FILES_BASE_URL` | the public bucket's custom domain | No trailing slash. R2's `r2.dev` address is rate-limited and for testing only. |
| `WEB_APP_URL` | the staff web app's address | Optional. The QR on ID cards printed from the phone links to `<this>/students/<id>`; unset leaves the QR empty (ADR-065). |
| `STORAGE_WORKER_DISABLED` | omit (runs) | Cleanup is not time-critical, so idle suspension only delays it. |

Generate the auth secret:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

`BETTER_AUTH_URL` and `CORS_ORIGIN` are also better-auth's trusted origins, alongside the
native app's `mskool://` scheme. `exp://` origins are development-only and are dropped when
`NODE_ENV=production`.

---

## Database

Use a **separate Neon project or branch** for production. The dev database carries walk
fixtures and demo logins; do not point the public API at it. Create it on **Postgres 18 or
newer**: primary keys default to the built-in `uuidv7()` (ADR-085), and migration 0079 fails on 17.

Run migrations from your machine against the production **direct** URL before deploying the
code that needs them:

```powershell
$env:DIRECT_DATABASE_URL = "postgresql://…direct…"
pnpm db:migrate
```

```bash
DIRECT_DATABASE_URL="postgresql://…direct…" pnpm db:migrate
```

The root `.env` still supplies `DATABASE_URL`; `dotenv` does not override a variable you
already set. Drizzle has no down migrations, so take a Neon branch or restore point first.

For the first real tenant:

```powershell
$env:DATABASE_URL = "postgresql://…pooled…"
pnpm db:provision -- --org-name "…" --org-slug … --school-name "…" --school-code … --admin-name "…" --admin-phone 98XXXXXXXX
```

It prints a joining code (one use, 7 days). The admin opens the app, types their phone, then
the code, and chooses their own password. There is no default password. If the code runs out
before they join, issue a new one:

```powershell
pnpm db:provision -- --reissue-code --admin-phone 98XXXXXXXX
```

**Never run `pnpm db:seed` in production.** It creates the demo org and the shared known
password.

---

## Domain

Use the **Hostinger temporary URL for the first smoke test**, then connect
`api.mskool.in` after the API boots and the auth journey passes. Hostinger supports this
flow directly and keeps the temporary URL available while DNS propagates.

`api.mskool.in` is the recommended stable hostname before a mobile release or pilot:

- `BETTER_AUTH_URL` is baked into auth links and secure-cookie behaviour; changing it later
  means another env edit and redeploy.
- The mobile app inlines `EXPO_PUBLIC_API_URL` at build time, so a stable API URL avoids a
  second app build.
- Hostinger issues the subdomain's TLS certificate automatically. Create the subdomain as
  its own website (Hostinger does not support adding a Node.js app to a subfolder of an
  existing site).

When connecting the domain, change `BETTER_AUTH_URL` to `https://api.mskool.in`, update
`CORS_ORIGIN` for the actual web origin (when one exists), and redeploy. A local Expo test
only needs its Metro bundle restarted with the new `EXPO_PUBLIC_API_URL`; a distributed
binary needs a new build.

---

## Mobile

Set the API URL at build time:

- Local/dev: `EXPO_PUBLIC_API_URL=https://api.mskool.in` in the root `.env`.
- EAS: the same value in the build profile's environment (`eas env` / `eas.json`).

The native app attaches the session cookie manually; it does not rely on CORS. After the
first successful sign-in, check a scoped read (students, fees) rather than only the login
screen.

---

## Verify a deploy

```bash
curl https://api.mskool.in/health
curl https://api.mskool.in/openapi.json
curl -I https://api.mskool.in/docs
```

`/health` returns `ok` plus the two sweepers' heartbeats. Then sign in from the app and open
one list. Finally check the runtime logs: a better-auth warning about a missing client IP
means the proxy header changed and the rate limiter has fallen back to one shared bucket.

Local verification done on 2026-11-04 against the built bundle:

- boot with `NODE_ENV=production` and the real Neon/Upstash endpoints;
- `/health`, `/docs`, `/openapi.json`, CORS preflight (allowed origin gets the header,
  unknown origin does not);
- `POST /api/auth/sign-in/email` → `/trpc/me.get` (permissions and both schools) →
  `/api/auth/sign-out`;
- a DB-backed public read (`/api/public/site/demo-trust`);
- Redis `PING`/`SET`/`GET`;
- `X-Forwarded-For` reaches better-auth as the session's `ipAddress`.

---

## Fees cron

Monthly automatic dues and the daily money check run from one route (ADR-082):

```text
POST https://api.mskool.in/api/cron/fees
Authorization: Bearer <CRON_SECRET>
```

1. Set `CRON_SECRET` in Hostinger's environment and redeploy.
2. Add a job at an outside scheduler (cron-job.org works on the free plan): the POST
   above, **every hour**, with **notify on failure** turned on and sent to the owner's email.
   A 30 second request timeout is enough.
3. Check `/health` → `feesCron.lastRunAt` the next morning.

It answers **200** when every automatic school is up to date and every fee rule holds,
and **500** with a JSON list when anything failed or any rule is broken. A 500 is the
second alert: the first is the mail (`ALERT_EMAIL_TO`), which says the school, the student and
the problem, once per problem. All of them are in the `fee_alerts` table. If this job stops
for three hours, the API itself mails that, at most once a day.

It never keeps the caller more than 20 seconds. On the 1st of a month, with many schools, it
answers **202** and carries on; if that run then fails, the next hour's call gets the 500.
If the host stops the process halfway, nothing is lost: the next call makes what is missing
and never makes a due twice. The money check reads every school, so it runs once a day, on
the first call after midnight. A school of 1,000 students takes about 15 seconds on the 1st
with a database 30 ms away, and about a second in every other hour (measured 2026-12-24).

## Minute tick (notifications and homework)

Notifications and the homework sweeper run from one route (ADR-093):

```text
POST https://api.mskool.in/api/cron/tick
Authorization: Bearer <CRON_SECRET>
```

1. Set `PUSH_ENABLED=true` on the live API only (and `EXPO_ACCESS_TOKEN` if Expo's enhanced
   push security is turned on). Anywhere else pushes are marked skipped, so a copy of the
   database never alerts real parents.
2. Add a second cron-job.org job: the POST above **every minute**, notify on failure, timeout
   60 seconds. Each call stops starting new work after about 20 seconds; the rest waits for
   the next minute.
3. Check `/health` → `tickCron.lastRunAt` and `lastSummary`.

It answers 500 when the notification run or the homework sweep failed. On the VPS this can
become an in-process timer instead.

## Hostinger limits that matter

- **120-second request cap.** The exam compute is ~4 s for 20 students × 3 subjects; a very
  large publish could still approach the cap. Split the work if it does.
- **No inbound WebSockets.** The app does not use them.
- **No Docker or local Redis.** Neon and Upstash are external, so this is fine.
- **Processes stop after an idle period**, not only on deploy/restart. The next request
  starts the API again, but in-process timers are not a scheduler. Keep both workers
  disabled on Hostinger. Fees run from the cron route (see **Fees cron**); homework and
  notifications run from the minute tick (see **Minute tick**).
- **One Node process.** Do not add PM2 or cluster mode; Hostinger already manages the
  process.
- **Deploys restart the app.** Ship outside school hours.
- **Photos and documents are Postgres rows.** Watch Neon's storage limit as schools upload
  student photos and ID-card assets.

---

## Mobile app on the web

The Expo app also builds as a static website (`app.json` sets `web.output: "static"`).
It is hosted on **Vercel** at `app.mskool.in` and redeploys on every push to `main`.

### Vercel setup (once)

`apps/mobile/vercel.json` holds the build command, output folder, refresh rewrite and cache
headers, so the dashboard needs little:

1. Vercel → **Add New → Project** → import the GitHub repository.
2. **Root Directory:** `apps/mobile`. Leave "Include files outside the root directory"
   on (the build needs the pnpm workspace). Framework preset: **Other**. Leave the build,
   output and install commands empty; `vercel.json` sets them.
3. Environment variables: none needed. `EXPO_PUBLIC_API_URL` defaults to
   `https://api.mskool.in` in the build command; set it in Vercel only to point a
   deployment somewhere else.
4. Deploy, then **Settings → Domains** → add `app.mskool.in`. Vercel shows a CNAME record;
   add it in Hostinger's DNS zone for `mskool.in`.
5. Add `https://app.mskool.in` to the API's `CORS_ORIGIN` and redeploy the API.

The `*.vercel.app` address loads but **cannot stay signed in** (different site from the
API; see below). Use `app.mskool.in` for anything past the first page.

### Building by hand

```bash
cd apps/mobile
rm -rf dist-web
EXPO_PUBLIC_API_URL=https://api.mskool.in npx expo export --platform web --clear --output-dir dist-web
```

Always pass `--clear`: Metro caches the inlined `EXPO_PUBLIC_API_URL`, and without it a build
can silently keep the address from the previous build (seen on 2026-11-17: a "local" build
still called api.mskool.in).

Do not reuse `dist/`, which holds the APK builds. On Vercel, `vercel.json` serves `/fees`
as `fees.html` (`cleanUrls`) and any other unknown address, such as `/students/<id>`, as
`index.html`, so a refresh deep in the app loads instead of a 404. If the build is ever
moved to an Apache host such as Hostinger, upload the contents of `dist-web/`; the
`.htaccess` from `apps/mobile/public/` does the same job there. The same rule order was
walked locally on 2026-11-17, not yet on Vercel or Apache.

Sign-in on the web uses the browser's own cookie jar. On native, the session is kept in
SecureStore and sent as a manual `Cookie` header; a browser forbids that header, so on web
`lib/auth.ts` (`isWeb`) skips SecureStore and both the auth client and tRPC send
`credentials: "include"`. For that to work:

- the web address must be in the API's `CORS_ORIGIN` (it also becomes a better-auth trusted
  origin);
- the web app must be on the **same site** as the API, e.g. `app.mskool.in` beside
  `api.mskool.in`. The session cookie is `SameSite=Lax`, so a host on another domain
  (`*.vercel.app`, `*.pages.dev`, `*.netlify.app`) signs in but every later request comes back signed out.

Walked locally on 2026-11-16 (static export on `localhost:8083`, local API): staff phone
sign-in, Home data, a reload staying signed in, and sign-out. Printing, sharing, the image
picker, file downloads and the blurred tab bar have not been checked on the web.

---

## Web

`apps/web` is not part of this deploy. It assumes the API is on the same origin
(`window.location.origin`) and `next.config.mjs` rewrites `/trpc`, `/api` and `/health` (the connection check, ADR-130) to
`http://localhost:4000`. Serving web against `api.mskool.in` requires changing both the
rewrite destination and the client URL, plus cross-site cookie handling. Do that as its own
change; do not put web and the API in one Hostinger Node app.

---

### The private page over all schools, `admin.mskool.in` (once)

`apps/admin` (ADR-135) is its own Vercel project. Deploy the API first; it needs the `platform.*` calls.

1. Vercel → **Add New → Project** → the same repository, root directory `apps/admin`.
2. Environment variable `NEXT_PUBLIC_API_URL` = `https://api.mskool.in`. The site passes `/trpc` and
   `/api/auth` on to it, so the browser only ever talks to `admin.mskool.in`.
3. **Settings → Domains** → `admin.mskool.in`, with the DNS record Vercel shows.
4. Add `https://admin.mskool.in` to the API's `CORS_ORIGIN` and redeploy the API, or sign-in is refused.
5. Make the login once, with `DATABASE_URL` in `.env` pointing at the live database:
   `pnpm platform:owner -- --email <email> --name "<name>"`. It asks for the password.
   `--list` shows who has access and `--remove` takes it away. Put `.env` back afterwards.

On a computer: add `http://localhost:3200` to `CORS_ORIGIN`, run the API, then `pnpm --filter @repo/admin dev`.

---

### School websites on `{slug}.mskool.in` (once)

One wildcard covers every school; a new school needs no DNS work. The code already routes the
host (ADR-101). Nameservers stay where they are. From Vercel's "Add a domain" page, read 2026-12-24:

1. Vercel → the **web** project → **Settings → Domains → Add Existing** → `*.mskool.in`.
2. Vercel team → **Domains** → `mskool.in` → **DNS Records** → **Set up Vercel DNS**. Do **not** change
   the nameservers at the registrar.
3. Where the DNS of `mskool.in` is managed today, add:

   | Type | Name | Value |
   | --- | --- | --- |
   | NS | `_acme-challenge` | `ns1.vercel-dns.com` |
   | NS | `_acme-challenge` | `ns2.vercel-dns.com` |
   | CNAME | `*` | `cname.vercel-dns-0.com` (or the value Vercel shows) |

4. Wait until the domain shows as valid, then open a published school's address.

Names with a record of their own (`api`, `app`, `web`, `www`) keep it; the wildcard only answers for the
rest. The `_acme-challenge` records let Vercel renew the certificate, so leave them in place. They can
stop another host from issuing a certificate by the same DNS check: if `api.mskool.in`'s certificate
ever fails to renew, look here first.

Deploy the **API before the web** when releasing ADR-101: the new editor calls routes the old API lacks.
Migration 0091 only adds a table. Optional: `NEXT_PUBLIC_SITE_BASE_DOMAIN` (default `mskool.in`).

A local `next build` with the root `.env` needs `NODE_ENV=production` set, or it stops at `/_global-error`.

## Deploy checklist

1. `pnpm check-types` is green.
2. `pnpm build:api` succeeds and `apps/api/dist/index.mjs` exists; CI runs
   this same artifact build on every push and pull request.
3. For a temporary test, confirm the existing test database is current and contains no real
   data. A production database and restore point are deferred until the pilot.
4. `main` is pushed.
5. Hostinger deploy succeeds; `/health` returns `ok`.
6. Sign in from the app; open one scoped list; sign out.
7. Runtime logs are clean (no env, port, Redis, or auth-IP errors).
8. To roll back, redeploy the previous commit. A migration that already ran stays applied.
