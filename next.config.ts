import type { NextConfig } from "next";

// Cache Components is off on purpose: every page and API route here reads live
// state (SQLite, in-memory mock runs, SSE), so nothing benefits from prerendering.
const nextConfig: NextConfig = {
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
