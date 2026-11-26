"""Structured progress events for every toolkit run, one JSON object per line, so a UI can follow live.

Where a run writes (first match):
  1. the file named by the AVE_EVENTS_FILE environment variable (the web app sets this)
  2. the folder the command asks for (render: _working/<project>/runs/)
  3. _working/_shared/runs/
File name: <run id>.events.jsonl, run id = UTC time + random suffix, e.g. 20261126T184501Z-3f9a.

Each line: {"ts": "2026-11-26T18:45:01.123Z", "run": "<id>", "seq": 7, "type": "<type>", ...fields}
Types: run_started, stage_started, stage_finished, stage_failed, shot_started, shot_finished, map_clip_started,
map_clip_finished, clip_scanned, output, warning, run_failed, run_finished.
Terminal logging is unchanged; events are additional. Without an active run, emit() does nothing.
"""
import json
import os
import secrets
import time
import traceback
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

from ave.workspace_paths import SHARED_WORKING

_active = None


def _now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def new_run_id():
    return datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ") + "-" + secrets.token_hex(2)


class RunLog:
    def __init__(self, path, run_id):
        self.path, self.run_id, self.seq, self.started = Path(path), run_id, 0, time.time()
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._file = self.path.open("a", encoding="utf-8")

    def emit(self, event_type, **fields):
        self.seq += 1
        record = {"ts": _now(), "run": self.run_id, "seq": self.seq, "type": event_type, **fields}
        self._file.write(json.dumps(record, default=str) + "\n")
        self._file.flush()                       # readers see each event immediately

    def close(self):
        self._file.close()


def emit(event_type, **fields):
    if _active:
        _active.emit(event_type, **fields)


def active_run_id():
    return _active.run_id if _active else None


@contextmanager
def run(command, events_dir=None, **fields):
    """Wrap a whole command: run_started ... run_finished, or run_failed with the error."""
    global _active
    run_id = new_run_id()
    path = os.environ.get("AVE_EVENTS_FILE") or Path(events_dir or SHARED_WORKING / "runs") / f"{run_id}.events.jsonl"
    log = RunLog(path, run_id)
    previous, _active = _active, log
    log.emit("run_started", command=command, pid=os.getpid(), **fields)
    try:
        yield log
    except BaseException as error:               # SystemExit included: commands stop with SystemExit
        message = str(error) if not isinstance(error, KeyboardInterrupt) else "interrupted"
        if isinstance(error, SystemExit) and error.code in (0, None):
            log.emit("run_finished", status="ok", seconds=round(time.time() - log.started, 2))
        else:
            log.emit("run_failed", error=message, error_type=type(error).__name__,
                     seconds=round(time.time() - log.started, 2),
                     traceback=None if isinstance(error, SystemExit) else traceback.format_exc(limit=8))
        raise
    else:
        log.emit("run_finished", status="ok", seconds=round(time.time() - log.started, 2))
    finally:
        _active = previous
        log.close()


@contextmanager
def stage(name, **fields):
    """stage_started / stage_finished around one pipeline stage, with its duration."""
    started = time.time()
    emit("stage_started", stage=name, **fields)
    try:
        yield
    except BaseException as error:
        emit("stage_failed", stage=name, error=str(error), seconds=round(time.time() - started, 2))
        raise
    emit("stage_finished", stage=name, seconds=round(time.time() - started, 2))
