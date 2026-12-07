"use client";

/**
 * The storyboard as pictures: one card per shot showing the frame the render keeps (crop and camera move
 * included), with its timing and text. Small changes are made here by hand - trim, length, text and its height,
 * order, removal - without asking the agent; each goes through `bin/ave storyboard` on the server, so it is
 * checked exactly like the agent's edits. The cards reload when the agent changes the storyboard.
 */
import { useCallback, useEffect, useState, type KeyboardEvent } from "react";

import { useStreamEvents } from "@/components/ProjectStream";
import type { HandEdit, ShotView, StoryboardView } from "@/server/workspace/storyboardEditor";

const clock = (seconds: number | null) =>
  seconds === null ? "?" : `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, "0")}`;

const api = (project: string) => `/api/projects/${encodeURIComponent(project)}/storyboard`;

/** A number or text that saves when it changes and the field is left (or Enter is pressed). */
const Field = ({ value, onSave, type = "number", step = 0.1, label, disabled }: {
  value: string | number | null; onSave: (v: string | number) => void; type?: "number" | "text";
  step?: number; label: string; disabled?: boolean;
}) => {
  const [draft, setDraft] = useState(value === null ? "" : String(value));
  useEffect(() => setDraft(value === null ? "" : String(value)), [value]);
  const commit = () => {
    if (draft === (value === null ? "" : String(value)) || draft.trim() === "") return;
    onSave(type === "number" ? Number(draft) : draft);
  };
  return (
    <label className={`sb-field ${type === "number" ? "sb-num" : ""}`}>
      <span>{label}</span>
      <input type={type} step={type === "number" ? step : undefined} value={draft} disabled={disabled}
        onChange={(e) => setDraft(e.target.value)} onBlur={commit}
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
    </label>
  );
};

const ShotCard = ({ shot, count, vertical, busy, edit }: {
  shot: ShotView; count: number; vertical: boolean; busy: boolean; edit: (e: HandEdit) => void;
}) => {
  const set = (fields: Record<string, string | number>) => edit({ kind: "set", shots: String(shot.number), fields });
  return (
    <li className={`sb-card ${vertical ? "sb-vertical" : ""}`}>
      <div className="sb-thumb">
        {shot.thumbnail
          ? <img src={shot.thumbnail} alt={`Shot ${shot.number}`} loading="lazy" />
          : <span className="muted">{shot.kind === "map" ? "route map" : shot.problem ?? "no picture"}</span>}
        <span className="sb-badge">{shot.number} · {clock(shot.start)}</span>
      </div>
      <div className="sb-body">
        <div className="sb-head">
          <span className="sb-source muted small" title={shot.source}>{shot.source}{shot.speed !== 1 ? ` · ×${shot.speed}` : ""}</span>
          <button type="button" className="icon-btn" title="Move earlier" disabled={busy || shot.number === 1}
            onClick={() => edit({ kind: "move", from: shot.number, to: shot.number - 1 })}>↑</button>
          <button type="button" className="icon-btn" title="Move later" disabled={busy || shot.number === count}
            onClick={() => edit({ kind: "move", from: shot.number, to: shot.number + 1 })}>↓</button>
          <button type="button" className="icon-btn" title="Remove this shot" disabled={busy || count === 1}
            onClick={() => { if (window.confirm(`Remove shot ${shot.number}?`)) edit({ kind: "remove", shots: String(shot.number) }); }}>✕</button>
        </div>
        <div className="sb-row">
          {shot.kind === "clip" && <Field label="in (s)" value={shot.in} disabled={busy} onSave={(v) => set({ in: v })} />}
          <Field label="length (s)" value={shot.dur} disabled={busy} onSave={(v) => set({ dur: v })} />
        </div>
        {shot.text.map((t, k) => (
          <div className="sb-row" key={k}>
            <Field label={t.style} type="text" value={t.text} disabled={busy} onSave={(v) => set({ [`text.${k}.text`]: v })} />
            <Field label="height %" value={t.y} step={1} disabled={busy} onSave={(v) => set({ [`text.${k}.y`]: v })} />
          </div>
        ))}
      </div>
    </li>
  );
};

export const StoryboardEditor = ({ project }: { project: string }) => {
  const [view, setView] = useState<StoryboardView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch(api(project));
      const data = (await response.json()) as StoryboardView & { error?: string };
      if (!response.ok) throw new Error(data.error ?? `Couldn't load the storyboard (${response.status})`);
      setView(data);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [project]);

  useEffect(() => { void load(); }, [load]);
  useStreamEvents((event) => {
    if (event.kind === "changed" && event.topics.includes("storyboard") && !busy) void load();
  });

  const edit = async (change: HandEdit) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(api(project), {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ edit: change }),
      });
      const data = (await response.json()) as StoryboardView & { error?: string };
      if (!response.ok) throw new Error(data.error ?? `Not saved (${response.status})`);
      setView(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!view) return error ? <p className="error small">{error}</p> : <p className="muted small">Loading the storyboard…</p>;
  return (
    <div className="sb">
      <div className="muted small">
        {view.shots.length} shots · {view.format}{view.totalSeconds !== null ? ` · ${clock(view.totalSeconds)}` : ""} ·
        edits here are checked like the agent&apos;s; re-render to see them in the video
      </div>
      {error && <p className="error small">{error}</p>}
      <ol className="sb-grid">
        {view.shots.map((shot) => (
          <ShotCard key={`${shot.number}-${shot.source}`} shot={shot} count={view.shots.length} vertical={view.format === "vertical"} busy={busy} edit={edit} />
        ))}
      </ol>
    </div>
  );
};
