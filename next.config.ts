import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    // A stray lockfile in the user's home directory otherwise confuses
    // Next's workspace-root inference.
    root: __dirname,
  },
};

export default nextConfig;
