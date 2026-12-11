"""Command-line entry point: `ave <command> ...` (see `ave --help`)."""
import argparse
import sys

from ave import run_events

from ave.commands import (analyze_style, check_video, detect_speech, doctor, eval_cases, frames, link_short, make_short, mark_project,
                          make_thumbnails, migrate_workspace, package_video,
                          new_project, playbook, poster, propose_shorts, render_video, save_ideas, scan_clips, shot_thumbs, storyboard, tighten,
                          tempo, transcribe_clip, beats, match)

COMMANDS = (doctor, scan_clips, analyze_style, transcribe_clip, detect_speech, new_project, render_video,
            check_video, migrate_workspace, propose_shorts, make_short, save_ideas, mark_project, playbook, link_short, package_video,
            make_thumbnails, poster, tempo, storyboard, frames, eval_cases, shot_thumbs, tighten, beats, match)


def main(argv=None):
    parser = argparse.ArgumentParser(prog="ave", description="AI Video Editor - every export is 4K.")
    subparsers = parser.add_subparsers(dest="command", required=True)
    for command in COMMANDS:
        command.add_parser(subparsers)
    args = parser.parse_args(argv)
    if args.command == "render":          # render opens its own run in the project's folder
        args.run(args)
        return
    if getattr(sys.modules[args.run.__module__], "QUIET", False):  # helpers for the studio: no run record
        args.run(args)
        return
    with run_events.run(args.command, argv=list(argv) if argv is not None else sys.argv[1:]):
        args.run(args)
