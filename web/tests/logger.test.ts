import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { KEPT_LOGS, MAX_LOG_BYTES, logFile, logger } from "@/server/logging/logger";

describe("logger", () => {
  beforeEach(() => {
    process.env.AVE_HOME = mkdtempSync(join(tmpdir(), "media-"));
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("writes timestamped lines with level and scope", () => {
    logger.info("agent reel", "✓ done in 78 s");
    logger.error("http", "request failed", new Error("boom"));
    const text = readFileSync(logFile(), "utf8");
    expect(text).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z INFO  \[agent reel\] ✓ done in 78 s$/m);
    expect(text).toMatch(/ERROR \[http\] request failed: boom/);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("[http] request failed: boom"));
  });

  it("rotates when the file is over the cap and keeps a bounded number", () => {
    const file = logFile();
    mkdirSync(join(file, ".."), { recursive: true });
    for (let round = 0; round < KEPT_LOGS + 2; round += 1) {
      writeFileSync(file, "x".repeat(MAX_LOG_BYTES + 1));
      logger.info("test", `round ${round}`);
    }
    expect(readFileSync(file, "utf8")).toBe(`${readFileSync(file, "utf8").split("\n")[0]}\n`);
    expect(readFileSync(file, "utf8")).toContain(`round ${KEPT_LOGS + 1}`);
    for (let i = 1; i < KEPT_LOGS; i += 1) expect(existsSync(`${file}.${i}`)).toBe(true);
    expect(existsSync(`${file}.${KEPT_LOGS}`)).toBe(false);
  });
});
