"use client";

/**
 * A project's way to YouTube: review and edit the package the agent wrote, pick a thumbnail, approve the
 * package, then upload as private and watch it go. Every rule is checked on the server (the toolkit and
 * the readiness check); this card only shows the result and the next step.
 */
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { AskAgentButton } from "@/components/AskAgentButton";
import { useStreamEvents } from "@/components/ProjectStream";
import { sendPercent, studioUrl, timeLeft, uploadPhase, type UploadPhase, type UploadView } from "@/lib/uploadView";
import { PREVIEW_LABELS, type DescriptionPreview } from "@/lib/packagePreview";
import type { Visibility } from "@/lib/youtubeVisibility";
import type { YouTubePackage } from "@/server/youtube/packageFiles";

/** What the card asks the YouTube chat for; the how lives in docs/agent/packaging_for_youtube.md. */
const prepareMessage = (project: string, update: boolean) =>
  `${update ? "Update" : "Prepare"} the YouTube package for ${project} for its current final render: thumbnail options, ` +
  "then the title, description, tags and the rest. Tell me what you chose and why.";

const CATEGORIES: Record<string, string> = {
  "19": "Travel & Events", "22": "People & Blogs", "26": "Howto & Style", "24": "Entertainment", "27": "Education",
  "10": "Music", "1": "Film & Animation", "17": "Sports", "15": "Pets & Animals", "28": "Science & Technology",
  "2": "Autos & Vehicles", "20": "Gaming", "23": "Comedy", "25": "News & Politics", "29": "Nonprofits & Activism",
};

/** A desktop notification that opens `url` when clicked (only if the creator allowed notifications). */
const notify = (title: string, body: string, url?: string) => {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const n = new Notification(title, { body });
  if (url) n.onclick = () => { window.open(url, "_blank", "noopener"); n.close(); };
};

/** Speed and time left from the last few progress readings (bytes, ms). */
const estimate = (samples: { bytes: number; at: number }[], total: number): string => {
  if (samples.length < 2) return "";
  const first = samples[0];
  const last = samples[samples.length - 1];
  const rate = (last.bytes - first.bytes) / ((last.at - first.at) / 1000);
  if (!(rate > 0)) return "";
  const seconds = (total - last.bytes) / rate;
  const left = seconds < 90 ? `${Math.ceil(seconds)} s left` : `${Math.ceil(seconds / 60)} min left`;
  return `${(rate / 1024 ** 2).toFixed(1)} MB/s · ${left}`;
};

interface Props {
  project: string;
  pkg: YouTubePackage | null;
  thumbnails: { path: string; url: string }[];
  packageSubject: string | null;
  packageApproved: boolean;
  packageForThisRender: boolean;
  problems: string[];
  blockers: string[];
  upload: UploadView | null;
  /** Who can see the video on YouTube now, from the last channel sync (lib/youtubeVisibility.ts). */
  visibility: Visibility | null;
  /** The description as uploaded, as it will be uploaded, or as written (lib/packagePreview.ts says which). */
  description: DescriptionPreview | null;
}

const send = async (url: string, method: string, body?: unknown) => {
  const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const data = (await response.json()) as { error?: string; upload?: UploadView };
  if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status})`);
  return data;
};

const bytes = (n: number) => `${(n / 1024 ** 2).toFixed(0)} MB`;

export const YouTubeCard = (props: Props) => {
  const router = useRouter();
  const api = `/api/projects/${encodeURIComponent(props.project)}`;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<YouTubePackage | null>(props.pkg);
  const [tagsText, setTagsText] = useState((props.pkg?.tags ?? []).join(", "));
  const [upload, setUpload] = useState<UploadView | null>(props.upload);
  const samples = useRef<{ bytes: number; at: number }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const act = async (action: () => Promise<unknown>) => {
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

  // The server announces every change to the upload (bytes sent, done, YouTube's processing): re-read it,
  // and tell the creator when a phase ends, even if this tab is in the background.
  useStreamEvents((event) => {
    if (event.kind !== "upload") return;
    void send(`${api}/upload`, "GET").then((data) => {
      const next = (data as { upload: UploadView | null }).upload;
      const before: UploadPhase | null = upload ? uploadPhase(upload) : null;
      const after: UploadPhase | null = next ? uploadPhase(next) : null;
      if (next?.status === "uploading") {
        samples.current = [...samples.current, { bytes: next.bytesSent, at: Date.now() }].slice(-8);
      } else {
        samples.current = [];
      }
      setUpload(next);
      if (before === after || !next) return;
      const url = next.youtubeId ? studioUrl(next.youtubeId) : undefined;
      if (after === "processing") notify("Uploaded to YouTube", "YouTube is processing it now. Click to open YouTube Studio.", url);
      if (after === "ready") notify("Ready on YouTube", "Processing finished (still private). Click to open YouTube Studio.", url);
      if (after === "problem") notify("YouTube problem", next.processingReason ?? "See YouTube Studio.", url);
      if (after === "stopped") notify("Upload stopped", next.error ?? "Open the studio to retry.");
      router.refresh(); // the stage and the projects page change with the phase
    }).catch(() => {});
  });

  const save = (changes: Partial<YouTubePackage>) => act(async () => {
    if (!draft) return;
    const next = { ...draft, ...changes, tags: tagsText.split(",").map((t) => t.trim()).filter(Boolean) };
    await send(`${api}/package`, "PUT", { package: next });
    setEditing(false);
  });

  if (!props.pkg || !draft) {
    return (
      <div className="card">
        <h2>Package and upload</h2>
        <p className="muted">No package yet: the agent writes the title, description, tags and thumbnail options for you to review here.</p>
        <AskAgentButton project={props.project} scope="youtube" primary label="Ask the agent to prepare it" message={prepareMessage(props.project, false)} />
        {props.blockers.length > 0 && <ul className="blockers">{props.blockers.map((b) => <li key={b}>{b}</li>)}</ul>}
      </div>
    );
  }

  const phase = upload ? uploadPhase(upload) : null;
  const done = upload?.status === "done" ? upload : null;
  /** The bytes are on YouTube (processing, ready or a YouTube-side problem). */
  const sent = Boolean(done);
  const uploading = upload?.status === "uploading" ? upload : null;
  const failed = upload?.status === "failed" ? upload : null;
  const canUpload = props.blockers.length === 0;

  return (
    <div className="card youtube-card">
      <h2>Package and upload <span className="muted small">uploads are private</span></h2>

      {sent && upload?.youtubeId && (
        <div className={`yt-status yt-status-${phase}`}>
          {phase === "processing" && (
            <>
              <div><span className="spinner small" aria-hidden /> <strong>Uploaded.</strong> YouTube is processing it (SD, HD, then 4K and its checks)
                {upload.processingPercent ? ` · ${upload.processingPercent}%` : ""}
                {timeLeft(upload.processingTimeLeftMs) ? ` · ${timeLeft(upload.processingTimeLeftMs)}` : ""}</div>
              {upload.processingPercent ? <div className="progress"><div style={{ width: `${upload.processingPercent}%` }} /></div> : null}
            </>
          )}
          {phase === "unchecked" && (
            <div>
              <strong>Uploaded.</strong> The studio couldn&apos;t check YouTube&apos;s processing: {upload.processingReason}{" "}
              <button type="button" className="btn small" disabled={busy}
                onClick={() => void act(() => send(`${api}/upload/processing`, "POST"))}>Check again</button>
            </div>
          )}
          {phase === "ready" && (
            <div>
              <span className={`badge ${props.visibility?.key === "public" || props.visibility?.key === "unlisted" ? "status-done" : "status-plain"}`}
                title={props.visibility?.asOf ?? undefined}>
                {props.visibility && props.visibility.key !== "unknown" ? props.visibility.label : "Uploaded as private"}
              </span>{" "}
              Processing finished.
            </div>
          )}
          {phase === "problem" && <div className="error">YouTube: {upload.processingReason}</div>}
          <a className="btn primary" href={studioUrl(upload.youtubeId)} target="_blank" rel="noreferrer">Open in YouTube Studio</a>
          {upload.thumbnailStatus === "failed" && <p className="error small">Thumbnail not set: {upload.thumbnailError}</p>}
          <p className="muted small">Make it public, schedule it, or change anything there; the studio's package stays as you approved it.</p>
        </div>
      )}

      {!editing ? (
        <div className="package-view">
          <div className="field-label">Title <span className="muted">({props.pkg.title.length}/100)</span></div>
          <p className="package-title">{props.pkg.title}</p>
          <div className="field-label">
            Description{props.description && PREVIEW_LABELS[props.description.source] && (
              <span className="muted"> ({PREVIEW_LABELS[props.description.source]})</span>
            )}
          </div>
          <pre className="package-description">{props.description?.text ?? props.pkg.description}</pre>
          {props.description?.note && <p className="muted small">{props.description.note}</p>}
          <div className="field-label">Tags <span className="muted">({props.pkg.tags.length})</span></div>
          <p className="muted small">{props.pkg.tags.join(" · ")}</p>
          <p className="muted small">
            {CATEGORIES[props.pkg.category] ?? props.pkg.category} · {props.pkg.language}
            {props.pkg.audio_language ? ` · spoken: ${props.pkg.audio_language}` : ""}
            {` · made for kids: ${props.pkg.made_for_kids ? "yes" : "no"} · altered/synthetic content: ${props.pkg.synthetic_media ? "yes" : "no"}`}
          </p>
          {!done && <button type="button" className="btn ghost small" onClick={() => setEditing(true)} disabled={busy}>Edit</button>}
        </div>
      ) : (
        <div className="package-edit">
          <label className="field"><span className="field-label">Title ({draft.title.length}/100)</span>
            <input value={draft.title} maxLength={100} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
          <label className="field"><span className="field-label">Description</span>
            <textarea rows={10} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
            <span className="field-hint">{"{{chapters}}"} becomes the chapter list; {"{{link:<project>}}"} that project's YouTube link.</span></label>
          <label className="field"><span className="field-label">Tags (comma separated)</span>
            <input value={tagsText} onChange={(e) => setTagsText(e.target.value)} /></label>
          <div className="new-project-row">
            <label className="field"><span className="field-label">Category</span>
              <select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>
                {Object.entries(CATEGORIES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select></label>
            <label className="field"><span className="field-label">Language</span>
              <input value={draft.language} size={6} onChange={(e) => setDraft({ ...draft, language: e.target.value })} /></label>
            <label className="field"><span className="field-label">Spoken</span>
              <input value={draft.audio_language ?? ""} size={6} placeholder="none"
                onChange={(e) => setDraft({ ...draft, audio_language: e.target.value || undefined })} /></label>
          </div>
          <label><input type="checkbox" checked={draft.made_for_kids} onChange={(e) => setDraft({ ...draft, made_for_kids: e.target.checked })} /> Made for kids</label>
          <label><input type="checkbox" checked={draft.synthetic_media} onChange={(e) => setDraft({ ...draft, synthetic_media: e.target.checked })} /> Shows realistic altered or AI-generated people, places or events</label>
          <div className="new-project-row">
            <button type="button" className="btn primary small" disabled={busy} onClick={() => void save({})}>Save</button>
            <button type="button" className="btn ghost small" disabled={busy} onClick={() => { setDraft(props.pkg); setTagsText(props.pkg!.tags.join(", ")); setEditing(false); }}>Cancel</button>
          </div>
        </div>
      )}

      <div className="field-label">Thumbnail</div>
      {props.thumbnails.length === 0 ? <p className="muted small">No thumbnail options yet: ask the agent for some.</p> : (
        <div className="thumbs">
          {props.thumbnails.map((t) => (
            <button key={t.path} type="button" disabled={busy || Boolean(done)}
              className={`thumb ${props.pkg!.thumbnail === t.path ? "thumb-chosen" : ""}`}
              onClick={() => props.pkg!.thumbnail !== t.path && void save({ thumbnail: t.path })}>
              <img src={t.url} alt={t.path} />
            </button>
          ))}
        </div>
      )}

      {!props.packageForThisRender && !done && (
        <div className="banner warn-banner">
          This package was written for an older render.{" "}
          <AskAgentButton project={props.project} scope="youtube" label="Ask the agent to update it" message={prepareMessage(props.project, true)} />
        </div>
      )}
      {props.problems.length > 0 && <ul className="blockers">{props.problems.map((p) => <li key={p}>{p}</li>)}</ul>}

      {!done && (
        <div className="publish-approval">
          {props.packageApproved ? (
            <>
              <span className="badge stage-ready">package approved</span>
              <button type="button" className="btn ghost small" disabled={busy || Boolean(uploading)} onClick={() => void act(() => send(`${api}/package/approval`, "DELETE"))}>Withdraw</button>
            </>
          ) : props.packageSubject && props.packageForThisRender && props.problems.length === 0 && !editing ? (
            <button type="button" className="btn small" disabled={busy} onClick={() => void act(() => send(`${api}/package/approval`, "POST", { subject: props.packageSubject }))}>Approve package</button>
          ) : null}
        </div>
      )}

      {uploading && (
        <div className="upload-progress">
          <div>
            <span className="spinner small" aria-hidden /> <strong>Uploading {sendPercent(uploading)}%</strong> · {bytes(uploading.bytesSent)} of {bytes(uploading.totalBytes)}
            {estimate(samples.current, uploading.totalBytes) && <span className="muted small"> · {estimate(samples.current, uploading.totalBytes)}</span>}
            {uploading.error ? <span className="muted small"> · {uploading.error}</span> : null}
          </div>
          <div className="progress"><div style={{ width: `${sendPercent(uploading)}%` }} /></div>
          <p className="muted small">It continues by itself after a dropped connection, sleep or a studio restart.</p>
        </div>
      )}
      {failed && (
        <div className="banner warn-banner">
          Upload stopped at {bytes(failed.bytesSent)} of {bytes(failed.totalBytes)}: {failed.error}
          <button type="button" className="btn small primary" disabled={busy} onClick={() => void act(async () => { await send(`${api}/upload/retry`, "POST"); setUpload({ ...failed, status: "uploading" }); })}>Retry upload</button>
        </div>
      )}
      {!done && !uploading && (
        <div className="upload-action">
          <button type="button" className="btn primary" disabled={busy || !canUpload}
            onClick={() => {
              if (!window.confirm("Upload this video to YouTube as private?")) return;
              // asked now, while the creator is clicking: later we tell them when YouTube is done
              if (typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission();
              void act(async () => { const data = await send(`${api}/upload`, "POST"); setUpload(data.upload ?? null); });
            }}>
            Upload to YouTube (private)
          </button>
          {!canUpload && <ul className="blockers muted small">{props.blockers.filter((b) => !props.problems.includes(b)).map((b) => <li key={b}>{b}</li>)}</ul>}
        </div>
      )}
      {error && <div className="banner error-banner">{error}</div>}
    </div>
  );
};
