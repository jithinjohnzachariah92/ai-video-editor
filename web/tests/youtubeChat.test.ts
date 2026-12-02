import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { beforeEach, describe, expect, it } from "vitest";

import type { AgentUiEvent } from "@/server/agent/agentEvents";
import { scopeProfile } from "@/server/agent/agentEnvironment";
import { createAgentRunner, type QueryFn } from "@/server/agent/agentRunner";
import { resolveApproval, waitingScopes } from "@/server/agent/approvals";
import { readConversation } from "@/server/agent/conversationLog";
import { conversation, conversationKey, editConversation, scopePath } from "@/server/agent/conversations";
import { audienceCount, listenerCount, subscribe } from "@/server/agent/eventBus";
import { latestSessionId } from "@/server/agent/sessionStore";
import { latestTurn } from "@/server/agent/turnStore";
import { studioToolIds } from "@/server/agent/studioTools";
import { youtubeToolHandlers } from "@/server/agent/youtubeTools";
import { openDatabase } from "@/server/db/client";
import { nextCheckMs, processingFrom } from "@/server/youtube/processing";
import { createUploader } from "@/server/youtube/uploader";
import { createUpload, finishUpload, getUpload, unsettledProcessing, updateUpload } from "@/server/youtube/uploadStore";
import type { ToolkitRunner } from "@/server/youtube/packageFiles";
import { youTubeAction } from "@/lib/projectStage";
import { uploadPhase } from "@/lib/uploadView";
import { fakeGoogle } from "./fakeGoogle";

const init = (session: string) =>
  ({ type: "system", subtype: "init", session_id: session, model: "m", apiKeySource: "oauth" }) as unknown as SDKMessage;
const result = { type: "result", subtype: "success", is_error: false, duration_ms: 1000, num_turns: 1, result: "ok" } as unknown as SDKMessage;

describe("conversations", () => {
  it("keys the project chat as the project and other scopes apart", () => {
    expect(conversationKey(editConversation("vlog"))).toBe("vlog");
    expect(conversationKey(conversation("vlog", "youtube"))).toBe("vlog#youtube");
    expect(scopePath(conversation("vlog", "youtube"))).toBe("/projects/vlog/youtube");
    expect(scopePath(editConversation("_ideas"))).toBe("/ideas");
  });

  it("validates scopes and keeps the Ideas space to its one chat", () => {
    expect(() => conversation("vlog", "billing")).toThrow(/isn't a conversation scope/);
    expect(() => conversation("_ideas", "youtube")).toThrow();
    expect(() => conversation("../etc", "youtube")).toThrow();
    expect(conversation("_ideas")).toEqual({ owner: "_ideas", scope: "edit" });
  });
});

describe("the YouTube chat's limits", () => {
  it("has only its studio tools pre-approved and can't edit files or render", () => {
    const yt = scopeProfile(conversation("vlog", "youtube"));
    expect(yt.allowedTools).toEqual(studioToolIds(conversation("vlog", "youtube")).filter((t) => t !== "mcp__studio__start_experiment"));
    expect(studioToolIds(conversation("vlog", "youtube"))).toContain("mcp__studio__start_experiment"); // offered, but asks first
    expect(yt.allowedTools).toEqual(expect.arrayContaining(["mcp__studio__save_package", "mcp__studio__channel_insights"]));
    expect(yt.allowedTools.some((t) => t.startsWith("Bash"))).toBe(false);
    expect(yt.disallowedTools).toEqual(expect.arrayContaining(["Write", "Edit", "Bash(bin/ave render *)"]));
    expect(Object.keys(yt.mcpServers ?? {})).toEqual(["studio"]);
    expect(yt.context).toContain("YouTube chat");
    expect(yt.context).toContain("channel_insights");
    const edit = scopeProfile(editConversation("vlog"));
    expect(edit.allowedTools).toEqual(expect.arrayContaining(["Bash(bin/ave *)", "Bash(./bin/ave *)", "mcp__studio__video_report"]));
    expect(edit.allowedTools).not.toContain("mcp__studio__save_package"); // packaging stays in the YouTube chat
    expect(edit.context).toContain("has its own chat on the video's YouTube page");
    const ideas = studioToolIds(editConversation("_ideas"));
    expect(ideas).toContain("mcp__studio__niche_research");
    expect(ideas).toEqual(expect.arrayContaining(["mcp__studio__declare_traits", "mcp__studio__past_thumbnails"])); // on past videos only
    expect(ideas).not.toContain("mcp__studio__save_sound_plan");
  });
});

describe("two chats per project", () => {
  let db: ReturnType<typeof openDatabase>;
  let project: string;
  beforeEach(() => {
    const home = mkdtempSync(join(tmpdir(), "media-"));
    process.env.AVE_HOME = home;
    db = openDatabase(join(home, "studio.db"));
    project = `p${Math.random().toString(36).slice(2)}`;
  });

  it("keeps history, sessions, turns and options apart, and both can work at once", async () => {
    const calls: Options[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const queryFn: QueryFn = ({ options }) => (async function* () {
      calls.push(options);
      const youtube = Boolean(options.disallowedTools?.includes("Write")); // only the YouTube chat is denied edits
      yield init(youtube ? "yt-session" : "edit-session");
      if (!youtube) await gate; // the project chat is still working...
      yield result;
    })();
    const runner = createAgentRunner({ queryFn, getDb: () => db, repoRoot: () => "/r", mediaHome: () => "/m" });
    const edit = editConversation(project);
    const yt = conversation(project, "youtube");
    const editTurn = runner.sendMessage(edit, "render it");
    await runner.sendMessage(yt, "prepare the package"); // ...while the YouTube chat finishes a turn
    expect(runner.isBusy(edit)).toBe(true);
    expect(runner.isBusy(yt)).toBe(false);
    expect(runner.isProjectBusy(project)).toBe(true);
    release();
    await editTurn;
    expect(latestSessionId(db, edit)).toBe("edit-session");
    expect(latestSessionId(db, yt)).toBe("yt-session");
    expect(latestTurn(db, yt)?.prompt).toBe("prepare the package");
    expect(latestTurn(db, edit)?.prompt).toBe("render it");
    expect(readConversation(yt).find((e) => e.kind === "user")).toMatchObject({ text: "prepare the package" });
    expect(readConversation(edit).filter((e) => e.kind === "user").map((e) => (e as { text: string }).text)).toEqual(["render it"]);
    expect(calls.every((o) => Object.keys(o.mcpServers ?? {}).includes("studio"))).toBe(true);
  });

  it("tells every page of the project when the YouTube chat waits for an answer", async () => {
    const projectEvents: AgentUiEvent[] = [];
    const ytEvents: AgentUiEvent[] = [];
    subscribe(project, (e) => projectEvents.push(e));
    subscribe(`${project}#youtube`, (e) => ytEvents.push(e));
    const queryFn: QueryFn = ({ options }) => (async function* () {
      yield init("s");
      await options.canUseTool!("WebSearch", { query: "london lights" }, { signal: new AbortController().signal, toolUseID: "t1" } as never);
      yield result;
    })();
    const runner = createAgentRunner({ queryFn, getDb: () => db, repoRoot: () => "/r", mediaHome: () => "/m" });
    const turn = runner.sendMessage(conversation(project, "youtube"), "research keywords");
    await new Promise((r) => setTimeout(r, 20));
    expect(waitingScopes(project)).toEqual(["youtube"]);
    expect(projectEvents.filter((e) => e.kind === "attention").at(-1)).toMatchObject({ waiting: ["youtube"] });
    const request = ytEvents.find((e) => e.kind === "approval_request") as Extract<AgentUiEvent, { kind: "approval_request" }>;
    expect(projectEvents.some((e) => e.kind === "approval_request")).toBe(false); // the request itself stays in its chat
    expect(resolveApproval(project, request.id, { behavior: "allow" })).toBe(false); // not the project chat's to answer
    expect(resolveApproval(`${project}#youtube`, request.id, { behavior: "allow" })).toBe(true);
    await turn;
    expect(waitingScopes(project)).toEqual([]);
    expect(projectEvents.filter((e) => e.kind === "attention").at(-1)).toMatchObject({ waiting: [] });
  });

  it("doesn't count another scope's page as someone reading the chat", () => {
    const own = subscribe(project, () => {});
    const passive = subscribe(project, () => {}, { passive: true });
    expect(listenerCount(project)).toBe(1);
    expect(audienceCount(project)).toBe(2);
    own.unsubscribe();
    expect(listenerCount(project)).toBe(0);
    expect(audienceCount(project)).toBe(1); // the watcher keeps running for the YouTube page
    passive.unsubscribe();
  });
});

describe("the YouTube chat's tools", () => {
  let home: string;
  let calls: { args: string[]; stdin?: string }[];
  const run: ToolkitRunner = async (args, stdin) => {
    calls.push({ args, stdin });
    if (args[0] === "thumbnails") {
      writeFileSync(join(home, "projects/vlog/thumbnails/thumb_3.jpg"), "x");
      return { code: 0, stdout: "", stderr: "" };
    }
    const pkg = JSON.parse(stdin ?? "{}") as { title?: string };
    if ((pkg.title ?? "").length > 100) return { code: 1, stdout: "", stderr: "can't save:\n- the title is 120 characters; YouTube allows 100" };
    writeFileSync(join(home, "projects/vlog/package.json"), stdin ?? "");
    return { code: 0, stdout: "", stderr: "" };
  };
  const base = { title: "London lights", description: "d", tags: ["london"], category: "19", language: "en-GB", made_for_kids: false, synthetic_media: false };

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "media-"));
    process.env.AVE_HOME = home;
    mkdirSync(join(home, "projects/vlog/thumbnails"), { recursive: true });
    writeFileSync(join(home, "projects/vlog/thumbnails/thumb_1.jpg"), "x");
    writeFileSync(join(home, "projects/vlog/thumbnails/thumb_2.jpg"), "x");
    calls = [];
  });

  const saved: Record<string, string>[] = [];
  const tools = (runId: string | null = "r7") => youtubeToolHandlers("vlog", { run, currentRenderId: async () => runId, saveTraits: (_p, t) => { saved.push(t); } });

  it("saves through the toolkit for the current render, whatever the agent thinks", async () => {
    const out = await tools().save_package({ ...base, thumbnail: "thumbnails/thumb_1.jpg" });
    expect(out.isError).toBeUndefined();
    expect(calls[0].args).toEqual(["package", "vlog", "--file", "-"]);
    expect(JSON.parse(calls[0].stdin!)).toMatchObject({ for_render: "r7", thumbnail: "thumbnails/thumb_1.jpg" });
  });

  it("reports the toolkit's problems instead of saving, and refuses without a render", async () => {
    const out = await tools().save_package({ ...base, title: "x".repeat(120) });
    expect(out).toMatchObject({ isError: true });
    expect(out.content[0].text).toContain("YouTube allows 100");
    expect(await tools(null).save_package(base)).toMatchObject({ isError: true });
  });

  it("chooses only an existing thumbnail, keeping the rest of the package", async () => {
    await tools().save_package({ ...base, thumbnail: "thumbnails/thumb_1.jpg" });
    expect(await tools().choose_thumbnail({ thumbnail: "thumbnails/thumb_9.jpg" })).toMatchObject({ isError: true });
    await tools().choose_thumbnail({ thumbnail: "thumbnails/thumb_2.jpg" });
    expect(JSON.parse(calls.at(-1)!.stdin!)).toMatchObject({ title: "London lights", thumbnail: "thumbnails/thumb_2.jpg", for_render: "r7" });
  });

  it("makes thumbnails from moments with toolkit arguments, never a shell line", async () => {
    const out = await tools().make_thumbnails({ moments: [{ seconds: 12.5 }, { seconds: 48, text: "ONE: DAY", position: "top" }] });
    expect(calls[0].args).toEqual(["thumbnails", "vlog", "--at", "12.5", "--at", "48:ONE  DAY:top"]);
    expect(out.content[0].text).toContain("thumbnails/thumb_3.jpg");
    expect(await tools().make_thumbnails({ moments: [] })).toMatchObject({ isError: true });
  });
});

describe("YouTube processing", () => {
  it("reads YouTube's answer as the studio's state", () => {
    expect(processingFrom({ status: { uploadStatus: "uploaded" }, processingDetails: { processingStatus: "processing",
      processingProgress: { partsTotal: "1000", partsProcessed: "250", timeLeftMs: "180000" } } }))
      .toEqual({ state: "processing", percent: 25, timeLeftMs: 180000, reason: null });
    expect(processingFrom({ status: { uploadStatus: "processed" }, processingDetails: { processingStatus: "succeeded" } }).state).toBe("ready");
    expect(processingFrom({ status: { uploadStatus: "rejected", rejectionReason: "duplicate" } }))
      .toMatchObject({ state: "rejected", reason: expect.stringContaining("duplicate") });
    expect(processingFrom({ status: { uploadStatus: "failed", failureReason: "codec" } })).toMatchObject({ state: "failed" });
    expect(processingFrom(null).state).toBe("gone");
    expect(processingFrom({ status: { uploadStatus: "uploaded" } })).toMatchObject({ state: "processing", percent: null });
  });

  it("asks often at first, then rarely, then stops after a day", () => {
    expect(nextCheckMs(60_000)).toBe(30_000);
    expect(nextCheckMs(3600_000)).toBe(180_000);
    expect(nextCheckMs(5 * 3600_000)).toBe(1_800_000);
    expect(nextCheckMs(25 * 3600_000)).toBeNull();
  });

  it("says where an upload stands on the projects page", () => {
    expect(uploadPhase({ status: "done", processing: "processing" })).toBe("processing");
    expect(youTubeAction("uploaded", { status: "done", bytesSent: 1, totalBytes: 1, processing: "processing", processingPercent: 40 }))
      .toEqual({ label: "Processing on YouTube 40%", tone: "busy" });
    expect(youTubeAction("uploaded", { status: "done", bytesSent: 1, totalBytes: 1, processing: "rejected" })?.label).toBe("YouTube problem");
  });

  describe("following an upload", () => {
    let db: ReturnType<typeof openDatabase>;
    let video: string;
    beforeEach(() => {
      const home = mkdtempSync(join(tmpdir(), "media-"));
      process.env.AVE_HOME = home;
      db = openDatabase(join(home, "studio.db"));
      video = join(home, "v.mp4");
      writeFileSync(video, Buffer.alloc(3000, 7));
    });
    const meta = { snippet: { title: "T" }, status: { privacyStatus: "private" }, thumbnail: null, for_render: "r1" };
    const uploaderWith = (fetchFn: Parameters<typeof createUploader>[0]["fetchFn"], notices: string[], changes: string[]) =>
      createUploader({
        getDb: () => db, token: async () => "at", fetchFn, notice: (_p, n) => notices.push(`${n.tone}: ${n.text}`),
        projectOf: () => "vlog", chunkBytes: 1024, sleep: async () => {}, changed: (p) => changes.push(p), retryDelaysMs: [1],
      });

    it("follows processing after the upload until YouTube says it's ready, announcing each change", async () => {
      const google = fakeGoogle();
      google.state.processing = [
        { status: { uploadStatus: "uploaded" } },
        { status: { uploadStatus: "uploaded" }, processingDetails: { processingStatus: "processing", processingProgress: { partsTotal: 4, partsProcessed: 2, timeLeftMs: 60000 } } },
        { status: { uploadStatus: "processed" }, processingDetails: { processingStatus: "succeeded" } },
      ];
      const notices: string[] = [];
      const changes: string[] = [];
      const up = uploaderWith(google.fetchFn, notices, changes);
      const id = createUpload(db, "vlog", "r1", video, 3000, meta);
      await up.retry(id);
      await up.processingIdle();
      expect(getUpload(db, id)).toMatchObject({ status: "done", processing: "ready", processingPercent: 100, youtubeId: "vid123" });
      expect(google.state.processingChecks).toBe(3);
      expect(changes.length).toBeGreaterThanOrEqual(5); // bytes sent, done, three processing answers
      expect(notices.at(-1)).toMatch(/^ok: YouTube finished processing/);
      expect(unsettledProcessing(db)).toEqual([]);
    });

    it("tells the creator YouTube's reason, and stops asking on a request problem", async () => {
      const google = fakeGoogle();
      google.state.processing = [{ status: { uploadStatus: "rejected", rejectionReason: "duplicate" } }];
      const notices: string[] = [];
      const up = uploaderWith(google.fetchFn, notices, []);
      const id = createUpload(db, "vlog", "r1", video, 3000, meta);
      await up.retry(id);
      await up.processingIdle();
      expect(getUpload(db, id)).toMatchObject({ processing: "rejected" });
      expect(notices.at(-1)).toMatch(/^warn: YouTube rejected the video: rejected as a duplicate/);

      const id2 = createUpload(db, "vlog", "r2", video, 3000, meta);
      finishUpload(db, id2, { status: "done", youtubeId: "vid9", processing: "pending" });
      google.state.processing = [new Response(JSON.stringify({ error: { message: "forbidden" } }), { status: 403 })];
      await up.followProcessing(id2);
      expect(getUpload(db, id2)).toMatchObject({ processing: "pending", processingReason: expect.stringContaining("forbidden") });
      expect(uploadPhase(getUpload(db, id2)!)).toBe("unchecked"); // not "processing" forever
      expect(youTubeAction("uploaded", { ...getUpload(db, id2)!, processingPercent: null })?.label).toBe("On YouTube (not checked)");

      // after reconnecting, the studio asks again (and the old reason goes)
      expect(up.followUnsettled()).toBe(1);
      await up.processingIdle();
      expect(getUpload(db, id2)).toMatchObject({ processing: "ready", processingReason: null });
    });

    it("picks up videos still processing after a restart", async () => {
      const google = fakeGoogle();
      const id = createUpload(db, "vlog", "r1", video, 3000, meta);
      finishUpload(db, id, { status: "done", youtubeId: "vid123" });
      updateUpload(db, id, { processing: null }); // uploaded before processing was followed
      const up = uploaderWith(google.fetchFn, [], []);
      up.resumeUnfinished();
      await up.processingIdle();
      expect(getUpload(db, id)?.processing).toBe("ready");
    });
  });
});
