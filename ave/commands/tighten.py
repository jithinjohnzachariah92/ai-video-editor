"""`ave tighten <project> --shots 3-9 [--min-silence 0.6] [--punch-in 1.08 | --no-punch-in] [--dry-run]` -
cut the pauses and restarted takes out of talking shots (see ave/talking/tighten.py).

Each selected shot becomes the pieces where someone speaks, with long pauses (>= --min-silence) removed and,
when the clip has been transcribed, a phrase dropped where the speaker started it again. Consecutive pieces
alternate a slight punch-in so the jump cuts look deliberate. Speech comes from the footage scan, so scan the
footage first (`ave scan <folder> --speech`). --dry-run shows what would change without saving.
"""
import json
from pathlib import Path

from ave import storyboard_edits as edits
from ave.analysis.clip_speech import cached_words, speech_by_clip
from ave.commands.storyboard import _write
from ave.render.storyboard_job import find_storyboard
from ave.talking.tighten import MIN_SILENCE, tighten_storyboard

HELP = "cut long pauses and restarted takes out of talking shots (jump cuts with a slight punch-in)"
QUIET = True


def add_parser(subparsers):
    p = subparsers.add_parser("tighten", help=HELP, description=__doc__,
                              formatter_class=__import__("argparse").RawDescriptionHelpFormatter)
    p.add_argument("project")
    p.add_argument("--shots", required=True, help="the talking shots, e.g. 3-9 or 2,5 (1-based)")
    p.add_argument("--min-silence", type=float, default=MIN_SILENCE, help=f"cut pauses this long or longer (default {MIN_SILENCE} s)")
    p.add_argument("--punch-in", type=float, default=1.08, help="zoom on every other piece (default 1.08)")
    p.add_argument("--no-punch-in", action="store_true", help="plain jump cuts")
    p.add_argument("--dry-run", action="store_true", help="show the result without saving")
    p.set_defaults(run=run_command)


def run_command(args):
    path = find_storyboard(args.project)
    storyboard = json.loads(Path(path).read_text())
    try:
        indices = set(edits.shot_indices(args.shots, len(storyboard.get("shots", []))))
    except edits.StoryboardEditError as error:
        raise SystemExit(f"tighten: {error}") from None
    clips = {storyboard["shots"][i].get("clip") for i in indices if storyboard["shots"][i].get("clip")}
    language = storyboard.get("captions_lang")
    words = {c: w for c in clips if (w := cached_words(c, language)) is not None}
    updated, report = tighten_storyboard(storyboard, indices, speech_by_clip(clips), words,
                                         args.min_silence, None if args.no_punch_in else args.punch_in)
    saved_seconds = 0.0
    for row in report:
        if "skipped" in row:
            print(f"shot {row['shot']} ({row['clip']}): skipped, {row['skipped']}")
            continue
        saved_seconds += row["original"] - row["kept"]
        print(f"shot {row['shot']} ({row['clip']}): {row['original']:.1f}s -> {row['kept']:.1f}s in {row['pieces']} piece(s)")
    print(f"{saved_seconds:.1f}s cut in total; the storyboard goes from {len(storyboard['shots'])} to {len(updated['shots'])} shots")
    if args.dry_run:
        print("dry run: nothing saved")
        return
    try:
        _write(Path(path), updated)
    except edits.StoryboardEditError as error:
        raise SystemExit(f"tighten: {error}") from None
    print(f"saved {Path(path).parent.name}/storyboard.json")
