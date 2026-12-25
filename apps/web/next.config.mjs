/* global process, URL */ // next.config runs in Node.

// Public site images are served from the public bucket's own address
// (ADR-063); next/image may only optimise hosts listed here.
const publicFiles = process.env.PUBLIC_FILES_BASE_URL
  ? new URL(process.env.PUBLIC_FILES_BASE_URL)
  : null;

// The browser calls this app's own origin and these rewrites pass it on to the
// API, so the session cookie stays first-party on every host.
const apiUrl = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/$/, "");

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
    remotePatterns: [
      // Project cards may embed YouTube thumbnails (public sites, ADR-041).
      { protocol: "https", hostname: "img.youtube.com" },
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
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${apiUrl}/api/:path*`,
      },
      {
        source: "/trpc/:path*",
        destination: `${apiUrl}/trpc/:path*`,
      },
    ];
  },
  // apps/api owns the database connection; this app never imports
  // @repo/db's client, only @repo/api's AppRouter *type* (zero runtime
  // import) for tRPC's end-to-end type inference.
};

export default nextConfig;
