import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": resolve(import.meta.dirname, "src") } },
  // UTC, so tests that format dates read the same on any machine
  test: { environment: "node", include: ["tests/**/*.test.ts"], env: { TZ: "UTC" } },
});
