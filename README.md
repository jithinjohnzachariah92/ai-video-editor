# AI Video Editor

A video-editing agent that runs on your Mac: you drop footage in, Claude scans it, learns a style from
reference videos, proposes a storyboard, and renders a **4K** video once you approve.

## One-time setup (about 10 minutes)
1. Clone the repo next to your other projects and run setup in **Terminal**:
   ```
   git clone https://github.com/jithinjohnzachariah92/ai-video-editor.git ~/Documents/ai-video-editor
   bash ~/Documents/ai-video-editor/scripts/install_macos.sh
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
| this repo (`~/Documents/ai-video-editor`) | code: `ave/`, `bin/`, `scripts/`, built-in `styles/`, `CLAUDE.md`, `docs/` |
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

## Code map
| Path | What it is |
|---|---|
| `bin/ave` | command launcher (`bin/ave --help`) |
| `scripts/install_macos.sh` | one-time macOS install |
| `ave/` | the toolkit, one responsibility per module (map in `ave/__init__.py`) |
| `ave/commands/` | one file per command: `doctor`, `scan_clips`, `analyze_style`, `render_video`, ... |
| `ave/render/` | render pipeline stages (see `docs/architecture.md`) |
| `styles/` | built-in style sheets |
| `tests/` | unit tests: `python3 -m unittest discover -s tests -t .` |
| `CLAUDE.md` + `docs/agent/` | the agent's instructions, one topic per file |
| `docs/architecture.md`, `docs/roadmap.md` | design and what's next |

## Licences
Code: MIT. Downloaded at setup, not stored in this repo: Poppins font (SIL Open Font License),
Silero VAD (MIT), whisper.cpp and its models (MIT).
