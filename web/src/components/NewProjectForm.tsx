"use client";

import { useRouter } from "next/navigation";

import { FootagePicker, type FootageChoice } from "@/components/FootagePicker";
import { firstBrief } from "@/lib/newProject";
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
 * Create a project (storyboard template via the toolkit) and open it. The footage is picked from the folders
 * under raw footage/, not typed: one folder becomes the storyboard's source, and the first brief (optional,
 * sent as soon as the project exists) names every picked folder exactly.
 */
export const NewProjectForm = ({ folders }: { folders: FootageChoice[] }) => {
  const router = useRouter();
  const [name, setName] = useState("");
  const [format, setFormat] = useState("vertical");
  const [brief, setBrief] = useState("");
  const [footage, setFootage] = useState<string[]>(folders.length === 1 ? [folders[0].name] : []);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const project = projectSlug(name.trim());
    setBusy(true);
    setError(null);
    try {
      await postJson("/api/projects", { name: project, format, footage });
      const text = firstBrief(footage, brief);
      if (text) await postJson(`/api/projects/${encodeURIComponent(project)}/messages`, { text });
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
      <FootagePicker folders={folders} chosen={footage} onChange={setFootage} />
      <label className="field">
        <span className="field-label">First brief for the agent (optional)</span>
        <textarea value={brief} onChange={(e) => setBrief(e.target.value)} rows={2}
          placeholder="e.g. A 20-second reel of the Bond Street lights, hook in the first 1.5 s. Show me the storyboard first." />
        {footage.length > 0 && (
          <span className="field-hint">
            {brief.trim()
              ? "The footage you picked goes to the agent by name: no need to type paths."
              : "The footage you picked is saved with the project. Add a brief to tell the agent what to make."}
          </span>
        )}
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
