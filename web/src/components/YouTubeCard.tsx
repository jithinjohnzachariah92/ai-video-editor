"use client";

/**
 * A project's way to YouTube: review and edit the package the agent wrote, pick a thumbnail, approve the
 * package, then upload as private and watch it go. Every rule is checked on the server (the toolkit and
 * the readiness check); this card only shows the result and the next step.
 */
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { AskAgentButton } from "@/components/AskAgentButton";
import type { YouTubePackage } from "@/server/youtube/packageFiles";

/** What the card asks the agent for; the how lives in docs/agent/packaging_for_youtube.md. */
const prepareMessage = (project: string, update: boolean) =>
  `${update ? "Update" : "Prepare"} the YouTube package for ${project} for its current final render, following ` +
  "docs/agent/packaging_for_youtube.md and my playbook: thumbnail options with bin/ave thumbnails, then the title, " +
  `description, tags and the rest saved with bin/ave package ${project} --file -. Tell me what you chose and why.`;

const CATEGORIES: Record<string, string> = {
  "19": "Travel & Events", "22": "People & Blogs", "26": "Howto & Style", "24": "Entertainment", "27": "Education",
  "10": "Music", "1": "Film & Animation", "17": "Sports", "15": "Pets & Animals", "28": "Science & Technology",
  "2": "Autos & Vehicles", "20": "Gaming", "23": "Comedy", "25": "News & Politics", "29": "Nonprofits & Activism",
};

export interface UploadView {
  id: number;
  runId: string;
  status: "uploading" | "done" | "failed" | "cancelled";
  bytesSent: number;
  totalBytes: number;
  youtubeId: string | null;
  error: string | null;
  thumbnailStatus: string;
  thumbnailError: string | null;
}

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

  // while an upload runs, follow its progress
  const poll = useCallback(async () => {
    const data = (await send(`${api}/upload`, "GET").catch(() => null)) as { upload: UploadView | null } | null;
    if (!data) return;
    setUpload(data.upload);
    if (data.upload?.status !== "uploading") router.refresh();
  }, [api, router]);
  useEffect(() => {
    if (upload?.status !== "uploading") return;
    const id = setInterval(() => void poll(), 2000);
    return () => clearInterval(id);
  }, [upload?.status, poll]);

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
        <AskAgentButton project={props.project} primary label="Ask the agent to prepare it" message={prepareMessage(props.project, false)} />
        {props.blockers.length > 0 && <ul className="blockers">{props.blockers.map((b) => <li key={b}>{b}</li>)}</ul>}
      </div>
    );
  }

  const done = upload?.status === "done" ? upload : null;
  const uploading = upload?.status === "uploading" ? upload : null;
  const failed = upload?.status === "failed" ? upload : null;
  const canUpload = props.blockers.length === 0;

  return (
    <div className="card youtube-card">
      <h2>Package and upload <span className="muted small">uploads are private</span></h2>

      {done && (
        <p>
          <span className="badge stage-uploaded">on YouTube (private)</span>{" "}
          <a href={`https://studio.youtube.com/video/${done.youtubeId}/edit`} target="_blank" rel="noreferrer">Open in YouTube Studio</a>
          {done.thumbnailStatus === "failed" && <span className="error small"> · thumbnail not set: {done.thumbnailError}</span>}
        </p>
      )}

      {!editing ? (
        <div className="package-view">
          <div className="field-label">Title <span className="muted">({props.pkg.title.length}/100)</span></div>
          <p className="package-title">{props.pkg.title}</p>
          <div className="field-label">Description</div>
          <pre className="package-description">{props.pkg.description}</pre>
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
          <AskAgentButton project={props.project} label="Ask the agent to update it" message={prepareMessage(props.project, true)} />
        </div>
      )}
      {props.problems.length > 0 && <ul className="blockers">{props.problems.map((p) => <li key={p}>{p}</li>)}</ul>}

      {!done && (
        <div className="approval">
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
          <span className="spinner small" aria-hidden /> Uploading {bytes(uploading.bytesSent)} of {bytes(uploading.totalBytes)}
          {uploading.error ? <span className="muted small"> · {uploading.error}</span> : null}
          <div className="progress"><div style={{ width: `${Math.round((uploading.bytesSent / uploading.totalBytes) * 100)}%` }} /></div>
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
            onClick={() => window.confirm("Upload this video to YouTube as private?") && void act(async () => { const data = await send(`${api}/upload`, "POST"); setUpload(data.upload ?? null); })}>
            Upload to YouTube (private)
          </button>
          {!canUpload && <ul className="blockers muted small">{props.blockers.filter((b) => !props.problems.includes(b)).map((b) => <li key={b}>{b}</li>)}</ul>}
        </div>
      )}
      {error && <div className="banner error-banner">{error}</div>}
    </div>
  );
};
