/**
 * Per-conversation publish/subscribe for UI events (keys: server/agent/conversations.ts). Keeps a short replay buffer so a browser tab that
 * (re)connects mid-turn sees what just happened. Lives on globalThis so Next.js dev reloads keep it.
 */
import type { AgentUiEvent } from "@/server/agent/agentEvents";

const REPLAY = 300;

type Listener = (event: AgentUiEvent) => void;

interface Channel {
  listeners: Set<Listener>;
  /** Listeners from another scope's page, hearing only the project's own events: not the chat's audience. */
  passive: Set<Listener>;
  recent: AgentUiEvent[];
}

const store = globalThis as typeof globalThis & { __studioChannels?: Map<string, Channel> };
const channels = (store.__studioChannels ??= new Map<string, Channel>());

const channel = (project: string): Channel => {
  let c = channels.get(project);
  if (!c) {
    c = { listeners: new Set(), passive: new Set(), recent: [] };
    channels.set(project, c);
  }
  return c;
};

/** Live signals: meaningful only at the moment they happen, so never kept for replay. */
const TRANSIENT = new Set<AgentUiEvent["kind"]>(["status", "changed", "activity", "run", "attention", "upload"]);

export const publish = (project: string, event: AgentUiEvent): void => {
  const c = channel(project);
  if (!TRANSIENT.has(event.kind)) {
    c.recent.push(event);
    if (c.recent.length > REPLAY) c.recent.splice(0, c.recent.length - REPLAY);
  }
  for (const listener of [...c.listeners, ...c.passive]) {
    try {
      listener(event);
    } catch {
      // a broken listener (closed tab) must not stop the others
    }
  }
};

/**
 * Subscribe; returns the replay buffer and an unsubscribe function. `passive` = a page of another
 * scope listening for the project's own events: it keeps the file watcher running but doesn't count
 * as someone reading this chat (so the render supervisor doesn't wake an agent nobody sees).
 */
export const subscribe = (key: string, listener: Listener, opts: { passive?: boolean } = {}):
  { replay: AgentUiEvent[]; unsubscribe: () => void } => {
  const c = channel(key);
  const set = opts.passive ? c.passive : c.listeners;
  set.add(listener);
  return { replay: opts.passive ? [] : [...c.recent], unsubscribe: () => set.delete(listener) };
};

/** People reading this conversation's chat. */
export const listenerCount = (key: string): number => channel(key).listeners.size;

/** Any page that needs this channel's events (the project watcher runs while there is one). */
export const audienceCount = (key: string): number => channel(key).listeners.size + channel(key).passive.size;
