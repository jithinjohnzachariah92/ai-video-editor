"use client";

import { useRouter } from "next/navigation";
import { useState, type ChangeEvent } from "react";

interface Status {
  clientConfigured: boolean;
  connected: boolean;
  channel: { id: string; title: string; thumbnail: string | null } | null;
  analyticsAllowed: boolean;
  uploadsToday: number;
  uploadLimit: number;
  error: string | null;
}

/** Set up the Google client, connect or disconnect the channel. */
export const YouTubeConnection = ({ status }: { status: Status }) => {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const call = async (url: string, body?: unknown) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status})`);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const chooseFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) await call("/api/youtube/client", { json: await file.text() });
    event.target.value = "";
  };

  return (
    <div className="youtube-connection">
      <div className="step">
        <strong>1. Google client</strong>{" "}
        {status.clientConfigured ? <span className="badge stage-ready">added (in your Keychain)</span> : <span className="badge muted">not added</span>}
        <p className="muted small">The <code>client_secret_….json</code> of a <em>Desktop app</em> OAuth client from your Google Cloud project.</p>
        <label className="btn small">
          {status.clientConfigured ? "Replace client JSON" : "Choose client JSON"}
          <input type="file" accept="application/json,.json" onChange={(e) => void chooseFile(e)} hidden disabled={busy} />
        </label>
      </div>
      <div className="step">
        <strong>2. Your channel</strong>{" "}
        {status.connected
          ? <span className="badge stage-ready">connected{status.channel ? `: ${status.channel.title}` : ""}</span>
          : <span className="badge muted">not connected</span>}
        {status.error && <p className="error small">{status.error}</p>}
        <div className="new-project-row">
          {status.clientConfigured && <a className="btn primary small" href="/api/youtube/connect">{status.connected ? "Reconnect" : "Connect YouTube"}</a>}
          {status.connected && <button type="button" className="btn ghost small" disabled={busy} onClick={() => void call("/api/youtube/disconnect")}>Disconnect</button>}
        </div>
        {status.connected && (
          <p className="small">
            Analytics:{" "}
            {status.analyticsAllowed
              ? <span className="badge stage-ready">allowed (read-only)</span>
              : <><span className="badge warn-badge">not allowed yet</span> <span className="muted">Click Reconnect and allow &ldquo;View YouTube Analytics reports&rdquo;.</span></>}
          </p>
        )}
        <p className="muted small">
          The studio asks to upload videos and set thumbnails, to read your channel, and to read its analytics (views,
          retention, impressions; never earnings). For analytics, enable the <em>YouTube Analytics API</em> and the{" "}
          <em>YouTube Reporting API</em> in your Google Cloud project (APIs &amp; Services → Library).
        </p>
      </div>
      <p className="muted small">Uploads today: {status.uploadsToday} / {status.uploadLimit} (YouTube's daily limit resets at midnight Pacific).</p>
      {error && <div className="banner error-banner">{error}</div>}
    </div>
  );
};
