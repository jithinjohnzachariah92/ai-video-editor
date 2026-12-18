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
import { agentEnv, READ_ONLY_TOOLS, scopeProfile } from "@/server/agent/agentEnvironment";
import { conversationKey, projectChannel, SCOPES, type Conversation } from "@/server/agent/conversations";
import { cancelApprovals, requestApproval, waitingScopes } from "@/server/agent/approvals";
import { appendConversation } from "@/server/agent/conversationLog";
import { publish } from "@/server/agent/eventBus";
import { createActivityTracker } from "@/server/agent/agentActivity";
import { latestSessionId, recordSession } from "@/server/agent/sessionStore";
import { finishTurn, setTurnSession, startTurn } from "@/server/agent/turnStore";
import { emptyObservation, parseLimitError, planWindowFrom, sessionTotalsOf, type TurnUsageObservation } from "@/server/agent/turnUsage";
import { logger } from "@/server/logging/logger";
import { getDb, type StudioDb } from "@/server/db/client";
import { mediaHome, repoRoot } from "@/server/workspace/paths";
import { simulatedQuery } from "@/server/agent/simulatedAgent";
import { createLimitResumer, resetClock, scheduleResume, type LimitResumer } from "@/server/agent/limitResume";
import { postNotice } from "@/server/agent/notices";

export type QueryFn = (params: { prompt: string; options: Options }) => AsyncIterable<SDKMessage>;

export interface RunnerDeps {
  queryFn: QueryFn;
  /** Called when the plan limit stopped a turn whose reset time is known (limitResume.ts schedules the continuation). */
  onLimitStop?: (c: Conversation, turnId: number, resetsAt: string) => void;
  /** Called when the creator sends a new message: it cancels a scheduled continuation (their newest word wins). */
  onCreatorMessage?: (c: Conversation) => void;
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
  constructor(c: Conversation) {
    super(`The agent is already working in this ${c.scope === "youtube" ? "YouTube " : ""}chat of "${c.owner}". Wait for it to finish or stop it first.`);
  }
}

export { waitingScopes } from "@/server/agent/approvals";

const DETAIL_CHARS = 2000;

export const NOT_ON_SUBSCRIPTION =
  "Stopped: this run would bill API credits instead of your Claude subscription. Run `claude auth login` " +
  "and sign in with your Claude account, then try again.";

export const createAgentRunner = (deps: RunnerDeps) => {
  const active = new Map<string, AbortController>();

  const retryDelays = deps.retryDelaysMs ?? RETRY_DELAYS_MS;
  const activity = createActivityTracker((key, current) => publish(key, { at: now(), kind: "activity", activity: current }));

  const emit = (c: Conversation, event: AgentUiEvent) => {
    const key = conversationKey(c);
    appendConversation(c, event);
    publish(key, event);
    logAgentEvent(key, event);
    activity.observe(key, event);
  };

  /** Tell every page of the project which of its chats waits for the creator now. */
  const announceAttention = (c: Conversation) =>
    publish(projectChannel(c.owner), { at: now(), kind: "attention", waiting: waitingScopes(c.owner) });

  const permissionPrompt = (c: Conversation): CanUseTool => async (toolName, input, options) => {
    if (READ_ONLY_TOOLS.has(toolName)) return { behavior: "allow", updatedInput: input };
    const { id, decision } = requestApproval(conversationKey(c), options.signal);
    emit(c, {
      at: now(), kind: "approval_request", id, toolName,
      summary: summarizeToolInput(toolName, input),
      detail: JSON.stringify(input, null, 2).slice(0, DETAIL_CHARS),
      reason: options.decisionReason,
    });
    announceAttention(c);
    const result = await decision;
    emit(c, { at: now(), kind: "approval_resolved", id, behavior: result.behavior,
      by: result.behavior === "deny" && result.ended ? "ended" : "creator" });
    announceAttention(c);
    return result.behavior === "allow"
      ? { behavior: "allow", updatedInput: input }
      : { behavior: "deny", message: result.message };
  };

  const optionsFor = (c: Conversation, controller: AbortController, resume: string | undefined): Options => {
    const profile = scopeProfile(c);
    return {
      cwd: deps.repoRoot(),
      additionalDirectories: [deps.mediaHome()],
      settingSources: ["user", "project", "local"],
      systemPrompt: { type: "preset", preset: "claude_code", append: profile.context },
      resume,
      env: agentEnv(),
      allowedTools: profile.allowedTools,
      disallowedTools: profile.disallowedTools,
      ...(profile.mcpServers ? { mcpServers: profile.mcpServers } : {}),
      canUseTool: permissionPrompt(c),
      abortController: controller,
    };
  };

  /** Notes what a message says about plan usage (running totals, plan-window readings, a refusal). */
  const observeUsage = (usage: TurnUsageObservation, message: SDKMessage) => {
    if (message.type === "result") {
      usage.sessionTotals = sessionTotalsOf(message.modelUsage) ?? usage.sessionTotals;
    } else if (message.type === "rate_limit_event") {
      const reading = planWindowFrom(message.rate_limit_info);
      usage.planWindow = reading;
      if (reading.status === "rejected") {
        usage.limitHit = true;
        usage.limitResetsAt = reading.resetsAt ?? usage.limitResetsAt;
      }
    }
  };

  /** A refusal by the plan's usage limit, from the error text (also covers runs without a rate-limit event). */
  const noteLimitError = (usage: TurnUsageObservation, message: string | undefined) => {
    const limit = message ? parseLimitError(message) : null;
    if (!limit) return;
    usage.limitHit = true;
    usage.limitResetsAt = limit.resetsAt ?? usage.limitResetsAt;
  };

  /** One SDK query; resolves with how the turn ended. Throws on SDK/process errors (see retry above). */
  const runQuery = async (c: Conversation, prompt: string, controller: AbortController, turnId: number, usage: TurnUsageObservation):
    Promise<{ status: "done" | "failed"; error?: string }> => {
    const db = deps.getDb();
    const resume = latestSessionId(db, c);
    let outcome: { status: "done" | "failed"; error?: string } = { status: "done" };
    try {
      for await (const message of deps.queryFn({ prompt, options: optionsFor(c, controller, resume) })) {
        observeUsage(usage, message);
        if (message.type === "system" && message.subtype === "init") {
          if (!isSubscriptionCredential(message.apiKeySource)) {
            emit(c, { at: now(), kind: "error", message: `${NOT_ON_SUBSCRIPTION} (credential: ${message.apiKeySource})` });
            controller.abort();
            return { status: "failed", error: "not on the Claude subscription" };
          }
          recordSession(db, c, message.session_id);
          setTurnSession(db, turnId, message.session_id);
        }
        for (const event of toUiEvents(message)) {
          if (event.kind === "turn_done" && !event.ok) outcome = { status: "failed", error: event.error };
          emit(c, event);
        }
      }
    } finally {
      // A query's permission requests can't outlive it: one that ended (or dropped before a retry) declines
      // whatever it left open, so no request from a dead attempt is ever shown as answerable.
      cancelApprovals(conversationKey(c), "The agent's run ended before you answered.");
    }
    return outcome;
  };

  /**
   * Run one turn. Resolves when it ends (finished, failed or stopped); never rejects.
   * The turn is recorded (agent_turns), so if the studio dies mid-turn the next start marks it
   * interrupted and the page offers Resume. Errors that look like a dropped connection (the Mac slept,
   * Wi-Fi changed) are retried a few times by resuming the same session.
   */
  const sendMessage = async (c: Conversation, text: string, opts: { source?: "studio" } = {}): Promise<void> => {
    const key = conversationKey(c);
    if (active.has(key)) throw new AgentBusyError(c);
    const controller = new AbortController();
    active.set(key, controller);
    if (opts.source !== "studio") deps.onCreatorMessage?.(c);
    emit(c, { at: now(), kind: "user", text, ...(opts.source ? { source: opts.source } : {}) });
    publish(key, { at: now(), kind: "status", busy: true });
    const db = deps.getDb();
    const turnId = startTurn(db, c, text, opts.source ?? "user");
    const usage = emptyObservation(); // shared by retries: the session's totals keep counting across them
    let ending: { status: "done" | "failed" | "stopped"; error?: string } = { status: "done" };
    try {
      let prompt = text;
      for (let attempt = 0; ; attempt += 1) {
        try {
          ending = await runQuery(c, prompt, controller, turnId, usage);
          break;
        } catch (error) {
          const message = (error as Error).message ?? String(error);
          const delay = retryDelays[attempt];
          if (controller.signal.aborted || delay === undefined || !isTransientError(message) || !latestSessionId(db, c)) {
            throw error;
          }
          logger.warn(`agent ${key}`, `connection problem, retrying in ${delay / 1000} s`, error);
          activity.set(key, { phase: "retrying", label: `Connection lost; retrying in ${Math.round(delay / 1000)} s` });
          await abortableSleep(delay, controller.signal);
          prompt = CONTINUE_AFTER_DROP;
        }
      }
    } catch (error) {
      if (controller.signal.aborted) {
        emit(c, { at: now(), kind: "turn_done", ok: false, seconds: 0, turns: 0, error: "Stopped." });
        ending = { status: "stopped" };
      } else {
        const message = (error as Error).message ?? String(error);
        emit(c, { at: now(), kind: "error", message: `The agent hit an error: ${message}` });
        ending = { status: "failed", error: message };
      }
    } finally {
      noteLimitError(usage, ending.error);
      finishTurn(db, turnId, ending.status, ending.error, usage);
      if (usage.limitHit && usage.limitResetsAt && ending.status !== "stopped") deps.onLimitStop?.(c, turnId, usage.limitResetsAt);
      activity.clear(key);
      active.delete(key);
      publish(key, { at: now(), kind: "status", busy: false });
    }
  };

  const interrupt = (c: Conversation): boolean => {
    const controller = active.get(conversationKey(c));
    if (!controller) return false;
    controller.abort();
    return true;
  };

  return {
    sendMessage,
    interrupt,
    isBusy: (c: Conversation) => active.has(conversationKey(c)),
    /** Whether any of the project's conversations is working (archiving waits for all of them). */
    isProjectBusy: (owner: string) => SCOPES.some((scope) => active.has(conversationKey({ owner, scope }))),
    /** What the agent is doing now, with elapsed seconds computed here (server clock). */
    activityOf: (c: Conversation) => activity.snapshot(conversationKey(c)),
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
    onLimitStop: (c, turnId, resetsAt) => {
      scheduleResume(getDb(), turnId);
      limitResumer().arm();
      postNotice(c, { tone: "warn", text: `Your Claude plan's usage limit is reached. The agent will continue this by itself at ${resetClock(resetsAt)}, when it resets. Send a new message or press Stop to cancel that.` });
    },
    onCreatorMessage: (c) => {
      if (limitResumer().cancel(c)) logger.info(`agent ${conversationKey(c)}`, "a new message cancelled the scheduled continuation");
    },
  }));

const resumerStore = globalThis as typeof globalThis & { __studioLimitResumer?: LimitResumer };

/** The app-wide scheduler that continues limit-stopped turns at the reset (armed at startup and on each stop). */
export const limitResumer = (): LimitResumer =>
  (resumerStore.__studioLimitResumer ??= createLimitResumer({
    getDb,
    isBusy: (c) => agentRunner().isBusy(c),
    send: (c, text) => agentRunner().sendMessage(c, text, { source: "studio" }),
  }));
