"""`ave doctor` - check tools, encoders, models, fonts and folders."""
import shutil

from ave.disk_space import free_bytes, render_bytes_needed
from ave.ffmpeg_capabilities import chosen_encoder, ffmpeg_has
from ave.process_runner import log, run
from ave.text.whisper_transcription import whisper_binary, whisper_model
from ave.workspace_paths import FONTS, MEDIA_HOME, MODELS, REPO_ROOT, WORKING
from ave.workspace_storage import human_size, legacy_moves, working_usage

HELP = "check tools, encoders, models and fonts"


def add_parser(subparsers):
    subparsers.add_parser("doctor", help=HELP).set_defaults(run=run_command)


def _line(ok, text):
    log(f"{'OK ' if ok else '-- '}{text}")


def run_command(args):
    has_ffmpeg = bool(shutil.which("ffmpeg"))
    version = run(["ffmpeg", "-version"], capture=True, check=False).stdout.decode().splitlines()[:1] if has_ffmpeg else []
    _line(has_ffmpeg, f"ffmpeg: {version[0] if version else 'missing'}")
    if has_ffmpeg:
        _line(True, f"video encoder: {chosen_encoder()}  (4K exports)")
        _line(ffmpeg_has("filters", "zscale"), "zscale (HDR->SDR tone-mapping)")
        _line(ffmpeg_has("filters", "subtitles"), "libass subtitles (captions/titles)")
        _line(ffmpeg_has("filters", "vidstabdetect"), "vidstab (\"stabilize\" shots)")
    _line(whisper_binary(), f"whisper.cpp: {whisper_binary() or 'missing'}")
    _line(whisper_model(), f"whisper model: {whisper_model() or 'missing (models/ggml-*.bin)'}")
    _line((MODELS / "silero_vad.onnx").exists(), "Silero VAD speech model")
    _line((MODELS / "face_detection_yunet_2023mar.onnx").exists(),
          "YuNet face model (cut-off faces in `ave check`; re-run scripts/install_macos.sh to add it)")
    for module in ("numpy", "PIL", "onnxruntime"):
        try:
            __import__(module)
            _line(True, f"python: {module}")
        except ImportError:
            _line(False, f"python: {module} missing")
    _line(shutil.which("yt-dlp"), "yt-dlp (your own uploads only)")
    families = sorted({p.stem.split("-")[0] for p in FONTS.glob("*.ttf")})
    _line(families, f"fonts: {', '.join(families) or 'none'}")
    log(f"code: {REPO_ROOT}")
    log(f"media workspace: {MEDIA_HOME}{'' if MEDIA_HOME.exists() else '  (missing - run scripts/install_macos.sh)'}")
    _storage_report()


def _storage_report():
    usage = working_usage(MEDIA_HOME)
    total = sum(size for _, size in usage)
    log(f"working files ({WORKING}, safe to delete): {human_size(total)}")
    log(f"free disk space: {human_size(free_bytes(MEDIA_HOME))} (a 10-min 4K render needs up to "
        f"{human_size(render_bytes_needed(600, 600))})")
    for name, size in usage:
        log(f"   {human_size(size):>9}  {name}{'  (shared caches)' if name == '_shared' else ''}")
    if legacy_moves(MEDIA_HOME):
        log("-- old cache folders found outside _working/: run `bin/ave migrate-workspace`")

