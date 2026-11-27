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
import { createActivityTracker } from "@/server/agent/agentActivity";
import { latestSessionId, recordSession } from "@/server/agent/sessionStore";
import { finishTurn, setTurnSession, startTurn } from "@/server/agent/turnStore";
import { logger } from "@/server/logging/logger";
import { getDb, type StudioDb } from "@/server/db/client";
import { mediaHome, repoRoot } from "@/server/workspace/paths";
import { simulatedQuery } from "@/server/agent/simulatedAgent";

export type QueryFn = (params: { prompt: string; options: Options }) => AsyncIterable<SDKMessage>;

export interface RunnerDeps {
  queryFn: QueryFn;
  getDb: () => StudioDb;
  repoRoot: () => string;
  mediaHome: () => string;
  /** Waits before each retry of a dropped connection (tests pass short ones). */
  retryDelaysMs?: number[];
}

export const RETRY_DELAYS_MS = [5_000, 20_000, 60_000];

/** Errors that mean the connection dropped (sleep, Wi-Fi change, a busy API), not a real failure. */
export const isTransientError = (message: string): boolean =>
  /ECONNRESET|ETIMEDOUT|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ENETUNREACH|ENETDOWN|EPIPE|socket hang up|fetch failed|network|connection (error|closed|reset|lost)|overloaded|\b(502|503|504|529)\b|timed out/i
    .test(message);

const CONTINUE_AFTER_DROP =
  "The connection dropped while you were working (the computer may have slept). Continue where you left off; " +
  "don't redo steps that already finished.";

const abortableSleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal.addEventListener("abort", () => {
    clearTimeout(timer);
    reject(new Error("aborted"));
  }, { once: true });
});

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

  const retryDelays = deps.retryDelaysMs ?? RETRY_DELAYS_MS;
  const activity = createActivityTracker((key, current) => publish(key, { at: now(), kind: "activity", activity: current }));

  const emit = (project: string, event: AgentUiEvent) => {
    appendConversation(project, event);
    publish(project, event);
    logAgentEvent(project, event);
    activity.observe(project, event);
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

  /** One SDK query; resolves with how the turn ended. Throws on SDK/process errors (see retry above). */
  const runQuery = async (project: string, prompt: string, controller: AbortController, turnId: number):
    Promise<{ status: "done" | "failed"; error?: string }> => {
    const db = deps.getDb();
    const resume = latestSessionId(db, project);
    let outcome: { status: "done" | "failed"; error?: string } = { status: "done" };
    for await (const message of deps.queryFn({ prompt, options: optionsFor(project, controller, resume) })) {
      if (message.type === "system" && message.subtype === "init") {
        if (!isSubscriptionCredential(message.apiKeySource)) {
          emit(project, { at: now(), kind: "error", message: `${NOT_ON_SUBSCRIPTION} (credential: ${message.apiKeySource})` });
          controller.abort();
          return { status: "failed", error: "not on the Claude subscription" };
        }
        recordSession(db, project, message.session_id);
        setTurnSession(db, turnId, message.session_id);
      }
      for (const event of toUiEvents(message)) {
        if (event.kind === "turn_done" && !event.ok) outcome = { status: "failed", error: event.error };
        emit(project, event);
      }
    }
    return outcome;
  };

  /**
   * Run one turn. Resolves when it ends (finished, failed or stopped); never rejects.
   * The turn is recorded (agent_turns), so if the studio dies mid-turn the next start marks it
   * interrupted and the page offers Resume. Errors that look like a dropped connection (the Mac slept,
   * Wi-Fi changed) are retried a few times by resuming the same session.
   */
  const sendMessage = async (project: string, text: string, opts: { source?: "studio" } = {}): Promise<void> => {
    if (active.has(project)) throw new AgentBusyError(project);
    const controller = new AbortController();
    active.set(project, controller);
    emit(project, { at: now(), kind: "user", text, ...(opts.source ? { source: opts.source } : {}) });
    publish(project, { at: now(), kind: "status", busy: true });
    const db = deps.getDb();
    const turnId = startTurn(db, project, text, opts.source ?? "user");
    let ending: { status: "done" | "failed" | "stopped"; error?: string } = { status: "done" };
    try {
      let prompt = text;
      for (let attempt = 0; ; attempt += 1) {
        try {
          ending = await runQuery(project, prompt, controller, turnId);
          break;
        } catch (error) {
          const message = (error as Error).message ?? String(error);
          const delay = retryDelays[attempt];
          if (controller.signal.aborted || delay === undefined || !isTransientError(message) || !latestSessionId(db, project)) {
            throw error;
          }
          logger.warn(`agent ${project}`, `connection problem, retrying in ${delay / 1000} s`, error);
          activity.set(project, { phase: "retrying", label: `Connection lost; retrying in ${Math.round(delay / 1000)} s` });
          await abortableSleep(delay, controller.signal);
          prompt = CONTINUE_AFTER_DROP;
        }
      }
    } catch (error) {
      if (controller.signal.aborted) {
        emit(project, { at: now(), kind: "turn_done", ok: false, seconds: 0, turns: 0, error: "Stopped." });
        ending = { status: "stopped" };
      } else {
        const message = (error as Error).message ?? String(error);
        emit(project, { at: now(), kind: "error", message: `The agent hit an error: ${message}` });
        ending = { status: "failed", error: message };
      }
    } finally {
      finishTurn(db, turnId, ending.status, ending.error);
      activity.clear(project);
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

  return {
    sendMessage,
    interrupt,
    isBusy: (project: string) => active.has(project),
    /** What the agent is doing now, with elapsed seconds computed here (server clock). */
    activityOf: (project: string) => activity.snapshot(project),
  };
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
