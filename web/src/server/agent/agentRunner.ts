/**
 * Runs the video agent for a project with the Claude Agent SDK and turns its work into UI events.
 *
 * One turn per creator message, resumed into the project's SDK session so context carries over.
 * The same agent as the terminal: cwd = repo (CLAUDE.md + docs/agent/ load as project settings),
 * the media workspace added as a directory, API-key variables removed (see agentEnvironment.ts).
 * The first SDK message reports where credentials came from; anything other than the claude.ai
 * login stops the turn before any work happens.
 */
import { query as sdkQuery, type CanUseTool, type Options, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";

import { now, isSubscriptionCredential, summarizeToolInput, toUiEvents, type AgentUiEvent } from "@/server/agent/agentEvents";
import { logAgentEvent } from "@/server/agent/agentLog";
import { agentEnv, PRE_APPROVED_COMMANDS, READ_ONLY_TOOLS, studioContext } from "@/server/agent/agentEnvironment";
import { requestApproval } from "@/server/agent/approvals";
import { appendConversation } from "@/server/agent/conversationLog";
import { publish } from "@/server/agent/eventBus";
import { ensureConversationOwner, latestSessionId, recordSession } from "@/server/agent/sessionStore";
import { getDb, type StudioDb } from "@/server/db/client";
import { mediaHome, repoRoot } from "@/server/workspace/paths";
import { simulatedQuery } from "@/server/agent/simulatedAgent";

export type QueryFn = (params: { prompt: string; options: Options }) => AsyncIterable<SDKMessage>;

export interface RunnerDeps {
  queryFn: QueryFn;
  getDb: () => StudioDb;
  repoRoot: () => string;
  mediaHome: () => string;
}

export class AgentBusyError extends Error {
  constructor(project: string) {
    super(`The agent is already working on "${project}". Wait for it to finish or stop it first.`);
  }
}

const DETAIL_CHARS = 2000;

export const NOT_ON_SUBSCRIPTION =
  "Stopped: this run would bill API credits instead of your Claude subscription. Run `claude auth login` " +
  "and sign in with your Claude account, then try again.";

export const createAgentRunner = (deps: RunnerDeps) => {
  const active = new Map<string, AbortController>();

  const emit = (project: string, event: AgentUiEvent) => {
    appendConversation(project, event);
    publish(project, event);
    logAgentEvent(project, event);
  };

  const permissionPrompt = (project: string): CanUseTool => async (toolName, input, options) => {
    if (READ_ONLY_TOOLS.has(toolName)) return { behavior: "allow", updatedInput: input };
    const { id, decision } = requestApproval(project, options.signal);
    emit(project, {
      at: now(), kind: "approval_request", id, toolName,
      summary: summarizeToolInput(toolName, input),
      detail: JSON.stringify(input, null, 2).slice(0, DETAIL_CHARS),
      reason: options.decisionReason,
    });
    const result = await decision;
    emit(project, { at: now(), kind: "approval_resolved", id, behavior: result.behavior });
    return result.behavior === "allow"
      ? { behavior: "allow", updatedInput: input }
      : { behavior: "deny", message: result.message };
  };

  const optionsFor = (project: string, controller: AbortController, resume: string | undefined): Options => ({
    cwd: deps.repoRoot(),
    additionalDirectories: [deps.mediaHome()],
    settingSources: ["user", "project", "local"],
    systemPrompt: { type: "preset", preset: "claude_code", append: studioContext(project) },
    resume,
    env: agentEnv(),
    allowedTools: [...PRE_APPROVED_COMMANDS],
    canUseTool: permissionPrompt(project),
    abortController: controller,
  });

  /** Run one turn. Resolves when the turn ends (finished, failed or stopped); never rejects. */
  const sendMessage = async (project: string, text: string): Promise<void> => {
    if (active.has(project)) throw new AgentBusyError(project);
    const controller = new AbortController();
    active.set(project, controller);
    emit(project, { at: now(), kind: "user", text });
    publish(project, { at: now(), kind: "status", busy: true });
    try {
      const db = deps.getDb();
      ensureConversationOwner(db, project);
      const resume = latestSessionId(db, project);
      for await (const message of deps.queryFn({ prompt: text, options: optionsFor(project, controller, resume) })) {
        if (message.type === "system" && message.subtype === "init") {
          if (!isSubscriptionCredential(message.apiKeySource)) {
            emit(project, { at: now(), kind: "error", message: `${NOT_ON_SUBSCRIPTION} (credential: ${message.apiKeySource})` });
            controller.abort();
            break;
          }
          recordSession(db, project, message.session_id);
        }
        for (const event of toUiEvents(message)) emit(project, event);
      }
    } catch (error) {
      if (controller.signal.aborted) {
        emit(project, { at: now(), kind: "turn_done", ok: false, seconds: 0, turns: 0, error: "Stopped." });
      } else {
        emit(project, { at: now(), kind: "error", message: `The agent hit an error: ${(error as Error).message}` });
      }
    } finally {
      active.delete(project);
      publish(project, { at: now(), kind: "status", busy: false });
    }
  };

  const interrupt = (project: string): boolean => {
    const controller = active.get(project);
    if (!controller) return false;
    controller.abort();
    return true;
  };

  return { sendMessage, interrupt, isBusy: (project: string) => active.has(project) };
};

export type AgentRunner = ReturnType<typeof createAgentRunner>;

const store = globalThis as typeof globalThis & { __studioRunner?: AgentRunner };

/** The app-wide runner (survives Next.js dev reloads). */
export const agentRunner = (): AgentRunner =>
  (store.__studioRunner ??= createAgentRunner({
    queryFn: process.env.STUDIO_SIMULATED_AGENT === "1" ? simulatedQuery : sdkQuery,
    getDb,
    repoRoot,
    mediaHome,
  }));
