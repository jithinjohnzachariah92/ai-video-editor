"use client";

/**
 * The project console: talk to the agent, watch every step it takes, answer approvals, and follow
 * renders live. History comes from GET /history; live events from the SSE stream. On every
 * (re)connect the history is reloaded, so nothing is missed if the connection drops.
 */
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";

import { summarizeRun, type RunEvent } from "@/lib/runSummary";
import type { AgentUiEvent } from "@/server/agent/agentEvents";

interface QuickReply {
  label: string;
  text: string;
  /** Put the text in the message box to finish, instead of sending it. */
  fill?: boolean;
}

interface Props {
  project: string;
  initialEvents: AgentUiEvent[];
  initialBusy: boolean;
  /** Shown before the first message. */
  emptyHint?: ReactNode;
  quickReplies?: QuickReply[];
}

const PROJECT_HINT = (
  <>
    Tell the agent what to make, e.g. <em>“Make a 30-second vertical reel of the Bond Street lights from raw footage/lights,
    ambient street sound, title hook in the first 1.5 s. Show me the storyboard first.”</em>
  </>
);

const QUICK_REPLIES: QuickReply[] = [
  { label: "Approve storyboard", text: "Approved. Go ahead and render." },
  { label: "Show the storyboard", text: "Show me the current storyboard as a table." },
  { label: "What's next?", text: "What are you waiting for from me, and what's the next step?" },
];

const api = (project: string, path: string) => `/api/projects/${encodeURIComponent(project)}${path}`;

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

const postJson = async (url: string, body?: unknown) => {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error ?? `Request failed (${response.status})`);
  }
  return response.json().catch(() => ({}));
};

const ToolCall = ({ event, result }: { event: Extract<AgentUiEvent, { kind: "tool_call" }>; result?: Extract<AgentUiEvent, { kind: "tool_result" }> }) => {
  const [open, setOpen] = useState(false);
  const state = !result ? "running" : result.ok ? "ok" : "failed";
  return (
    <div className={`step step-${state}`}>
      <button type="button" className="step-head" onClick={() => setOpen(!open)} disabled={!result}>
        <span className="step-dot" aria-hidden />
        <span className="step-name">{event.name}</span>
        <span className="step-summary">{event.summary}</span>
        {result && <span className="step-toggle">{open ? "hide" : "output"}</span>}
      </button>
      {open && result && <pre className="step-output">{result.preview || "(no output)"}</pre>}
    </div>
  );
};

const Approval = ({ event, resolved, onDecide }: {
  event: Extract<AgentUiEvent, { kind: "approval_request" }>;
  resolved?: "allow" | "deny";
  onDecide: (id: string, behavior: "allow" | "deny") => void;
}) => (
  <div className={`approval ${resolved ? "approval-done" : ""}`}>
    <div className="approval-title">
      {resolved ? (resolved === "allow" ? "Allowed" : "Declined") : "The agent asks permission"}: <strong>{event.toolName}</strong>
    </div>
    <div className="approval-summary">{event.summary}</div>
    {event.reason && <div className="muted small">{event.reason}</div>}
    <details><summary className="muted small">details</summary><pre className="step-output">{event.detail}</pre></details>
    {!resolved && (
      <div className="approval-actions">
        <button type="button" className="btn primary" onClick={() => onDecide(event.id, "allow")}>Allow</button>
        <button type="button" className="btn" onClick={() => onDecide(event.id, "deny")}>Deny</button>
      </div>
    )}
  </div>
);

export const ProjectConsole = ({ project, initialEvents, initialBusy, emptyHint = PROJECT_HINT, quickReplies = QUICK_REPLIES }: Props) => {
  const router = useRouter();
  const [events, setEvents] = useState<AgentUiEvent[]>(initialEvents);
  const [runEvents, setRunEvents] = useState<RunEvent[]>([]);
  const [busy, setBusy] = useState(initialBusy);
  const [connected, setConnected] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  const loadHistory = useCallback(async () => {
    const response = await fetch(api(project, "/history"), { cache: "no-store" });
    if (!response.ok) return;
    const data = (await response.json()) as { events: AgentUiEvent[]; busy: boolean };
    setEvents(data.events);
    setBusy(data.busy);
  }, [project]);

  // Refresh the server-rendered parts (storyboard, latest render) only when something finished: on a
  // busy -> idle change or a finished toolkit run. Refreshing on every connection reloaded the page in a
  // loop. The router lives in a ref so a refresh can never re-run the effect and reconnect the stream.
  const routerRef = useRef(router);
  routerRef.current = router;
  const wasBusy = useRef(initialBusy);

  useEffect(() => {
    const refresh = () => routerRef.current.refresh();
    const source = new EventSource(api(project, "/stream"));
    const connectedAt = Date.now();
    source.onopen = () => {
      setConnected(true);
      void loadHistory();
    };
    source.onerror = () => setConnected(false);
    source.onmessage = (message) => {
      const event = JSON.parse(message.data) as AgentUiEvent;
      if (event.kind === "status") {
        setBusy(event.busy);
        if (wasBusy.current && !event.busy) refresh(); // the agent finished: new storyboard / render may exist
        wasBusy.current = event.busy;
        return;
      }
      if (event.kind === "run_event") {
        setRunEvents((previous) => (event.event.type === "run_started" ? [event.event] : [...previous, event.event]));
        if (event.event.type === "run_finished" && Date.parse(event.event.ts) > connectedAt) refresh(); // not a replayed old run
        return;
      }
      setEvents((previous) => [...previous, event]);
    };
    return () => source.close();
  }, [project, loadHistory]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [events.length]);

  const results = useMemo(() => {
    const map = new Map<string, Extract<AgentUiEvent, { kind: "tool_result" }>>();
    for (const e of events) if (e.kind === "tool_result") map.set(e.id, e);
    return map;
  }, [events]);

  const decisions = useMemo(() => {
    const map = new Map<string, "allow" | "deny">();
    for (const e of events) if (e.kind === "approval_resolved") map.set(e.id, e.behavior);
    return map;
  }, [events]);

  const run = useMemo(() => summarizeRun(runEvents), [runEvents]);

  const send = async (text: string) => {
    const message = text.trim();
    if (!message || busy) return;
    setError(null);
    setDraft("");
    try {
      await postJson(api(project, "/messages"), { text: message });
    } catch (e) {
      setError((e as Error).message);
      setDraft(message);
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void send(draft);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void send(draft);
    }
  };

  const decide = async (id: string, behavior: "allow" | "deny") => {
    try {
      await postJson(api(project, `/approvals/${id}`), { behavior });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const stop = async () => {
    try {
      await postJson(api(project, "/interrupt"));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const newConversation = async () => {
    if (!window.confirm("Start a new conversation? The agent forgets this chat's context (the history stays on screen).")) return;
    const response = await fetch(api(project, "/conversation"), { method: "DELETE" });
    if (!response.ok) setError(((await response.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't reset");
  };

  return (
    <section className="console">
      <div className="console-head">
        <span className={`dot ${connected ? "dot-ok" : "dot-off"}`} title={connected ? "live" : "reconnecting"} />
        <span className="muted small">{connected ? "Live" : "Reconnecting…"}</span>
        {busy && <span className="badge running">agent working</span>}
        <span className="spacer" />
        <button type="button" className="btn ghost small" onClick={() => void newConversation()} disabled={busy}>New conversation</button>
      </div>

      {run && (
        <div className={`runbar run-${run.status}`}>
          <div className="runbar-text">
            <strong>{run.command ?? "run"}</strong>{" "}
            {run.status === "running" ? `running · ${run.currentStage ?? "…"}` : run.status === "ok" ? "finished" : `failed: ${run.error ?? ""}`}
            {run.shotsTotal ? ` · ${run.shotsDone}/${run.shotsTotal} shots` : ""}
          </div>
          {run.shotsTotal ? <div className="progress"><div style={{ width: `${Math.round((run.shotsDone / run.shotsTotal) * 100)}%` }} /></div> : null}
        </div>
      )}

      <div className="feed">
        {events.length === 0 && (
          <div className="empty">{emptyHint}</div>
        )}
        {events.map((event, index) => {
          const key = `${event.kind}-${index}`;
          switch (event.kind) {
            case "user":
              return <div key={key} className="msg msg-user"><div className="msg-body">{event.text}</div><div className="msg-time">{time(event.at)}</div></div>;
            case "assistant_text":
              return <div key={key} className="msg msg-agent"><div className="msg-body">{event.text}</div></div>;
            case "tool_call":
              return <ToolCall key={key} event={event} result={results.get(event.id)} />;
            case "approval_request":
              return <Approval key={key} event={event} resolved={decisions.get(event.id)} onDecide={(id, b) => void decide(id, b)} />;
            case "turn_done":
              return <div key={key} className={`turn ${event.ok ? "" : "turn-failed"}`}>{event.ok ? `Done in ${event.seconds}s` : event.error ?? "Stopped"}</div>;
            case "error":
              return <div key={key} className="banner error-banner">{event.message}</div>;
            case "session":
              return <div key={key} className="turn muted">Agent session · {event.model} · {event.credential === "oauth" ? "Claude subscription" : event.credential}</div>;
            default:
              return null;
          }
        })}
        <div ref={bottom} />
      </div>

      {error && <div className="banner error-banner">{error}</div>}

      <div className="quick">
        {quickReplies.map((q) => (
          <button key={q.label} type="button" className="chip" disabled={busy} onClick={() => (q.fill ? setDraft(q.text) : void send(q.text))}>{q.label}</button>
        ))}
      </div>
      <form className="composer" onSubmit={onSubmit}>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={busy ? "The agent is working… you can stop it if needed." : "Message the agent (⌘↵ to send)"}
          rows={3}
          disabled={busy}
        />
        <div className="composer-actions">
          {busy
            ? <button type="button" className="btn danger" onClick={() => void stop()}>Stop</button>
            : <button type="submit" className="btn primary" disabled={!draft.trim()}>Send</button>}
        </div>
      </form>
    </section>
  );
};
