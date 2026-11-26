"use client";

import { useState } from "react";

/**
 * A button that sends the project's agent a prepared message. Progress, approvals and the reply
 * appear in the project's chat, exactly as if the creator had typed it.
 */
export const AskAgentButton = ({ project, message, label, primary = false }: {
  project: string;
  message: string;
  label: string;
  primary?: boolean;
}) => {
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    setState("sending");
    setError(null);
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(project)}/messages`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: message }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? `Couldn't reach the agent (${response.status})`);
      setState("sent");
    } catch (e) {
      setError((e as Error).message);
      setState("idle");
    }
  };

  return (
    <span className="ask-agent">
      <button type="button" className={`btn ${primary ? "primary" : ""}`} onClick={send} disabled={state !== "idle"} title={message}>
        {state === "sending" ? "Sending…" : state === "sent" ? "Sent to the agent" : label}
      </button>
      {error && <span className="error small">{error}</span>}
    </span>
  );
};
