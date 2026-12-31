/* global process, URL */ // next.config runs in Node.
import { schoolRewrites } from "./src/lib/sites/host-rewrites.mjs";

// Public site images are served from the public bucket's own address
// (ADR-063); next/image may only optimise hosts listed here.
const publicFiles = process.env.PUBLIC_FILES_BASE_URL
  ? new URL(process.env.PUBLIC_FILES_BASE_URL)
  : null;

// The browser calls this app's own origin and these rewrites pass it on to the
// API, so the session cookie stays first-party on every host.
const apiUrl = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/$/, "");

// Template pictures never change under the same name.
const pictureCache = [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=2592000" }];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Next's own gzip holds a streamed API answer until the last part is ready.
  // The host in front (Vercel) compresses, and streams while it does.
  compress: false,
  // Site pictures on this address go through the optimiser (components/sites/site-image.tsx).
  env: {
    NEXT_PUBLIC_FILES_BASE_URL: (process.env.PUBLIC_FILES_BASE_URL ?? "").replace(/\/$/, ""),
    // What the browser remembers between visits is dropped when a new build goes out (features/session/remembered.ts).
    NEXT_PUBLIC_BUILD: process.env.NODE_ENV === "production" ? String(Date.now()) : "dev",
  },
  allowedDevOrigins: ["192.168.0.105", "sheep-puppy-enlighten.ngrok-free.dev"],
  images: {
    // Every size of every picture is one paid resize, so few sizes, kept for a
    // month, and only from places we fill ourselves.
    deviceSizes: [640, 828, 1200, 1920],
    imageSizes: [96, 256, 384],
    minimumCacheTTL: 60 * 60 * 24 * 31,
    localPatterns: [{ pathname: "/sites/**" }, { pathname: "/site-templates/**" }],
    remotePatterns: [
      ...(publicFiles
        ? [
            {
              protocol: /** @type {"http" | "https"} */ (publicFiles.protocol.replace(":", "")),
              hostname: publicFiles.hostname,
              pathname: `${publicFiles.pathname.replace(/\/$/, "")}/**`,
            },
          ]
        : []),
    ],
  },
  async headers() {
    return [
      { source: "/sites/:school/:file(.*\\.(?:webp|png|jpg|jpeg|svg))", headers: pictureCache },
      { source: "/site-templates/:file*", headers: pictureCache },
    ];
  },
  async rewrites() {
    const api = [
      {
        source: "/api/:path*",
        destination: `${apiUrl}/api/:path*`,
      },
      {
        source: "/trpc/:path*",
        destination: `${apiUrl}/trpc/:path*`,
      },
      // Asked only while the API can't be reached (lib/connection.ts).
      { source: "/health", destination: `${apiUrl}/health` },
    ];
    return { beforeFiles: schoolRewrites(), afterFiles: api, fallback: [] };
  },
  // apps/api owns the database connection; this app never imports
  // @repo/db's client, only @repo/api's AppRouter *type* (zero runtime
  // import) for tRPC's end-to-end type inference.
};

export default nextConfig;
