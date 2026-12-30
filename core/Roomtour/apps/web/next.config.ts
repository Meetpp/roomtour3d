import path from "node:path";
import { config as loadEnv } from "dotenv";
import type { NextConfig } from "next";

// The team rule is one .env at the root of the code repo, for both apps.
// Next.js only reads .env from its own folder, so load the root file here.
loadEnv({ path: path.resolve(__dirname, "../../.env") });

// The browser calls /api on the web app, and Next.js passes it to the API.
// Then the sign-in cookie works on localhost, on a phone and on the hosted link.
// The hosted browser calls the API at its own address, but Razorpay can send its reports to /api/billing/webhook.
// No API runs beside the hosted web app, so /api goes to that same address there.
const publicApi = process.env.NEXT_PUBLIC_API_URL ?? "";
const apiTarget = /^https?:\/\//.test(publicApi)
  ? publicApi.replace(/\/+$/, "")
  : (process.env.API_PROXY_TARGET ?? "http://localhost:8000");

const nextConfig: NextConfig = {
  // Next 16 blocks cross-origin dev requests. Without this, opening the dev
  // server on 127.0.0.1 instead of localhost breaks HMR and hydration, and
  // client effects never run.
  // DEV_ORIGINS adds more, for example your laptop's IP to test on a phone.
  allowedDevOrigins: ["127.0.0.1", ...(process.env.DEV_ORIGINS ?? "").split(",").filter(Boolean)],
  cacheComponents: true,
  partialPrefetching: true,
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL ?? "/api",
  },
  async headers() {
    return [
      {
        // The furniture and the materials almost never change, so a second visit does not ask for them again.
        // After a day the browser uses its copy and looks for a new one at the same time.
        source: "/3d/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=2592000" }],
      },
      {
        // Every page. The API sends its own headers for /api.
        source: "/((?!api/).*)",
        headers: [
          // No other site may show our pages in a frame and trick a person into a click.
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Only for the hosted site: on localhost it would force HTTPS on every other project.
          ...(process.env.NODE_ENV === "production"
            ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]
            : []),
        ],
      },
    ];
  },
  // The proxy below cuts a larger body, and then the upload hangs. A plan file has 50 MB or less,
  // and MAX_BODY_MB of the API is 55.
  // The proxy also stops an answer after 30 seconds, and the test on the page "Plan reading" can take 60.
  experimental: { proxyClientMaxBodySize: "55mb", proxyTimeout: 100_000 },
  // The old pages of "Add a plan". A saved link opens the first page, which has the upload.
  async redirects() {
    return ["/add", "/upload"].map((source) => ({ source, destination: "/", permanent: false }));
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${apiTarget}/:path*` }];
  },
  turbopack: {
    rules: {
      // Tailwind CSS v4 runs through this loader. Without it no style is applied.
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
