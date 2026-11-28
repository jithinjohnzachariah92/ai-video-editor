import Link from "next/link";

import { YouTubeConnection } from "@/components/YouTubeConnection";
import { youTubePagePath } from "@/lib/projectStage";
import { getDb } from "@/server/db/client";
import { recentUploads } from "@/server/youtube/uploadStore";
import { connectionStatus } from "@/server/youtube/youtubeService";

export const dynamic = "force-dynamic";

const UploadsPage = async ({ searchParams }: { searchParams: Promise<{ connected?: string; error?: string }> }) => {
  const query = await searchParams;
  const status = await connectionStatus(Boolean(query.connected));
  const uploads = recentUploads(getDb());
  return (
    <div className="youtube">
      <div className="crumbs"><strong>YouTube account</strong> <span className="muted">· connection and uploads</span></div>
      {query.connected && <div className="banner ok-banner">YouTube connected.</div>}
      {query.error && <div className="banner error-banner">{query.error}</div>}
      <section className="card"><h2>Connection</h2><YouTubeConnection status={status} /></section>
      <section className="card">
        <h2>Uploads</h2>
        <p className="muted small">Every upload is private. Make a video public, or schedule it, in YouTube Studio.</p>
        {uploads.length === 0 ? <p className="muted">Nothing uploaded yet. Approve a render and its package on the project page, then upload.</p> : (
          <table className="projects">
            <thead><tr><th>Project</th><th>Status</th><th>Title</th><th>YouTube</th></tr></thead>
            <tbody>
              {uploads.map((u) => (
                <tr key={u.id}>
                  <td><Link href={youTubePagePath(u.project)}>{u.project}</Link></td>
                  <td>
                    <span className={`badge ${u.status === "done" ? "stage-uploaded" : u.status === "failed" ? "failed" : "running"}`}>
                      {u.status === "uploading" ? `uploading ${Math.round((u.bytesSent / u.totalBytes) * 100)}%` : u.status}
                    </span>
                    {u.error && <div className="muted small">{u.error}</div>}
                  </td>
                  <td>{String((u.metadata as { snippet?: { title?: string } }).snippet?.title ?? "")}</td>
                  <td>{u.youtubeId ? <a href={`https://studio.youtube.com/video/${u.youtubeId}/edit`} target="_blank" rel="noreferrer">open in Studio</a> : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
};

export default UploadsPage;
