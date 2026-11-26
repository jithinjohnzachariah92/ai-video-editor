/**
 * A scripted stand-in for the Agent SDK, used only when STUDIO_SIMULATED_AGENT=1.
 * It exercises the whole UI path (steps, an approval, results) without signing in or using plan
 * usage, so the studio can be developed and demonstrated offline. It does not run any tools.
 */
import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";

import type { QueryFn } from "@/server/agent/agentRunner";

const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(timer); reject(new Error("aborted")); }, { once: true });
  });

const msg = (value: unknown) => value as SDKMessage;

export const simulatedQuery: QueryFn = ({ prompt, options }) => {
  const run = async function* (opts: Options): AsyncGenerator<SDKMessage> {
    const signal = opts.abortController?.signal;
    const session = opts.resume ?? `simulated-${Date.now()}`;
    yield msg({ type: "system", subtype: "init", session_id: session, model: "simulated", apiKeySource: "oauth" });
    await pause(400, signal);
    yield msg({ type: "assistant", parent_tool_use_id: null, session_id: session, message: { content: [
      { type: "text", text: `Simulated agent: you asked "${prompt.slice(0, 80)}". Scanning the footage first.` },
      { type: "tool_use", id: "sim-1", name: "Bash", input: { command: "bin/ave scan \"raw footage/lights\" --speech", description: "Scan the clips" } },
    ] } });
    await pause(800, signal);
    yield msg({ type: "user", parent_tool_use_id: null, message: { content: [{ type: "tool_result", tool_use_id: "sim-1", content: "185 clips, 41.2 min, 7 contact sheets" }] } });
    const decision = await opts.canUseTool!("Write", { file_path: "projects/demo/storyboard.json", content: "{ ...14 shots... }" },
      { signal: signal ?? new AbortController().signal, toolUseID: "sim-2", requestId: "sim-req", decisionReason: "Writes the storyboard" } as never);
    if (signal?.aborted) throw new Error("aborted"); // like the SDK: a stopped turn ends here
    yield msg({ type: "assistant", parent_tool_use_id: null, session_id: session, message: { content: [
      { type: "tool_use", id: "sim-2", name: "Write", input: { file_path: "projects/demo/storyboard.json" } },
    ] } });
    yield msg({ type: "user", parent_tool_use_id: null, message: { content: [{ type: "tool_result", tool_use_id: "sim-2",
      content: decision?.behavior === "allow" ? "File written" : "Permission denied", is_error: decision?.behavior !== "allow" }] } });
    yield msg({ type: "assistant", parent_tool_use_id: null, session_id: session, message: { content: [
      { type: "text", text: decision?.behavior === "allow"
        ? "Storyboard ready: 14 shots, 27 s. Reply \"Approved\" and I'll render it in 4K."
        : "OK, I won't write the storyboard. Tell me what to change." },
    ] } });
    yield msg({ type: "result", subtype: "success", is_error: false, duration_ms: 2600, num_turns: 3, result: "done" });
  };
  return run(options);
};
