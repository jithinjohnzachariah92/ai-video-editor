"""`ave eval ...` - check changes against videos the creator already approved (see ave/evals.py).

    ave eval freeze <project> [--case <name>] [--brief "..."]   save an approved video as a case
    ave eval list                                             the cases and what they cover
    ave eval check [<case> ...]                               toolkit check: same decisions as when frozen?
    ave eval score <case> <project|storyboard.json>           score an agent-made storyboard against the case

Cases are kept in <media workspace>/evals/<case>/case.json, never in the repo (they hold the creator's own
storyboards, briefs and playbook). The brief defaults to the first message of the project's chat.
`check` exits 1 when any case's decisions changed; `score` exits 1 on a regression: a criterion the approved
video passes and the candidate fails.
"""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from ave import evals
from ave.playbook import read_playbook
from ave.render.storyboard_job import find_storyboard
from ave.style_sheets import load_style
from ave.workspace_paths import CLIP_LIBRARY, EVALS, PROJECTS

HELP = "eval cases from approved videos: freeze, list, check the toolkit, score an agent's storyboard"
QUIET = True


def add_parser(subparsers):
    p = subparsers.add_parser("eval", help=HELP, description=__doc__,
                              formatter_class=__import__("argparse").RawDescriptionHelpFormatter)
    p.add_argument("action", choices=("freeze", "list", "check", "score"))
    p.add_argument("args", nargs="*")
    p.add_argument("--case", help="with freeze: the case name (default: the project name)")
    p.add_argument("--brief", help="with freeze: the brief to replay (default: the project chat's first message)")
    p.set_defaults(run=run_command)


def first_brief(project_dir):
    """The creator's first message in the project chat, the brief this video was made from."""
    log = project_dir / "conversation.jsonl"
    if not log.exists():
        return None
    for line in log.read_text().splitlines():
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if event.get("kind") == "user" and event.get("text") and event.get("source") != "studio":
            return event["text"]
    return None


def speech_by_clip(clip_names):
    """Speech intervals per clip from every footage scan (clips.json), for the clips asked about."""
    wanted, found = set(clip_names), {}
    for clips_file in CLIP_LIBRARY.glob("*/clips.json"):
        try:
            for clip in json.loads(clips_file.read_text()):
                if clip.get("name") in wanted and "speech" in clip:
                    found[clip["name"]] = clip["speech"]
        except (ValueError, TypeError):
            continue
    return found


def _case_file(name):
    return EVALS / name / "case.json"


def _load_case(name):
    path = _case_file(name)
    if not path.exists():
        raise SystemExit(f"no eval case '{name}' (ave eval list)")
    return json.loads(path.read_text())


def freeze(project, case_name=None, brief=None):
    path = find_storyboard(project)
    storyboard = json.loads(path.read_text())
    style = load_style(storyboard.get("style"))
    name = case_name or path.parent.name
    clips = [s["clip"] for s in storyboard.get("shots", []) if s.get("clip")]
    case = {
        "case": name,
        "project": path.parent.name,
        "frozen_at": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        "brief": brief or first_brief(path.parent) or "",
        "storyboard": storyboard,
        "style": style,
        "playbook": read_playbook(),
        "speech": speech_by_clip(clips),
        "expected": evals.snapshot(storyboard, style),
    }
    target = _case_file(name)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(case, indent=1, ensure_ascii=False) + "\n")
    return case, target


def run_command(args):
    if args.action == "freeze":
        if len(args.args) != 1:
            raise SystemExit("usage: ave eval freeze <project> [--case <name>] [--brief ...]")
        case, target = freeze(args.args[0], args.case, args.brief)
        print(f"saved case '{case['case']}' -> {target}")
        print(f"brief: {case['brief'][:160] or '(none: pass --brief)'}")
        print(f"{len(case['storyboard'].get('shots', []))} shots, {len(case['speech'])} clips with speech data, "
              f"{len(case['expected']['findings'])} render-check findings at freeze time")
        return

    names = sorted(p.parent.name for p in EVALS.glob("*/case.json"))
    if args.action == "list":
        if not names:
            print("no eval cases yet: ave eval freeze <project>")
        for n in names:
            c = _load_case(n)
            print(f"{n}: {c['project']} · {c['storyboard'].get('format')} · {len(c['storyboard'].get('shots', []))} shots · "
                  f"frozen {c['frozen_at'][:10]} · brief: {c['brief'][:70]}")
        return

    if args.action == "check":
        chosen = args.args or names
        if not chosen:
            raise SystemExit("no eval cases yet: ave eval freeze <project>")
        changed = 0
        for n in chosen:
            c = _load_case(n)
            diffs = evals.compare(c["expected"], evals.snapshot(c["storyboard"], c["style"]))
            changed += bool(diffs)
            print(f"{'CHANGED' if diffs else 'same   '} {n}")
            for d in diffs:
                print(f"  - {d}")
        if changed:
            print(f"{changed} case(s) decide differently now: confirm the change is intended, then re-freeze them")
            sys.exit(1)
        return

    if args.action == "score":
        if len(args.args) != 2:
            raise SystemExit("usage: ave eval score <case> <project|storyboard.json>")
        c = _load_case(args.args[0])
        candidate_path = find_storyboard(args.args[1])
        candidate = json.loads(Path(candidate_path).read_text())
        speech = {**c.get("speech", {}), **speech_by_clip([s["clip"] for s in candidate.get("shots", []) if s.get("clip")])}
        style = load_style(candidate.get("style")) if candidate.get("style") else c["style"]
        result = evals.score_against_baseline(candidate, c["storyboard"], style, speech)
        for name, check in result["checks"].items():
            detail = check["detail"] if isinstance(check["detail"], str) else "; ".join(check["detail"])
            mark = "pass" if check["passed"] else ("FAIL (regression)" if check["regression"] else "fail (approved fails too)")
            print(f"{mark} {name}: {detail}")
        if result["regressions"]:
            print(f"regressions: {', '.join(result['regressions'])}")
            sys.exit(1)
        print("no regressions" + ("" if result["passed"] else " (some criteria fail on the approved video too)"))
