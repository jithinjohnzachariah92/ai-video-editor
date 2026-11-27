"use client";

/**
 * What is happening right now: the agent's current activity (with a running timer) and the newest
 * toolkit run (stage, shots, time left, Stop / Resume). Both come from the server; the timer counts
 * from the elapsed time the server sent, so it never depends on the browser's clock matching.
 */
import { useEffect, useState } from "react";

import { secondsLeft, type RunSummary } from "@/lib/runSummary";
import type { AgentActivity } from "@/server/agent/agentEvents";

const clock = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${rest}` : `${m}:${rest}`;
};

const useTicker = () => {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);
};

export interface TimedActivity {
  activity: AgentActivity;
  /** performance.now() when it arrived: elapsed = activity.elapsedSeconds + time since then. */
  receivedAt: number;
}

export const ActivityBar = ({ current, busy }: { current: TimedActivity | null; busy: boolean }) => {
  useTicker();
  if (!current && !busy) return null;
  const seconds = current ? current.activity.elapsedSeconds + (performance.now() - current.receivedAt) / 1000 : null;
  const phase = current?.activity.phase ?? "thinking";
  return (
    <div className={`activity activity-${phase}`} role="status" aria-live="polite">
      <span className="spinner" aria-hidden />
      <span className="activity-label">{current?.activity.label ?? "Working"}</span>
      {seconds !== null && <span className="activity-time">{clock(seconds)}</span>}
    </div>
  );
};

const STAGES: Record<string, string> = {
  starting: "starting", route_maps: "drawing route maps", timeline: "planning the timeline", text: "laying out titles",
  video: "encoding shots", audio: "mixing audio", export: "joining the video", check: "checking the export",
};

const statusText = (run: RunSummary) => {
  switch (run.status) {
    case "running": return `running · ${STAGES[run.currentStage ?? ""] ?? run.currentStage ?? "working"}`;
    case "ok": return "finished";
    case "stopped": return "stopped";
    case "interrupted": return `interrupted · ${run.error ?? ""}`;
    default: return `failed · ${run.error ?? ""}`;
  }
};

export const RunBar = ({ run, onStop, onResume }: { run: RunSummary; onStop: () => void; onResume: () => void }) => {
  const left = secondsLeft(run);
  const percent = run.shotsTotal ? Math.round((run.shotsDone / run.shotsTotal) * 100) : null;
  return (
    <div className={`runbar run-${run.status}`}>
      <div className="runbar-text">
        {run.status === "running" && <span className="spinner small" aria-hidden />}
        <strong>{run.command ?? "run"}</strong> {statusText(run)}
        {run.shotsTotal ? ` · ${run.shotsDone}/${run.shotsTotal} shots` : ""}
        {left !== null ? ` · about ${clock(left)} left` : ""}
        {run.resumeOf ? <span className="muted small"> · resumed after an interruption</span> : null}
        <span className="spacer" />
        {run.status === "running" && run.command === "render" && <button type="button" className="btn ghost small" onClick={onStop}>Stop render</button>}
        {(run.status === "interrupted" || run.status === "stopped") && run.command === "render" &&
          <button type="button" className="btn small" onClick={onResume}>Resume render</button>}
      </div>
      {percent !== null && <div className="progress"><div style={{ width: `${percent}%` }} /></div>}
    </div>
  );
};
