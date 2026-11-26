"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

/** Create a project (storyboard template via the toolkit) and open it. */
export const NewProjectForm = () => {
  const router = useRouter();
  const [name, setName] = useState("");
  const [format, setFormat] = useState("vertical");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/projects", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: name.trim(), format }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Couldn't create the project");
      router.push(`/projects/${encodeURIComponent(name.trim())}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <form className="new-project" onSubmit={submit}>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="new_project_name" aria-label="Project name" />
      <select value={format} onChange={(e) => setFormat(e.target.value)} aria-label="Format">
        <option value="vertical">Vertical (reel / short)</option>
        <option value="landscape">Landscape (YouTube)</option>
        <option value="square">Square</option>
      </select>
      <button type="submit" className="btn primary" disabled={busy || !name.trim()}>New project</button>
      {error && <span className="error small">{error}</span>}
    </form>
  );
};
