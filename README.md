# AI Video Editor

A video-editing agent that runs on your Mac: you drop footage in, Claude scans it, learns a style from
reference videos, proposes a storyboard, and renders a **4K** video once you approve.

## One-time setup (about 10 minutes)
1. Open **Terminal** and run:
   ```
   git clone https://github.com/jithinjohnzachariah92/ai-video-editor.git ~/Movies/"AI Video Editor"
   bash ~/Movies/"AI Video Editor"/tools/setup.sh
   ```
   It installs Homebrew (asks for your Mac password), ffmpeg, whisper.cpp, yt-dlp, Python packages
   and a Whisper speech model. If macOS asks whether Terminal may access Movies/Downloads, click Allow.
2. Install Claude Code if you don't have it: `npm install -g @anthropic-ai/claude-code`
3. Start the agent:
   ```
   cd ~/Movies/"AI Video Editor" && claude
   ```
   It reads `CLAUDE.md` and knows the workflow.

## Using it
- Put clips in `raw footage/` (or tell it another folder).
- Put 3-5 videos whose look you like in `reference/` (your own, or ones you have rights to).
- Say what you want: *"Make a 30 s reel of the Bond Street lights in my reference style."*
- Approve the style sheet and storyboard. Finished videos land in `export/` at 3840x2160 or 2160x3840.

## Folders
| Folder | What goes there |
|---|---|
| `raw footage/` | clips to edit |
| `reference/` | style references and their analysis sheets |
| `styles/` | style sheets (JSON) |
| `projects/` | one folder per video: storyboard, insights, render cache |
| `export/` | finished 4K videos and frame-check sheets |
| `tools/` | the `ave` toolkit and setup script |
| `models/`, `fonts/` | Whisper/VAD models, fonts |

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
