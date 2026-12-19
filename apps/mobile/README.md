# mskool mobile (`@repo/mobile`)

One Expo iOS/Android app, two shells: `(staff)` first, `(family)` with the
family phase (ADR-043). Consumes the same tRPC surface as `apps/web` via
`import type { AppRouter }` only — never runtime `@repo/trpc`/`@repo/db`.

Plan: `docs/MOBILE_PLAN.md`. Step-0 slice:
`.kilo/plans/1791972469955-mobile-step0-foundation.md`.

```bash
pnpm --filter @repo/mobile exec expo install --check
pnpm --filter @repo/mobile exec expo-doctor
pnpm --filter @repo/mobile start
```

Scheme: `mskool://`. API origin: `EXPO_PUBLIC_API_URL`, which Expo reads from
`apps/mobile/.env.local` (the root `.env` is a fallback; `.env.local` wins).
Dev builds are the project baseline; Expo Go is exploration only.

Local dev needs `apps/mobile/.env.local` (gitignored, per-machine) —
Expo loads env from the app directory, NOT the monorepo root, so bare
`expo start` fails loudly without it.

### Running on a real Android device

`EXPO_PUBLIC_API_URL` is inlined into the bundle by Metro, so it must be an
address the *device* can route to. `http://10.0.2.2:4000` is the Android
emulator's alias for the host machine and is unreachable from a phone — one
cause of "Couldn't reach the server" on a real device. The other is an address
that was valid earlier and is not any more (new DHCP lease, PC dropped off
Wi-Fi, USB tethering came up and replaced the LAN interface).

Two ways to reach the API; pick one and keep `.env.local` in step with it:

| How the device is connected | `EXPO_PUBLIC_API_URL` | Setup |
|---|---|---|
| USB cable or emulator (default) | `http://localhost:4000` | `adb reverse tcp:4000 tcp:4000` |
| Same Wi-Fi as the PC | `http://<PC's LAN IP>:4000` | none; verify with `ipconfig` |

`adb reverse` is per-connection state: it dies when the cable is unplugged, the
emulator reboots, or the adb server restarts — and a device that appears *after*
Metro started has no forward at all. Either case leaves the app on "Couldn't
reach the server" while Metro itself is perfectly healthy, which is why
`scripts/dev.mjs` (wrapped by `start`, `android`, `ios`) re-checks every five
seconds and re-adds whatever a device is missing. One `.env.local` then serves
the emulator and every authorised USB phone. The Wi-Fi value instead dies when
the lease changes; that one no script can fix.

```powershell
adb devices
adb reverse --list                 # when two devices are attached, pass -s <serial>

pnpm --filter @repo/api dev        # listens on 0.0.0.0:4000
pnpm --filter @repo/mobile start --clear   # --clear: env changes are cached
pnpm --filter @repo/mobile android         # expo run:android on the USB device
```

`--clear` matters: Metro caches the transformed env, so a reload alone keeps
the old URL. For an installed release/preview APK the value is baked in at
build time and cannot change at all — and release builds forbid cleartext HTTP
(no `usesCleartextTraffic` in `AndroidManifest.xml`), so a release APK can only
talk to `https://`. Use a dev build (`expo run:android`, EAS `development`
profile), or an https tunnel (add its origin to `CORS_ORIGIN`).

Fast triage, from the device itself — this tests the exact path the app uses.
With more than one device attached, add `-s <serial>` to every `adb` call:

```powershell
# USB / emulator over adb reverse (what `pnpm start` maintains):
adb -s emulator-5554 shell "(printf 'GET /api/auth/ok HTTP/1.0\r\n\r\n'; sleep 4) | nc -w 8 127.0.0.1 4000"
# Wi-Fi instead:
adb -s emulator-5554 shell "(printf 'GET /api/auth/ok HTTP/1.0\r\n\r\n'; sleep 4) | nc -w 8 192.168.0.101 4000"
# /api/auth/ok returns {"ok":true}
```

The `sleep` matters: without it `nc` closes the tunnel before the response
comes back and you get a false negative.

- `{"ok":true}` but the app still fails → the bundle holds an old URL. Metro was
  not started by the wrapper, or not restarted with `--clear`.
- Connection refused / timeout while Metro runs via `pnpm start` → the re-check
  runs every five seconds, so wait one beat; if it still fails, `adb devices`
  shows whether the device is still `device` (not `unauthorized`/`offline`).
- Connection refused with the adb path and no watcher running → start Metro
  through the wrapper, or run `node scripts/adb-reverse.mjs` once.
- `INVALID_ORIGIN` → a request carried a web-style `Origin`. Native requests
  send `expo-origin: mskool://` (already trusted); add the origin to
  `CORS_ORIGIN` in root `.env` only for browser/webview callers.
