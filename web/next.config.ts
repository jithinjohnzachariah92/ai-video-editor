import type { NextConfig } from "next";

// Local-only app: better-sqlite3 is a native module, so keep it out of the server bundle.
const nextConfig: NextConfig = {
  serverExternalPackages: ["better-sqlite3"],
};

export default nextConfig;
