import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import type { AgentUiEvent } from "@/server/agent/agentEvents";
import { subscribe } from "@/server/agent/eventBus";
import { changedTopics, fingerprint, watchProject } from "@/server/events/projectWatcher";
import { IDEAS_SPACE } from "@/server/workspace/projectNames";

const write = (file: string, data: string) => {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, data);
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("project watcher", () => {
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "media-"));
    process.env.AVE_HOME = home;
    write(join(home, "projects/lights/storyboard.json"), "{}");
  });

  it("names exactly the topics whose files changed", async () => {
    const before = await fingerprint("lights");
    expect(changedTopics(before, await fingerprint("lights"))).toEqual([]);
    write(join(home, "projects/lights/renders/r1.manifest.json"), "{}");
    write(join(home, "projects/lights/shorts_proposals.json"), "{}");
    expect(changedTopics(before, await fingerprint("lights")).sort()).toEqual(["proposals", "renders"]);
  });

  it("sees a linked short appear and render (other projects)", async () => {
    const before = await fingerprint("lights");
    write(join(home, "projects/lights__reel/storyboard.json"), "{\"parent\": \"lights\"}");
    const middle = await fingerprint("lights");
    expect(changedTopics(before, middle)).toEqual(["projects"]);
    write(join(home, "projects/lights__reel/renders/r1.manifest.json"), "{}");
    expect(changedTopics(middle, await fingerprint("lights"))).toEqual(["projects"]);
  });

  it("watches ideas for the Ideas space, not project files", async () => {
    const before = await fingerprint(IDEAS_SPACE);
    expect(Object.keys(before).sort()).toEqual(["ideas", "projects"]);
    write(join(home, "projects/_ideas/ideas.json"), "{}");
    expect(changedTopics(before, await fingerprint(IDEAS_SPACE))).toEqual(["ideas"]);
  });

  it("publishes `changed` once per change while someone listens, then stops", async () => {
    const seen: AgentUiEvent[] = [];
    const { unsubscribe } = subscribe("lights", (e) => seen.push(e));
    await watchProject("lights");
    await sleep(1300);
    expect(seen.filter((e) => e.kind === "changed")).toEqual([]);          // connecting changes nothing
    write(join(home, "projects/lights/storyboard.json"), "{\"shots\": []}");
    await sleep(1300);
    const changed = seen.filter((e) => e.kind === "changed");
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatchObject({ topics: ["storyboard"] });
    unsubscribe();
    await sleep(1200);
    write(join(home, "projects/lights/storyboard.json"), "{\"shots\": [1]}");
    await sleep(1200);
    expect(seen.filter((e) => e.kind === "changed")).toHaveLength(1);       // stopped with the last listener
  }, 10_000);
});
