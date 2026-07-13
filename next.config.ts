import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pin the workspace root. Without this, Turbopack walks up and can select a
  // stray lockfile outside the project as the root.
  turbopack: {
    root: path.join(__dirname),
  },
};

export default nextConfig;
