"""Running external commands (ffmpeg, ffprobe, whisper) and small file helpers."""
import hashlib
import json
import subprocess
import sys
from pathlib import Path

from ave.stops import SystemStop, signal_name


def log(*parts):
    print(*parts, flush=True)


def run(cmd, capture=False, check=True, cwd=None):
    """Run a command. On failure, print the tail of its stderr and stop with a clear message."""
    result = subprocess.run([str(c) for c in cmd], cwd=cwd,
                            stdout=subprocess.PIPE if capture else subprocess.DEVNULL,
                            stderr=subprocess.PIPE)
    if check and result.returncode < 0:          # the tool was killed by a signal (logout, shutdown)
        raise SystemStop(f"{Path(str(cmd[0])).name} ended by {signal_name(-result.returncode)}")
    if check and result.returncode:
        sys.stderr.write(result.stderr.decode(errors="ignore")[-4000:])
        raise SystemExit(f"command failed: {' '.join(map(str, cmd[:8]))} ...")
    return result


def remove_file(path):
    """Delete a file if possible; never fail the render over a leftover temp file."""
    try:
        Path(path).unlink()
    except OSError:
        pass


def short_hash(obj):
    """Stable 12-character hash of any JSON-able value (used for render cache keys)."""
    return hashlib.md5(json.dumps(obj, sort_keys=True, default=str).encode()).hexdigest()[:12]
