# Creator studio: system design

## Components

```mermaid
flowchart TB
    subgraph browser["Browser (localhost)"]
        ui["Next.js UI<br/>projects, chat, timeline,<br/>approvals, player, analytics"]
    end

    subgraph server["Local Node server (web/)"]
        api["API routes + SSE event stream"]
        runner["Agent runner<br/>Claude Agent SDK (TypeScript)"]
        tools["Typed tools (in-process MCP)<br/>scan, style, render, check,<br/>package, publish, analytics"]
        gates["Approval gates<br/>canUseTool + pending-approval queue"]
        db[("SQLite<br/>projects, renders, techniques,<br/>metrics, insights")]
        jobs["Background jobs<br/>analytics sync, renders"]
    end

    subgraph local["Mac"]
        ave["ave toolkit (Python)<br/>emits JSON-lines events"]
        media[("Media workspace<br/>~/Movies/AI Video Editor")]
        claudecode["Claude Code login<br/>(creator's plan)"]
    end

    subgraph cloud["Cloud"]
        anthropic["Anthropic API"]
        ytdata["YouTube Data API<br/>upload, metadata"]
        ytanalytics["YouTube Analytics API<br/>metrics"]
        web["Web research<br/>engagement techniques"]
    end

    ui <-- "HTTP + SSE" --> api
    api --> runner
    runner --> tools
    runner -- "asks before risky steps" --> gates
    gates -- "Approve / Request changes" --> ui
    tools --> ave
    ave --> media
    ave -- "events" --> api
    tools --> db
    jobs --> db
    runner --> anthropic
    claudecode -. "auth" .-> runner
    tools --> ytdata
    jobs --> ytanalytics
    runner --> web
```

## Key decisions

| Decision | Choice | Why |
|---|---|---|
| Web stack | Next.js (App Router) + TypeScript, local only | Matches the creator's stack; one process serves UI and API |
| Agent runtime | `@anthropic-ai/claude-agent-sdk` `query()` with `cwd` = repo | Same agent loop as Claude Code; `CLAUDE.md` and `docs/agent/` keep working |
| Tools | Phase 1: the agent's own Bash tool with `bin/ave *` pre-approved; typed `ave` tools (`createSdkMcpServer()` + `tool()`) deferred | The toolkit's run events already give structured progress, so typed tools would add little now; they return when tools need typed outputs (packaging, publishing) |
| Approvals | `canUseTool` + an approval queue the UI resolves (Allow / Deny cards); style and storyboard approval by reply ("Approve storyboard" quick reply) | Any tool that isn't pre-approved waits for a click; content gates follow the agent instructions |
| Live view | Agent messages + `ave` JSON-lines events -> SSE; a per-page watcher fingerprints the files each page shows and sends `changed` with the topics that differ | The creator watches tool calls and render progress in real time; pages re-render exactly when the server's files change (the browser never guesses from agent status or clocks) |
| Long jobs | Renders run detached (`ave render --detach`: own process session, own log); runs end with `run_finished`, `run_failed` (`stopped` when the user stopped it) or `run_interrupted` (system signal, or a tool killed by one); a "running" run whose process is gone (checked by process identity, not just id) counts as interrupted | A render survives the agent, the studio and sleep; a logout or restart never leaves a run stuck on "running" |
| Recovery | Render supervisor (studio start, every minute, and at once when a watched run ends): resumes interrupted renders (cached shots, no plan usage; at most 3 times in a row), and when a render ends wakes the agent if someone has the project open, otherwise posts a notice with a button. Agent turns are recorded; a turn still "running" at studio start becomes "interrupted" and the page offers Resume (the creator's choice: no unattended plan usage). Dropped connections are retried by resuming the session | Work continues after sleep, logout or a crash without the creator re-explaining anything |
| Live activity | The server owns "what the agent is doing" (thinking, a tool step, waiting for approval, a background task, retrying) and sends it with server-computed elapsed time; the newest run is sent whole on connect | The page always shows activity and real progress, even when opened mid-render |
| Lifecycle | Each project's stage comes from recorded facts only: purpose (project.json), final render manifests, the latest run and the creator's publish approval (approvals table, gate "publish", subject = run id): test, draft, rendering, rendered (awaiting approval), ready. Test renders (`--test`) live in `_working/<name>/tests/`; `export/` holds final renders only | The landing page separates what can go to YouTube from work in progress and tests; publishing (phase 4) uploads only an approved, unchanged render |
| Project identity | `projects/<name>/project.json` (purpose, idea, parent, short), written only by toolkit commands; older projects' storyboard keys are still read | The agent rewrites storyboards freely without losing what a project is |
| Logging | Studio logger: terminal + `_working/_shared/logs/studio.log` (5 MB, 3 files kept); one line per agent step, errors with stack | Works however the studio is started; bounded on disk; says what the agent did, not just HTTP requests |
| Sessions | `resume` with stored session IDs per project; "New conversation" starts fresh | Pick up a project days later with full context |
| Credential check | The SDK's init message reports `apiKeySource`; anything but the claude.ai login stops the turn | The studio can't silently bill API credits |
| Storage | SQLite (Drizzle ORM), one file in the media workspace | Zero setup, easy backup, enough for one creator |
| Media | Files stay in the media workspace; DB stores paths + hashes | No duplication of 4K files |
| Toolkit events | `ave` writes `events.jsonl` per run (stage, shot, progress, outputs, timings, settings hash) | Also the render manifest the learning loop needs |

## Launch and sign-in

One command, `bin/start-agent`, in both phases:

| | Phase 0 (now) | Phase 1 onward |
|---|---|---|
| 1 | Checks `claude auth status`; runs `claude auth login` unless signed in with a Claude account | Starts the web app and opens the browser |
| 2 | Starts the web app, opens the browser | The app checks `claude auth status`; if needed shows **Sign in with Claude**, which runs `claude auth login` (Claude's own login page) and waits for it |
| 3 | Starts the agent in the terminal; the app shows its runs live | The agent runs inside the app (Agent SDK) on the same login; the terminal agent becomes optional |

Sign-in is always Claude Code's own login on the creator's machine, never a login form in the app, and
API-key variables are removed for agent runs.

## Media workspace layout
Everything regenerable lives in `_working/`, one folder per project with the same name as in
`projects/`. Caches keyed by footage rather than by project (scans, transcripts, map data) are shared,
so several projects built from the same clips don't repeat that work.

```
~/Movies/AI Video Editor/
  raw footage/  reference/  music/      inputs (the creator's)
  styles/                               style sheets
  projects/<name>/storyboard.json       decisions (keep, back up)
  export/                               finished videos
  models/  fonts/                       downloaded by the installer
  studio.db                             app database
  _working/                             safe to delete: costs time, never work
    <project>/render/                   4K shot segments, audio, concat list
    <project>/maps/                     route-map frames and route data
    _shared/scans/<footage folder>/     clip index, contact sheets, thumbnails
    _shared/transcripts/                Whisper word timings per clip
    _shared/reference_frames/           frames from style references
    _shared/map_data/                   OpenStreetMap downloads
```

| Action (storage screen) | Effect | Reversible? |
|---|---|---|
| Clear project working files | deletes `_working/<project>/`; next render rebuilds | yes, by re-rendering |
| Clear shared caches | deletes `_working/_shared/`; next scan/map step is slower | yes, by re-running |
| Archive project | keeps storyboard + exports, clears its working files, marks it archived | yes |
| Delete project | removes storyboard and working files; exports only if ticked | no: confirmation required |

Inputs (`raw footage/`, `reference/`, `music/`) are never deleted by the app.

## Main flows

```mermaid
sequenceDiagram
    actor C as Creator
    participant UI as Web UI
    participant AG as Agent (SDK)
    participant T as Tools (ave)
    participant YT as YouTube APIs

    C->>UI: New project + brief
    UI->>AG: start session
    AG->>T: scan footage
    T-->>UI: contact sheets (live)
    AG->>UI: storyboard (approval)
    C-->>UI: Approve
    AG->>T: render 4K
    T-->>UI: progress per shot, then player
    AG->>UI: shorts proposals (approval)
    AG->>UI: thumbnails, title, description, chapters (approval)
    C-->>UI: Approve publish (private or scheduled)
    AG->>YT: upload + metadata
    loop daily
        UI->>YT: analytics sync
    end
    AG->>UI: learnings + next experiments
```

## Code layout (planned)
```
web/
  app/                 pages: projects, project/[id], analytics, insights
  server/agent/        runner, system prompt additions, approval queue
  server/tools/        one file per tool: scan.ts, render.ts, package.ts, publish.ts, analytics.ts
  server/db/           schema.ts, migrations
  server/events/       ave event reader, project watcher (run summaries + `changed` topics), run liveness
  server/jobs/         render supervisor (resume, finish notices), run controls (stop / resume)
  server/logging/      studio logger (terminal + rotating file)
  server/agent/        conversations (a project's chats: edit, youtube), runner, scope profiles, youtubeTools
                       (the YouTube chat's typed tools), approvals, event bus
  server/analytics/    sync (Analytics + Reporting APIs), store, views, intelligence (traits, insights), niche, music
  server/youtube/      googleAuth (OAuth + PKCE), secretStore (Keychain), youtubeApi, uploader (queue, resume,
                       follows YouTube's processing), processing (YouTube's answer as a state),
                       readiness (one answer for the button and the uploader), packageFiles (calls ave package)
  server/storage/      disk usage per project, clear/archive actions, free-space checks
```
