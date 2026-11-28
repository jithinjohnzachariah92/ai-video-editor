import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { beforeEach, describe, expect, it } from "vitest";

import type { AgentUiEvent } from "@/server/agent/agentEvents";
import { createAgentRunner, NOT_ON_SUBSCRIPTION, type QueryFn } from "@/server/agent/agentRunner";
import { resolveApproval } from "@/server/agent/approvals";
import { readConversation } from "@/server/agent/conversationLog";
import { subscribe } from "@/server/agent/eventBus";
import { openDatabase } from "@/server/db/client";
import { latestSessionId } from "@/server/agent/sessionStore";
import { editConversation, type Conversation } from "@/server/agent/conversations";

const init = (source = "oauth", session = "sess-1") =>
  ({ type: "system", subtype: "init", session_id: session, model: "claude-opus-5-5", apiKeySource: source }) as unknown as SDKMessage;
const assistant = (content: unknown[]) =>
  ({ type: "assistant", parent_tool_use_id: null, session_id: "sess-1", message: { content } }) as unknown as SDKMessage;
const toolResult = (id: string, text: string) =>
  ({ type: "user", parent_tool_use_id: null, message: { content: [{ type: "tool_result", tool_use_id: id, content: text }] } }) as unknown as SDKMessage;
const result = () =>
  ({ type: "result", subtype: "success", is_error: false, duration_ms: 4200, num_turns: 3, result: "done" }) as unknown as SDKMessage;

describe("agent runner", () => {
  let project: string;
  let chat: Conversation;
  let calls: { prompt: string; options: Options }[];
  let db: ReturnType<typeof openDatabase>;

  beforeEach(() => {
    const home = mkdtempSync(join(tmpdir(), "studio-"));
    process.env.AVE_HOME = home;
    project = `p${Math.random().toString(36).slice(2)}`;
    chat = editConversation(project);
    calls = [];
    db = openDatabase(join(home, "studio.db"));
  });

  const runner = (script: (opts: Options) => AsyncGenerator<SDKMessage>) => {
    const queryFn: QueryFn = ({ prompt, options }) => {
      calls.push({ prompt, options });
      return script(options);
    };
    return createAgentRunner({ queryFn, getDb: () => db, repoRoot: () => "/repo", mediaHome: () => "/media" });
  };

  it("runs a turn, streams UI events, stores the session and history", async () => {
    const seen: AgentUiEvent[] = [];
    subscribe(project, (e) => seen.push(e));
    const r = runner(async function* () {
      yield init();
      yield assistant([{ type: "text", text: "Scanning your footage." }, { type: "tool_use", id: "t1", name: "Bash", input: { command: "bin/ave scan raw" } }]);
      yield toolResult("t1", "185 clips");
      yield result();
    });
    await r.sendMessage(chat, "make a reel");
    expect(seen.map((e) => e.kind).filter((k) => k !== "activity"))
      .toEqual(["user", "status", "session", "assistant_text", "tool_call", "tool_result", "turn_done", "status"]);
    expect(seen.filter((e) => e.kind === "activity").at(-1)).toMatchObject({ activity: null }); // cleared at the end
    expect(seen.find((e) => e.kind === "tool_call")).toMatchObject({ summary: "bin/ave scan raw" });
    expect(latestSessionId(db, chat)).toBe("sess-1");
    expect(readConversation(chat).map((e) => e.kind)).toEqual(["user", "session", "assistant_text", "tool_call", "tool_result", "turn_done"]);
  });

  it("passes the agent options: repo cwd, media dir, no API keys, pre-approved toolkit, resume", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-test";
    const r = runner(async function* () { yield init("oauth", "sess-9"); yield result(); });
    await r.sendMessage(chat, "first");
    await r.sendMessage(chat, "second");
    delete process.env.ANTHROPIC_API_KEY;
    const [first, second] = calls.map((c) => c.options);
    expect(first.cwd).toBe("/repo");
    expect(first.additionalDirectories).toEqual(["/media"]);
    expect(first.env?.ANTHROPIC_API_KEY).toBeUndefined();
    expect(first.env?.AVE_HOME).toBe(process.env.AVE_HOME);
    expect(first.allowedTools).toContain("Bash(bin/ave *)");
    expect(first.allowedTools).not.toContain("Read"); // bare names would bypass canUseTool
    expect(first.resume).toBeUndefined();
    expect(second.resume).toBe("sess-9");
  });

  it("stops before any work when the run isn't on the Claude subscription", async () => {
    const seen: AgentUiEvent[] = [];
    subscribe(project, (e) => seen.push(e));
    let continued = false;
    const r = runner(async function* () { yield init("ANTHROPIC_API_KEY"); continued = true; yield result(); });
    await r.sendMessage(chat, "go");
    expect(continued).toBe(false);
    const error = seen.find((e) => e.kind === "error");
    expect(error && "message" in error && error.message).toContain(NOT_ON_SUBSCRIPTION);
    expect(latestSessionId(db, chat)).toBeUndefined();
  });

  it("allows read-only tools without an approval card", async () => {
    const seen: AgentUiEvent[] = [];
    subscribe(project, (e) => seen.push(e));
    let decision: unknown;
    const r = runner(async function* (opts) {
      yield init();
      decision = await opts.canUseTool!("Read", { file_path: "CLAUDE.md" }, { signal: new AbortController().signal } as never);
      yield result();
    });
    await r.sendMessage(chat, "look");
    expect(decision).toMatchObject({ behavior: "allow" });
    expect(seen.some((e) => e.kind === "approval_request")).toBe(false);
  });

  it("asks the creator before a tool that isn't pre-approved, and honours the decision", async () => {
    const seen: AgentUiEvent[] = [];
    subscribe(project, (e) => {
      seen.push(e);
      if (e.kind === "approval_request") setTimeout(() => resolveApproval(project, e.id, { behavior: "deny", message: "not now" }), 5);
    });
    let decision: unknown;
    const r = runner(async function* (options) {
      yield init();
      decision = await options.canUseTool!("Write", { file_path: "/media/projects/x/storyboard.json" },
        { signal: new AbortController().signal, toolUseID: "u1", requestId: "q1" } as never);
      yield result();
    });
    await r.sendMessage(chat, "write the storyboard");
    expect(seen.find((e) => e.kind === "approval_request")).toMatchObject({ toolName: "Write", summary: "/media/projects/x/storyboard.json" });
    expect(seen.find((e) => e.kind === "approval_resolved")).toMatchObject({ behavior: "deny" });
    expect(decision).toEqual({ behavior: "deny", message: "not now" });
  });

  it("refuses a second message while busy, and can be stopped", async () => {
    let release!: () => void;
    const r = runner(async function* (options) {
      yield init();
      await new Promise<void>((resolve) => { release = resolve; options.abortController!.signal.addEventListener("abort", () => resolve()); });
      if (options.abortController!.signal.aborted) throw new Error("aborted");
      yield result();
    });
    const turn = r.sendMessage(chat, "long job");
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(r.isBusy(chat)).toBe(true);
    await expect(r.sendMessage(chat, "another")).rejects.toThrow(/already working/);
    expect(r.interrupt(chat)).toBe(true);
    await turn;
    expect(r.isBusy(chat)).toBe(false);
    expect(readConversation(chat).at(-1)).toMatchObject({ kind: "turn_done", ok: false, error: "Stopped." });
    release?.();
  });
});
