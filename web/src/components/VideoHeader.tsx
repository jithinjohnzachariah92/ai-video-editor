/**
 * The top of a video's pages: back to Content, its picture, title and stage, and the video's sections
 * (Editor: the project chat; YouTube: package and upload), like a video's sections in YouTube Studio.
 * The YouTube section opens once the render is approved (hasYouTubePage).
 */
import Link from "next/link";
import type { ReactNode } from "react";

import { hasYouTubePage, STAGE_LABELS, youTubePagePath, type Stage } from "@/lib/projectStage";

export const VideoHeader = ({ project, title, parent, kind, stage, thumbnail, active, children }: {
  project: string;
  title: string;
  parent: string | null;
  kind: "video" | "short";
  stage: Stage;
  thumbnail: string | null;
  active: "editor" | "youtube";
  /** Extra controls on the right (e.g. test / real video). */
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
            <span className={`badge stage-${stage}`}>{STAGE_LABELS[stage]}</span>
            {parent && <span className="muted small">from <Link href={`/projects/${encodeURIComponent(parent)}`}>{parent}</Link></span>}
            {title !== project && <span className="muted small">{project}</span>}
          </div>
        </div>
        <div className="spacer" />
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
