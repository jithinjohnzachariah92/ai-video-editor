# AI Video Editor

A video-editing agent that runs on your Mac: you drop footage in, Claude scans it, learns a style from
reference videos, proposes a storyboard, and renders a **4K** video once you approve.

## One-time setup (about 10 minutes)
1. Clone the repo next to your other projects and run setup in **Terminal**:
   ```
   git clone https://github.com/jithinjohnzachariah92/ai-video-editor.git ~/Documents/ai-video-editor
   bash ~/Documents/ai-video-editor/tools/setup.sh
   ```
   It installs Homebrew (asks for your Mac password), ffmpeg, whisper.cpp, yt-dlp, Python packages
   and a Whisper model, and creates the media workspace in `~/Movies/AI Video Editor`.
   If macOS asks whether Terminal may access Movies or Downloads, click Allow.
2. Install Claude Code if you don't have it: `npm install -g @anthropic-ai/claude-code`
3. Start the agent:
   ```
   cd ~/Documents/ai-video-editor && claude --add-dir ~/Movies/"AI Video Editor"
   ```
   It reads `CLAUDE.md` and knows the workflow.

## Where things live
| Place | What |
|---|---|
| this repo (`~/Documents/ai-video-editor`) | code: `tools/`, built-in `styles/`, `CLAUDE.md` |
| `~/Movies/AI Video Editor/raw footage` | clips to edit |
| `.../reference` | style references and their analysis sheets |
| `.../styles` | your own style sheets |
| `.../projects` | one folder per video: storyboard, insights, render cache |
| `.../export` | finished 4K videos and frame-check sheets |
| `.../models`, `.../fonts`, `.../music` | Whisper/VAD models, fonts, your licensed music |
| `~/.ai-video-editor/venv` | Python environment |

Media stays out of Documents on purpose: if iCloud "Desktop & Documents" sync is on, 4K renders
there would upload gigabytes to iCloud. Set `AVE_HOME` to use a different media folder.

## Using it
- Put clips in `raw footage/` (or tell it another folder).
- Put 3-5 videos whose look you like in `reference/` (your own, or ones you have rights to).
- Say what you want: *"Make a 30 s reel of the Bond Street lights in my reference style."*
- Approve the style sheet and storyboard. Finished videos land in `export/` at 3840x2160 or 2160x3840.

The render cache in `projects/<name>/cache/` can be deleted any time to free space.

## Architecture
Local-first: footage, rendering and speech-to-text stay on the Mac.

```
Local storage (raw 4K footage)
  -> Media engine: ffmpeg, whisper.cpp, Silero VAD, scene detection   [tools/ave.py]
  -> Orchestration agent: Claude Code + CLAUDE.md                      [done]
  -> Video editor: cuts, audio, captions, 4K render                    [done]
  -> Metadata generator: title, description, chapters, thumbnail       [planned]
  -> Human approval gates: edit approval, then publish approval        [edit gate done]
  -> YouTube Data API: upload as private/scheduled                     [planned]
  -> Analytics: retention, CTR, search terms -> SQLite history -> agent [planned]
```

## Roadmap
- [ ] SQLite history linking storyboards to per-video performance
- [ ] Metadata + thumbnail generator from scan sheets and transcripts
- [ ] YouTube upload (private by default) with OAuth tokens in the macOS Keychain
- [ ] YouTube Analytics pull and an insights report per video
- [ ] TypeScript orchestration layer on the Claude Agent SDK

## Licences
Code: MIT. Downloaded at setup, not stored in this repo: Poppins font (SIL Open Font License),
Silero VAD (MIT), whisper.cpp and its models (MIT).
