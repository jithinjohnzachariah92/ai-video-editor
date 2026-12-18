import Link from "next/link";

import { EditIcon, ExternalIcon, MoreIcon, PublishIcon } from "@/components/icons";
import { NewProjectForm } from "@/components/NewProjectForm";
import { StatusPill } from "@/components/StatusPill";
import { StorageActions } from "@/components/StorageActions";
import { YouTubeCta } from "@/components/YouTubeCta";
import {
  CONTENT_TABS, contentTab, FILTER_LABELS, matchesFilter, matchesSearch, parseFilter, parseTab, STAGE_FILTERS, TAB_LABELS,
  type ContentTab, type StageFilter,
} from "@/lib/contentTabs";
import { compact } from "@/lib/format";
import { hasYouTubePage, youTubePagePath } from "@/lib/projectStage";
import { compareStatus, waitingFor } from "@/lib/projectStatus";
import { studioUrl } from "@/lib/uploadView";
import { SCOPE_LABELS, scopePath } from "@/server/agent/conversations";
import { getDb } from "@/server/db/client";
import { listFootageFolders } from "@/server/ideas/ideas";
import { contentRows, type ContentRow } from "@/server/workspace/contentRows";
import { paths } from "@/server/workspace/paths";
import { stageProjects } from "@/server/workspace/projectStages";
import { folderSize, formatBytes, freeDiskBytes, listProjects } from "@/server/workspace/projects";

// Reads the media workspace on every request: never prerender at build time.
export const dynamic = "force-dynamic";

const duration = (seconds: number | null | undefined) =>
  seconds == null ? null : `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;

/** A date as a number for sorting; missing or unreadable dates sort as the oldest. */
const timeOf = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : Number.NaN;
  return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
};

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

const NOTE_TEXT = {
  edited_since_render: "storyboard edited since this render",
  approval_outdated: "approved an older render",
  not_4k: "not 4K",
} as const;


/** Where the status pill leads: the chat that's waiting, the YouTube page for publishing, else the editor. */
const statusTarget = (row: ContentRow): string =>
  row.waiting[0] ? scopePath({ owner: row.project.name, scope: row.waiting[0] })
    : row.status.key === "publish" || row.status.key === "youtube" ? youTubePagePath(row.project.name)
      : `/projects/${encodeURIComponent(row.project.name)}`;

const statusAriaLabel = (row: ContentRow): string => {
  const waited = row.status.needsYou ? waitingFor(row.status.since) : null;
  const where = row.waiting[0] ? `open the ${SCOPE_LABELS[row.waiting[0]]}`
    : row.status.key === "publish" || row.status.key === "youtube" ? "open its YouTube page" : "open the project";
  return `${row.status.label}${waited ? `, ${waited}` : ""}: ${where}`;
};

const Thumb = ({ row }: { row: ContentRow }) => {
  const p = row.project;
  const length = duration(p.lastRender?.durationSeconds);
  return (
    <Link href={`/projects/${encodeURIComponent(p.name)}`} className={`thumb-cell ${p.format === "vertical" ? "thumb-vertical" : ""}`}>
      {row.thumbnail ? <img src={row.thumbnail} alt="" loading="lazy" /> : <span className="thumb-empty">{p.lastRun?.status === "running" ? "rendering…" : "no render yet"}</span>}
      {length && <span className="thumb-length">{length}</span>}
    </Link>
  );
};

const RowActions = ({ row }: { row: ContentRow }) => {
  const p = row.project;
  return (
    <div className="row-actions">
      <Link href={`/projects/${encodeURIComponent(p.name)}`} className="icon-btn" title="Edit: the project chat"><EditIcon /></Link>
      {hasYouTubePage(row.stage.stage) && (
        <Link href={youTubePagePath(p.name)} className="icon-btn" title="YouTube: package and upload"><PublishIcon /></Link>
      )}
      {row.youtubeId && (
        <a href={studioUrl(row.youtubeId)} target="_blank" rel="noreferrer" className="icon-btn" title="Open in YouTube Studio"><ExternalIcon /></a>
      )}
      <details className="more">
        <summary className="icon-btn" title="Working files"><MoreIcon /></summary>
        <div className="menu">
          <div className="muted small">Working files: {formatBytes(p.workingBytes)}</div>
          <StorageActions project={p.name} workingBytes={p.workingBytes} archived={row.archived} />
        </div>
      </details>
    </div>
  );
};

const Row = ({ row, tab }: { row: ContentRow; tab: ContentTab }) => {
  const p = row.project;
  const subtitle = row.description
    ?? (p.kind === "short" && p.parent ? `Short from ${p.parent}` : p.title !== p.name ? p.name : null);
  return (
    <tr>
      <td className="video-cell">
        <Thumb row={row} />
        <div className="video-text">
          <Link href={`/projects/${encodeURIComponent(p.name)}`} className="video-title">{p.title}</Link>
          {subtitle && <div className="video-subtitle">{subtitle}</div>}
          {tab === "videos" && row.shorts > 0 && (
            <Link href={`/?tab=shorts&q=${encodeURIComponent(p.name)}`} className="muted small">{row.shorts} short{row.shorts > 1 ? "s" : ""}</Link>
          )}
          <RowActions row={row} />
        </div>
      </td>
      <td>
        <Link className="status-link" href={statusTarget(row)} aria-label={statusAriaLabel(row)}>
          <StatusPill status={row.status} />
          {row.waiting.length > 0 && <span className="muted small"> in the {row.waiting.map((s) => SCOPE_LABELS[s]).join(" and ")}</span>}
        </Link>
        {row.stage.notes.filter((n) => !(n === "edited_since_render" && row.status.key === "edited"))
          .map((n) => <div key={n} className="muted small">{NOTE_TEXT[n]}</div>)}
      </td>
      <td><YouTubeCta project={p.name} stage={row.stage.stage} upload={row.upload} />{!hasYouTubePage(row.stage.stage) && <span className="muted">–</span>}</td>
      <td>{row.date ? <><div>{day(row.date.iso)}</div><div className="muted small">{row.date.label}</div></> : <span className="muted">–</span>}</td>
      <td className="num">{duration(p.lastRender?.durationSeconds) ?? <span className="muted">–</span>}</td>
      <td className="num">{row.stats?.views != null ? <Link href={`/analytics/${row.stats.youtubeId}`}>{compact(row.stats.views)}</Link> : <span className="muted">–</span>}</td>
      <td className="num">{row.stats?.comments != null ? compact(row.stats.comments) : <span className="muted">–</span>}</td>
    </tr>
  );
};

const href = (tab: ContentTab, filter: StageFilter, q: string) => {
  const params = new URLSearchParams();
  if (tab !== "videos") params.set("tab", tab);
  if (filter !== "all") params.set("stage", filter);
  if (q) params.set("q", q);
  const query = params.toString();
  return query ? `/?${query}` : "/";
};

const EMPTY: Record<ContentTab, string> = {
  videos: "No videos yet. Get ideas from your footage, or Create a project.",
  shorts: "No shorts yet. On a long route video, ask its chat to propose shorts.",
  tests: "No test projects. Previews of a real video live inside that project (test renders).",
  archived: "Nothing archived.",
};

const ContentPage = async ({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) => {
  const query = await searchParams;
  const q = (query.q ?? "").trim();
  const filter = parseFilter(query.stage);
  const [projects, sharedBytes, freeBytes, footageFolders] = await Promise.all([
    listProjects(), folderSize(paths().sharedWorking), freeDiskBytes(), query.new === "1" ? listFootageFolders() : Promise.resolve([]),
  ]);
  let rows: ContentRow[] = [];
  let dbError: string | null = null;
  try {
    const db = getDb();
    rows = contentRows(stageProjects(projects, db), db);
  } catch (error) {
    dbError = (error as Error).message;
  }

  const found = rows.filter((r) => matchesSearch(q, [r.project.title, r.project.name, r.description, r.project.parent]));
  const inTab = (tab: ContentTab) => found.filter((r) => contentTab({ kind: r.project.kind, stage: r.stage.stage, archived: r.archived }) === tab);
  // a search lands on the first tab with results, unless a tab was chosen
  const tab = query.tab ? parseTab(query.tab) : q ? CONTENT_TABS.find((t) => inTab(t).length > 0) ?? "videos" : "videos";
  const shown = inTab(tab)
    .filter((r) => matchesFilter(r.status, filter))
    // newest first, then (stable) by status: what needs the creator first, longest waiting first
    .sort((a, b) => timeOf(b.date?.iso) - timeOf(a.date?.iso))
    .sort((a, b) => compareStatus(a.status, b.status));
  const inFilter = (f: StageFilter) => inTab(tab).filter((r) => matchesFilter(r.status, f)).length;
  const workingTotal = projects.reduce((sum, p) => sum + p.workingBytes, 0) + sharedBytes;

  return (
    <>
      <h1 className="page-title">Content</h1>
      {query.new === "1" && (
        <section className="card new-project-card">
          <h2>Create a project</h2>
          <NewProjectForm folders={footageFolders.map((f) => ({ name: f.name, clips: f.clips, size: formatBytes(f.bytes), scanned: f.scanned }))} />
        </section>
      )}
      {dbError && <div className="banner error-banner">Database: {dbError}</div>}

      <nav className="tabs">
        {CONTENT_TABS.map((t) => (
          <Link key={t} href={href(t, filter, q)} className={`tab ${t === tab ? "tab-active" : ""}`}>
            {TAB_LABELS[t]} <span className="tab-count">{inTab(t).length}</span>
          </Link>
        ))}
      </nav>
      <div className="filters">
        {STAGE_FILTERS.map((f) => (
          <Link key={f} href={href(tab, f, q)} className={`chip ${f === filter ? "chip-active" : ""} ${f === "needs" && inFilter(f) > 0 ? "chip-attention" : ""}`}>
            {FILTER_LABELS[f]} <span className="tab-count">{inFilter(f)}</span>
          </Link>
        ))}
        {q && <Link href={href(tab, filter, "")} className="chip chip-active">“{q}” ×</Link>}
      </div>

      {shown.length === 0 ? <p className="empty">{q || filter !== "all" ? "Nothing matches." : EMPTY[tab]}</p> : (
        <div className="table-scroll">
        <table className="content-table">
          <thead>
            <tr><th>Video</th><th>Stage</th><th>YouTube</th><th>Date</th><th className="num">Length</th><th className="num">Views</th><th className="num">Comments</th></tr>
          </thead>
          <tbody>{shown.map((row) => <Row key={row.project.name} row={row} tab={tab} />)}</tbody>
        </table>
        </div>
      )}

      <p className="muted small footer-note">
        Working files {formatBytes(workingTotal)} · free disk {freeBytes === null ? "–" : formatBytes(freeBytes)} · media workspace{" "}
        <code>{paths().home}</code> · shared caches {formatBytes(sharedBytes)}
      </p>
    </>
  );
};

export default ContentPage;
