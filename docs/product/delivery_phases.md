# Creator studio: delivery phases

Each phase ends with something usable and its own tests. Later phases build on earlier ones; nothing
is thrown away.

| Phase | Builds | Done when |
|---|---|---|
| **0. Foundations** ✅ | `_working/<project>/` + `_working/_shared/` layout (with `ave migrate-workspace` for existing caches); `ave doctor` per-project sizes; `ave` JSON-lines events + render manifest; SQLite schema; `web/` scaffold (Next.js, TypeScript, lint, tests) | Every regenerable file lands under `_working/`, grouped by project; a terminal render produces `events.jsonl` + manifest; schema migrates; `web/` starts on localhost |
| **1. Control app core** ✅ | Agent runner (Agent SDK), typed `ave` tools, live timeline over SSE, chat, approval gates, project list + history, video player, storage screen (per-project sizes, clear working files, archive); typed tools and the free-space check deferred (see below) | A reel can be briefed, approved and rendered entirely from the browser, with every step visible; a finished project can be archived from the browser |
| **2. Long-form + shorts** ✅ | Ideas from raw footage (agent suggests videos with evidence; creator picks or brings their own plan); long-form flow with chapters; shorts proposals derived from the long video, linked parent/child; free-space check before renders (moved from phase 1) | One long video + 3 linked shorts produced in one project |
| **3. Packaging** (built; first real package pending) | Thumbnail generator (clean source frames + text, several options), titles, description with `{{chapters}}` and `{{link:<project>}}`, tags, category, languages, made-for-kids and altered-content answers (`ave thumbnails`, `ave package`); review/edit screen on each video's YouTube page; package approval bound to the render and the package's exact content | Packaging approved and saved per video |
| **4. Publishing** (built; first real upload pending) | Google OAuth for a Desktop client (PKCE, loopback; client and token in the macOS Keychain), resumable private upload that survives drops, sleep and restarts, thumbnail set, one upload per render, daily-limit count; YouTube page per approved video, opened from the projects page, with its own YouTube chat (typed packaging tools only); YouTube's processing followed until ready | A video uploads privately with its package; nothing goes public without a click |
| **5. Analytics** (built; first real sync pending) | YouTube Analytics + Reporting API sync every 6 hours and on demand (every channel video: daily metrics, retention, traffic, search terms, impressions and CTR); Analytics page and a page per video, retention drops placed on shots and chapters; views on the Content page | Metrics for published videos appear and refresh |
| **6. Learning loop** (built; grows with the channel's data) | Traits from titles, manifests and declared choices (thumbnail, music source); comparisons like with like with sample sizes and confidence; niche outlier research; sourced YouTube principles; every chat reads them through studio tools; trending sounds for shorts (chart + research, sound plan, tempo cut, app version, linking app posts) | The agent cites an insight (with evidence) when proposing the next storyboard |
| **7. Explore + experiments** | Research backlog with sources, experiment tracking, results into insights | An experiment runs from hypothesis to recorded result |

## Recommended order of work
Phase 0 and 1 first: they turn today's terminal agent into the visible, browser-driven agent. Phases 3-4
are the next biggest time-saver (packaging and upload). Phases 5-7 become valuable as published videos
accumulate, so start the analytics sync (phase 5) as soon as phase 4 lands.
