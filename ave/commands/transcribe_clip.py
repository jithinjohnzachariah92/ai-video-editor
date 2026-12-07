"""`ave transcribe <clip> [--lang en]` - word-level transcript (whisper.cpp), cached."""
from ave.clip_files import resolve_clip
from ave.process_runner import log
from ave.text.whisper_transcription import transcribe_words
from ave.workspace_paths import TRANSCRIPTS

HELP = "word-level transcript with whisper.cpp"


def add_parser(subparsers):
    p = subparsers.add_parser("transcribe", help=HELP)
    p.add_argument("clip")
    p.add_argument("--lang", default="en")
    p.set_defaults(run=run_command)


def run_command(args):
    from ave.analysis.clip_speech import speech_by_clip
    from ave.talking.caption_check import caption_findings
    clip = resolve_clip(args.clip)
    words = transcribe_words(clip, TRANSCRIPTS, args.lang)
    log(" ".join(w["w"] for w in words))
    log(f"{len(words)} words")
    for f in caption_findings(clip.name, words, speech_by_clip([clip.name]).get(clip.name), args.lang):
        log(f"{f['level'].upper()}: {f['problem']} -> {f['suggestion']}")
