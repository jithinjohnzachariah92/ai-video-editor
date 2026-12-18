"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const call = async (url: string, method: "POST" | "DELETE", body: unknown) => {
  const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await response.json()) as { error?: string };
  if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status})`);
};

const useAction = () => {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
};

/** Approve the latest final render for YouTube, or withdraw the approval. */
export const ApprovalControl = ({ project, runId, approved, canApprove }: {
  project: string; runId: string; approved: boolean; canApprove: boolean;
}) => {
  const { busy, error, run } = useAction();
  const url = `/api/projects/${encodeURIComponent(project)}/approval`;
  return (
    <div className="publish-approval">
      {approved ? (
        <>
          <span className="badge stage-ready">approved for YouTube</span>
          <button type="button" className="btn ghost small" disabled={busy} onClick={() => void run(() => call(url, "DELETE", { runId }))}>Withdraw</button>
        </>
      ) : canApprove ? (
        <button type="button" className="btn primary" disabled={busy}
          onClick={() => window.confirm("Approve this render for YouTube? Watch it through first: this is what will be uploaded.") && void run(() => call(url, "POST", { runId }))}>
          Approve for YouTube
        </button>
      ) : null}
      {error && <span className="error small">{error}</span>}
    </div>
  );
};

/** Mark the whole project as a real video or a test. */
export const PurposeControl = ({ project, purpose }: { project: string; purpose: "video" | "test" }) => {
  const { busy, error, run } = useAction();
  const next = purpose === "test" ? "video" : "test";
  return (
    <span className="purpose-control">
      <button type="button" className="btn ghost small" disabled={busy}
        onClick={() => void run(() => call(`/api/projects/${encodeURIComponent(project)}/purpose`, "POST", { purpose: next }))}>
        {purpose === "test" ? "Mark as a real video" : "Mark as test"}
      </button>
      {error && <span className="error small">{error}</span>}
    </span>
  );
};
