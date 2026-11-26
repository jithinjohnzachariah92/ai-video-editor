"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const formatBytes = (bytes: number) =>
  bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : bytes >= 1024 ** 2 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;

/** Clear / archive buttons for one project's working files. */
export const StorageActions = ({ project, workingBytes, archived = false }: { project: string; workingBytes: number; archived?: boolean }) => {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const act = async (action: "clear" | "archive" | "unarchive") => {
    const prompts = {
      clear: `Delete ${formatBytes(workingBytes)} of working files for "${project}"? The next render rebuilds them.`,
      archive: `Archive "${project}"? Its working files (${formatBytes(workingBytes)}) are deleted; storyboard and exports are kept.`,
      unarchive: null,
    };
    if (prompts[action] && !window.confirm(prompts[action]!)) return;
    setBusy(true);
    setNote(null);
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(project)}/storage`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }),
      });
      const data = (await response.json()) as { freedBytes?: number; error?: string };
      if (!response.ok) throw new Error(data.error ?? "Failed");
      setNote(action === "unarchive" ? "Restored" : `Freed ${formatBytes(data.freedBytes ?? 0)}`);
      router.refresh();
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="storage-actions">
      {archived
        ? <button type="button" className="btn small" disabled={busy} onClick={() => void act("unarchive")}>Unarchive</button>
        : <>
            <button type="button" className="btn small" disabled={busy || workingBytes === 0} onClick={() => void act("clear")}>Clear</button>
            <button type="button" className="btn small" disabled={busy} onClick={() => void act("archive")}>Archive</button>
          </>}
      {note && <span className="muted small">{note}</span>}
    </div>
  );
};
