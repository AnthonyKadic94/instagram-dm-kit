import { readdirSync } from "node:fs";
import type { NextConfig } from "next";
import { changedFiles, online, readRelease } from "./src/lib/release.mjs";

// Which version this is, and whether the owner changed it (then an update may not overwrite it). See src/lib/update.ts.
const release = readRelease(process.cwd());

const nextConfig: NextConfig = {
  /* config options here */
  env: {
    APP_VERSION: release?.version ?? "",
    APP_VERSION_NAME: release?.name ?? "",
    APP_MIGRATIONS: readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort().join(),
    APP_CHANGED: release && changedFiles(process.cwd(), release, online).length ? "1" : "",
  },
  // Private dashboard: every page shows live data, so render per request.
  cacheComponents: false,
  // Menu pages are fetched ahead for a smooth swipe; after 3 minutes that copy is too old and is fetched again (useLoadAhead in nav.tsx).
  experimental: { staleTimes: { static: 180 } },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
