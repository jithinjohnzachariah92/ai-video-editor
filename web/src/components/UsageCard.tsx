/**
 * What a video has cost in plan usage so far: the agent's turns, time, tokens and limit stops, with the
 * shorts counted in their long video. Server-rendered from agent_turns (see server/agent/usageReport.ts).
 */
import { compact } from "@/lib/format";
import type { PlanWindowReading } from "@/server/agent/turnUsage";
import type { VideoUsage } from "@/server/agent/usageReport";

const WINDOW_NAMES: Record<string, string> = {
  five_hour: "5-hour window", seven_day: "Weekly limit", seven_day_opus: "Weekly Opus limit", seven_day_sonnet: "Weekly Sonnet limit",
};

const clockTime = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

const agentTime = (minutes: number) =>
  minutes < 90 ? `${Math.round(minutes)} min` : `${(minutes / 60).toFixed(1)} h`;

export const UsageCard = ({ usage, shortCount, window }: { usage: VideoUsage; shortCount: number; window: PlanWindowReading | null }) => (
  <div className="card">
    <h2>
      AI usage{" "}
      <span className="muted small">{shortCount > 0 ? `this video and its ${shortCount} short${shortCount === 1 ? "" : "s"}` : "this video"}</span>
    </h2>
    {usage.turns === 0 ? <p className="muted small">The agent hasn&apos;t worked on this video yet.</p> : (
      <dl className="facts">
        <dt>Agent turns</dt><dd>{usage.turns}</dd>
        <dt>Agent time</dt><dd>{agentTime(usage.agentMinutes)}</dd>
        {usage.measuredTurns > 0 && (
          <>
            <dt>Tokens</dt>
            <dd>
              {compact(usage.inputTokens + usage.cacheWriteTokens)} read fresh · {compact(usage.cacheReadTokens)} from cache ·{" "}
              {compact(usage.outputTokens)} written
            </dd>
            <dt>API-price estimate</dt><dd>${usage.costUsd.toFixed(2)} <span className="muted small">(a yardstick, not a bill)</span></dd>
          </>
        )}
        <dt>Stopped by plan limit</dt><dd className={usage.limitHits > 0 ? "error" : undefined}>{usage.limitHits}</dd>
      </dl>
    )}
    {usage.turns > usage.measuredTurns && (
      <p className="muted small">
        Tokens are measured for {usage.measuredTurns} of {usage.turns} turns: turns before usage tracking have no token figures.
      </p>
    )}
    {window && (
      <p className="muted small">
        {WINDOW_NAMES[window.window] ?? window.window}:{" "}
        {window.status === "rejected" ? "limit reached"
          : window.percent !== null ? `${window.percent}% used`
          : window.status === "allowed_warning" ? (window.threshold !== null ? `past ${window.threshold}%` : "past the warning level")
          : "below the warning level"}
        {window.resetsAt ? `, resets at ${clockTime(window.resetsAt)}` : ""}
      </p>
    )}
  </div>
);
