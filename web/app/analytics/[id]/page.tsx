import Link from "next/link";
import { notFound } from "next/navigation";

import { BarList, LineChart, StatTile } from "@/components/charts";
import { compact, hours, percent, shortDate } from "@/lib/format";
import { clock } from "@/lib/retention";
import { youTubePagePath } from "@/lib/projectStage";
import { studioUrl } from "@/lib/uploadView";
import { TRAFFIC_LABELS, videoAnalytics } from "@/server/analytics/views";
import { getDb } from "@/server/db/client";

export const dynamic = "force-dynamic";

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;

/** One video's numbers, read against its own edit when the studio made it. */
const VideoAnalyticsPage = async ({ params }: { params: Promise<{ id: string }> }) => {
  const id = (await params).id;
  if (!/^[\w-]{6,20}$/.test(id)) notFound();
  const a = videoAnalytics(getDb(), id);
  if (!a) notFound();
  const { video, totals } = a;
  const viewsPoints = a.daily.map((d) => ({ x: dayNumber(d.day), y: d.views }));
  const retentionPoints = a.retention.map((r) => ({ x: r.position * a.duration, y: r.watchRatio }));
  const relative = a.retention.filter((r) => r.relativePerformance !== null);
  const relativeAvg = relative.length ? relative.reduce((s, r) => s + r.relativePerformance!, 0) / relative.length : null;
  const searchTotal = a.searchTerms.reduce((s, t) => s + t.views, 0);

  return (
    <div className="page">
      <div className="crumbs"><Link href="/analytics">Analytics</Link> / <strong>{video.short ? "Short" : "Video"}</strong></div>
      <header className="video-head">
        {video.thumbnailUrl && <img className={`video-head-thumb ${video.short ? "thumb-vertical" : ""}`} src={video.thumbnailUrl} alt="" referrerPolicy="no-referrer" />}
        <div>
          <h1 className="video-head-title">{video.title}</h1>
          <div className="muted small">
            Published {shortDate(video.publishedAt)} · {video.privacy} · {clock(a.duration)}
            {video.project && <> · <Link href={`/projects/${encodeURIComponent(video.project)}`}>{video.project}</Link> (<Link href={youTubePagePath(video.project)}>YouTube page</Link>)</>}
            {" · "}<a href={studioUrl(video.youtubeId)} target="_blank" rel="noreferrer">YouTube Studio</a>
          </div>
        </div>
      </header>

      <section className="stat-row">
        <StatTile label="Views" value={compact(video.viewCount)} note="lifetime" />
        <StatTile label="Watch time (hours)" value={totals ? hours(totals.minutes / 60) : "—"} note="synced days" />
        <StatTile label="Average % viewed" value={totals?.viewedPct == null ? "—" : `${totals.viewedPct.toFixed(1)}%`} />
        <StatTile label="Impressions CTR" value={percent(totals?.ctr)} note={totals?.impressions ? `${compact(totals.impressions)} impressions` : "no reach data yet"} />
        <StatTile label={video.short ? "Still watching at a third" : "Still watching at 0:30"} value={percent(a.hookHold, 0)} note="the hook's result" />
      </section>

      <div className="analytics-grid">
        <section className="card">
          <h2>Audience retention</h2>
          {a.retention.length === 0 ? (
            <p className="muted small">YouTube shows retention once a video has enough views.</p>
          ) : (
            <>
              <LineChart title="Share of viewers still watching, across the video" valueName="still watching" points={retentionPoints}
                formatX="clock" formatY="share" yMax={1} area height={220}
                markers={a.chapters.map((c) => ({ x: c.start, label: c.title }))} />
              {relativeAvg !== null && (
                <p className="muted small">
                  Compared with YouTube videos of similar length: {relativeAvg >= 0.55 ? "above typical" : relativeAvg <= 0.45 ? "below typical" : "about typical"} (
                  {relativeAvg.toFixed(2)}, where 0.5 is typical).
                </p>
              )}
              {a.drops.length > 0 && (
                <>
                  <h3 className="small">Biggest drops</h3>
                  <table className="content-table compact-table">
                    <thead><tr><th>At</th><th className="num">Viewers lost</th><th>Playing</th></tr></thead>
                    <tbody>
                      {a.drops.map((d) => (
                        <tr key={d.position}>
                          <td>{clock(d.seconds)}{d.chapter ? <span className="muted small"> · {d.chapter.title}</span> : null}</td>
                          <td className="num">{Math.round(d.lost * 100)} pts</td>
                          <td>{d.shot ? <>shot {d.shot.index + 1} <span className="muted small">({d.shot.clip}{d.shot.text.length ? `, “${d.shot.text[0]}”` : ""})</span></> : <span className="muted small">not a studio edit</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </>
          )}
        </section>

        <section className="card">
          <h2>Views per day</h2>
          <LineChart title="Views per day" valueName="views" points={viewsPoints} formatX="day" formatY="count" />
        </section>

        <section className="card">
          <h2>How viewers found it</h2>
          <BarList title="Views by traffic source"
            rows={a.traffic.map((t) => ({ label: TRAFFIC_LABELS[t.source] ?? t.source, value: t.views, detail: t.minutesWatched ? `${Math.round(t.minutesWatched)} min watched` : undefined }))} />
        </section>

        <section className="card">
          <h2>YouTube search terms</h2>
          {a.searchTerms.length === 0 ? <p className="muted small">No search views yet.</p> : (
            <table className="content-table compact-table">
              <thead><tr><th>Search</th><th className="num">Views</th><th className="num">Share</th></tr></thead>
              <tbody>{a.searchTerms.map((t) => (
                <tr key={t.term}><td>{t.term}</td><td className="num">{compact(t.views)}</td><td className="num">{percent(searchTotal ? t.views / searchTotal : null, 0)}</td></tr>
              ))}</tbody>
            </table>
          )}
        </section>

        <section className="card">
          <h2>Impressions per day</h2>
          <LineChart title="Thumbnail impressions per day" valueName="impressions" points={a.reach.map((r) => ({ x: dayNumber(r.day), y: r.impressions }))}
            formatX="day" formatY="count" />
        </section>
        <section className="card">
          <h2>Click-through rate per day</h2>
          <LineChart title="Impressions click-through rate per day" valueName="CTR" points={a.reach.map((r) => ({ x: dayNumber(r.day), y: r.ctr }))}
            formatX="day" formatY="percent" />
        </section>
      </div>
    </div>
  );
};

export default VideoAnalyticsPage;
