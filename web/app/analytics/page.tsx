import Link from "next/link";

import { StatTile } from "@/components/charts";
import { NicheResearch } from "@/components/NicheResearch";
import { SyncButton } from "@/components/SyncButton";
import { ago, compact, hours, percent, shortDate } from "@/lib/format";
import { YOUTUBE_ACCOUNT_PATH } from "@/lib/routes";
import { analyticsService } from "@/server/analytics/analyticsService";
import { channelIntelligence } from "@/server/analytics/intelligence";
import { topSearchTerm } from "@/server/analytics/store";
import { channelOverview } from "@/server/analytics/views";
import { getDb } from "@/server/db/client";
import { connectionStatus } from "@/server/youtube/youtubeService";

export const dynamic = "force-dynamic";

const clock = (s: number | null) => (s === null ? "" : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`);

/** The channel's numbers, synced from YouTube: the last 28 days, and every video. */
const AnalyticsPage = async ({ searchParams }: { searchParams: Promise<{ kind?: string }> }) => {
  const kind = (await searchParams).kind === "shorts" ? "shorts" : (await searchParams).kind === "videos" ? "videos" : "all";
  const [status, connection] = [analyticsService().status(), await connectionStatus()];
  const overview = channelOverview(getDb());
  const last = status.lastSync;
  const { insights, records } = channelIntelligence(getDb());
  const videos = overview.videos.filter((v) => kind === "all" || (kind === "shorts") === v.short);

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Channel analytics</h1>
        <div className="sync-status muted small">
          {last ? <>Synced {ago(last.finishedAt)}{last.ok ? "" : ` · ${last.problems.length} problem${last.problems.length === 1 ? "" : "s"}`}</> : "Not synced yet"}
          {connection.connected && <SyncButton running={status.running} />}
        </div>
      </div>

      {!connection.connected && (
        <div className="banner warn-banner">Connect YouTube to bring in your channel&apos;s numbers. <Link href={YOUTUBE_ACCOUNT_PATH}>YouTube account</Link></div>
      )}
      {connection.connected && !connection.analyticsAllowed && (
        <div className="banner warn-banner">
          Analytics need one more permission (read-only). On <Link href={YOUTUBE_ACCOUNT_PATH}>YouTube account</Link>, click Reconnect and
          allow &ldquo;View YouTube Analytics reports&rdquo;. In Google Cloud, also enable the YouTube Analytics API and the YouTube Reporting API.
        </div>
      )}
      {last && !last.ok && !last.needsReconnect && (
        <details className="banner warn-banner">
          <summary>The last sync had {last.problems.length} problem{last.problems.length === 1 ? "" : "s"}: {last.problems[0]?.message}</summary>
          <ul>{last.problems.map((p, i) => <li key={i} className="small">{p.step}{p.video ? ` (${p.video})` : ""}: {p.message}</li>)}</ul>
        </details>
      )}

      <section className="stat-row">
        <StatTile label="Views" value={compact(overview.views)} note={`last ${overview.days} days`} />
        <StatTile label="Watch time (hours)" value={hours(overview.watchHours)} note={`last ${overview.days} days`} />
        <StatTile label="Subscribers gained" value={compact(overview.subscribers)} note={`last ${overview.days} days`} />
        <StatTile label="Impressions" value={compact(overview.impressions)} note="thumbnails shown on YouTube" />
        <StatTile label="Impressions CTR" value={percent(overview.ctr)} note="share that clicked to watch" />
      </section>
      {overview.impressions === 0 && last?.ok && (
        <p className="muted small">Impressions and CTR come from YouTube&apos;s daily reports, which start arriving about a day after the first sync and cover the 30 days before it.</p>
      )}

      <section className="card insights">
        <h2>What your numbers say</h2>
        {insights.length === 0 ? (
          <p className="muted small">
            {records.length < 4
              ? "Not enough videos with data yet to compare choices. Findings appear as videos gather impressions and views."
              : "No difference big enough to report yet between your videos' choices."}
          </p>
        ) : (
          <ul className="insight-list">
            {insights.slice(0, 8).map((i) => (
              <li key={`${i.kind}-${i.metric}-${i.trait}`}>
                <span className={`badge confidence-${i.confidence}`}>{i.confidence}</span> {i.statement}
              </li>
            ))}
          </ul>
        )}
        <p className="muted small">
          Computed from your channel, Shorts and videos compared separately. Anecdotal = fewer than 5 videos a side: a hint to test,
          not a rule. Correlation, not proof. The agents read these (and YouTube&apos;s own guidance) before proposing edits, shorts and packages.
        </p>
      </section>

      <section className="card">
        <h2>What&apos;s working in a niche</h2>
        <NicheResearch defaultQuery={topSearchTerm(getDb()) ?? ""} />
      </section>

      <nav className="tabs">
        {(["all", "videos", "shorts"] as const).map((k) => (
          <Link key={k} href={k === "all" ? "/analytics" : `/analytics?kind=${k}`} className={`tab ${kind === k ? "tab-active" : ""}`}>
            {k === "all" ? "All" : k === "videos" ? "Videos" : "Shorts"}
          </Link>
        ))}
      </nav>
      {videos.length === 0 ? (
        <p className="muted">{last ? "No videos here." : "Your videos appear after the first sync."}</p>
      ) : (
        <table className="content-table">
          <thead>
            <tr>
              <th>Video</th><th>Published</th><th className="num">Views</th><th className="num">Avg % viewed</th>
              <th className="num">Impressions</th><th className="num">CTR</th><th className="num">Likes</th><th className="num">Comments</th>
            </tr>
          </thead>
          <tbody>
            {videos.map((v) => (
              <tr key={v.youtubeId}>
                <td>
                  <Link href={`/analytics/${v.youtubeId}`} className="video-cell">
                    <span className={`thumb-cell ${v.short ? "thumb-vertical" : ""}`}>
                      {v.thumbnailUrl ? <img src={v.thumbnailUrl} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="thumb-empty">no thumbnail</span>}
                      {v.durationSeconds ? <span className="thumb-length">{clock(v.durationSeconds)}</span> : null}
                    </span>
                    <span className="video-text">
                      <span className="video-title">{v.title}</span>
                      <span className="muted small">{v.short ? "Short" : "Video"} · {v.privacy ?? ""}{v.project ? ` · ${v.project}` : ""}</span>
                    </span>
                  </Link>
                </td>
                <td>{shortDate(v.publishedAt)}</td>
                <td className="num">{compact(v.viewCount)}</td>
                <td className="num">{v.viewedPct === null ? "—" : `${v.viewedPct.toFixed(1)}%`}</td>
                <td className="num">{compact(v.impressions)}</td>
                <td className="num">{percent(v.ctr)}</td>
                <td className="num">{compact(v.likeCount)}</td>
                <td className="num">{compact(v.commentCount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
};

export default AnalyticsPage;
