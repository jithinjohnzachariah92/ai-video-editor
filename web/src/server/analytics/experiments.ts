/**
 * Experiments in the database: start (after the creator approves it in chat), stop, list, and re-evaluate
 * against the latest video records after each analytics sync. A concluded result is frozen, so later data
 * doesn't quietly rewrite what the test found.
 */
import { and, desc, eq } from "drizzle-orm";

import {
  DEFAULT_TARGET, evaluateExperiment, EXPERIMENT_METRICS, MAX_TARGET, MIN_TARGET,
  type Experiment, type ExperimentKind, type ExperimentMetric, type ExperimentResult, type ExperimentStatus,
} from "@/lib/experiments";
import { METRICS, type VideoRecord } from "@/lib/insights";
import { COMPUTED_VALUES, DECLARED_TRAITS, FREE_TRAITS, TRAIT_GROUPS, validDeclared } from "@/lib/traits";
import type { StudioDb } from "@/server/db/client";
import { experiments } from "@/server/db/schema";

type Row = typeof experiments.$inferSelect;

const toExperiment = (r: Row): Experiment => ({
  id: r.id, kind: r.kind as ExperimentKind, trait: r.trait, value: r.value, metric: r.metric as ExperimentMetric,
  target: r.target, hypothesis: r.hypothesis, basis: r.basis, status: r.status as ExperimentStatus,
  startedAt: r.startedAt, endedAt: r.endedAt, stopReason: r.stopReason, result: (r.result as ExperimentResult | null) ?? null,
});

export const listExperiments = (db: StudioDb): Experiment[] =>
  db.select().from(experiments).orderBy(desc(experiments.startedAt)).all().map(toExperiment);

export const runningExperiment = (db: StudioDb, kind: ExperimentKind): Experiment | null => {
  const row = db.select().from(experiments).where(and(eq(experiments.kind, kind), eq(experiments.status, "running"))).get();
  return row ? toExperiment(row) : null;
};

export interface ExperimentProposal {
  kind: ExperimentKind;
  trait: string;
  value: string;
  metric: ExperimentMetric;
  target?: number;
  hypothesis: string;
  basis: string;
}

const ALL_TRAITS = new Set<string>(Object.values(TRAIT_GROUPS).flat());
const allowedValues = (trait: string): readonly string[] | undefined => DECLARED_TRAITS[trait] ?? COMPUTED_VALUES[trait];

/** Everything wrong with a proposal, in words the agent can act on. Values must be ones the channel can show. */
export const proposalProblems = (db: StudioDb, p: ExperimentProposal, records: VideoRecord[]): string[] => {
  const problems: string[] = [];
  if (p.kind !== "videos" && p.kind !== "shorts") problems.push('kind must be "videos" or "shorts"');
  if (!(EXPERIMENT_METRICS as readonly string[]).includes(p.metric)) problems.push(`metric must be one of: ${EXPERIMENT_METRICS.join(", ")}`);
  else if (!METRICS[p.metric].traits.includes(p.trait)) problems.push(`${p.metric} can only judge: ${METRICS[p.metric].traits.join(", ")}`);
  if (!ALL_TRAITS.has(p.trait)) problems.push(`${p.trait} isn't a trait the studio tracks (see channel_insights)`);
  else if (allowedValues(p.trait) && !allowedValues(p.trait)!.includes(p.value)) problems.push(`${p.trait} must be one of: ${allowedValues(p.trait)!.join(", ")}`);
  else if ((FREE_TRAITS as readonly string[]).includes(p.trait)) problems.push(...validDeclared({ [p.trait]: p.value }));
  else if (!allowedValues(p.trait)) {
    const seen = [...new Set(records.map((r) => r.traits[p.trait]).filter(Boolean))];
    if (seen.length && !seen.includes(p.value)) problems.push(`${p.trait} values on this channel: ${seen.join(", ")}`);
  }
  const target = p.target ?? DEFAULT_TARGET;
  if (!Number.isInteger(target) || target < MIN_TARGET || target > MAX_TARGET) problems.push(`target must be ${MIN_TARGET}-${MAX_TARGET} videos`);
  if (!p.hypothesis?.trim()) problems.push("say what you expect to happen (hypothesis)");
  if (!p.basis?.trim()) problems.push("say which finding or principle it rests on (basis)");
  const running = runningExperiment(db, p.kind);
  if (running) problems.push(`an experiment on ${p.kind} is already running (#${running.id}: ${running.trait} = ${running.value}); one at a time per kind, or the results mix`);
  return problems;
};

export const startExperiment = (db: StudioDb, p: ExperimentProposal, proposedIn: string, now = new Date()): Experiment => {
  const row = db.insert(experiments).values({
    kind: p.kind, trait: p.trait, value: p.value, metric: p.metric, target: p.target ?? DEFAULT_TARGET,
    hypothesis: p.hypothesis.trim(), basis: p.basis.trim(), proposedIn, status: "running", startedAt: now.toISOString(),
  }).returning().get();
  return toExperiment(row);
};

export const stopExperiment = (db: StudioDb, id: number, reason: string, now = new Date()): Experiment | null => {
  const row = db.update(experiments).set({ status: "stopped", stopReason: reason.trim() || "stopped", endedAt: now.toISOString() })
    .where(and(eq(experiments.id, id), eq(experiments.status, "running"))).returning().get();
  return row ? toExperiment(row) : null;
};

/** Re-evaluate running experiments; conclude (and freeze) those with enough measured videos. */
export const refreshExperiments = (db: StudioDb, records: VideoRecord[], now = new Date()): Experiment[] => {
  for (const e of listExperiments(db).filter((x) => x.status === "running")) {
    const result = evaluateExperiment(e, records, now);
    const concluded = result.verdict !== null;
    db.update(experiments).set({ result, ...(concluded ? { status: "concluded", endedAt: now.toISOString() } : {}) })
      .where(eq(experiments.id, e.id)).run();
  }
  return listExperiments(db);
};
