"""`ave make-short <parent> <proposal id> [--name name]` - create a linked vertical short project.

Builds projects/<name>/storyboard.json (default name <parent>__<id>) from the parent's storyboard and
a proposal in projects/<parent>/shorts_proposals.json, re-cut from the original clips. The map area
is grown if the vertical camera would see past the parent's. Render it with `ave render <name>`.
"""
import json

from ave import run_events
from ave.maps.map_area_fit import fit_map_area
from ave.maps.osm_download import osm_area
from ave.process_runner import log
from ave.render.storyboard_job import find_storyboard
from ave.project_meta import update_meta
from ave.shorts.short_storyboard import build_short_storyboard, short_identity
from ave.style_sheets import find_style_file
from ave.workspace_paths import OUTPUT_SIZES, PROJECTS, project_working_dir

HELP = "create a linked vertical short from a proposal"


def add_parser(subparsers):
    p = subparsers.add_parser("make-short", help=HELP)
    p.add_argument("parent", help="project name of the long video")
    p.add_argument("proposal", help="proposal id from `ave propose-shorts`")
    p.add_argument("--name", help="new project name (default <parent>__<proposal>)")
    p.add_argument("--force", action="store_true", help="overwrite an existing storyboard")
    p.set_defaults(run=run_command)


def short_style(parent_style):
    """The parent's "<style>_short" style when it exists, else the default reel style."""
    candidate = f"{parent_style}_short" if parent_style else None
    return candidate if candidate and find_style_file(candidate) else "default_reel"


def run_command(args):
    parent_path = find_storyboard(args.parent)
    parent_name = parent_path.parent.name
    parent = json.loads(parent_path.read_text())
    proposals_file = parent_path.parent / "shorts_proposals.json"
    if not proposals_file.exists():
        raise SystemExit(f"no proposals yet: run `ave propose-shorts {parent_name}` first")
    proposals = {p["id"]: p for p in json.loads(proposals_file.read_text())["proposals"]}
    if args.proposal not in proposals:
        raise SystemExit(f"unknown proposal '{args.proposal}' (have: {', '.join(proposals)})")
    proposal = proposals[args.proposal]
    name = args.name or f"{parent_name}__{proposal['id']}"
    out = PROJECTS / name / "storyboard.json"
    if out.exists() and not args.force:
        raise SystemExit(f"exists: {out} (use --force, or --name for another short)")

    storyboard = build_short_storyboard(parent, parent_name, proposal, name, short_style(parent.get("style")))
    route_specs = [s["route"] for s in storyboard["shots"] if s.get("route")]
    if route_specs:
        area = fit_map_area(storyboard, route_specs, OUTPUT_SIZES["vertical"],
                            project_working_dir(parent_name) / "maps", osm_area, storyboard["fps"])
        if area != storyboard.get("map_area"):
            log(f"map area grown for the vertical frame: {storyboard.get('map_area')} -> {area}")
        storyboard["map_area"] = area
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(storyboard, indent=1))
    update_meta(out.parent, **short_identity(parent_name, proposal))
    seconds = sum(float(s.get("dur", 0)) for s in storyboard["shots"])
    log(f"{name}: {len(storyboard['shots'])} shots, ~{seconds:.0f}s, style {storyboard['style']} -> {out}")
    run_events.emit("short_created", project=name, parent=parent_name, proposal=proposal["id"],
                    shots=len(storyboard["shots"]), seconds=round(seconds, 1))
    run_events.emit("output", kind="storyboard", path=str(out))
