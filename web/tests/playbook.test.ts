import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { studioContext } from "@/server/agent/agentEnvironment";
import { PLAYBOOK_MAX_CHARS, playbookContext } from "@/server/agent/playbook";
import { IDEAS_SPACE } from "@/server/workspace/projectNames";

describe("playbook in the agent's instructions", () => {
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "media-"));
    process.env.AVE_HOME = home;
  });

  it("is empty without a playbook", () => {
    expect(playbookContext()).toBe("");
    expect(studioContext({ owner: "reel", scope: "edit" })).not.toContain("Creator's playbook");
  });

  it("includes every file, without the template comments, in projects and the Ideas space", () => {
    mkdirSync(join(home, "playbook"));
    writeFileSync(join(home, "playbook", "house_style.md"), "# House\n<!-- how to use -->\n- Every export is 4K.");
    writeFileSync(join(home, "playbook", "shorts.md"), "# Shorts\n- 30 s by default.");
    const context = playbookContext();
    expect(context).toContain("--- house_style.md ---");
    expect(context).toContain("- 30 s by default.");
    expect(context).not.toContain("how to use");
    expect(studioContext({ owner: "reel", scope: "edit" })).toContain("Every export is 4K.");
    expect(studioContext({ owner: IDEAS_SPACE, scope: "edit" })).toContain("30 s by default");
  });

  it("is capped so a runaway file can't crowd out the context", () => {
    mkdirSync(join(home, "playbook"));
    writeFileSync(join(home, "playbook", "long_form.md"), `- ${"x".repeat(PLAYBOOK_MAX_CHARS * 2)}`);
    const context = playbookContext();
    expect(context.length).toBeLessThan(PLAYBOOK_MAX_CHARS + 500);
    expect(context).toContain("truncated");
  });
});
