/**
 * The top of a video's pages: back to Content, its picture, title and stage, and the video's sections
 * (Editor: the project chat; YouTube: package and upload), like a video's sections in YouTube Studio.
 * The YouTube section opens once the render is approved (hasYouTubePage).
 */
import Link from "next/link";
import type { ReactNode } from "react";

import { StatusPill } from "@/components/StatusPill";
import { hasYouTubePage, youTubePagePath, type Stage } from "@/lib/projectStage";
import type { ProjectStatus } from "@/lib/projectStatus";

export const VideoHeader = ({ project, title, parent, kind, stage, status, thumbnail, active, actions, children }: {
  project: string;
  title: string;
  parent: string | null;
  kind: "video" | "short";
  stage: Stage;
  /** The project's one status (lib/projectStatus.ts), the same pill as on the Content list. */
  status: ProjectStatus;
  thumbnail: string | null;
  active: "editor" | "youtube";
  /** The page's main action for this stage (e.g. Approve for YouTube), in the header so it's never below the fold. */
  actions?: ReactNode;
  /** Secondary controls on the right (e.g. test / real video). */
  children?: ReactNode;
}) => {
  const editor = `/projects/${encodeURIComponent(project)}`;
  const youtubeOpen = hasYouTubePage(stage);
  return (
    <header className="video-header">
      <Link href="/" className="back muted small">← Content</Link>
      <div className="video-header-main">
        <span className={`video-header-thumb ${kind === "short" ? "thumb-vertical" : ""}`}>
          {thumbnail ? <img src={thumbnail} alt="" /> : null}
        </span>
        <div className="video-header-text">
          <h1>{title}</h1>
          <div className="video-header-meta">
            {kind === "short" && <span className="badge short">short</span>}
            <StatusPill status={status} />
            {parent && <span className="muted small">from <Link href={`/projects/${encodeURIComponent(parent)}`}>{parent}</Link></span>}
            {title !== project && <span className="muted small">{project}</span>}
          </div>
        </div>
        <div className="spacer" />
        {actions && <div className="video-header-actions">{actions}</div>}
        {children}
      </div>
      <nav className="tabs">
        <Link href={editor} className={`tab ${active === "editor" ? "tab-active" : ""}`}>Editor</Link>
        {youtubeOpen
          ? <Link href={youTubePagePath(project)} className={`tab ${active === "youtube" ? "tab-active" : ""}`}>YouTube</Link>
          : <span className="tab tab-disabled" title="Approve the final 4K render for YouTube first">YouTube</span>}
      </nav>
    </header>
  );
};
