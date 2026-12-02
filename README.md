# AI Video Editor

A video-editing agent that runs on your Mac: you drop footage in, Claude scans it, learns a style from
reference videos, proposes a storyboard, and renders a **4K** video once you approve.

## Quick start

### 1. Install (once, about 10 minutes)
Needs macOS 14 or later (Apple Silicon or Intel). In **Terminal**:
```
git clone https://github.com/jithinjohnzachariah92/ai-video-editor.git ~/Documents/ai-video-editor
bash ~/Documents/ai-video-editor/scripts/install_macos.sh
```
It installs Homebrew (asks for your Mac password once), ffmpeg, whisper.cpp, yt-dlp, the Python
packages and a Whisper model, and creates the media workspace in `~/Movies/AI Video Editor`.
Every download (fonts, speech models, Whisper model) is pinned to a fixed version and checked
against a SHA-256 checksum; Python packages are pinned in `requirements.txt`.
If macOS asks whether Terminal may access Movies or Downloads, click **Allow**.

### 2. Check the install
The script ends by running `bin/ave doctor`. Every line should start with `OK` (yt-dlp is optional).
The ones that matter most:

| Line | Why it matters |
|---|---|
| `video encoder: h264_videotoolbox` | Apple's hardware encoder: fast 4K renders (`libx264` works, but is slower) |
| `zscale (HDR->SDR tone-mapping)` | iPhone HDR footage keeps its colours instead of looking washed out |
| `libass subtitles` | titles and captions can be drawn |
| `whisper.cpp` + `whisper model` | automatic captions |
| `Silero VAD speech model` | removing speech for ambient/ASMR videos |

### 3. Install Claude Code (if `claude --version` doesn't work)
```
npm install -g @anthropic-ai/claude-code
```

### 4. Start everything with one command
```
~/Documents/ai-video-editor/bin/start-agent
```
1. **Claude sign-in:** if you aren't signed in with your Claude account (Pro or Max), a browser window
   opens to sign in. A Console/API-key sign-in is never used; the launcher asks before switching.
2. **Creator studio:** installed (or updated) when needed, started, and opened at http://localhost:3210.
3. **Talk to the agent in the browser:** open or create a project and message it there. Press Ctrl+C
   in the terminal to stop the studio. `bin/start-agent --terminal` also starts the agent in the terminal.

Needs Node.js 22+ (`brew install node`). Options: `AVE_STUDIO_PORT`, `AVE_NO_BROWSER=1`.

### Runs on your Claude subscription, not API credits
Claude Code uses an `ANTHROPIC_API_KEY` or `ANTHROPIC_AUTH_TOKEN` environment variable ahead of a
claude.ai login, which would bill API credits. This repo prevents that in two ways:
- `bin/start-agent` removes both variables **for the agent session only**; your shell and other
  projects keep them.
- `.claude/settings.json` sets `"forceLoginMethod": "claudeai"`, so an API credential can't stand
  in for the subscription login.

Check it inside Claude Code with `/status`: the login method should be your Claude account, and
`/usage` shows plan usage bars rather than a cost. If you started `claude` directly with an API key
in your environment, exit, run `/logout` if needed, and use `bin/start-agent`.

## Creator studio (web app, in progress)
A local web app for the agent lives in `web/` (Next.js + TypeScript). `bin/start-agent` starts it for you.

- **Projects page:** grouped by stage: **Ready to publish** (final 4K renders you approved), **In progress**
  (drafts, renders running, renders awaiting your approval), and folded **Tests & scratch** and **Archived**.
  Shorts sit under their long video. Get video ideas, or create a project (optionally with a first brief).
- **Playbook:** your own rules for your videos (house style, long-form, shorts), learned from working with
  you and kept privately in `~/Movies/AI Video Editor/playbook/`. The agent follows it on every task and
  proposes a new rule when you correct it the same way twice or say "always"/"never" (only with your yes).
  New installs start from `templates/playbook/`; see it on the studio's Playbook page.
- **Approval for YouTube:** on a project, watch the final render and click **Approve for YouTube**; a new
  render or a storyboard edit needs approving again. Test renders (`ave render --test`) stay in the
  project's working files and never reach `export/`.
- **Project page:** chat with the agent and watch each step it takes (commands, file edits, results);
  **Allow / Deny** cards when it wants to do something that isn't pre-approved; **Stop**; quick replies such
  as *Approve storyboard*; live render progress shot by shot; the latest video, its frame check and the
  storyboard; storage actions.
- **Ideas page:** choose footage folders and (optionally) describe your own vision; the agent looks at
  the footage and suggests 3-6 videos (long videos and the reels that promote them), each with the
  evidence behind it. Start one with a click (it becomes a project and the agent gets its brief), ask for
  changes in the Ideas chat, or start your own plan instead.
- **Long videos and shorts:** a long video's chapters (YouTube timestamps, also written to
  `export/<name>.chapters.txt`); for route videos, **Propose route shorts** asks the agent for ranked
  ~30 s reels and 45-60 s stories on different parts of the route, and each proposal has a button to ask
  the agent to make it. Shorts are their own vertical projects, linked to the long video.
- Renders refuse to start when the disk can't hold them.
- **YouTube (uploads are always private):** every video you approved has a **Publish to YouTube** button on
  the projects page (it shows *Uploading 40%*, *Upload stopped* or *On YouTube* as things move). It opens
  that video's YouTube page: its own **YouTube chat**, the approved render, a preview of how it shows on
  YouTube, and the package (title, description, tags, category, languages, made-for-kids and
  altered-content answers, thumbnail options). Ask the YouTube chat to prepare or change the package
  ("make the title shorter", "remake thumbnail 1"); it follows `docs/agent/packaging_for_youtube.md` and your
  playbook, and can only make thumbnails and save this video's package (edits and renders stay in the project
  chat). Edit anything yourself, pick a thumbnail, **Approve package**, then **Upload to YouTube (private)**.
  The card shows the upload's speed and time left, then follows YouTube's own processing (SD, HD, 4K,
  checks) until it's ready, or shows YouTube's reason if it isn't; a desktop notification (allow it when you
  upload) opens YouTube Studio when each step finishes. Uploads and those checks continue after a dropped
  connection, sleep or a restart. Make a video public, or schedule it, in YouTube Studio. Upload a long video
  before its shorts so their descriptions can link to it.
- **Two chats per video, answers where you are:** the project chat (edits, renders) and the YouTube chat
  (packaging) each ask their questions on their own page. If the other one is waiting for you, a banner links
  to it, and the projects page marks the row *needs your answer*.
- **YouTube account page** (one-time setup): in Google Cloud, create a project, enable *YouTube Data API v3*,
  set up the OAuth consent screen (add yourself as a test user; publishing the app avoids sign-ins that
  expire after 7 days), and create an OAuth client of type **Desktop app**. Paste its JSON on the YouTube
  account page and click **Connect**. Phone-verify the channel (youtube.com/verify) so custom thumbnails
  are allowed. The client and the sign-in token are kept in the macOS Keychain, never in a file.
- **Analytics and intelligence:** the **Analytics** page brings in your channel's numbers (every 6 hours, or
  **Sync now**): views, watch time, average % viewed, impressions and CTR, and for each video its retention
  curve (with the biggest drops named by shot and chapter), traffic sources and YouTube search terms.
  *What your numbers say* compares your videos' choices (thumbnail subject and text, title shape, length,
  hook, pace, music) like with like, with how sure it is; *What's working in a niche* finds recent videos
  that beat their channel's size. The project, YouTube and Ideas chats read all of it, plus
  `docs/agent/youtube_principles.md` (YouTube's own guidance, sourced), before proposing edits, shorts, music
  or packages, and say which finding each choice follows. Analytics need two more APIs enabled in Google
  Cloud (*YouTube Analytics API*, *YouTube Reporting API*) and a **Reconnect** on YouTube account; impressions
  and CTR start about a day after the first sync.
- **Trending sounds for shorts:** YouTube's trending sounds can only be added in the YouTube app. The project
  chat picks one (YouTube's music chart plus research), cuts the short to its tempo (`ave tempo`) and renders
  a version without music (`ave render --for-app`); the short's YouTube page walks you through posting it from
  your phone and linking it back, so its numbers count.
- **Live activity and recovery:** the chat always shows what the agent is doing (with a timer) and the
  render's stage, shots and time left. Full renders run detached, so they keep going if the agent, the
  studio or your Mac's sleep interrupts things; a render cut off by a logout or restart resumes by itself
  when the studio is back (finished shots are cached). When a render ends, the agent checks it if you have
  the project open, or the chat shows a button to ask it. An agent turn cut off mid-way shows **Resume**.
- The agent is the same one as in the terminal (it reads `CLAUDE.md`), runs on your Claude subscription,
  and refuses to continue if a run would bill API credits. Reads, searches and `bin/ave` commands run
  without asking; everything else asks first.
- `STUDIO_SIMULATED_AGENT=1 npm run dev` runs a scripted stand-in agent, for working on the UI without
  signing in or using plan usage.
Developing it: `cd web && npm run dev`, checks `npm run typecheck` and `npm test`. The studio logs each
agent step and error to the terminal and to `~/Movies/AI Video Editor/_working/_shared/logs/studio.log`
(rotated at 5 MB). The plan is in `docs/product/`.

## Where things live
| Place | What |
|---|---|
| this repo (`~/Documents/ai-video-editor`) | code: `ave/`, `bin/`, `scripts/`, built-in `styles/`, `CLAUDE.md`, `docs/` |
| `~/Movies/AI Video Editor/raw footage` | clips to edit |
| `.../reference` | style references and their analysis sheets |
| `.../styles` | your own style sheets |
| `.../projects` | one folder per video: storyboard and insights (the decisions) |
| `.../_working` | regenerable files, one folder per project plus `_shared/`; safe to delete |
| `.../export` | finished 4K videos and frame-check sheets |
| `.../models`, `.../fonts`, `.../music` | Whisper/VAD models, fonts, your licensed music |
| `~/.ai-video-editor/venv` | Python environment |

Media stays out of Documents on purpose: if iCloud "Desktop & Documents" sync is on, 4K renders
there would upload gigabytes to iCloud. Set `AVE_HOME` to use a different media folder.

## How to start the agent workflow for your use case

### What a session looks like
1. **You brief it** in one message (recipe below).
2. **It scans** your footage and looks at contact sheets of every clip.
3. **Style approval** (only if you gave reference videos): it shows the style sheet; you reply OK or ask for changes.
4. **Storyboard approval**: a table of shots, timings, on-screen text and the reason for each. Reply OK, or ask
   for changes ("swap shot 3 for something brighter", "shorter intro").
5. **It renders in 4K** and checks the result (resolution, loudness, a sheet of frames).
6. **It hands over** the file path plus a suggested title, description, chapters and tags. You upload.

Nothing is uploaded, published or deleted by the agent.

### Brief recipe
Include as many as you can; the agent asks about anything missing.

| Include | Example |
|---|---|
| Video type | reel, long-form, ASMR walk, vlog, food review |
| Footage | `~/Downloads/trip` or "the clips in raw footage" |
| Length and format | 30 s vertical, 10 min landscape |
| Sound | original, ambient (speech removed), music (give a licensed file), mix |
| Text | title hook, chapter titles, auto captions, labels for places |
| Style | `default_reel`, `default_youtube`, or "match my reference videos" |
| Audience / goal | "people planning a visit", "promote the long video" |

### Example prompts

**Promo reel**
> Make a 30-second vertical reel of the Bond Street lights from ~/Videos/christmas-lights. Use the
> default_reel style, ambient street sound with all speech removed, and a title hook in the first 1.5 s.
> Scan first, then show me the storyboard before rendering.

**Long-form ASMR / walking route**
> Build a 10-minute landscape walking video from ~/Videos/christmas-lights in GPS order. No music: real
> street sound only, with any talking replaced by ambience. Add a chapter title at each new location.

**Vlog with captions**
> Make a 5-minute vlog from raw footage with automatic English captions, keeping the conversations.
> Use the default_youtube style and a short preview montage at the start.

**Learn a style from references first**
> I've put 4 reels in reference/. Analyse them, create a style sheet called my_reels, show it to me,
> then use it for a 20-second reel from raw footage.

**Re-edit after feedback**
> In the bond_street reel, move the title lower, use a warmer grade and replace shot 4. Re-render.

Only changed shots are re-rendered, so small edits are quick.

**Use channel analytics** (needs an analytics connector or an export in `projects/_analytics/`)
> Look at my channel's last 28 days, tell me where viewers drop off and which searches bring them in,
> then suggest three reels my footage library can support.

### Where to find the results
- Finished videos: `~/Movies/AI Video Editor/export/<name>.mp4` (3840x2160 or 2160x3840)
- Frame check: `export/<name>.check.jpg`
- Storyboard you approved: `projects/<name>/storyboard.json`
- Working files live in `_working/<name>/` (plus shared caches in `_working/_shared/`). Delete a project's
  folder, or all of `_working/`, to free space: it costs re-rendering time, never work. `bin/ave doctor`
  shows the size of each. Upgrading from the old layout? Run `bin/ave migrate-workspace` once.

### Troubleshooting
| Symptom | Fix |
|---|---|
| `doctor` shows `video encoder: libx264` | renders still work, just slower; check `brew info ffmpeg-full` |
| Colours look washed out | `zscale` missing in `doctor`: `brew install ffmpeg-full` |
| `whisper.cpp or a Whisper model is missing` | re-run `scripts/install_macos.sh` |
| Agent can't see your footage | pass the folder: `bin/start-agent --add-dir ~/Videos/trip`, or move clips into `raw footage/` |
| Claude Code asks to use an API key, or `/usage` shows a cost | start with `bin/start-agent`; decline the key; `/logout` then sign in with your Claude account |
| `ERROR: checksum mismatch` during install | the file changed upstream or the download was corrupted; re-run the script, and open an issue if it repeats |
| Terminal "Operation not permitted" on Movies/Downloads | System Settings -> Privacy & Security -> Files and Folders -> allow Terminal |

## Code map
| Path | What it is |
|---|---|
| `bin/ave` | toolkit command launcher (`bin/ave --help`) |
| `bin/start-agent` | one command: Claude sign-in, creator studio, agent |
| `.claude/settings.json` | project setting: claude.ai login only |
| `scripts/install_macos.sh` | one-time macOS install |
| `ave/` | the toolkit, one responsibility per module (map in `ave/__init__.py`) |
| `ave/commands/` | one file per command: `doctor`, `scan_clips`, `analyze_style`, `render_video`, ... |
| `ave/render/` | render pipeline stages (see `docs/architecture.md`) |
| `ave/workspace_paths.py`, `ave/workspace_storage.py` | where every file lives; disk use and migration |
| `styles/` | built-in style sheets |
| `tests/` | unit tests: `python3 -m unittest discover -s tests -t .` |
| `CLAUDE.md` + `docs/agent/` | the agent's instructions, one topic per file |
| `docs/architecture.md`, `docs/roadmap.md` | design and what's next |
| `web/` | creator studio web app (Next.js): `app/` pages, `src/server/` (workspace, events, db), `drizzle/` migrations |
| `docs/product/` | plan for the creator studio web app (vision, design, data model, learning loop, phases, risks) |

## Licences
Code: MIT. Downloaded at setup, not stored in this repo: Poppins font (SIL Open Font License),
Silero VAD (MIT), whisper.cpp and its models (MIT).
