/**
 * The studio's own tools for the agent, served in-process (one MCP server per turn, bound to the
 * conversation's project). Every chat gets the intelligence tools: what the channel's numbers say, a
 * video's report against its edit, what works in a niche, and declaring a video's traits. The YouTube
 * chat adds its packaging tools (youtubeTools.ts). All are pre-approved: they read the studio's data,
 * search YouTube within a daily budget, or write only to this project's package and traits.
 */
import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";

import { METRICS, type Metric } from "@/lib/insights";
import { DECLARED_TRAITS, FREE_TRAITS, type Traits } from "@/lib/traits";
import { conversationKey, type Conversation } from "@/server/agent/conversations";
import { youtubePackagingTools, YOUTUBE_TOOL_NAMES } from "@/server/agent/youtubeTools";
import { channelGrowthBrief, channelIntelligence, saveProjectTraits, saveVideoTraits } from "@/server/analytics/intelligence";
import { DEFAULT_TARGET, evaluateExperiment, EXPERIMENT_METRICS, experimentLine, MAX_TARGET, MIN_TARGET } from "@/lib/experiments";
import { proposalProblems, startExperiment, stopExperiment, type ExperimentProposal } from "@/server/analytics/experiments";
import { fetchPastThumbnails } from "@/server/analytics/thumbnails";
import { musicChart, saveSoundPlan, type MusicChart, type SoundPlan } from "@/server/analytics/music";
import { nicheResearch, type NicheQuery, type NicheResult } from "@/server/analytics/niche";
import { packageEdits, reviewPackageEdit, type EditedField } from "@/server/analytics/packageEdits";
import { checkTitles, rewriteHints } from "@/lib/titleCheck";
import { videoRow, videosOfProject } from "@/server/analytics/store";
import { retentionLessonsOf, TRAFFIC_LABELS, videoAnalytics } from "@/server/analytics/views";
import { checkAgainstLessons, clock, type ShotSpec } from "@/lib/retention";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { paths } from "@/server/workspace/paths";
import { buildReport, compare, forProject, previousRange, projectRows, type Range } from "@/lib/platformMetrics";
import { loadPlatformData } from "@/server/platform/platformData";
import { getDb, type StudioDb } from "@/server/db/client";
import { SPACES } from "@/server/workspace/projectNames";
import { accessToken, type FetchFn } from "@/server/youtube/googleAuth";

export const STUDIO_SERVER = "studio";
export const INSIGHT_TOOL_NAMES = ["growth_brief", "channel_insights", "video_report", "niche_research", "declare_traits", "past_thumbnails",
  "start_experiment", "stop_experiment", "trending_music", "save_sound_plan", "creator_edits", "review_creator_edit", "check_titles",
  "retention_lessons", "platform_report"] as const;
/** Tools the creator approves in the chat each time (Allow / Deny), so they're never pre-approved. */
export const ASK_FIRST = new Set<string>(["start_experiment"]);
export const toolId = (name: string) => `mcp__${STUDIO_SERVER}__${name}`;

/** The pre-approved studio tools of a conversation, as the SDK names them. */
export const studioToolIds = (c: Conversation): string[] => toolNames(c).map(toolId);
/** The studio tools that run without asking: everything but ASK_FIRST. */
export const preApprovedStudioToolIds = (c: Conversation): string[] => toolNames(c).filter((n) => !ASK_FIRST.has(n)).map(toolId);

/** The Ideas space has no project of its own: it can only declare traits on past channel videos. */
const PROJECT_ONLY = new Set(["save_sound_plan"]);
/** The sound plan is part of the edit (the project chat); the YouTube chat packages what was made. */
const EDIT_ONLY = new Set(["save_sound_plan"]);
/** Describing past thumbnails is channel-wide work: the YouTube chat and the Ideas space, not an edit. */
const describesPast = (c: Conversation) => c.scope === "youtube" || SPACES.has(c.owner);
const toolNames = (c: Conversation): string[] => [
  ...INSIGHT_TOOL_NAMES.filter((n) => !(SPACES.has(c.owner) && PROJECT_ONLY.has(n)) && !(c.scope !== "edit" && EDIT_ONLY.has(n))
    && !(n === "past_thumbnails" && !describesPast(c))),
  ...(c.scope === "youtube" ? YOUTUBE_TOOL_NAMES : []),
];

const text = (body: unknown, isError = false) =>
  ({ content: [{ type: "text" as const, text: typeof body === "string" ? body : JSON.stringify(body, null, 1) }], ...(isError ? { isError } : {}) });

const round = (v: number | null | undefined, digits = 3) => (v == null ? null : Number(v.toFixed(digits)));

export interface InsightToolDeps {
  getDb: () => StudioDb;
  fetchFn: FetchFn;
  thumbnailDir?: string;
  search: (db: StudioDb, q: NicheQuery) => Promise<NicheResult>;
  chart: (db: StudioDb, region: string) => Promise<MusicChart>;
}

const defaultDeps: InsightToolDeps = {
  getDb,
  fetchFn: fetch,
  search: (db, q) => nicheResearch(db, q, { token: () => accessToken(), fetchFn: fetch }),
  chart: (db, region) => musicChart(db, region, { token: () => accessToken(), fetchFn: fetch }),
};

/** The intelligence tools' handlers for one conversation, separate from the SDK wiring so they can be tested. */
export const insightToolHandlers = (c: Conversation, deps: InsightToolDeps = defaultDeps) => ({
  growth_brief: async () => {
    const { records, lines, niche } = channelGrowthBrief(deps.getDb());
    if (!records) return text("No channel analytics yet: the creator connects YouTube (with analytics) and the studio syncs. Work from docs/agent/youtube_principles.md.");
    return text({
      note: "The goal is channel growth: videos that beat the channel's usual, turn viewers into subscribers, and get recommended by YouTube. " +
        "Use this with docs/agent/youtube_principles.md for every choice: the idea, the edit, music, on-screen text, thumbnail, title and description. " +
        "Say which finding or principle a proposal rests on. Anecdotal findings are tests to run deliberately, not rules. Correlation, not proof.",
      brief: lines,
      niche_outliers: niche.map((n) => ({ query: n.query.query, kind: n.query.kind, searched_at: n.at.slice(0, 10),
        top: n.outliers.slice(0, 5).map((o) => ({ title: o.title, channel: o.channel, outlier_score: round(o.outlierScore, 2), url: o.url })) })),
    });
  },

  start_experiment: async (p: ExperimentProposal) => {
    const db = deps.getDb();
    const { records } = channelIntelligence(db);
    const problems = proposalProblems(db, p, records);
    if (problems.length) return text(`Not started: ${problems.join("; ")}.`, true);
    const e = startExperiment(db, p, conversationKey(c));
    return text({ started: experimentLine({ ...e, result: evaluateExperiment(e, records) }),
      note: "Apply the treatment to the next videos of this kind, and say so when you do. The studio finds them by their traits after upload and concludes the test by itself." });
  },

  stop_experiment: async ({ id, reason }: { id: number; reason: string }) => {
    const e = stopExperiment(deps.getDb(), id, reason);
    return e ? text(`Stopped experiment #${id}.`) : text(`No running experiment #${id}.`, true);
  },

  past_thumbnails: async ({ youtube_ids, limit }: { youtube_ids?: string[]; limit?: number }) => {
    const { thumbnails, remaining } = await fetchPastThumbnails(deps.getDb(), { fetchFn: deps.fetchFn, dir: deps.thumbnailDir, ids: youtube_ids, limit });
    if (!thumbnails.length) return text("Every public video's thumbnail is already described (or the channel has none synced).");
    return text({
      note: "Read each image, then record what it shows with declare_traits (youtube_id + thumb_subject, thumb_text, thumb_faces, thumb_style). " +
        "Describe only what you see. Ask the creator only when you can't tell.",
      thumbnails: thumbnails.map((t) => ({ youtube_id: t.youtubeId, title: t.title, short: t.short, views: t.views, image: t.path, problem: t.problem })),
      remaining,
    });
  },

  channel_insights: async ({ kind }: { kind?: "shorts" | "videos" }) => {
    const { records, insights, baselines } = channelIntelligence(deps.getDb());
    if (!records.length) return text("No channel analytics yet: the creator connects YouTube (with analytics) and the studio syncs. Fall back on docs/agent/youtube_principles.md.");
    const kinds = kind ? [kind] : (["videos", "shorts"] as const);
    return text({
      note: "Computed from the channel's own numbers. Growth comes first: first_week_vs_usual (1.0 = the channel's usual at the time), subscribers per 1,000 views, and the share of views YouTube recommended. Raw first-week views are a baseline only (the audience changed over the years). Confidence: anecdotal (<5 videos a side) = a hint to test, not a rule; emerging (5-14); consistent (15+). Correlation, not proof.",
      baselines: Object.fromEntries(kinds.map((k) => [k, Object.fromEntries((Object.keys(METRICS) as Metric[]).map((m) => [METRICS[m].label, baselines[k][m]]))])),
      insights: insights.filter((i) => kinds.includes(i.kind)).slice(0, 15).map((i) => ({ statement: i.statement, confidence: i.confidence, metric: i.metric, trait: i.trait })),
      videos: records.filter((r) => kinds.includes(r.short ? "shorts" : "videos")).map((r) => ({
        youtube_id: r.youtubeId, title: r.title, project: r.project,
        published: r.publishedAt?.slice(0, 10) ?? null,
        first_week_vs_usual: round(r.metrics.relViews7, 2), subs_per_1k_views: round(r.metrics.subsPer1k, 1), recommended_share: round(r.metrics.discovery),
        ctr: round(r.metrics.ctr), avg_pct_viewed: round(r.metrics.viewedPct, 1), hook_hold: round(r.metrics.hookHold), views_first_7_days: r.metrics.views7,
        traits: r.traits,
      })),
    });
  },

  video_report: async ({ youtube_id, project }: { youtube_id?: string; project?: string }) => {
    const db = deps.getDb();
    const id = youtube_id ?? videosOfProject(db, project ?? c.owner)[0]?.youtubeId;
    if (!id || !videoRow(db, id)) return text(`No synced YouTube video for ${youtube_id ?? project ?? c.owner} yet.`, true);
    const a = videoAnalytics(db, id)!;
    return text({
      title: a.video.title, published: a.video.publishedAt, project: a.video.project, short: a.video.short, duration_s: a.duration,
      lifetime: { views: a.video.viewCount, likes: a.video.likeCount, comments: a.video.commentCount },
      avg_pct_viewed: round(a.totals?.viewedPct, 1), impressions: a.totals?.impressions, ctr: round(a.totals?.ctr),
      hook_hold: round(a.hookHold),
      weak_stretches: {
        note: "Where viewers left faster than for videos of similar length (YouTube's relative retention), opening excluded (that's hook_hold). The curve has 100 points, so a stretch spans several shots: look at all of them (bin/ave frames) before saying why. Facts are what the storyboard says, not causes.",
        stretches: a.weakStretches.map((w) => ({ from: clock(w.start), to: clock(w.end), relative_fell_points: Math.round(w.fell * 100),
          chapter: w.chapter?.title ?? null, shots: w.facts.map((f) => ({ shot: f.shot, length_s: round(f.length, 1), facts: f.facts })) })),
      },
      biggest_raw_drops: {
        note: "The largest falls in the plain curve. Mostly every video's natural decline in its first seconds; weak_stretches says more about the edit.",
        drops: a.drops.map((d) => ({ at_s: Math.round(d.seconds), lost_points: Math.round(d.lost * 100), chapter: d.chapter?.title ?? null,
          shot: d.shot ? { index: d.shot.index, clip: d.shot.clip, text: d.shot.text } : null })),
      },
      retention_vs_similar_length: a.retention.length ? round(a.retention.reduce((s, r) => s + (r.relativePerformance ?? 0.5), 0) / a.retention.length, 2) : null,
      traffic: a.traffic.map((t) => ({ source: TRAFFIC_LABELS[t.source] ?? t.source, views: t.views })),
      search_terms: a.searchTerms.slice(0, 15).map((t) => ({ term: t.term, views: t.views })),
      techniques: a.techniques,
    });
  },

  retention_lessons: async ({ kind, project }: { kind: "shorts" | "videos"; project?: string }) => {
    const db = deps.getDb();
    const { lessons, tally, videosRead } = retentionLessonsOf(db, kind === "shorts");
    const name = project ?? (SPACES.has(c.owner) ? null : c.owner);
    let check: { shot: number; facts: string[]; fix: string }[] | null = null;
    if (name && lessons.length) {
      try {
        const storyboard = JSON.parse(readFileSync(join(paths().projects, name, "storyboard.json"), "utf8")) as { shots?: (ShotSpec & { dur?: number; speed?: number })[] };
        const specs = (storyboard.shots ?? []).map((s) => ({ ...s, length: typeof s.dur === "number" ? s.dur / (s.speed || 1) : null }));
        check = checkAgainstLessons(specs, lessons);
      } catch {
        check = null;
      }
    }
    return text({
      note: "What the creator's own studio-made videos say about the shots in their weak stretches (where viewers left faster than for similar videos). A lesson needs the same fact in weak stretches of 2+ videos and 1.5x as common there as elsewhere. Correlation from few videos: say so, and let the creator decide.",
      videos_read: videosRead,
      lessons: lessons.map((l) => ({ fact: l.fact, in_weak_stretches: round(l.inWeak), elsewhere: round(l.elsewhere), videos: l.videos, confidence: l.confidence })),
      not_lessons_yet: lessons.length ? undefined : tally.map((t) => ({ fact: t.fact, in_weak_stretches: round(t.inWeak), elsewhere: round(t.elsewhere), videos: t.videos })),
      storyboard_check: name ? (lessons.length ? check : "no lessons yet, so nothing to check the storyboard against") : undefined,
    });
  },

  platform_report: async ({ from, to, compare_previous, project }: { from?: string; to?: string; compare_previous?: boolean; project?: string }) => {
    const today = new Date().toISOString().slice(0, 10);
    const range: Range = { from: from ?? new Date(Date.parse(today) - 27 * 864e5).toISOString().slice(0, 10), to: to ?? today };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(range.from) || !/^\d{4}-\d{2}-\d{2}$/.test(range.to) || range.from > range.to) {
      return text("Give from and to as YYYY-MM-DD, from on or before to.", true);
    }
    const all = await loadPlatformData(deps.getDb());
    const data = project ? forProject(all, project) : all;
    if (project && !data.projects.length) return text(`No project called ${project}.`, true);
    const report = buildReport(data, range);
    const changes = compare_previous ? compare(report, buildReport(data, previousRange(range))) : null;
    return text({
      note: "Each figure: measured (counted from a record), calculated (by the stated method) or unavailable (no record; the note says why), with n. Quote n with every figure.",
      range, project: project ?? null,
      sections: report.sections.map((sec) => ({
        title: sec.title, headline: sec.headline, notes: sec.notes,
        figures: sec.figures.map((f) => ({ id: f.id, label: f.label, value: f.display, evidence: f.evidence, n: f.n, method: f.method, source: f.source,
          note: f.note, change: changes?.get(f.id) ? { before: changes.get(f.id)!.beforeDisplay, verdict: changes.get(f.id)!.verdict } : undefined })),
      })),
      token_suggestions: report.suggestions,
      experiments: report.experiments,
      projects: project ? undefined : projectRows(all, range),
    });
  },

  niche_research: async (q: { query: string; kind: "shorts" | "videos"; days?: number }) => {
    try {
      const result = await deps.search(deps.getDb(), { query: q.query, kind: q.kind, days: q.days ?? 90 });
      return text({
        note: "Recent videos that beat their channel's size the most (views per subscriber, subscribers floored at 1,000). Learn patterns from them (topic angle, title shape, thumbnail idea, length); never copy titles, thumbnails or footage.",
        query: result.query, searched_at: result.at, from_cache: result.cached,
        outliers: result.outliers.map((o) => ({ title: o.title, channel: o.channel, views: o.views, subscribers: o.subscribers,
          outlier_score: round(o.outlierScore, 2), views_per_day: Math.round(o.viewsPerDay), duration_s: o.durationSeconds,
          published: o.publishedAt.slice(0, 10), thumbnail: o.thumbnailUrl, url: o.url })),
      });
    } catch (error) {
      return text(`Niche research failed: ${(error as Error).message}`, true);
    }
  },

  trending_music: async ({ region }: { region?: string }) => {
    try {
      const chart = await deps.chart(deps.getDb(), region ?? "GB");
      return text({
        note: "YouTube's chart of the most popular music videos in the region (not a list of trending Shorts sounds, which YouTube doesn't publish). " +
          "Check what's trending on Shorts with web research too, find the song's BPM, and make sure the sound is offered in the YouTube app's sound library. " +
          "Never download or edit the song into the video: the creator adds it in the app (render the app version: bin/ave render <short> --for-app).",
        region: chart.region, as_of: chart.at, from_cache: chart.cached,
        songs: chart.songs.slice(0, 30).map((s) => ({ rank: s.rank, title: s.title, channel: s.channel, views: s.views, url: s.url })),
      });
    } catch (error) {
      return text(`Couldn't read YouTube's music chart: ${(error as Error).message}`, true);
    }
  },

  save_sound_plan: async (plan: Omit<SoundPlan, "decidedAt">) => {
    const problems = saveSoundPlan(c.owner, plan);
    if (problems.length) return text(`Not saved:\n- ${problems.join("\n- ")}`, true);
    saveProjectTraits(c.owner, { music_source: "trending sound (app)" });
    return text(`Saved the sound plan for ${c.owner}. Next: bin/ave tempo ${c.owner} --bpm ${plan.bpm} --beats ${plan.beatsPerCut}, ` +
      `then bin/ave render ${c.owner} --for-app (no music, for the YouTube app). The creator posts it from the YouTube page.`);
  },

  creator_edits: async ({ include_reviewed }: { include_reviewed?: boolean }) => {
    const edits = packageEdits(deps.getDb(), { unreviewedOnly: !include_reviewed });
    if (!edits.length) {
      return text(include_reviewed
        ? "The creator hasn't changed any approved title or description on YouTube (as of the last analytics sync)."
        : "No new changes: every title or description the creator changed on YouTube has been reviewed (include_reviewed: true lists them).");
    }
    return text({
      note: "After approving these packages the creator changed them in YouTube Studio: the clearest signal of how they want " +
        "titles and descriptions written. Compare approved with posted and name what they did (shorter, a curiosity angle instead of " +
        "a list of places, a keyword such as ASMR, fewer hashtags...). When a change repeats across videos, or the creator says it's " +
        "how they always want it, propose ONE playbook line with its evidence (docs/agent/creator_playbook.md). After the creator " +
        "answers, record it with review_creator_edit (learned, or one_off for a change specific to that video) so it isn't raised again. " +
        "Use what you learn in the next package you write.",
      edits: edits.map((e) => ({
        youtube_id: e.youtubeId, project: e.project, field: e.field, uploaded: e.uploadedAt?.slice(0, 10) ?? null,
        ...(e.field === "title" ? { approved: e.approved, posted: e.posted } : { removed_lines: e.removedLines, added_lines: e.addedLines }),
        ...(e.review ? { reviewed: e.review.outcome } : {}),
      })),
    });
  },

  check_titles: async ({ titles, kind }: { titles: string[]; kind: "shorts" | "videos" }) => {
    const db = deps.getDb();
    const { insights } = channelIntelligence(db);
    const rewrites = packageEdits(db).filter((e) => e.field === "title").map((e) => ({ approved: e.approved, posted: e.posted }));
    return text({
      note: "Code's view of each candidate: YouTube's limits, how its shape fared on this channel (packaging findings with confidence: " +
        "anecdotal = a hint) and the creator's own title rewrites. Use it to choose and to explain the choice; it doesn't replace judgment.",
      your_rewrites: rewriteHints(rewrites),
      titles: checkTitles(titles, kind, insights),
    });
  },

  review_creator_edit: async ({ youtube_id, field, outcome, note }: { youtube_id: string; field: EditedField; outcome: "learned" | "one_off"; note?: string }) =>
    reviewPackageEdit(deps.getDb(), youtube_id, field, outcome, note)
      ? text(`Recorded: the ${field} change on ${youtube_id} is ${outcome === "learned" ? "covered by the playbook" : "a one-off"}.`)
      : text(`No changed ${field} on ${youtube_id}: call creator_edits for the current list.`, true),

  declare_traits: async ({ traits, youtube_id }: { traits: Traits; youtube_id?: string }) => {
    if (youtube_id) {
      if (!describesPast(c)) return text("Declare traits on other channel videos from the YouTube chat or the Ideas space.", true);
      const db = deps.getDb();
      if (!videoRow(db, youtube_id)) return text(`${youtube_id} isn't a synced video of this channel.`, true);
      const problems = saveVideoTraits(db, youtube_id, traits);
      return problems.length ? text(`Not saved:\n- ${problems.join("\n- ")}`, true) : text(`Saved traits on ${youtube_id}.`);
    }
    if (SPACES.has(c.owner)) return text("The Ideas space has no video of its own: pass the youtube_id of the channel video these traits describe.", true);
    const problems = saveProjectTraits(c.owner, traits);
    return problems.length ? text(`Not saved:\n- ${problems.join("\n- ")}`, true) : text(`Saved traits for ${c.owner}.`);
  },
});

const traitShape = z.record(z.string(), z.string())
  .describe(`Allowed: ${Object.entries(DECLARED_TRAITS).map(([k, v]) => `${k} (${v.join(" | ")})`).join("; ")}; ` +
    `${FREE_TRAITS.join(", ")} (a short reusable lowercase label, e.g. "london travel", the same wording for every video on that topic)`);

/** The studio tools server for one turn of one conversation. */
export const studioToolServer = (c: Conversation): McpSdkServerConfigWithInstance => {
  const h = insightToolHandlers(c);
  const names = new Set(toolNames(c));
  return createSdkMcpServer({
    name: STUDIO_SERVER,
    version: "1.0.0",
    alwaysLoad: true,
    tools: [
      tool("growth_brief", "Read first. The channel's growth brief: what its breakout videos share, the findings tied to growth (beating the usual, subscribers per 1,000 views, recommended share), recent niche outliers.",
        {}, () => h.growth_brief()),
      tool("start_experiment",
        "Propose a test: apply one trait value to the next videos of one kind and judge it on one growth metric against the channel's usual before. " +
        "The creator approves it in this chat. Use for growth_brief findings marked worth testing. One running test per kind.",
        {
          kind: z.enum(["videos", "shorts"]),
          trait: z.string().describe("A trait the studio tracks, e.g. desc_chapters, title_number, thumb_text, hook_text"),
          value: z.string().describe("The value to apply, e.g. yes"),
          metric: z.enum(EXPERIMENT_METRICS).describe("relViews7 (first week vs usual), subsPer1k, discovery (recommended share), ctr (packaging traits only)"),
          target: z.number().int().optional().describe(`Videos to test on, ${MIN_TARGET}-${MAX_TARGET} (default ${DEFAULT_TARGET})`),
          hypothesis: z.string().describe("What you expect, in one sentence"),
          basis: z.string().describe("The finding or principle it rests on, with its evidence"),
        }, (args) => h.start_experiment(args)),
      tool("stop_experiment", "Stop a running experiment (the creator asked, or it can't be applied any more).",
        { id: z.number().int(), reason: z.string() }, (args) => h.stop_experiment(args)),
      tool("past_thumbnails", "Download past channel thumbnails that haven't been described yet (12 at a time, most viewed first) so you can Read them and record what they show with declare_traits.",
        { youtube_ids: z.array(z.string()).optional(), limit: z.number().optional() }, (args) => h.past_thumbnails(args)),
      tool("channel_insights", "What the channel's own numbers say: baselines, findings by trait with confidence, and every video's results and traits. Read before proposing a storyboard, a short, music or a package.",
        { kind: z.enum(["shorts", "videos"]).optional() }, (args) => h.channel_insights(args)),
      tool("video_report", "One channel video's numbers against its edit: weak stretches (where viewers left faster than for similar videos) with their shots, the hook's result, CTR, traffic, search terms. Defaults to this project's video.",
        { youtube_id: z.string().optional(), project: z.string().optional() }, (args) => h.video_report(args)),
      tool("retention_lessons", "What the creator's own videos say about the shots where viewers left faster than for similar videos, and which shots of this project's storyboard match a lesson (with the fix). Read before proposing a storyboard.",
        { kind: z.enum(["shorts", "videos"]), project: z.string().optional() }, (args) => h.retention_lessons(args)),
      tool("platform_report", "How well the studio itself is working over a period: throughput, video growth against the manual baseline, AI usage with ways to reduce it, reliability (renders, cache, checks, uploads, approval waits) and experiment ideas. Every figure carries measured/calculated/unavailable and n.",
        { from: z.string().optional().describe("YYYY-MM-DD, default 28 days ago"), to: z.string().optional().describe("YYYY-MM-DD, default today"),
          compare_previous: z.boolean().optional().describe("also compare with the period of the same length before"),
          project: z.string().optional().describe("narrow to one project") },
        (args) => h.platform_report(args)),
      tool("niche_research", "What works beyond the channel: recent videos on a topic that beat their channel's size. Uses a limited daily search budget; results are cached a day.",
        { query: z.string().describe("e.g. london christmas lights walk"), kind: z.enum(["shorts", "videos"]), days: z.number().optional().describe("look back this many days (7-365, default 90)") },
        (args) => h.niche_research(args)),
      tool("declare_traits", "Record choices that can't be read from files (what the thumbnail shows, where the music comes from) so the studio can learn what works. Without youtube_id: this project.",
        { traits: traitShape, youtube_id: z.string().optional() }, (args) => h.declare_traits(args)),
      tool("creator_edits", "Titles and descriptions the creator changed on YouTube after approving the package (approved vs posted). Read before writing a title or description, and to learn lasting preferences for the playbook.",
        { include_reviewed: z.boolean().optional().describe("also list changes already reviewed (default: only new ones)") },
        (args) => h.creator_edits(args)),
      tool("review_creator_edit", "Record the creator's answer to one change from creator_edits: learned (a playbook rule now covers it) or one_off (specific to that video), so it isn't raised again.",
        { youtube_id: z.string(), field: z.enum(["title", "description"]), outcome: z.enum(["learned", "one_off"]), note: z.string().optional().describe("e.g. the playbook line it became") },
        (args) => h.review_creator_edit(args)),
      tool("check_titles", "Check 2-6 candidate titles before choosing: YouTube's limits, how each title's shape fared on this channel, and what the creator's own rewrites suggest.",
        { titles: z.array(z.string()).min(1).max(8), kind: z.enum(["shorts", "videos"]) }, (args) => h.check_titles(args)),
      tool("trending_music", "YouTube's chart of the most popular music videos in a region (default GB): a starting point for a short's sound, with web research for Shorts trends.",
        { region: z.string().optional().describe("two-letter region code, e.g. GB") }, (args) => h.trending_music(args)),
      tool("save_sound_plan", "Record the sound chosen for this short (added in the YouTube app when posting): song, BPM, the part to use and why.",
        {
          title: z.string(), artist: z.string(), url: z.string().optional(), bpm: z.number(), beatsPerCut: z.number().describe("beats per cut: 2 for most shorts, 4 for slow edits"),
          section: z.string().describe("which part of the song to pick in the app, e.g. the chorus from 0:45"),
          why: z.string().describe("why it fits, naming the trend or finding (and its source)"), source: z.enum(["chart", "research"]),
        }, (args) => h.save_sound_plan(args)),
      ...(c.scope === "youtube" ? youtubePackagingTools(c.owner) : []),
    ].filter((t) => names.has(t.name)),
  });
};
