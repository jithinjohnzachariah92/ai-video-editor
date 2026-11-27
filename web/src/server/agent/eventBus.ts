/**
 * Per-project publish/subscribe for UI events. Keeps a short replay buffer so a browser tab that
 * (re)connects mid-turn sees what just happened. Lives on globalThis so Next.js dev reloads keep it.
 */
import type { AgentUiEvent } from "@/server/agent/agentEvents";

const REPLAY = 300;

type Listener = (event: AgentUiEvent) => void;

interface Channel {
  listeners: Set<Listener>;
  recent: AgentUiEvent[];
}

const store = globalThis as typeof globalThis & { __studioChannels?: Map<string, Channel> };
const channels = (store.__studioChannels ??= new Map<string, Channel>());

const channel = (project: string): Channel => {
  let c = channels.get(project);
  if (!c) {
    c = { listeners: new Set(), recent: [] };
    channels.set(project, c);
  }
  return c;
};

/** Live signals: meaningful only at the moment they happen, so never kept for replay. */
const TRANSIENT = new Set<AgentUiEvent["kind"]>(["status", "changed", "activity", "run"]);

export const publish = (project: string, event: AgentUiEvent): void => {
  const c = channel(project);
  if (!TRANSIENT.has(event.kind)) {
    c.recent.push(event);
    if (c.recent.length > REPLAY) c.recent.splice(0, c.recent.length - REPLAY);
  }
  for (const listener of c.listeners) {
    try {
      listener(event);
    } catch {
      // a broken listener (closed tab) must not stop the others
    }
  }
};

/** Subscribe; returns the replay buffer and an unsubscribe function. */
export const subscribe = (project: string, listener: Listener): { replay: AgentUiEvent[]; unsubscribe: () => void } => {
  const c = channel(project);
  c.listeners.add(listener);
  return { replay: [...c.recent], unsubscribe: () => c.listeners.delete(listener) };
};

export const listenerCount = (project: string): number => channel(project).listeners.size;
