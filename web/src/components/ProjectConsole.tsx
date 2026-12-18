"use client";

/**
 * A conversation's console: talk to the agent, watch every step it takes, answer approvals, and follow
 * renders live. History comes from GET /history; live events from the page's stream (ProjectStream).
 * On every (re)connect the history is reloaded, so nothing is missed if the connection drops.
 * The project chat and the YouTube chat are the same console with a different scope; when the other
 * chat of the project waits for an answer, a banner links there.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";

import { AgentMarkdown } from "@/components/AgentMarkdown";
import { ActivityBar, RunBar, type TimedActivity } from "@/components/LiveStatus";
import { conversationApi, useProjectStream, useStreamEvents } from "@/components/ProjectStream";
import { pendingApprovals, type ApprovalRequest } from "@/lib/pendingApprovals";
import type { RunSummary } from "@/lib/runSummary";
import type { AgentUiEvent } from "@/server/agent/agentEvents";
import { SCOPE_LABELS, scopePath, type Scope } from "@/server/agent/conversations";

interface QuickReply {
  label: string;
  text: string;
  /** Put the text in the message box to finish, instead of sending it. */
  fill?: boolean;
}

interface Props {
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

/**
 * A permission request as it stands in the feed. While it waits for an answer the buttons live in the
 * pinned ApprovalCard by the message box, so the feed only points there; a request whose turn ended
 * without an answer can no longer be answered and says so.
 */
type Resolution = Pick<Extract<AgentUiEvent, { kind: "approval_resolved" }>, "behavior" | "by">;

const approvalTitle = (resolved: Resolution | undefined, live: boolean) => {
  if (!resolved) return live ? "Waiting for your answer below" : "Not answered (the turn ended)";
  if (resolved.by === "ended") return "Not answered (the run ended)";
  return resolved.behavior === "allow" ? "Allowed" : "Declined";
};

const ApprovalRecord = ({ event, resolved, live }: { event: ApprovalRequest; resolved?: Resolution; live: boolean }) => (
  <div className={`approval ${resolved || !live ? "approval-done" : ""}`}>
    <div className="approval-title">
      {approvalTitle(resolved, live)}:{" "}
      <strong>{event.toolName}</strong>
    </div>
    <div className="approval-summary">{event.summary}</div>
    {event.reason && <div className="muted small">{event.reason}</div>}
    <details><summary className="muted small">details</summary><pre className="step-output">{event.detail}</pre></details>
  </div>
);

/** A request that needs the creator's answer now, pinned above the message box so it can't scroll away. */
const ApprovalCard = ({ event, onDecide }: { event: ApprovalRequest; onDecide: (id: string, behavior: "allow" | "deny") => void }) => (
  <div className="approval-card" role="group" aria-label="Permission request">
    <div className="approval-card-title">The agent needs your permission</div>
    <div className="approval-card-summary">{event.summary || event.toolName}</div>
    {event.reason && <div className="muted small">{event.reason}</div>}
    <details><summary className="muted small">{event.toolName} details</summary><pre className="step-output">{event.detail}</pre></details>
    <div className="approval-actions">
      <button type="button" className="btn primary" onClick={() => onDecide(event.id, "allow")}>Allow</button>
      <button type="button" className="btn" onClick={() => onDecide(event.id, "deny")}>Deny</button>
    </div>
  </div>
);

export const ProjectConsole = ({ initialEvents, initialBusy, emptyHint = PROJECT_HINT, quickReplies = QUICK_REPLIES }: Props) => {
  const router = useRouter();
  const { project, scope, connected, connection } = useProjectStream();
  const api = useCallback((p: string, path: string) => conversationApi(p, scope, path), [scope]);
  const [waiting, setWaiting] = useState<Scope[]>([]);
  const [events, setEvents] = useState<AgentUiEvent[]>(initialEvents);
  const [run, setRun] = useState<RunSummary | null>(null);
  const [activity, setActivity] = useState<TimedActivity | null>(null);
  const [interrupted, setInterrupted] = useState<{ startedAt: string; endedAt: string | null } | null>(null);
  const [busy, setBusy] = useState(initialBusy);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  const loadHistory = useCallback(async () => {
    const response = await fetch(api(project, "/history"), { cache: "no-store" });
    if (!response.ok) return;
    const data = (await response.json()) as {
      events: AgentUiEvent[]; busy: boolean; interruptedTurn: { startedAt: string; endedAt: string | null } | null;
    };
    setEvents(data.events);
    setBusy(data.busy);
    setInterrupted(data.interruptedTurn);
  }, [project, api]);

  // Server-rendered panels (storyboard, latest render, shorts, ideas, the package) re-render when the
  // server says the files behind them changed (`changed` events from the project watcher).

  useEffect(() => {
    if (connection > 0) void loadHistory();
  }, [connection, loadHistory]);

  useStreamEvents((event) => {
    switch (event.kind) {
      case "status":
        setBusy(event.busy);
        if (event.busy) setInterrupted(null);
        return;
      case "activity":
        setActivity(event.activity ? { activity: event.activity, receivedAt: performance.now() } : null);
        return;
      case "run":
        setRun(event.summary);
        return;
      case "attention":
        setWaiting(event.waiting);
        return;
      case "changed":
        router.refresh();
        return;
      case "upload":
        return; // the YouTube card follows uploads itself
      default:
        setEvents((previous) => [...previous, event]);
    }
  });

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [events.length]);

  const results = useMemo(() => {
    const map = new Map<string, Extract<AgentUiEvent, { kind: "tool_result" }>>();
    for (const e of events) if (e.kind === "tool_result") map.set(e.id, e);
    return map;
  }, [events]);

  const decisions = useMemo(() => {
    const map = new Map<string, Resolution>();
    for (const e of events) if (e.kind === "approval_resolved") map.set(e.id, { behavior: e.behavior, by: e.by });
    return map;
  }, [events]);

  const pending = useMemo(() => pendingApprovals(events, busy), [events, busy]);
  const pendingIds = useMemo(() => new Set(pending.map((p) => p.id)), [pending]);

  const runAction = async (action: "stop" | "resume") => {
    if (!run) return;
    if (action === "stop" && !window.confirm("Stop the render? Finished shots stay cached; you can resume it later.")) return;
    try {
      await postJson(api(project, `/runs/${run.runId}/${action}`));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const resumeTurn = async () => {
    try {
      await postJson(api(project, "/resume"));
      setInterrupted(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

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

      {waiting.filter((s) => s !== scope).map((other) => (
        <div key={other} className="banner warn-banner">
          The {SCOPE_LABELS[other]} is waiting for your answer.
          <Link className="btn small primary" href={scopePath({ owner: project, scope: other })}>Open it</Link>
        </div>
      ))}
      {run && scope === "edit" && <RunBar run={run} onStop={() => void runAction("stop")} onResume={() => void runAction("resume")} />}
      {interrupted && !busy && (
        <div className="banner warn-banner">
          The agent was cut off at {time(interrupted.endedAt ?? interrupted.startedAt)} before it finished (the studio stopped:
          restart, logout or crash).
          <button type="button" className="btn small primary" onClick={() => void resumeTurn()}>Resume</button>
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
              return (
                <div key={key} className={`msg msg-user ${event.source === "studio" ? "msg-studio" : ""}`}>
                  {event.source === "studio" && <div className="msg-from">Studio, on your behalf</div>}
                  <div className="msg-body">{event.text}</div><div className="msg-time">{time(event.at)}</div>
                </div>
              );
            case "notice":
              return (
                <div key={key} className={`notice notice-${event.tone}`}>
                  <span>{event.text}</span>
                  {event.action && (
                    <button type="button" className="btn small" disabled={busy} onClick={() => void send(event.action!.message)}>{event.action.label}</button>
                  )}
                  <span className="msg-time">{time(event.at)}</span>
                </div>
              );
            case "assistant_text":
              return <div key={key} className="msg msg-agent"><div className="msg-body"><AgentMarkdown text={event.text} /></div></div>;
            case "tool_call":
              return <ToolCall key={key} event={event} result={results.get(event.id)} />;
            case "approval_request":
              return <ApprovalRecord key={key} event={event} resolved={decisions.get(event.id)} live={pendingIds.has(event.id)} />;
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

      {pending.map((request) => <ApprovalCard key={request.id} event={request} onDecide={(id, b) => void decide(id, b)} />)}
      {pending.length === 0 && <ActivityBar current={activity} busy={busy} />}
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
