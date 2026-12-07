"use client";

import { useRouter } from "next/navigation";

import { projectSlug } from "@/lib/projectSlug";
import { useState, type FormEvent } from "react";

const postJson = async (url: string, body: unknown) => {
  const response = await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = (await response.json()) as { error?: string };
  if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status})`);
};

/**
 * Create a project (storyboard template via the toolkit) and open it.
 * An optional first brief is sent to the agent as soon as the project exists.
 */
export const NewProjectForm = () => {
  const router = useRouter();
  const [name, setName] = useState("");
  const [format, setFormat] = useState("vertical");
  const [brief, setBrief] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const project = projectSlug(name.trim());
    setBusy(true);
    setError(null);
    try {
      await postJson("/api/projects", { name: project, format });
      if (brief.trim()) await postJson(`/api/projects/${encodeURIComponent(project)}/messages`, { text: brief.trim() });
      router.push(`/projects/${encodeURIComponent(project)}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <form className="new-project" onSubmit={submit}>
      <div className="new-project-row">
        <label className="field">
          <span className="field-label">Video name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Bond Street reel" />
          <span className="field-hint">{name.trim() ? `Saved as ${projectSlug(name.trim())}` : "Any name; spaces are fine"}</span>
        </label>
        <label className="field">
          <span className="field-label">Format</span>
          <select value={format} onChange={(e) => setFormat(e.target.value)}>
            <option value="vertical">Vertical (reel / short)</option>
            <option value="landscape">Landscape (YouTube)</option>
            <option value="square">Square</option>
          </select>
        </label>
      </div>
      <label className="field">
        <span className="field-label">First brief for the agent (optional)</span>
        <textarea value={brief} onChange={(e) => setBrief(e.target.value)} rows={2}
          placeholder="Make a 20-second vertical reel of the Bond Street lights from raw footage/lights. Show me the storyboard first." />
      </label>
      <div className="new-project-row">
        <button type="submit" className="btn primary" disabled={busy || !name.trim()}>
          {brief.trim() ? "Create and send brief" : "New project"}
        </button>
        {error && <span className="error small">{error}</span>}
      </div>
    </form>
  );
};
