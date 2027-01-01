/* global process */ // next.config runs in Node.

// The browser calls this app's own address and these rewrites pass it on to the
// API, so the sign-in cookie belongs to this address alone (as in apps/web).
const apiUrl = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/$/, "");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Next's own gzip holds a streamed API answer until the last part is ready.
  compress: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
  async rewrites() {
    return [
      { source: "/api/auth/:path*", destination: `${apiUrl}/api/auth/:path*` },
      { source: "/trpc/:path*", destination: `${apiUrl}/trpc/:path*` },
    ];
  },
};

export default nextConfig;
