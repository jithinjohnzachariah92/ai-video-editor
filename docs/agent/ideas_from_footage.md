# Video ideas from raw footage

In the studio's **Ideas** space there is no project yet: the user wants to know what they *could* make
from their footage, then decide. You suggest; they choose (or bring their own plan).

## When asked to suggest videos
1. Look at the footage before suggesting anything:
   - `bin/ave scan "raw footage/<folder>"` (cached after the first run): clip count, durations, GPS
     stops, % talking, contact sheets. Look at the contact sheets.
   - Glob the media workspace's `projects/` and `export/` (read-only, no approval needed): don't re-suggest what already exists; do suggest
     follow-ups to it (e.g. shorts for a long video that has none).
   - If the user gave a vision, it comes first: shape ideas around it and say where the footage
     supports it and where it doesn't.
2. Suggest **3-6 ideas**: usually one or two long videos (landscape), plus reels/shorts (vertical) that
   promote them. Each idea must be grounded in the footage: `evidence` lists what you saw (clip counts,
   places, light, talking or not, standout moments), not generic advice. Prefer different angles
   (route guide, vlog, food, best-of, how-to) over variations of one.
3. Save them by passing the JSON on stdin with a quoted heredoc (any text is safe inside it):
   ```
   bin/ave ideas --file - <<'IDEAS'
   {"vision": "...", "ideas": [...]}
   IDEAS
   ```
   Format in `ave/ideas/idea_list.py`. The studio shows them as cards.
4. In the chat, summarise them in a numbered list with your recommendation and why. Then **stop and wait**:
   the user starts one with its card's button, asks for changes, or writes their own plan.

## An idea's `brief`
The brief is the first message of the new project, so write it as the user would: what to make,
from which folder, format and length, style/audio, and "show me the storyboard first". Mention the
shorts to propose afterwards if the idea has them.

## No analytics yet
Until the YouTube connection exists, say ideas are based on the footage and general practice, not
the channel's numbers. Never invent performance figures.
