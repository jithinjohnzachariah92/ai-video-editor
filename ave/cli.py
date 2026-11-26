"""Command-line entry point: `ave <command> ...` (see `ave --help`)."""
import argparse

from ave.commands import (analyze_style, check_video, detect_speech, doctor, migrate_workspace, new_project,
                          render_video, scan_clips, transcribe_clip)

COMMANDS = (doctor, scan_clips, analyze_style, transcribe_clip, detect_speech, new_project, render_video,
            check_video, migrate_workspace)


def main(argv=None):
    parser = argparse.ArgumentParser(prog="ave", description="AI Video Editor - every export is 4K.")
    subparsers = parser.add_subparsers(dest="command", required=True)
    for command in COMMANDS:
        command.add_parser(subparsers)
    args = parser.parse_args(argv)
    args.run(args)
