# Folders and the media workspace

Code lives in this repo. Media lives in the **media workspace** `~/Movies/AI Video Editor/`
(override with `AVE_HOME`), kept out of the repo and out of iCloud-synced Documents:

| Folder | Contents |
|---|---|
| `raw footage/` | clips to edit (or any folder the user names, e.g. `~/Videos/trip`; set it as `source_dir`) |
| `reference/` | 3-5 reels/videos whose look the user wants; `ave style` writes `*.sheet.jpg` + `*.style.json` here |
| `styles/` | style sheets you create (built-in `default_reel` / `default_youtube` are in this repo's `styles/`) |
| `projects/<name>/` | `storyboard.json`, `insights.md`, `cache/` |
| `projects/_library/<folder>/` | scan results: `clips.json`, `sheet_XX.jpg`, `thumbs/` |
| `export/` | finished 4K videos + `*.check.jpg` frame sheets |
| `models/`, `fonts/`, `music/` | downloaded by the install script / supplied by the user |

Start the agent with `bin/start-agent`: it opens Claude Code in the repo with the media workspace added, on the
user's Claude subscription (API-key environment variables are removed for the session).
