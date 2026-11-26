"""`ave speech <clip>` - print the time ranges where people talk (Silero VAD)."""
import json

from ave.audio.audio_io import decode_audio
from ave.audio.speech_detection import speech_intervals
from ave.clip_files import resolve_clip
from ave.process_runner import log

HELP = "speech intervals (Silero VAD)"


def add_parser(subparsers):
    p = subparsers.add_parser("speech", help=HELP)
    p.add_argument("clip")
    p.set_defaults(run=run_command)


def run_command(args):
    clip = resolve_clip(args.clip)
    log(json.dumps({"clip": clip.name, "speech": speech_intervals(decode_audio(str(clip)))}))
