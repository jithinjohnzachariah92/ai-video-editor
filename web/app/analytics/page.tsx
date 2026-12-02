import Link from "next/link";

import { StatTile } from "@/components/charts";
import { NicheResearch } from "@/components/NicheResearch";
import { SyncButton } from "@/components/SyncButton";
import { ago, compact, hours, percent, shortDate } from "@/lib/format";
import { YOUTUBE_ACCOUNT_PATH } from "@/lib/routes";
import { analyticsService } from "@/server/analytics/analyticsService";
import type { Experiment } from "@/lib/experiments";
import { BREAKOUT, type KindBrief } from "@/lib/growth";
import { METRICS, type Metric } from "@/lib/insights";
import { channelGrowthBrief, channelIntelligence } from "@/server/analytics/intelligence";
import { topSearchTerm } from "@/server/analytics/store";
import { channelOverview } from "@/server/analytics/views";
import { getDb } from "@/server/db/client";
import { connectionStatus } from "@/server/youtube/youtubeService";

export const dynamic = "force-dynamic";

const pretty = (trait: string, value: string) => `${trait.replace(/^(thumb|desc|title)_/, "$1 ").replace(/_/g, " ")}: ${value}`;

/** One kind's growth brief: its usual, its breakouts and what they share, and the findings tied to growth. */
const BriefColumn = ({ b }: { b: KindBrief }) => (
  <div className="brief-column">
    <h3>{b.kind === "shorts" ? "Shorts" : "Videos"} <span className="muted small">{b.videos}</span></h3>
    {b.videos === 0 ? <p className="muted small">None on the channel yet.</p> : (
      <>
        <ul className="brief-typical small">
          {(Object.entries(b.typical) as [Metric, number][]).map(([m, v]) => (
            <li key={m}><span className="muted">Usual {METRICS[m].label}</span> {METRICS[m].format(v)}</li>
          ))}
        </ul>
        <h4>Breakouts <span className="muted small">first week {BREAKOUT}× the usual or more</span></h4>
        {b.breakouts.length === 0 ? <p className="muted small">None yet.</p> : (
          <ol className="brief-breakouts small">
            {b.breakouts.map((x) => (
              <li key={x.youtubeId}><Link href={`/analytics/${x.youtubeId}`}>{x.title}</Link> <span className="muted">{x.relViews7.toFixed(1)}×</span></li>
            ))}
          </ol>
        )}
        {b.shared.length > 0 && (
          <>
            <h4>What they share</h4>
            <ul className="small">
              {b.shared.slice(0, 6).map((t) => (
                <li key={`${t.trait}-${t.value}`}>{pretty(t.trait, t.value)} <span className="muted">{Math.round(t.breakoutShare * 100)}% of breakouts, {Math.round(t.channelShare * 100)}% overall</span></li>
              ))}
            </ul>
          </>
        )}
        <h4>Growth findings</h4>
        {b.findings.length === 0 ? <p className="muted small">Nothing beyond anecdotes yet.</p> : (
          <ul className="insight-list">
            {b.findings.map((i) => <li key={`${i.metric}-${i.trait}`}><span className={`badge confidence-${i.confidence}`}>{i.confidence}</span> {i.statement}</li>)}
          </ul>
        )}
        {b.toTest.length > 0 && (
          <details className="small">
            <summary>Worth testing ({b.toTest.length})</summary>
            <ul className="insight-list">{b.toTest.map((i) => <li key={`${i.metric}-${i.trait}`}>{i.statement}</li>)}</ul>
          </details>
        )}
      </>
    )}
  </div>
);

const STATUS_BADGE: Record<string, string> = { helped: "confidence-consistent", hurt: "confidence-anecdotal", "no clear difference": "" };

/** One experiment: what's tested, on what, and where it stands. */
const ExperimentRow = ({ e }: { e: Experiment }) => {
  const m = METRICS[e.metric];
  const r = e.result;
  const fmt = (v: number | null | undefined) => (v === null || v === undefined ? "n/a" : m.format(v));
  return (
    <li className="experiment">
      <div>
        <strong>{pretty(e.trait, e.value)}</strong> on {e.kind === "shorts" ? "Shorts" : "videos"}
        <span className="muted small"> · #{e.id} · since {e.startedAt.slice(0, 10)} · judged on {m.label}</span>
      </div>
      <div className="small">{e.hypothesis} <span className="muted">Basis: {e.basis}</span></div>
      {e.status === "stopped" && <div className="small muted">Stopped: {e.stopReason}</div>}
      {e.status === "running" && (
        <div className="small">
          <progress max={e.target} value={r?.treated.videos.length ?? 0} /> {r?.treated.videos.length ?? 0} of {e.target} published with it,{" "}
          {r?.treated.measured ?? 0} measured <span className="muted">(first-week numbers need 7 days; subscribers 28)</span>
        </div>
      )}
      {e.status === "concluded" && r && (
        <div className="small">
          <span className={`badge ${STATUS_BADGE[r.verdict ?? ""] ?? ""}`}>{r.verdict}</span>{" "}
          {fmt(r.treated.typical)} with it vs {fmt(r.before.typical)} before ({r.treated.n} vs {r.before.n} videos, {r.confidence})
          {r.alongside.n > 0 && <span className="muted"> · without it during the test: {fmt(r.alongside.typical)} ({r.alongside.n})</span>}
        </div>
      )}
    </li>
  );
};

const clock = (s: number | null) => (s === null ? "" : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`);

/** The channel's numbers, synced from YouTube: the last 28 days, and every video. */
const AnalyticsPage = async ({ searchParams }: { searchParams: Promise<{ kind?: string }> }) => {
  const kind = (await searchParams).kind === "shorts" ? "shorts" : (await searchParams).kind === "videos" ? "videos" : "all";
  const [status, connection] = [analyticsService().status(), await connectionStatus()];
  const overview = channelOverview(getDb());
  const last = status.lastSync;
  const { insights, records } = channelIntelligence(getDb());
  const growth = channelGrowthBrief(getDb());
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

      {growth.records > 0 && (
        <section className="card growth-brief">
          <h2>Growth brief</h2>
          <p className="muted small">
            Every chat reads this before proposing an idea, an edit, music, text, a thumbnail, title or description. Videos are judged
            against the channel&apos;s usual when they came out, on subscribers per 1,000 views and on how much YouTube recommended them.
          </p>
          <div className="brief-grid">{growth.brief.map((b) => <BriefColumn key={b.kind} b={b} />)}</div>
        </section>
      )}

      {growth.records > 0 && (
        <section className="card experiments-card">
          <h2>Experiments</h2>
          <p className="muted small">
            A finding worth testing, applied on purpose to the next few videos of one kind and judged against the channel&apos;s usual
            before. Ask any chat to test a finding; you approve it there. One test per kind at a time.
          </p>
          {growth.experiments.length === 0 ? <p className="muted small">No experiments yet.</p> : (
            <ul className="experiment-list">{growth.experiments.map((e) => <ExperimentRow key={e.id} e={e} />)}</ul>
          )}
        </section>
      )}

      <section className="card insights">
        <h2>All findings</h2>
        {insights.length === 0 ? (
          <p className="muted small">
            {records.length < 4
              ? "Not enough videos with data yet to compare choices. Findings appear as videos gather impressions and views."
              : "No difference big enough to report yet between your videos' choices."}
          </p>
        ) : (
          <ul className="insight-list">
            {insights.slice(0, 12).map((i) => (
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
