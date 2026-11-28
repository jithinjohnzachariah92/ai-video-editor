"use client";

/**
 * Keeps a page about one project live without its chat: follows the project's stream, re-renders the
 * page when the server says the files behind it changed (`changed`), and shows what the agent is doing.
 * Questions and tool approvals stay in the project's chat; when the agent waits for one, this links there.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useState } from "react";

import { ActivityBar, type TimedActivity } from "@/components/LiveStatus";
import type { AgentUiEvent } from "@/server/agent/agentEvents";

export const ProjectPulse = ({ project, initialBusy }: { project: string; initialBusy: boolean }) => {
  const router = useRouter();
  const [busy, setBusy] = useState(initialBusy);
  const [activity, setActivity] = useState<TimedActivity | null>(null);
  const refresh = useEffectEvent(() => router.refresh());

  useEffect(() => {
    const source = new EventSource(`/api/projects/${encodeURIComponent(project)}/stream`);
    source.onmessage = (message) => {
      const event = JSON.parse(message.data) as AgentUiEvent;
      if (event.kind === "status") setBusy(event.busy);
      else if (event.kind === "activity") setActivity(event.activity ? { activity: event.activity, receivedAt: performance.now() } : null);
      else if (event.kind === "changed") refresh();
    };
    return () => source.close();
  }, [project]);

  if (!busy && !activity) return null;
  const chat = `/projects/${encodeURIComponent(project)}`;
  return (
    <div className="pulse">
      <ActivityBar current={activity} busy={busy} />
      {activity?.activity.phase === "approval"
        ? <Link className="btn small primary" href={chat}>The agent needs your approval: open the chat</Link>
        : <Link className="muted small" href={chat}>Follow along in the project chat</Link>}
    </div>
  );
};
