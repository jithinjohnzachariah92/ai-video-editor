"use client";

/**
 * Posting a short from the YouTube app with a trending sound (the upload API can't attach those sounds):
 * the sound plan the project chat chose, the version without music to post, the steps in the app, and
 * linking the posted short back so its numbers count for this project.
 */
import { useRouter } from "next/navigation";
import { useState } from "react";

import { AskAgentButton } from "@/components/AskAgentButton";
import type { SoundPlan } from "@/server/analytics/music";

export interface Candidate {
  youtubeId: string;
  title: string;
  publishedAt: string | null;
  durationSeconds: number | null;
  thumbnailUrl: string | null;
  lengthMatches: boolean | null;
}

const CHOOSE = "Pick a trending sound for this short: check channel_insights and trending_music, research what's trending on " +
  "YouTube Shorts and the song's BPM, then save it with save_sound_plan, cut to its tempo with bin/ave tempo and render the " +
  "app version with bin/ave render --for-app. Tell me the sound, the part to use and why.";
const RENDER = "Render the app version of this short (bin/ave render <short> --for-app): same edit, no music, for adding the sound in the YouTube app.";

export const AppPostCard = ({ project, plan, app, appIsCurrent, candidates, linked, connected }: {
  project: string;
  plan: SoundPlan | null;
  app: { url: string; madeAt: string; durationSeconds: number | null } | null;
  /** The app version was made after the current final render (so it shows the same edit). */
  appIsCurrent: boolean;
  candidates: Candidate[];
  linked: { youtubeId: string; title: string }[];
  connected: boolean;
}) => {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const call = async (url: string, init: RequestInit) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(url, init);
      if (!response.ok) setError(((await response.json().catch(() => ({}))) as { error?: string }).error ?? `failed (${response.status})`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  };
  const link = (youtubeId: string, on: boolean) => call(`/api/projects/${encodeURIComponent(project)}/youtube-link`, {
    method: on ? "POST" : "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ youtubeId }),
  });

  return (
    <div className="card app-post">
      <h2>Post from the YouTube app <span className="muted small">for a trending sound</span></h2>
      <p className="muted small">YouTube&apos;s trending sounds can only be added in the YouTube app, so this short is posted from your phone instead of uploaded here.</p>

      <ol className="app-steps">
        <li>
          <strong>Sound.</strong>{" "}
          {plan ? (
            <span>
              {plan.url ? <a href={plan.url} target="_blank" rel="noreferrer">{plan.title}</a> : plan.title} by {plan.artist} · {plan.bpm} BPM, cut every {plan.beatsPerCut} beats · use <em>{plan.section}</em>
              <div className="muted small">{plan.why}</div>
            </span>
          ) : (
            <span className="muted">Not chosen yet. <AskAgentButton project={project} scope="edit" label="Ask the project chat to choose one" message={CHOOSE} /></span>
          )}
        </li>
        <li>
          <strong>Version without music.</strong>{" "}
          {app && appIsCurrent ? (
            <a className="btn small" href={app.url} download={`${project}.app.mp4`}>Download {project}.app.mp4</a>
          ) : (
            <span className="muted">
              {app ? "The edit changed since it was made. " : "Not rendered yet. "}
              {plan && <AskAgentButton project={project} scope="edit" label="Ask the project chat to render it" message={RENDER} />}
            </span>
          )}
          <div className="muted small">AirDrop it to your phone (or save it to Photos via iCloud).</div>
        </li>
        <li>
          <strong>In the YouTube app:</strong> Create (+) → Upload a video → choose the file → <em>Add sound</em> → search for the song and set its start to the part above → lower <em>Original sound</em> if needed. Use the title and description from the package on this page; post it as private or public as you like.
        </li>
        <li>
          <strong>Link it here</strong> once it&apos;s up, so its numbers count for this project.
          {linked.length > 0 && (
            <ul className="link-list">
              {linked.map((v) => (
                <li key={v.youtubeId}>
                  <span className="badge stage-uploaded">linked</span> <a href={`/analytics/${v.youtubeId}`}>{v.title}</a>{" "}
                  <button type="button" className="btn ghost small" disabled={busy} onClick={() => void link(v.youtubeId, false)}>Unlink</button>
                </li>
              ))}
            </ul>
          )}
          {linked.length === 0 && (candidates.length ? (
            <ul className="link-list">
              {candidates.slice(0, 5).map((v) => (
                <li key={v.youtubeId}>
                  {v.thumbnailUrl && <img className="link-thumb" src={v.thumbnailUrl} alt="" referrerPolicy="no-referrer" />}
                  <span>{v.title} <span className="muted small">{v.publishedAt?.slice(0, 10)}{v.durationSeconds ? ` · ${Math.round(v.durationSeconds)} s` : ""}{v.lengthMatches ? " · same length" : ""}</span></span>
                  <button type="button" className="btn small primary" disabled={busy} onClick={() => void link(v.youtubeId, true)}>This is it</button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="muted small">
              No new short on the channel yet.{" "}
              {connected && <button type="button" className="btn ghost small" disabled={busy} onClick={() => void call("/api/analytics/sync", { method: "POST" })}>{busy ? "Syncing…" : "Sync now"}</button>}
            </div>
          ))}
        </li>
      </ol>
      {error && <p className="error small">{error}</p>}
    </div>
  );
};
