import type { NextConfig } from "next";

// Local-only app: better-sqlite3 is a native module, so keep it out of the server bundle.
const nextConfig: NextConfig = {
  serverExternalPackages: ["better-sqlite3"],
  // the YouTube account page moved from /youtube (old bookmarks and tabs still land on it)
  redirects: async () => [{ source: "/youtube", destination: "/account/youtube", permanent: true }],
};

export default nextConfig;
