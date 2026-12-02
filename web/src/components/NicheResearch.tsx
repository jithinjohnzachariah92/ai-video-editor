"use client";

/** What's working in a niche: recent videos that beat their channel's size (the same research the agents use). */
import { useState } from "react";

import { compact } from "@/lib/format";
import type { NicheResult } from "@/server/analytics/niche";

export const NicheResearch = ({ defaultQuery }: { defaultQuery: string }) => {
  const [query, setQuery] = useState(defaultQuery);
  const [kind, setKind] = useState<"videos" | "shorts">("videos");
  const [days, setDays] = useState(90);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<NicheResult | null>(null);

  const search = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/analytics/niche", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query, kind, days }),
      });
      const data = (await response.json()) as NicheResult & { error?: string };
      if (!response.ok) setError(data.error ?? `search failed (${response.status})`);
      else setResult(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="niche">
      <form className="new-project-row" onSubmit={(e) => { e.preventDefault(); void search(); }}>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. london christmas lights walk" aria-label="Topic" />
        <select value={kind} onChange={(e) => setKind(e.target.value as "videos" | "shorts")} aria-label="Kind">
          <option value="videos">Videos (4-20 min)</option>
          <option value="shorts">Short videos (under 4 min)</option>
        </select>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Published within">
          <option value={30}>last 30 days</option><option value={90}>last 90 days</option><option value={365}>last year</option>
        </select>
        <button type="submit" className="btn small" disabled={busy || !query.trim()}>{busy ? "Searching…" : "Find what works"}</button>
      </form>
      <p className="muted small">Ranked by views per subscriber (channels under 1,000 subscribers count as 1,000). Each new search uses 100 of your Google project&apos;s 10,000 daily units; repeats within a day are free.</p>
      {error && <p className="error small">{error}</p>}
      {result && (result.outliers.length === 0 ? <p className="muted">Nothing found.</p> : (
        <table className="content-table compact-table">
          <thead><tr><th>Video</th><th className="num">Views</th><th className="num">Subscribers</th><th className="num">× channel size</th><th className="num">Views/day</th></tr></thead>
          <tbody>
            {result.outliers.map((o) => (
              <tr key={o.youtubeId}>
                <td>
                  <a className="video-cell" href={o.url} target="_blank" rel="noreferrer">
                    <span className="thumb-cell thumb-small">{o.thumbnailUrl ? <img src={o.thumbnailUrl} alt="" loading="lazy" referrerPolicy="no-referrer" /> : null}</span>
                    <span className="video-text"><span className="video-title">{o.title}</span><span className="muted small">{o.channel} · {o.publishedAt.slice(0, 10)}</span></span>
                  </a>
                </td>
                <td className="num">{compact(o.views)}</td>
                <td className="num">{o.subscribers === null ? "hidden" : compact(o.subscribers)}</td>
                <td className="num">{o.outlierScore.toFixed(1)}</td>
                <td className="num">{compact(Math.round(o.viewsPerDay))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
      {result?.cached && <p className="muted small">From today&apos;s cache ({new Date(result.at).toLocaleTimeString("en-GB")}).</p>}
    </div>
  );
};
