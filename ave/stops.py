"""How a toolkit process was told to stop, as exceptions the run log can tell apart (see run_events.py)."""
import signal


class SystemStop(BaseException):
    """The system ended the work (a signal to us, or to a tool we were running): resumable."""


def signal_name(signum):
    try:
        return signal.Signals(signum).name
    except ValueError:
        return f"signal {signum}"
