# Creator studio: data model

One SQLite file in the media workspace (`studio.db`). Media files stay where they are; rows store
paths and hashes.

```mermaid
erDiagram
    PROJECT ||--o{ STORYBOARD_VERSION : has
    PROJECT ||--o{ AGENT_SESSION : has
    PROJECT ||--o{ VIDEO : produces
    VIDEO ||--o{ VIDEO : "parent of (shorts)"
    VIDEO ||--o{ RENDER : "rendered as"
    VIDEO ||--o{ TECHNIQUE_USE : uses
    TECHNIQUE ||--o{ TECHNIQUE_USE : "applied in"
    VIDEO ||--o{ PACKAGE : "packaged as"
    VIDEO ||--o| PUBLICATION : "published as"
    PUBLICATION ||--o{ METRIC_SNAPSHOT : measured
    PUBLICATION ||--o{ RETENTION_POINT : "retention curve"
    EXPERIMENT ||--o{ VIDEO : tested_in
    INSIGHT }o--o{ VIDEO : "based on"
    APPROVAL }o--|| PROJECT : "gate in"

    PROJECT { int id string name string kind string brief string status datetime created datetime archived }
    STORYBOARD_VERSION { int id int project_id int version json storyboard string status }
    AGENT_SESSION { int id int project_id string sdk_session_id datetime started }
    VIDEO { int id int project_id int parent_id string kind string format float duration }
    RENDER { int id int video_id string path string settings_hash string encoder float lufs json manifest }
    TECHNIQUE { int id string key string category string description }
    TECHNIQUE_USE { int video_id int technique_id json params }
    PACKAGE { int id int video_id string title text description json chapters json tags string thumbnail_path bool chosen }
    PUBLICATION { int id int video_id string youtube_id string privacy datetime published }
    METRIC_SNAPSHOT { int id int publication_id date day int views float watch_hours float avg_view_pct float ctr json traffic json search_terms }
    RETENTION_POINT { int publication_id float position float audience_ratio }
    EXPERIMENT { int id string hypothesis string technique_key string status text result }
    INSIGHT { int id text statement int sample_size string date_range string confidence }
    APPROVAL { int id int project_id string gate string decision text note datetime at }
```

## Storage
- Built so far: `projects`, `agent_sessions`, `agent_turns`, `run_notices`, `approvals`, `uploads` and the
  YouTube analytics tables below. The diagram's `PUBLICATION`, `METRIC_SNAPSHOT` and `RETENTION_POINT` were
  replaced by them (keyed by the YouTube video id, because the channel includes videos the studio didn't
  make); `TECHNIQUE`, `EXPERIMENT` and `INSIGHT` are still the plan (insights are computed on demand for now).
- Analytics (`server/analytics/`, synced by the studio every 6 hours and on demand):
  `yt_videos` (every channel video; `project` links it to a studio project: its upload, or a short posted
  from the YouTube app and linked by the creator), `yt_daily_metrics` (per video per day: views, engaged
  views, watch time, average view duration and %, likes, comments, shares, subscribers; recent days re-read
  until they settle), `yt_reach_daily` (thumbnail impressions and CTR from the Reporting API's daily
  `channel_reach_basic_a1` reports; `yt_reports_read` notes each report read), `yt_retention`,
  `yt_traffic`, `yt_search_terms` (latest reading per video), `yt_video_traits` (declared traits of videos
  the studio didn't make), `experiments` (one row per test: trait value, kind, metric, target, hypothesis,
  basis, status running/concluded/stopped, result frozen once concluded; test videos are found by their
  traits, not stored) and `sync_state` (reporting job id, last sync result, caches, daily search budget).
- Declared traits of a studio project are in `projects/<name>/youtube_traits.json`; a short's chosen
  trending sound is `projects/<name>/sound_plan.json`; its version without music is `export/<name>.app.mp4`
  (manifest in `_working/<name>/app/`, purpose `app`). Only manifests with purpose `final` describe a video.
- A video's YouTube package is a file, `projects/<name>/package.json` (written by the agent through
  `ave package`, edited on the video's YouTube page); thumbnail options are `projects/<name>/thumbnails/`.
  The `PACKAGE` table in the diagram is not used.
- `approvals.gate`: `publish` (subject = the approved render's run id) and `package` (subject =
  `<run id>:<hash of package.json>`, so any edit to the package needs approving again).
- `agent_sessions.scope` and `agent_turns.scope`: which of the project's chats a session or turn belongs to,
  `edit` (the project chat) or `youtube` (the YouTube chat). Their histories are `conversation.jsonl` and
  `conversation.youtube.jsonl` in the project folder.
- `uploads.processing*`: YouTube's own processing after the bytes arrived (`pending`, `processing` with a
  percentage and time left, then `ready`, `failed`, `rejected` or `gone`, with YouTube's reason), followed by
  the studio until it settles.
- `uploads`: one row per upload attempt of a final render (status `uploading|done|failed|cancelled`,
  bytes sent, the resumable session URI, the exact metadata sent, thumbnail status, the YouTube id).
  A render is uploaded at most once (one `done` row per run).
- `projects.kind` is `project` (a video project) or `space` (a conversation with no project, such as the
  Ideas space `_ideas`). Anything about videos filters on `kind = 'project'`.
- Links between projects live in the storyboards (the files are the source of truth): a short's
  `parent` and `short.proposal`, a project's originating `idea`. The studio reads them; it never
  infers links from project names.
Disk use is measured from the filesystem when the storage screen opens (not stored), so it is never
stale. `PROJECT.status` is `active` or `archived`; archiving clears `_working/<project>/` and keeps
the storyboard and exports.

## Technique tags (what the learning loop compares)
Recorded automatically from the storyboard and render manifest, not typed by hand:

| Category | Examples |
|---|---|
| Hook | hook text in first 1.5 s, preview montage, cold open, question hook |
| Pacing | average shot length, cuts per minute, intro length |
| Text | auto captions, caption style, chapter titles, labels |
| Audio | original / ambient / music / mix, music loudness |
| Format | long-form / short, length, vertical / landscape |
| Packaging | thumbnail style (face, text size, location shot), title pattern |
| Distribution | publish day/time, short linked to long video |
