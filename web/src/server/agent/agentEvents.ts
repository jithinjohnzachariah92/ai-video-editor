/**
 * Events the UI shows for an agent conversation, and the conversion from Agent SDK messages.
 *
 * The SDK emits many message types; the studio keeps the ones a creator needs to follow the work:
 * what was said, which tools ran (with a one-line summary), approvals, and how each turn ended.
 * Conversion is pure so it can be tested without running an agent.
 */
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";

import type { RunSummary } from "@/lib/runSummary";
import type { Scope } from "@/server/agent/conversations";

interface Base {
  at: string;
}

/**
 * What the agent is doing right now, owned by the server (see agentActivity.ts). `elapsedSeconds` is
 * computed on the server when sent, so the browser never compares its clock with the server's.
 */
export interface AgentActivity {
  phase: "thinking" | "tool" | "approval" | "background" | "retrying";
  label: string;
  elapsedSeconds: number;
}

/** A studio message in the conversation (not from the agent), optionally with one action. */
export interface Notice {
  tone: "info" | "ok" | "warn";
  text: string;
  /** A button that sends `message` to the agent. */
  action?: { label: string; message: string };
}

export type AgentUiEvent = Base & (
  /** `source: "studio"` = sent by the studio on the creator's behalf (Resume, render finished). */
  | { kind: "user"; text: string; source?: "studio" }
  | { kind: "assistant_text"; text: string }
  | { kind: "tool_call"; id: string; name: string; summary: string }
  | { kind: "tool_result"; id: string; ok: boolean; preview: string }
  | { kind: "approval_request"; id: string; toolName: string; summary: string; detail: string; reason?: string }
  /** `by: "ended"`: the run ended or was stopped before the creator answered (absent in older logs = the creator). */
  | { kind: "approval_resolved"; id: string; behavior: "allow" | "deny"; by?: "creator" | "ended" }
  | { kind: "session"; sessionId: string; model: string; credential: string }
  | { kind: "turn_done"; ok: boolean; seconds: number; turns: number; error?: string }
  | { kind: "status"; busy: boolean }
  /** Files a page shows changed on disk (see server/events/projectWatcher.ts): re-render those parts. */
  | { kind: "changed"; topics: string[] }
  | { kind: "error"; message: string }
  /** The newest toolkit run, summarised and liveness-checked on the server. */
  | { kind: "run"; summary: RunSummary | null }
  | { kind: "activity"; activity: AgentActivity | null }
  /** Which of the project's conversations wait for the creator's answer (sent to every scope's page). */
  | { kind: "attention"; waiting: Scope[] }
  /** The project's newest upload changed (bytes sent, done, YouTube processing): re-read it. */
  | { kind: "upload" }
  | ({ kind: "notice" } & Notice)
);

export const now = (): string => new Date().toISOString();

const PREVIEW_CHARS = 400;

const truncate = (text: string, max = PREVIEW_CHARS): string =>
  text.length > max ? `${text.slice(0, max)}…` : text;

/** One-line, human-readable description of a tool call. */
export const summarizeToolInput = (name: string, input: Record<string, unknown>): string => {
  const pick = (key: string) => (typeof input[key] === "string" ? (input[key] as string) : undefined);
  switch (name) {
    case "Bash":
      return pick("description") ? `${pick("description")}: ${pick("command")}` : pick("command") ?? "shell command";
    case "Read":
    case "Write":
    case "Edit":
    case "NotebookEdit":
      return pick("file_path") ?? name;
    case "Glob":
    case "Grep":
      return pick("pattern") ?? name;
    case "WebSearch":
      return pick("query") ?? name;
    case "WebFetch":
      return pick("url") ?? name;
    default:
      return truncate(JSON.stringify(input), 160);
  }
};

const textOfToolResult = (content: unknown): string => {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (part && typeof part === "object" && "text" in part ? String((part as { text: unknown }).text) : ""))
      .join("\n");
  }
  return "";
};

/**
 * Credential sources that mean the run is NOT on the creator's Claude subscription.
 * "oauth" is the claude.ai login; "none" can appear before authentication completes.
 */
const API_BILLED_SOURCES = new Set(["ANTHROPIC_API_KEY", "apiKeyHelper", "/login managed key", "user", "project", "org", "temporary"]);

export const isSubscriptionCredential = (apiKeySource: string): boolean => !API_BILLED_SOURCES.has(apiKeySource);

/** Convert one SDK message into zero or more UI events. */
export const toUiEvents = (message: SDKMessage, at: string = now()): AgentUiEvent[] => {
  switch (message.type) {
    case "system":
      if (message.subtype === "init") {
        return [{ at, kind: "session", sessionId: message.session_id, model: message.model, credential: message.apiKeySource }];
      }
      return [];
    case "assistant": {
      if (message.parent_tool_use_id) return []; // sub-agent chatter: keep the main thread readable
      const events: AgentUiEvent[] = [];
      for (const block of message.message.content) {
        if (block.type === "text" && block.text.trim()) events.push({ at, kind: "assistant_text", text: block.text });
        if (block.type === "tool_use") {
          const input = (block.input ?? {}) as Record<string, unknown>;
          events.push({ at, kind: "tool_call", id: block.id, name: block.name, summary: summarizeToolInput(block.name, input) });
        }
      }
      return events;
    }
    case "user": {
      if (message.parent_tool_use_id) return [];
      const content = message.message.content;
      if (!Array.isArray(content)) return [];
      return content.flatMap((block): AgentUiEvent[] => {
        if (typeof block === "object" && block.type === "tool_result") {
          return [{ at, kind: "tool_result", id: block.tool_use_id, ok: !block.is_error, preview: truncate(textOfToolResult(block.content)) }];
        }
        return [];
      });
    }
    case "result":
      return [{
        at,
        kind: "turn_done",
        ok: message.subtype === "success" && !message.is_error,
        seconds: Math.round(message.duration_ms / 100) / 10,
        turns: message.num_turns,
        error: message.subtype === "success" ? undefined : message.subtype.replaceAll("_", " "),
      }];
    default:
      return [];
  }
};
