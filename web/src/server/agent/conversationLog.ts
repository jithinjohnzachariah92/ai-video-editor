/**
 * A conversation's history, as UI events: projects/<name>/conversation.jsonl for the project chat and
 * projects/<name>/conversation.<scope>.jsonl for its other scopes (the YouTube chat).
 * Kept with the storyboard (a record of decisions), not in _working/. Tool results are already
 * truncated previews, so the file stays small.
 */
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { AgentUiEvent } from "@/server/agent/agentEvents";
import type { Conversation } from "@/server/agent/conversations";
import { paths } from "@/server/workspace/paths";

/** Events worth keeping in history (live-only signals like status are skipped). */
const PERSISTED = new Set<AgentUiEvent["kind"]>([
  "user", "assistant_text", "tool_call", "tool_result", "approval_request", "approval_resolved", "turn_done", "error", "session",
  "notice",
]);

export const conversationFile = ({ owner, scope }: Conversation): string =>
  join(paths().projects, owner, scope === "edit" ? "conversation.jsonl" : `conversation.${scope}.jsonl`);

export const appendConversation = (c: Conversation, event: AgentUiEvent): void => {
  if (!PERSISTED.has(event.kind)) return;
  const file = conversationFile(c);
  mkdirSync(join(file, ".."), { recursive: true });
  appendFileSync(file, `${JSON.stringify(event)}\n`, "utf8");
};

export const readConversation = (c: Conversation, limit = 500): AgentUiEvent[] => {
  let text: string;
  try {
    text = readFileSync(conversationFile(c), "utf8");
  } catch {
    return [];
  }
  const events = text.split("\n").flatMap((line): AgentUiEvent[] => {
    if (!line.trim()) return [];
    try {
      return [JSON.parse(line) as AgentUiEvent];
    } catch {
      return [];
    }
  });
  return events.slice(-limit);
};
