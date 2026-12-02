# Channel analytics -> edits, shorts, music and packages

The studio syncs the channel's YouTube numbers itself (every video, daily metrics, retention curves,
traffic sources, search terms, impressions and CTR) and computes what they say. In the studio, read them
with your studio tools; YouTube's own guidance is in `docs/agent/youtube_principles.md`.

| Tool | What it gives |
|---|---|
| `channel_insights` | the channel's usual results (baselines) and findings by trait, with confidence and evidence |
| `video_report` | one video: retention drops placed on shots and chapters, the hook's result, CTR, traffic, search terms |
| `niche_research` | recent videos on a topic that beat their channel's size (limited daily budget, cached a day) |
| `trending_music` | YouTube's chart of popular music in a region (a starting point for a short's sound) |
| `declare_traits` | record what can't be read from files: the thumbnail's subject and text, the music's source |

## Before proposing
1. `channel_insights` (and `video_report` for the long video a short comes from, or the last similar
   video). For a new angle: `niche_research`.
2. Turn findings into concrete decisions, e.g.:
   - biggest drop at shot 4 (a slow establishing shot) -> open on the payoff, cut similar shots shorter
   - `hook_hold` below the channel's usual -> first line says what the title promised; best moment earlier
   - top search term "london christmas lights 2026" -> in the title, the first on-screen line and a chapter
   - Shorts with hook text in the first 1.5 s did better (anecdotal, 2 vs 2) -> keep doing it, and say so
3. Name the finding or principle behind each choice, with its confidence. Anecdotal (fewer than 5 videos a
   side) is a hint to test, not a rule. Correlation, not proof. If the data disagrees with the playbook,
   say so and let the user choose.
4. Suggest next videos or shorts the footage can support, ranked by what the data says works.

Never invent numbers: if a tool says there's no data yet, say so and fall back on the principles.
In a terminal session (no studio tools), ask the user for the numbers or to open the studio's Analytics page.
