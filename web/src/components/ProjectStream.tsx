"use client";

/**
 * One live connection per page to a conversation's event stream, shared by everything on the page
 * that needs it (the chat, the YouTube card). Components subscribe to events and to the connection
 * state instead of opening their own EventSource.
 */
import { createContext, useCallback, useContext, useEffect, useEffectEvent, useMemo, useState, type ReactNode } from "react";

import type { AgentUiEvent } from "@/server/agent/agentEvents";
import type { Scope } from "@/server/agent/conversations";

type Listener = (event: AgentUiEvent) => void;

interface StreamApi {
  project: string;
  scope: Scope;
  connected: boolean;
  /** Increments on every (re)connect, so a component can reload what it shows. */
  connection: number;
  subscribe: (listener: Listener) => () => void;
}

const StreamContext = createContext<StreamApi | null>(null);

/** The API path of a conversation's route, with its scope. */
export const conversationApi = (project: string, scope: Scope, path: string): string =>
  `/api/projects/${encodeURIComponent(project)}${path}${scope === "edit" ? "" : `${path.includes("?") ? "&" : "?"}scope=${scope}`}`;

export const ProjectStream = ({ project, scope = "edit", children }: { project: string; scope?: Scope; children: ReactNode }) => {
  const [connected, setConnected] = useState(false);
  const [connection, setConnection] = useState(0);
  const listeners = useMemo(() => new Set<Listener>(), []);

  useEffect(() => {
    const source = new EventSource(conversationApi(project, scope, "/stream"));
    source.onopen = () => {
      setConnected(true);
      setConnection((n) => n + 1);
    };
    source.onerror = () => setConnected(false);
    source.onmessage = (message) => {
      const event = JSON.parse(message.data) as AgentUiEvent;
      for (const listener of listeners) listener(event);
    };
    return () => source.close();
  }, [project, scope, listeners]);

  // stable for the page's lifetime, so subscribers never resubscribe on reconnects
  const subscribe = useCallback((listener: Listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, [listeners]);

  const api = useMemo<StreamApi>(() => ({ project, scope, connected, connection, subscribe }),
    [project, scope, connected, connection, subscribe]);

  return <StreamContext.Provider value={api}>{children}</StreamContext.Provider>;
};

export const useProjectStream = (): StreamApi => {
  const api = useContext(StreamContext);
  if (!api) throw new Error("useProjectStream needs a <ProjectStream> around it");
  return api;
};

/** Call `handler` for every event on the page's stream (the latest handler, without resubscribing). */
export const useStreamEvents = (handler: Listener): void => {
  const { subscribe } = useProjectStream();
  const onEvent = useEffectEvent(handler);
  useEffect(() => subscribe((event) => onEvent(event)), [subscribe]);
};
