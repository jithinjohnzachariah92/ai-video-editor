# Creator studio: vision and scope

A local web app on the creator's Mac that runs the video agent end to end: from raw footage to a
published long-form video with supporting shorts, then learning from how they perform.

## What it does

| # | Capability | What the creator sees |
|---|---|---|
| 1 | **Plan history** | Every project with its brief, storyboards (all versions), approvals, renders and published links |
| 2 | **Long-form builder** | Chat brief -> scan -> style -> storyboard (approve in the browser) -> 4K render with live progress |
| 3 | **Shorts / reels from the long video** | Agent proposes 3-5 cut-downs (30 s vertical) linked to their parent video; approve, render in 4K |
| 4 | **Packaging** | Thumbnail options built from real frames + title text, titles, description, chapters, tags; pick or edit |
| 5 | **Publish to YouTube** | Upload as private or scheduled after a publish approval; never public without a click |
| 6 | **Analytics learnings** | Views, watch time, retention curve, CTR, traffic sources, search terms per video, in plain language |
| 7 | **Technique-to-performance map** | Which editing techniques each video used (hook length, pacing, captions, audio mode...) next to how it performed |
| 8 | **Explore new tricks** | Agent researches current engagement techniques, proposes experiments, and tracks whether they worked |
| 9 | **Workspace and storage management** | Every file grouped by project; per-project disk use; clear a project's working files, archive a finished project, free-space check before a 4K render |

## Principles
- **Local-first.** Footage, renders and the database stay on the Mac. The app runs at `localhost`.
- **The creator approves; the agent proposes.** Gates: style, storyboard, render review, packaging, publish.
- **Every claim about performance shows its evidence:** the numbers, the date range and the sample size.
- **Every export is 4K** (3840x2160 / 2160x3840).
- **Know what can be deleted.** Inputs, decisions and finished videos are kept; everything regenerable lives in `_working/`, grouped by project.
- **Reuse the existing toolkit.** The web app drives the same `ave` commands and agent instructions as the terminal agent.

## Out of scope (for now)
- Hosting it as a service for other people, or offering claude.ai sign-in to others (see `risks_and_constraints.md`).
- Platforms other than YouTube for publishing (Instagram/TikTok can come later through their own APIs).
- Generating synthetic footage or AI faces; thumbnails use the creator's own frames.

## Read next
`system_design.md` -> `data_model.md` -> `learning_loop.md` -> `delivery_phases.md` -> `risks_and_constraints.md`
