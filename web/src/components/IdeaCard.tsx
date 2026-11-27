"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ideaBrief, type VideoIdea } from "@/lib/ideas";

const postJson = async (url: string, body: unknown) => {
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await response.json()) as { error?: string };
  if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status})`);
};

const length = (seconds: number) => (seconds >= 90 ? `~${Math.round(seconds / 60)} min` : `~${Math.round(seconds)} s`);

/** One suggested video. Starting it creates the project and gives the agent the idea's brief. */
/** `startedAs`: the project already started from this idea (linked by its recorded origin), if any. */
export const IdeaCard = ({ idea, startedAs }: { idea: VideoIdea; startedAs: string | null }) => {
  const router = useRouter();
  const [name, setName] = useState(idea.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    const project = name.trim();
    setBusy(true);
    setError(null);
    try {
      await postJson("/api/projects", { name: project, format: idea.format, idea: idea.id });
      await postJson(`/api/projects/${encodeURIComponent(project)}/messages`, { text: ideaBrief(idea) });
      router.push(`/projects/${encodeURIComponent(project)}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <li className="idea">
      <div className="idea-head">
        <span className={`badge ${idea.kind === "long" ? "story" : "short"}`}>{idea.kind} · {idea.format} · {length(idea.lengthSeconds)}</span>
        <strong>{idea.title}</strong>
      </div>
      <p>{idea.pitch}</p>
      <details>
        <summary className="muted small">Why this works with your footage · {idea.folder}</summary>
        <ul className="evidence">{idea.evidence.map((e) => <li key={e}>{e}</li>)}</ul>
        {idea.shorts.length > 0 && <p className="muted small">Shorts to spin off: {idea.shorts.join(" · ")}</p>}
        <p className="muted small">Brief the agent gets: {idea.brief}</p>
      </details>
      {startedAs ? (
        <a className="badge ok" href={`/projects/${encodeURIComponent(startedAs)}`}>started as {startedAs}: open</a>
      ) : (
        <div className="new-project-row">
          <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Project name" />
          <button type="button" className="btn primary" onClick={start} disabled={busy || !name.trim()}>
            {busy ? "Starting…" : "Start this video"}
          </button>
          {error && <span className="error small">{error}</span>}
        </div>
      )}
    </li>
  );
};
