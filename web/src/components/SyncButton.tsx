"use client";

/** Sync now: runs the analytics sync and re-renders the page with what it brought in. */
import { useRouter } from "next/navigation";
import { useState } from "react";

export const SyncButton = ({ running: initiallyRunning }: { running: boolean }) => {
  const router = useRouter();
  const [running, setRunning] = useState(initiallyRunning);
  const [error, setError] = useState<string | null>(null);
  const sync = async () => {
    setRunning(true);
    setError(null);
    try {
      const response = await fetch("/api/analytics/sync", { method: "POST" });
      if (!response.ok) setError(((await response.json()) as { error?: string }).error ?? `sync failed (${response.status})`);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  };
  return (
    <span className="sync-button">
      <button type="button" className="btn small" disabled={running} onClick={() => void sync()}>
        {running ? <><span className="spinner small" aria-hidden /> Syncing…</> : "Sync now"}
      </button>
      {error && <span className="error small"> {error}</span>}
    </span>
  );
};
