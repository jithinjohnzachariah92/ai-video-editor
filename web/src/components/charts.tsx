"use client";

/**
 * The studio's charts, plain SVG/HTML (no chart library), following the dataviz rules: one series per
 * chart in the validated series colour (#338ced on the dark panel: passes lightness, chroma and 3:1
 * contrast), thin 2 px lines, recessive grid, a crosshair with a tooltip on hover or arrow keys, and
 * every chart's numbers also in a table view. Two measures never share a chart (no dual axes).
 */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { compact, percent } from "@/lib/format";
import { clock } from "@/lib/retention";

/**
 * Formats by name: server pages pass plain data to these client charts (functions can't cross from
 * server to browser), so each chart says which format it wants.
 */
export const FORMATS = {
  count: (v: number) => compact(Math.round(v)),
  percent: (v: number) => percent(v),
  /** A 0..1 share shown as a whole percentage (retention). */
  share: (v: number) => `${Math.round(v * 100)}%`,
  /** Seconds into the video. */
  clock: (v: number) => clock(v),
  /** Days since 1970 (UTC). */
  day: (v: number) => new Date(v * 86_400_000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }),
} as const;
export type FormatName = keyof typeof FORMATS;

export interface LinePoint { x: number; y: number }
export interface Marker { x: number; label: string }

const PAD = { top: 12, right: 12, bottom: 26, left: 44 };

const niceMax = (max: number): number => {
  if (max <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((v) => v >= max) ?? max;
};

const useWidth = () => {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.round(entry.contentRect.width))));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
};

export const LineChart = ({
  points, title, valueName, formatX: xName, formatY: yName, height = 200, markers = [], yMax, area = false,
}: {
  points: LinePoint[];
  /** Says what the chart shows (also the table's caption). */
  title: string;
  /** The measure's name in the tooltip and table, e.g. "Views". */
  valueName: string;
  formatX: FormatName;
  formatY: FormatName;
  height?: number;
  /** Vertical reference lines (chapters), labelled on hover. */
  markers?: Marker[];
  /** Fix the top of the scale (retention: at least 100%). */
  yMax?: number;
  area?: boolean;
}) => {
  const { ref, width } = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const formatX = FORMATS[xName];
  const formatY = FORMATS[yName];
  if (points.length === 0) return <p className="muted small">No data yet.</p>;

  const xs = points.map((p) => p.x);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const top = niceMax(Math.max(yMax ?? 0, ...points.map((p) => p.y)));
  const plotW = width - PAD.left - PAD.right;
  const plotH = height - PAD.top - PAD.bottom;
  const sx = (x: number) => PAD.left + (x1 === x0 ? plotW / 2 : ((x - x0) / (x1 - x0)) * plotW);
  const sy = (y: number) => PAD.top + plotH - (y / top) * plotH;
  const path = points.map((p, i) => `${i ? "L" : "M"}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join("");
  const ticks = [0, 0.5, 1].map((k) => k * top);

  const nearest = (clientX: number, rect: DOMRect) => {
    const x = clientX - rect.left;
    let best = 0;
    points.forEach((p, i) => { if (Math.abs(sx(p.x) - x) < Math.abs(sx(points[best].x) - x)) best = i; });
    return best;
  };
  const onMove = (e: PointerEvent<SVGSVGElement>) => setActive(nearest(e.clientX, e.currentTarget.getBoundingClientRect()));
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key === "ArrowRight") setActive((a) => Math.min(points.length - 1, (a ?? -1) + 1));
    if (e.key === "ArrowLeft") setActive((a) => Math.max(0, (a ?? points.length) - 1));
    if (e.key === "Escape") setActive(null);
  };
  const point = active === null ? null : points[active];
  const markerAt = point ? [...markers].filter((m) => m.x <= point.x).at(-1) : null;

  return (
    <figure className="chart">
      <div ref={ref} className="chart-plot">
        <svg width={width} height={height} role="img" aria-label={title} tabIndex={0}
          onPointerMove={onMove} onPointerLeave={() => setActive(null)} onKeyDown={onKey} onBlur={() => setActive(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={sy(t)} y2={sy(t)} className="chart-grid" />
              <text x={PAD.left - 6} y={sy(t) + 4} textAnchor="end" className="chart-axis">{formatY(t)}</text>
            </g>
          ))}
          {markers.map((m) => <line key={`${m.x}-${m.label}`} x1={sx(m.x)} x2={sx(m.x)} y1={PAD.top} y2={PAD.top + plotH} className="chart-marker" />)}
          <text x={PAD.left} y={height - 6} className="chart-axis">{formatX(x0)}</text>
          <text x={width - PAD.right} y={height - 6} textAnchor="end" className="chart-axis">{formatX(x1)}</text>
          {area && <path d={`${path}L${sx(x1)},${sy(0)}L${sx(x0)},${sy(0)}Z`} className="chart-area" />}
          <path d={path} className="chart-line" />
          {point && (
            <g>
              <line x1={sx(point.x)} x2={sx(point.x)} y1={PAD.top} y2={PAD.top + plotH} className="chart-crosshair" />
              <circle cx={sx(point.x)} cy={sy(point.y)} r={4} className="chart-dot" />
            </g>
          )}
        </svg>
        {point && (
          <div className="chart-tooltip" style={{ left: Math.min(width - 160, Math.max(0, sx(point.x) + 10)), top: PAD.top }}>
            <strong>{formatY(point.y)}</strong> {valueName}
            <div className="muted">{formatX(point.x)}{markerAt ? ` · ${markerAt.label}` : ""}</div>
          </div>
        )}
      </div>
      <details className="chart-table">
        <summary className="muted small">Table</summary>
        <table>
          <caption className="muted small">{title}</caption>
          <thead><tr><th>{markers.length ? "At" : "Day"}</th><th className="num">{valueName}</th></tr></thead>
          <tbody>{points.map((p) => <tr key={p.x}><td>{formatX(p.x)}</td><td className="num">{formatY(p.y)}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  );
};

/** Horizontal bars for shares of a whole (traffic sources): label, bar, value; each bar is its own hover target. */
export const BarList = ({ rows, title, format = "count" }: {
  rows: { label: string; value: number; detail?: string }[];
  title: string;
  format?: FormatName;
}) => {
  const formatValue = FORMATS[format];
  if (rows.length === 0) return <p className="muted small">No data yet.</p>;
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <figure className="chart" aria-label={title}>
      <ul className="bar-list">
        {rows.map((r) => (
          <li key={r.label} title={`${r.label}: ${formatValue(r.value)}${r.detail ? ` · ${r.detail}` : ""}`} tabIndex={0}>
            <span className="bar-label">{r.label}</span>
            <span className="bar-track"><span className="bar-fill" style={{ width: `${(r.value / max) * 100}%` }} /></span>
            <span className="bar-value num">{formatValue(r.value)}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
};

/** A headline number, with what it covers. */
export const StatTile = ({ label, value, note }: { label: string; value: string; note?: string }) => (
  <div className="stat-tile">
    <div className="stat-label muted small">{label}</div>
    <div className="stat-value">{value}</div>
    {note && <div className="muted small">{note}</div>}
  </div>
);
