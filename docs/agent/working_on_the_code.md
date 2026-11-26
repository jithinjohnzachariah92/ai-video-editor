# Working on the code

- Apply Jithin's engineering-judgment principles to every code change: justify trade-offs, fix root
  causes (no hacks), design for the consumer, right-size, and raise observability, security,
  performance and testability proactively.
- One responsibility per module; file names say what the file does. Package map: `ave/__init__.py`.
- Run the unit tests before committing: `python3 -m unittest discover -s tests -t .`
- After any render-path change, render a short test project and look at `export/<name>.check.jpg`.
- Never commit media, models, fonts, caches or credentials (see `.gitignore`).
