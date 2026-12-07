# Working on the code

- Apply senior engineering judgment to every code change: justify trade-offs, fix root
  causes (no hacks), design for the consumer, right-size, and raise observability, security,
  performance and testability proactively.
- One responsibility per module; file names say what the file does. Package map: `ave/__init__.py`.
- Run the unit tests before committing: `python3 -m unittest discover -s tests -t .`
- After any render-path change, render a short test project and look at `export/<name>.check.jpg`.
- Never commit media, models, fonts, caches or credentials (see `.gitignore`).
- Eval cases (`bin/ave eval`, ave/evals.py) are the creator's approved videos, frozen in the media workspace:
  - after any toolkit change, run `bin/ave eval check`: a CHANGED case means the toolkit now decides differently
    (timing, chapters, text wrapping, render-check findings). Confirm it's intended, then re-freeze that case.
  - before merging a change to `CLAUDE.md`, `docs/agent/`, the studio's agent context or the model, replay at least
    one case: a scratch project (`bin/ave new <case>_eval --format <format>` + `bin/ave mark <case>_eval test`) given
    the case's brief, then `bin/ave eval score <case> <case>_eval`. Any regression blocks the change.
  - never copy eval cases into the repo: they hold the creator's own videos, briefs and playbook.
