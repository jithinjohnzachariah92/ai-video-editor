/**
 * How well the platform is working, computed (never generated) from what the studio records: toolkit runs,
 * agent turns, approvals, uploads and the channel's own analytics. Pure: the server loads the records
 * (server/platform/platformData.ts), and the page, the project drill-down and the agent's platform_report
 * tool all read the same figures from here.
 *
 * Every figure says how it was obtained, as the 17 Dec 2026 report did:
 *   measured     read or counted directly from a record
 *   calculated   derived from measured values by the stated method
 *   unavailable  no record exists, and why; no value is given
 * with its sample size, source and method. Period comparison only compares like with like (same measure,
 * the period of the same length just before).
 */
import { median, summarise, type Insight, type Metric, type VideoRecord } from "@/lib/insights";

// ---------------------------------------------------------------- records (loaded by the server)

export interface ShotRecord { cached: boolean; seconds: number; length: number }
export interface FindingRecord { level: "fix" | "warn"; code: string; inferred: boolean }
export interface CheckRecord { at: string; file: string; is4k: boolean; lufs: number | null; peak: number | null; findings: FindingRecord[] }

export interface RunRecord {
  id: string;
  project: string | null;
  command: string;
  /** The command line after the command name (e.g. ["borough_market_food", "--file", "-"]). */
  args: string[];
  purpose: string | null;
  startedAt: string;
  seconds: number | null;
  status: "ok" | "failed" | "stopped" | "interrupted" | "running";
  error: string | null;
  shots: ShotRecord[];
  checks: CheckRecord[];
}

export interface TurnRecord {
  project: string | null;
  sessionId: string | null;
  scope: string | null;
  source: string | null;
  status: string;
  startedAt: string;
  endedAt: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
  costUsd: number | null;
  limitHit: boolean;
  planWindowStatus: "allowed" | "allowed_warning" | "rejected" | null;
}

export interface ApprovalRecord { project: string; gate: string; decision: string; subject: string | null; decidedAt: string | null }
export interface UploadRecord { project: string; status: string; startedAt: string; finishedAt: string | null; bytes: number; thumbnailStatus: string }
export interface ProjectRecord { name: string; kind: string; createdAt: string }
export interface ExperimentRecord { kind: string; trait: string; value: string; metric: string; target: number; status: string; startedAt: string; hypothesis: string }

export interface PlatformData {
  projects: ProjectRecord[];
  runs: RunRecord[];
  turns: TurnRecord[];
  approvals: ApprovalRecord[];
  uploads: UploadRecord[];
  /** Every public channel video with its growth metrics (server/analytics/intelligence.ts videoRecords). */
  videos: VideoRecord[];
  insights: Insight[];
  experiments: ExperimentRecord[];
  /** Latest analytics sync, ISO. */
  syncedAt: string | null;
}

// ---------------------------------------------------------------- figures

export type Evidence = "measured" | "calculated" | "unavailable";

export interface Figure {
  id: string;
  label: string;
  value: number | null;
  display: string;
  evidence: Evidence;
  n: number | null;
  source: string;
  method: string;
  note?: string;
  /** Which way is better, for period comparison; absent = not compared (a count of work done, say). */
  better?: "higher" | "lower";
}

export interface Section { id: string; title: string; headline: string; figures: Figure[]; notes?: string[] }

export interface Range { from: string; to: string }

const day = (iso: string | null | undefined) => (iso ?? "").slice(0, 10);
export const inRange = (iso: string | null | undefined, r: Range) => { const d = day(iso); return d >= r.from && d <= r.to; };
export const rangeDays = (r: Range) => Math.round((Date.parse(r.to) - Date.parse(r.from)) / 864e5) + 1;
export const previousRange = (r: Range): Range => {
  const days = rangeDays(r);
  const to = new Date(Date.parse(r.from) - 864e5).toISOString().slice(0, 10);
  return { from: new Date(Date.parse(to) - (days - 1) * 864e5).toISOString().slice(0, 10), to };
};

const pct = (v: number | null, digits = 0) => (v === null ? "—" : `${(v * 100).toFixed(digits)}%`);
const num = (v: number | null, digits = 0) => (v === null ? "—" : v.toLocaleString("en-GB", { maximumFractionDigits: digits, minimumFractionDigits: digits }));
const mins = (seconds: number | null) => (seconds === null ? "—" : seconds < 120 ? `${Math.round(seconds)} s` : `${(seconds / 60).toFixed(1)} min`);
const hours = (seconds: number | null) => (seconds === null ? "—" : seconds < 3600 ? `${Math.round(seconds / 60)} min` : `${(seconds / 3600).toFixed(1)} h`);
const tokens = (v: number | null) => (v === null ? "—" : v >= 1e6 ? `${(v / 1e6).toFixed(1)} M` : v >= 1e3 ? `${Math.round(v / 1e3)} k` : `${v}`);
const share = (part: number, whole: number) => (whole ? part / whole : null);
const med = (xs: number[]) => (xs.length ? median(xs) : null);
const secondsBetween = (a: string | null, b: string | null) => (a && b ? (Date.parse(b) - Date.parse(a)) / 1000 : null);

const unavailable = (id: string, label: string, why: string, source: string): Figure =>
  ({ id, label, value: null, display: "Unavailable", evidence: "unavailable", n: null, source, method: "—", note: why });

// ---------------------------------------------------------------- findings: stable codes and resolution

/** Codes for findings recorded before they carried one (17 Dec 2026), from their wording. */
const LEGACY_CODES: [RegExp, string][] = [
  [/under the Shorts player's title/, "text_under_player_bottom"], [/under the Shorts player's top bar/, "text_under_player_top"],
  [/like\/comment buttons/, "text_under_player_right"], [/small to read on a phone/, "text_too_small"],
  [/wider than the frame/, "text_too_wide"], [/^loudness /, "loudness_off"], [/^true peak/, "true_peak"],
  [/of black picture/, "black_gap"], [/face fills the whole frame/, "face_too_close"], [/eyes are at the very top/, "face_cut_top"],
  [/half out of the frame/, "face_half_out"], [/transcript isn't in/, "caption_translated"],
  [/words for .* of speech/, "caption_missing_words"], [/not transcribed yet/, "caption_not_transcribed"],
];

export const findingCode = (f: { code?: unknown; problem?: unknown }): { code: string; inferred: boolean } => {
  if (typeof f.code === "string" && f.code) return { code: f.code, inferred: false };
  const text = typeof f.problem === "string" ? f.problem : "";
  return { code: LEGACY_CODES.find(([re]) => re.test(text))?.[1] ?? "other", inferred: true };
};

export interface FixOutcome { file: string; code: string; at: string; resolved: boolean; inferred: boolean }

/**
 * Each FIX finding a check raised, and whether a later check of the same file stopped reporting that kind of
 * problem (resolved) or the latest check still has it (open). A file never checked again stays open.
 */
export const fixOutcomes = (checks: CheckRecord[]): FixOutcome[] => {
  const byFile = new Map<string, CheckRecord[]>();
  for (const c of checks) byFile.set(c.file, [...(byFile.get(c.file) ?? []), c]);
  const out: FixOutcome[] = [];
  for (const [file, list] of byFile) {
    const sorted = [...list].sort((a, b) => a.at.localeCompare(b.at));
    sorted.forEach((c, i) => {
      const later = sorted.slice(i + 1);
      for (const f of c.findings.filter((x) => x.level === "fix")) {
        const resolved = later.some((l) => !l.findings.some((x) => x.level === "fix" && x.code === f.code));
        out.push({ file, code: f.code, at: c.at, resolved, inferred: f.inferred });
      }
    });
  }
  return out;
};

// ---------------------------------------------------------------- shared selections

const isFinalRender = (r: RunRecord) => r.command === "render" && r.purpose === "final";
/** A check of a file in export/ (a deliverable), not of a test render. */
const isExport = (file: string) => /[\\/]export[\\/]/.test(file);
const projectsOnly = (d: PlatformData) => d.projects.filter((p) => p.kind === "project");

/** Projects with a successful final render in the range: the videos the platform finished. */
const finishedProjects = (d: PlatformData, r: Range) =>
  new Set(d.runs.filter((x) => isFinalRender(x) && x.status === "ok" && x.project && inRange(x.startedAt, r)).map((x) => x.project!));

// ---------------------------------------------------------------- 1. throughput

export const throughput = (d: PlatformData, r: Range): Section => {
  const days = rangeDays(r);
  const created = projectsOnly(d).filter((p) => inRange(p.createdAt, r));
  const finished = finishedProjects(d, r);
  const approved = new Set(d.approvals.filter((a) => a.gate === "publish" && a.decision === "approved" && inRange(a.decidedAt, r)).map((a) => a.project));
  const ups = d.uploads.filter((u) => inRange(u.startedAt, r));
  const done = ups.filter((u) => u.status === "done");
  const published = d.videos.filter((v) => v.project && inRange(v.publishedAt, r));
  const failedThumbs = done.filter((u) => u.thumbnailStatus === "failed").length;
  return {
    id: "throughput", title: "Throughput",
    headline: `${finished.size} videos finished and ${published.length} published in ${days} days.`,
    figures: [
      { id: "projects_created", label: "Projects started", value: created.length, display: num(created.length), evidence: "measured", n: created.length,
        source: "projects", method: "Rows of kind project created in the period" },
      { id: "videos_finished", label: "Videos with a final 4K render", value: finished.size, display: num(finished.size), evidence: "measured", n: finished.size,
        source: "run events (render, purpose final)", method: "Distinct projects with a successful final render", better: "higher" },
      { id: "approved", label: "Approved for YouTube", value: approved.size, display: num(approved.size), evidence: "measured", n: approved.size,
        source: "approvals (publish gate)", method: "Distinct projects approved", better: "higher" },
      { id: "uploads", label: "Uploads completed", value: done.length, display: `${done.length} of ${ups.length}`, evidence: "measured", n: ups.length,
        source: "uploads", method: "Uploads with status done, of those started",
        note: failedThumbs ? `${failedThumbs} custom thumbnail(s) failed to set` : undefined, better: "higher" },
      { id: "published", label: "Studio-made videos published", value: published.length, display: num(published.length), evidence: "measured", n: published.length,
        source: "yt_videos (public, made in the studio)", method: "Publish date in the period", better: "higher" },
      { id: "finished_per_week", label: "Finished videos a week", value: finished.size / days * 7, display: num(finished.size / days * 7, 1),
        evidence: "calculated", n: finished.size, source: "rows above", method: `${finished.size} ÷ ${days} days × 7`, better: "higher" },
    ],
  };
};

// ---------------------------------------------------------------- 2. video performance and growth

const GROWTH: { metric: Metric; label: string; fmt: (v: number | null) => string }[] = [
  { metric: "relViews7", label: "First week vs the channel's usual", fmt: (v) => (v === null ? "—" : `${v.toFixed(2)}×`) },
  { metric: "subsPer1k", label: "Subscribers per 1,000 views (28 days)", fmt: (v) => num(v, 1) },
  { metric: "discovery", label: "Views recommended by YouTube", fmt: (v) => pct(v) },
  { metric: "ctr", label: "Impressions click-through (since publication)", fmt: (v) => pct(v, 1) },
  { metric: "hookHold", label: "Still watching after the hook", fmt: (v) => pct(v) },
  { metric: "viewedPct", label: "Average % viewed (since publication)", fmt: (v) => (v === null ? "—" : `${v.toFixed(0)}%`) },
];

/** The channel's most recent manual videos of the same kind before the period: the honest baseline. */
export const MANUAL_BASELINE = 10;

export const performance = (d: PlatformData, r: Range): Section => {
  const figures: Figure[] = [];
  const notes: string[] = [];
  let subscribers = 0;
  let subscriberVideos = 0;
  for (const kind of ["videos", "shorts"] as const) {
    const short = kind === "shorts";
    const studio = d.videos.filter((v) => v.short === short && v.project && inRange(v.publishedAt, r));
    const manual = d.videos.filter((v) => v.short === short && !v.project && day(v.publishedAt) < r.from)
      .sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? "")).slice(0, MANUAL_BASELINE);
    for (const g of GROWTH) {
      const measured = studio.filter((v) => v.metrics[g.metric] !== null);
      const base = manual.filter((v) => v.metrics[g.metric] !== null);
      const value = measured.length ? summarise(measured, g.metric) : null;
      const baseline = base.length ? summarise(base, g.metric) : null;
      figures.push({
        id: `${kind}_${g.metric}`, label: `${short ? "Shorts" : "Long videos"}: ${g.label}`, value,
        display: value === null ? "Not enough data yet" : g.fmt(value),
        evidence: value === null ? "unavailable" : "calculated", n: measured.length,
        source: "channel analytics (studio-made videos published in the period)",
        method: g.metric === "subsPer1k" || g.metric === "discovery" ? "Pooled across the videos (total ÷ total)" : "Median of the videos",
        note: value === null
          ? `${studio.length} studio-made ${kind} in the period; none has enough data for this yet (YouTube needs days to weeks)`
          : `manual baseline ${g.fmt(baseline)} (last ${base.length} manual ${kind} before the period)`,
        better: "higher",
      });
    }
    for (const v of studio) {
      const per1k = v.metrics.subsPer1k;
      const views = v.weights?.subsPer1k ?? 0;
      if (per1k !== null && views) { subscribers += per1k * views / 1000; subscriberVideos += 1; }
    }
  }
  figures.unshift({
    id: "subscribers", label: "Subscribers gained from studio-made videos (first 28 days)", value: subscriberVideos ? subscribers : null,
    display: subscriberVideos ? num(Math.round(subscribers)) : "Not enough data yet", evidence: subscriberVideos ? "calculated" : "unavailable",
    n: subscriberVideos, source: "yt_daily_metrics (subscribers gained, first 28 days)", method: "Σ subscribers per 1,000 views × views ÷ 1,000",
    note: "Counts videos with 100+ views in their first 28 days", better: "higher",
  });
  notes.push("Correlation, not proof: the studio-made videos also differ in topic and season from the baseline. With fewer than 5 videos a side, read differences as hints.");
  return { id: "performance", title: "Video performance and growth", headline: headlineOf(figures), figures, notes };
};

const headlineOf = (figures: Figure[]) => {
  const rel = figures.filter((f) => f.id.endsWith("relViews7") && f.value !== null);
  if (!rel.length) return "Not enough YouTube data yet for the videos in this period.";
  return rel.map((f) => `${f.label.split(":")[0]} reached ${f.display} the channel's usual first week (n = ${f.n})`).join("; ") + ".";
};

// ---------------------------------------------------------------- 3. AI usage and how to reduce it

export interface Suggestion { title: string; why: string; evidence: string }

export const aiUsage = (d: PlatformData, r: Range): Section & { suggestions: Suggestion[] } => {
  const turns = d.turns.filter((t) => inRange(t.startedAt, r));
  const done = turns.filter((t) => t.status === "done");
  const metered = turns.filter((t) => t.inputTokens !== null);
  const finished = finishedProjects(d, r);
  const perVideo = [...finished].map((p) => turns.filter((t) => t.project === p).length).filter((n) => n > 0);
  const sum = (k: keyof TurnRecord) => metered.reduce((s, t) => s + ((t[k] as number | null) ?? 0), 0);
  const input = sum("inputTokens"), output = sum("outputTokens"), cacheRead = sum("cacheReadTokens"), cacheWrite = sum("cacheWriteTokens");
  const context = input + cacheRead + cacheWrite;
  const cost = sum("costUsd");
  const limitHits = turns.filter((t) => t.limitHit).length;
  const warned = turns.filter((t) => t.planWindowStatus === "allowed_warning").length;
  const statusKnown = turns.filter((t) => t.planWindowStatus !== null).length;
  const durations = done.map((t) => secondsBetween(t.startedAt, t.endedAt)).filter((s): s is number => s !== null);
  const auto = turns.filter((t) => t.source === "studio").length;

  // context growth within a session: the turn's position in its session against what it re-reads
  const bySession = new Map<string, TurnRecord[]>();
  for (const t of metered) if (t.sessionId) bySession.set(t.sessionId, [...(bySession.get(t.sessionId) ?? []), t]);
  const early: number[] = [], late: number[] = [];
  for (const list of bySession.values()) {
    [...list].sort((a, b) => a.startedAt.localeCompare(b.startedAt)).forEach((t, i) => {
      const read = (t.cacheReadTokens ?? 0) + (t.inputTokens ?? 0);
      if (i < 3) early.push(read); else if (i >= 10) late.push(read);
    });
  }
  const earlyMed = med(early), lateMed = med(late);

  const figures: Figure[] = [
    { id: "turns", label: "Agent turns", value: turns.length, display: num(turns.length), evidence: "measured", n: turns.length,
      source: "agent_turns", method: "Turns started in the period", note: `${pct(share(auto, turns.length))} started by the studio (render finished, auto-continue)` },
    { id: "turns_per_video", label: "Turns per finished video", value: med(perVideo), display: num(med(perVideo), 0), evidence: "calculated", n: perVideo.length,
      source: "agent_turns by project", method: "Median over projects finished in the period", better: "lower",
      note: "Scope drives this more than efficiency: a long vlog needs more turns than a Short" },
    { id: "turn_minutes", label: "Typical turn length", value: med(durations), display: mins(med(durations)), evidence: "calculated", n: durations.length,
      source: "agent_turns", method: "Median of ended − started, finished turns", better: "lower" },
    metered.length
      ? { id: "output_tokens", label: "Output tokens a turn", value: output / metered.length, display: tokens(Math.round(output / metered.length)),
          evidence: "calculated", n: metered.length, source: "agent_turns.output_tokens", method: "Total ÷ metered turns", better: "lower" }
      : unavailable("output_tokens", "Output tokens a turn", "No turn in this period has token records (recorded from 8 Dec 2026)", "agent_turns"),
    metered.length
      ? { id: "context_tokens", label: "Context read a turn", value: context / metered.length, display: tokens(Math.round(context / metered.length)),
          evidence: "calculated", n: metered.length, source: "agent_turns (input + cache read + cache write)", method: "Total ÷ metered turns", better: "lower",
          note: `${pct(share(cacheRead, context))} of it served from the prompt cache` }
      : unavailable("context_tokens", "Context read a turn", "No token records in this period", "agent_turns"),
    metered.length
      ? { id: "api_equivalent", label: "API-list-price equivalent", value: cost, display: `$${num(cost, 2)}`, evidence: "measured", n: metered.length,
          source: "agent_turns.cost_usd (the SDK's estimate)", method: "Sum", better: "lower",
          note: "Runs on a flat subscription: a measure of load, not money spent" }
      : unavailable("api_equivalent", "API-list-price equivalent", "No token records in this period", "agent_turns"),
    earlyMed !== null && lateMed !== null
      ? { id: "context_growth", label: "Context read late in a session vs early", value: lateMed / earlyMed, display: `${(lateMed / earlyMed).toFixed(1)}×`,
          evidence: "calculated", n: early.length + late.length, source: "agent_turns by sdk_session_id", better: "lower",
          method: "Median context of turns 11+ of a session ÷ median of turns 1-3",
          note: `${tokens(Math.round(earlyMed))} on turns 1-3 (n = ${early.length}), ${tokens(Math.round(lateMed))} on turn 11+ (n = ${late.length}). A turn's context counts every model call in it, so a turn with many tool calls re-reads the conversation many times` }
      : unavailable("context_growth", "Context read late in a session vs early", "Needs metered turns both early and late (turn 11+) in a session", "agent_turns"),
    { id: "token_coverage", label: "Turns with token records", value: share(metered.length, turns.length), display: `${metered.length} of ${turns.length}`,
      evidence: "measured", n: turns.length, source: "agent_turns.input_tokens", method: "Count not null" },
    { id: "limit_hits", label: "Turns stopped by the plan limit", value: limitHits, display: num(limitHits), evidence: "measured", n: turns.length,
      source: "agent_turns.limit_hit", method: "Count", better: "lower" },
    statusKnown
      ? { id: "plan_warnings", label: "Turns past the plan's warning threshold", value: warned, display: `${warned} of ${statusKnown}`, evidence: "measured", n: statusKnown,
          source: "agent_turns.plan_window_status", method: "Count of allowed_warning", better: "lower",
          note: "The SDK reports a status, not a percentage: allowed, past a warning threshold, or rejected" }
      : unavailable("plan_warnings", "Turns past the plan's warning threshold", "Recorded from 17 Dec 2026 (the SDK sends a status, not a percentage)", "agent_turns"),
  ];

  const suggestions: Suggestion[] = [];
  if (earlyMed !== null && lateMed !== null && late.length >= 5 && lateMed > 2 * earlyMed) {
    suggestions.push({
      title: "Start a fresh session per stage",
      why: "Every turn re-reads the whole conversation; late turns in long sessions re-read far more than early ones.",
      evidence: `Median context ${tokens(Math.round(lateMed))} on turn 11+ of a session against ${tokens(Math.round(earlyMed))} on turns 1-3 (n = ${late.length} and ${early.length}).`,
    });
  }
  if (limitHits > 0) {
    suggestions.push({
      title: "Move heavy work away from limit windows",
      why: "Turns stopped by the plan limit lose the work in progress until the window resets.",
      evidence: `${limitHits} turn(s) stopped in this period.`,
    });
  }
  const bigOutput = metered.filter((t) => (t.outputTokens ?? 0) > 20_000).length;
  if (bigOutput >= 3) {
    suggestions.push({
      title: "Keep long outputs in the toolkit, not the chat",
      why: "Very long agent outputs are usually generated files or storyboards written out in full; a toolkit command can write them.",
      evidence: `${bigOutput} turn(s) wrote over 20 k output tokens.`,
    });
  }
  return {
    id: "ai", title: "AI usage", headline: metered.length
      ? `${num(turns.length)} turns; a finished video took a median ${num(med(perVideo))} turns and ${tokens(Math.round(context / metered.length))} of context a turn.`
      : `${num(turns.length)} turns; no token records in this period.`,
    figures, suggestions,
  };
};

// ---------------------------------------------------------------- 4. reliability

export const reliability = (d: PlatformData, r: Range): Section => {
  const runs = d.runs.filter((x) => inRange(x.startedAt, r));
  const renders = runs.filter((x) => x.command === "render");
  const finals = renders.filter(isFinalRender);
  const failed = renders.filter((x) => x.status === "failed");
  const recovered = failed.filter((f) => d.runs.some((x) => isFinalRender(x) && x.status === "ok" && x.project === f.project && x.startedAt > f.startedAt));
  const okFinals = finals.filter((x) => x.status === "ok");
  const finalShots = okFinals.flatMap((x) => x.shots);
  const cached = finalShots.filter((s) => s.cached).length;
  const uncached = finalShots.filter((s) => !s.cached && s.length > 0);
  const rate = med(uncached.map((s) => s.seconds / s.length));
  // each project's own rate: a 4K vlog shot and a Short's shot don't render at the same speed
  const rateOf = new Map<string, number | null>();
  for (const p of new Set(okFinals.map((x) => x.project ?? ""))) {
    const own = okFinals.filter((x) => (x.project ?? "") === p).flatMap((x) => x.shots).filter((s) => !s.cached && s.length > 0);
    rateOf.set(p, med(own.map((s) => s.seconds / s.length)));
  }
  const savedParts = okFinals.flatMap((x) => x.shots.filter((s) => s.cached).map((s) => s.length * (rateOf.get(x.project ?? "") ?? rate ?? 0)));
  const saved = rate === null ? null : savedParts.reduce((a, b) => a + b, 0);
  const checks = runs.flatMap((x) => x.checks).filter((c) => isExport(c.file));
  const fourK = checks.filter((c) => c.is4k).length;
  const peakOk = checks.filter((c) => c.peak !== null && c.peak <= -1).length;
  const outcomes = fixOutcomes(d.runs.flatMap((x) => x.checks).filter((c) => isExport(c.file))).filter((o) => inRange(o.at, r));
  const resolved = outcomes.filter((o) => o.resolved).length;
  const ups = d.uploads.filter((u) => inRange(u.startedAt, r));
  const upOk = ups.filter((u) => u.status === "done").length;

  const waits = (gate: string) => d.approvals.filter((a) => a.gate === gate && a.decision === "approved" && inRange(a.decidedAt, r)).flatMap((a) => {
    let ready: string | null = null;
    if (gate === "publish") {
      const run = d.runs.find((x) => x.id === a.subject);
      ready = run && run.seconds !== null ? new Date(Date.parse(run.startedAt) + run.seconds * 1000).toISOString() : null;
    } else {
      const saves = d.runs.filter((x) => x.command === "package" && x.args.includes("--file") && x.project === a.project && x.status === "ok"
        && a.decidedAt && x.startedAt <= a.decidedAt);
      ready = saves.length ? saves.sort((x, y) => y.startedAt.localeCompare(x.startedAt))[0].startedAt : null;
    }
    const s = secondsBetween(ready, a.decidedAt);
    return s !== null && s >= 0 ? [s] : [];
  });
  const publishWaits = waits("publish"), packageWaits = waits("package");
  const failureCauses = new Map<string, number>();
  for (const f of runs.filter((x) => x.status === "failed")) {
    const cause = (f.error ?? "unknown").toLowerCase().replace(/\d+(\.\d+)?/g, "N").slice(0, 80);   // .mov and .MOV alike
    failureCauses.set(`${f.command}: ${cause}`, (failureCauses.get(`${f.command}: ${cause}`) ?? 0) + 1);
  }

  return {
    id: "reliability", title: "Reliability",
    headline: `${pct(share(renders.length - failed.length, renders.length))} of renders succeeded; ${recovered.length} of ${failed.length} failures recovered; ${pct(share(cached, finalShots.length))} of final-render shots came from cache.`,
    figures: [
      { id: "render_success", label: "Renders that succeeded", value: share(renders.filter((x) => x.status === "ok").length, renders.length),
        display: `${renders.filter((x) => x.status === "ok").length} of ${renders.length}`, evidence: "measured", n: renders.length,
        source: "run events (render)", method: "Status ok ÷ all render runs", better: "higher" },
      { id: "recovered", label: "Failed renders later fixed", value: share(recovered.length, failed.length), display: `${recovered.length} of ${failed.length}`,
        evidence: "measured", n: failed.length, source: "run events", method: "A later successful final render of the same project", better: "higher" },
      { id: "cache_hit", label: "Final-render shots served from cache", value: share(cached, finalShots.length), display: pct(share(cached, finalShots.length)),
        evidence: "measured", n: finalShots.length, source: "shot_finished.cached", method: "Cached ÷ all shots of successful final renders", better: "higher" },
      { id: "render_rate", label: "Render time per second of output (uncached)", value: rate, display: rate === null ? "—" : `${rate.toFixed(2)} s`,
        evidence: "calculated", n: uncached.length, source: "shot_finished", method: "Median seconds ÷ shot length", better: "lower" },
      { id: "time_saved", label: "Encoding time saved by the cache", value: saved, display: hours(saved), evidence: "calculated", n: finalShots.length - uncached.length,
        source: "shot_finished", method: "Cached shot length × its project's median uncached rate", better: "higher",
        note: "Assumes a cached shot would have rendered at its project's median rate; excludes audio and assembly" },
      { id: "uploads_ok", label: "Uploads that completed", value: share(upOk, ups.length), display: `${upOk} of ${ups.length}`, evidence: "measured",
        n: ups.length, source: "uploads", method: "Status done ÷ started", better: "higher" },
      { id: "is_4k", label: "Checked exports in 4K", value: share(fourK, checks.length), display: `${fourK} of ${checks.length}`, evidence: "measured",
        n: checks.length, source: "check events (files in export/)", method: "is_4k", better: "higher",
        note: "export/ files are overwritten by re-renders: each check describes the version it ran on" },
      { id: "true_peak", label: "Checked exports with true peak ≤ −1 dBFS", value: share(peakOk, checks.length), display: `${peakOk} of ${checks.length}`,
        evidence: "measured", n: checks.length, source: "check events", method: "true_peak_dbfs ≤ −1", better: "higher" },
      { id: "fix_resolved", label: "FIX findings resolved", value: share(resolved, outcomes.length), display: `${resolved} of ${outcomes.length}`,
        evidence: "calculated", n: outcomes.length, source: "check events", method: "A later check of the same file no longer reports that kind of problem",
        note: outcomes.some((o) => o.inferred) ? "Findings from before 17 Dec are matched by their wording" : undefined, better: "higher" },
      publishWaits.length
        ? { id: "approval_wait", label: "Wait from final render to your approval", value: med(publishWaits), display: hours(med(publishWaits)),
            evidence: "calculated", n: publishWaits.length, source: "approvals + run events", method: "Median of decision − the approved render's finish", better: "lower",
            note: "Includes nights away: elapsed time, not working time" }
        : unavailable("approval_wait", "Wait from final render to your approval", "No approval in the period whose render is in the run logs", "approvals"),
      packageWaits.length
        ? { id: "package_wait", label: "Wait from package saved to its approval", value: med(packageWaits), display: hours(med(packageWaits)),
            evidence: "calculated", n: packageWaits.length, source: "approvals + run events (package)", method: "Median of decision − the last package save", better: "lower" }
        : unavailable("package_wait", "Wait from package saved to its approval", "No package approval in the period", "approvals"),
      { id: "synced", label: "Channel analytics last synced", value: d.syncedAt ? Date.parse(d.syncedAt) : null,
        display: d.syncedAt ? d.syncedAt.replace("T", " ").slice(0, 16) + " UTC" : "Never", evidence: d.syncedAt ? "measured" : "unavailable", n: null,
        source: "yt_videos.synced_at", method: "Latest" },
    ],
    notes: [...failureCauses].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([cause, n]) => `${n}× ${cause}`),
  };
};

// ---------------------------------------------------------------- 5. experiments worth running

export interface Idea { title: string; why: string; metric: string; kind: "videos" | "shorts"; confidence: string; source: "finding" | "gap" }

export const experimentIdeas = (d: PlatformData, perf: Section): { running: ExperimentRecord[]; ideas: Idea[] } => {
  const running = d.experiments.filter((e) => e.status === "running");
  const busy = new Set(running.map((e) => `${e.kind}:${e.metric}`));
  const ideas: Idea[] = d.insights
    .filter((i) => i.confidence === "anecdotal" && !busy.has(`${i.kind}:${i.metric}`))
    .slice(0, 4)
    .map((i) => ({ title: `Test ${i.trait.replace(/_/g, " ")}: ${i.better.value}`, why: i.statement, metric: i.metric, kind: i.kind, confidence: i.confidence, source: "finding" }));
  for (const f of perf.figures) {
    const m = /baseline ([^ ]+)/.exec(f.note ?? "");
    if (f.value === null || !m || f.id === "subscribers") continue;
    const base = Number.parseFloat(m[1]) / (m[1].endsWith("%") ? 100 : 1);
    const value = f.id.endsWith("viewedPct") ? f.value / 100 : f.value;
    const baseVal = f.id.endsWith("viewedPct") ? base / 100 : base;
    if (Number.isFinite(baseVal) && value < baseVal * 0.85) {
      const kind = f.id.startsWith("shorts") ? "shorts" : "videos";
      ideas.push({ title: `Recover ${f.label.split(": ")[1].toLowerCase()} on ${kind === "shorts" ? "Shorts" : "long videos"}`,
        why: `Studio-made ${kind} sit at ${f.display} against the manual baseline's ${m[1]} (n = ${f.n}).`
          + (kind === "shorts" && /hookHold|viewedPct/.test(f.id)
            ? " Check the lengths first: a Short's hook is measured at a third of its length and % viewed falls with length, so longer Shorts score lower on both without holding viewers any worse."
            : "") + " Test one change at a time with start_experiment.",
        metric: f.id.split("_").slice(1).join("_"), kind, confidence: (f.n ?? 0) < 5 ? "anecdotal" : "emerging", source: "gap" });
    }
  }
  return { running, ideas };
};

// ---------------------------------------------------------------- the report, comparison and drill-down

export interface Report {
  range: Range;
  sections: Section[];
  suggestions: Suggestion[];
  experiments: { running: ExperimentRecord[]; ideas: Idea[] };
}

export const buildReport = (d: PlatformData, r: Range): Report => {
  const perf = performance(d, r);
  const ai = aiUsage(d, r);
  return {
    range: r,
    sections: [throughput(d, r), perf, ai, reliability(d, r)],
    suggestions: ai.suggestions,
    experiments: experimentIdeas(d, perf),
  };
};

export interface Change { id: string; now: number; before: number; beforeDisplay: string; delta: number; verdict: "better" | "worse" | "same" }

/** Like for like: a figure with a direction, a value in both periods and a sample in both. */
export const compare = (now: Report, before: Report): Map<string, Change> => {
  const prior = new Map(before.sections.flatMap((s) => s.figures).map((f) => [f.id, f]));
  const out = new Map<string, Change>();
  for (const f of now.sections.flatMap((s) => s.figures)) {
    const b = prior.get(f.id);
    if (!f.better || !b || f.value === null || b.value === null || !f.n || !b.n) continue;
    const delta = f.value - b.value;
    const rel = Math.abs(delta) / Math.max(Math.abs(b.value), 1e-9);
    const verdict = rel < 0.05 ? "same" : (delta > 0) === (f.better === "higher") ? "better" : "worse";
    out.set(f.id, { id: f.id, now: f.value, before: b.value, beforeDisplay: b.display, delta, verdict });
  }
  return out;
};

/** The same data narrowed to one project: its own runs, turns, approvals, uploads and videos. */
export const forProject = (d: PlatformData, project: string): PlatformData => ({
  ...d,
  projects: d.projects.filter((p) => p.name === project),
  runs: d.runs.filter((x) => x.project === project),
  turns: d.turns.filter((t) => t.project === project),
  approvals: d.approvals.filter((a) => a.project === project),
  uploads: d.uploads.filter((u) => u.project === project),
  videos: d.videos.filter((v) => v.project === project || !v.project),
});

export interface ProjectRow { name: string; createdAt: string; finished: boolean; turns: number; renders: number; failedRenders: number; cacheHit: number | null; openFixes: number; uploaded: boolean }

export const projectRows = (d: PlatformData, r: Range): ProjectRow[] =>
  projectsOnly(d).filter((p) => inRange(p.createdAt, r) || d.runs.some((x) => x.project === p.name && inRange(x.startedAt, r)))
    .map((p) => {
      const runs = d.runs.filter((x) => x.project === p.name);
      const shots = runs.filter((x) => isFinalRender(x) && x.status === "ok").flatMap((x) => x.shots);
      const fixes = fixOutcomes(runs.flatMap((x) => x.checks));
      return {
        name: p.name, createdAt: p.createdAt,
        finished: runs.some((x) => isFinalRender(x) && x.status === "ok"),
        turns: d.turns.filter((t) => t.project === p.name).length,
        renders: runs.filter((x) => x.command === "render").length,
        failedRenders: runs.filter((x) => x.command === "render" && x.status === "failed").length,
        cacheHit: share(shots.filter((s) => s.cached).length, shots.length),
        openFixes: fixes.filter((f) => !f.resolved).length,
        uploaded: d.uploads.some((u) => u.project === p.name && u.status === "done"),
      };
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
