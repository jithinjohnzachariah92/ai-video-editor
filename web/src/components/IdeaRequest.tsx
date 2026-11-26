"use client";

import { useState } from "react";

import { suggestMessage } from "@/lib/ideas";

interface Folder {
  name: string;
  clips: number;
  size: string;
  scanned: boolean;
}

/** Choose footage folders, optionally describe your own vision, and ask the Ideas agent for suggestions. */
export const IdeaRequest = ({ space, folders }: { space: string; folders: Folder[] }) => {
  const [chosen, setChosen] = useState<string[]>(folders.length === 1 ? [folders[0].name] : []);
  const [vision, setVision] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  const toggle = (name: string) =>
    setChosen((current) => (current.includes(name) ? current.filter((n) => n !== name) : [...current, name]));

  const send = async () => {
    setState("sending");
    setError(null);
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(space)}/messages`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: suggestMessage(chosen, vision) }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? `Couldn't reach the agent (${response.status})`);
      setState("sent");
      setTimeout(() => setState("idle"), 4000);
    } catch (e) {
      setError((e as Error).message);
      setState("idle");
    }
  };

  if (folders.length === 0) {
    return <p className="muted">No footage yet. Put clips in a folder under <code>raw footage/</code>, then come back.</p>;
  }

  return (
    <div className="idea-request">
      <span className="field-label">Footage</span>
      <ul className="folders">
        {folders.map((f) => (
          <li key={f.name}>
            <label>
              <input type="checkbox" checked={chosen.includes(f.name)} onChange={() => toggle(f.name)} />
              <strong>{f.name}</strong>
              <span className="muted small"> · {f.clips} clips · {f.size}{f.scanned ? "" : " · not scanned yet (first look takes longer)"}</span>
            </label>
          </li>
        ))}
      </ul>
      <label className="field">
        <span className="field-label">Your vision or plan (optional)</span>
        <textarea rows={3} value={vision} onChange={(e) => setVision(e.target.value)}
          placeholder="e.g. A cosy family-day-out vlog for my parents' first London Christmas, plus a few reels for Instagram." />
        <span className="field-hint">The agent shapes its suggestions around this and says where the footage supports it.</span>
      </label>
      <div className="new-project-row">
        <button type="button" className="btn primary" onClick={send} disabled={state !== "idle"}>
          {state === "sending" ? "Sending…" : state === "sent" ? "Asked: see the chat" : "Suggest videos"}
        </button>
        <span className="muted small">{chosen.length ? `${chosen.length} folder${chosen.length > 1 ? "s" : ""}` : "all footage"}</span>
        {error && <span className="error small">{error}</span>}
      </div>
    </div>
  );
};
