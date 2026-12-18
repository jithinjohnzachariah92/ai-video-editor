"""`ave storyboard <project> ...` - read and change a storyboard without hand-editing the JSON.

    ave storyboard <p> show [--shots 3-9] [--json]       compact table of the shots (or one shot as JSON)
    ave storyboard <p> set <shots|top> key=value ...    e.g. set 4 dur=2.5 crop_x=0.4 text.0.y=20
    ave storyboard <p> unset <shots|top> key ...        e.g. unset 4-6 keyframes
    ave storyboard <p> remove <shots>                   e.g. remove 7,9
    ave storyboard <p> move <from> <to>                 shot <from> becomes shot <to>
    ave storyboard <p> insert <position> '<shot json>'  e.g. insert 5 '{"clip": "IMG_8437.MOV", "in": 3, "dur": 2}'
    ave storyboard <p> check                            what a render would trip on

Shots are 1-based ("3", "2-5", "1,4,9-11", "all", "last"); "top" means the storyboard's own fields
(audio.mode, style, captions, ...). Values are JSON when they parse (2.5, true, "text", [..]), else text.
Every change is checked before it is written (atomically), and prints only the shots it touched, so the
agent never needs to re-read the whole file. Chapters follow their shots through remove/move/insert.
"""
import json
import os
import sys
import tempfile
from pathlib import Path

from ave import storyboard_edits as edits
from ave.render.storyboard_job import find_storyboard

HELP = "show or change a storyboard's shots (set, unset, remove, move, insert, check)"
QUIET = True  # a quick helper: no run record of its own


def add_parser(subparsers):
    p = subparsers.add_parser("storyboard", help=HELP, description=__doc__,
                              formatter_class=__import__("argparse").RawDescriptionHelpFormatter)
    p.add_argument("project", help="project name, project folder or storyboard.json path")
    p.add_argument("action", choices=("show", "set", "unset", "remove", "move", "insert", "check"))
    p.add_argument("args", nargs="*", help="see the examples above")
    p.add_argument("--shots", help="with show: only these shots")
    p.add_argument("--json", action="store_true", help="with show: print the selected shots as JSON")
    p.set_defaults(run=run_command)


def _table(rows, total):
    if not rows:
        return "(no shots)"
    columns = ("shot", "start", "source", "in", "length", "text", "flags")
    lines = [" | ".join(columns)]
    for row in rows:
        lines.append(" | ".join(str(row[c]) for c in columns))
    if total is not None:
        lines.append(f"total ~{total:.1f}s")
    return "\n".join(lines)


def _header(storyboard):
    audio = storyboard.get("audio") or {}
    return (f"{storyboard.get('name', '?')} · {storyboard.get('format', '?')} · style {storyboard.get('style', 'default')} · "
            f"audio {audio.get('mode', 'original')} · captions {storyboard.get('captions', 'none')} · "
            f"{len(storyboard.get('shots', []))} shots · {len(storyboard.get('chapters') or [])} chapters")


def _write(path, storyboard):
    problems = edits.check(storyboard)
    if problems:
        raise edits.StoryboardEditError("not saved, the result has problems:\n- " + "\n- ".join(problems))
    fd, tmp = tempfile.mkstemp(prefix=".storyboard-", suffix=".json", dir=path.parent)
    with os.fdopen(fd, "w") as handle:
        json.dump(storyboard, handle, indent=1, ensure_ascii=False)
        handle.write("\n")
    os.replace(tmp, path)


def _selection(token):
    return None if token == "top" else token


def apply_action(storyboard, action, args):
    """Returns (new storyboard, shots to print afterwards as a selection string or None)."""
    if action == "set":
        if len(args) < 2:
            raise edits.StoryboardEditError("usage: set <shots|top> key=value [key=value ...]")
        assignments = [edits.parse_assignment(a) for a in args[1:]]
        return edits.set_fields(storyboard, _selection(args[0]), assignments), _selection(args[0])
    if action == "unset":
        if len(args) < 2:
            raise edits.StoryboardEditError("usage: unset <shots|top> key [key ...]")
        return edits.unset_fields(storyboard, _selection(args[0]), args[1:]), _selection(args[0])
    if action == "remove":
        if len(args) != 1:
            raise edits.StoryboardEditError("usage: remove <shots>")
        return edits.remove_shots(storyboard, args[0]), None
    if action == "move":
        if len(args) != 2:
            raise edits.StoryboardEditError("usage: move <from> <to>")
        return edits.move_shot(storyboard, args[0], args[1]), args[1]
    if action == "insert":
        if len(args) != 2:
            raise edits.StoryboardEditError("usage: insert <position> '<shot json>'")
        try:
            shot = json.loads(args[1])
        except ValueError as error:
            raise edits.StoryboardEditError(f"the shot isn't valid JSON: {error}") from None
        return edits.insert_shot(storyboard, args[0], shot), args[0]
    raise edits.StoryboardEditError(f"unknown action {action}")


def run_command(args):
    path = find_storyboard(args.project)
    storyboard = json.loads(Path(path).read_text())
    try:
        if args.action == "show":
            if args.json:
                shots = storyboard.get("shots", [])
                chosen = edits.shot_indices(args.shots or "all", len(shots))
                print(json.dumps({str(i + 1): shots[i] for i in chosen}, indent=1, ensure_ascii=False))
                return
            rows, total = edits.shot_rows(storyboard, args.shots)
            print(_header(storyboard))
            print(_table(rows, total if not args.shots else None))
            return
        if args.action == "check":
            problems = edits.check(storyboard)
            print("ok" if not problems else "\n".join(f"- {p}" for p in problems))
            if problems:
                sys.exit(1)
            from ave.analysis.render_checks import text_findings
            from ave.style_sheets import load_style
            from ave.analysis.clip_speech import cached_words, speech_by_clip
            from ave.talking.caption_check import storyboard_caption_findings
            from ave.render.timeline_checks import storyboard_timeline_findings
            clips = {s.get("clip") for s in storyboard.get("shots", []) if s.get("clip")}
            language = storyboard.get("captions_lang", "en")
            words = {c: w for c in clips if (w := cached_words(c, language)) is not None}
            caption_problems = storyboard_caption_findings(storyboard, words, speech_by_clip(clips))
            timing_problems = storyboard_timeline_findings(path)
            for f in text_findings(storyboard, load_style(storyboard.get("style"))) + caption_problems + timing_problems:
                command = f" ({f['command'].replace('<p>', Path(path).parent.name)})" if f.get("command") else ""
                print(f"{f['level']}: {f['where']}: {f['problem']} -> {f['suggestion']}{command}")
            return
        updated, touched = apply_action(storyboard, args.action, args.args)
        _write(Path(path), updated)
        print(f"saved {Path(path).parent.name}/storyboard.json ({args.action})")
        if touched:
            rows, _ = edits.shot_rows(updated, touched)
            print(_table(rows, None))
        else:
            print(_header(updated))
    except edits.StoryboardEditError as error:
        raise SystemExit(f"storyboard: {error}") from None
