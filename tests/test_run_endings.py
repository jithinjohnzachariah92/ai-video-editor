"""How runs end: finished, failed, stopped by the user, or interrupted by the system (resumable)."""
import json
import os
import signal
import subprocess
import sys
import tempfile
import textwrap
import time
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]


def run_script(body, events, wait_for_start=False, send=None, marker=False):
    """Run a small toolkit script in a child process that writes run events to `events`."""
    code = textwrap.dedent(f"""
        import time
        from ave import run_events
        from ave.process_runner import run
        with run_events.run("test"):
        {textwrap.indent(textwrap.dedent(body), '    ')}
    """)
    env = {**os.environ, "AVE_EVENTS_FILE": str(events), "PYTHONPATH": str(REPO)}
    child = subprocess.Popen([sys.executable, "-c", code], env=env, cwd=REPO, start_new_session=True,
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if send:
        for _ in range(100):
            if events.exists() and events.read_text():
                break
            time.sleep(0.05)
        time.sleep(0.3)
        if marker:
            Path(f"{events}.stop").write_text("")
        os.killpg(child.pid, send)
    child.wait(timeout=20)
    return [json.loads(line) for line in events.read_text().splitlines()]


class RunEndingTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.events = Path(self.tmp.name) / "r.events.jsonl"

    def tearDown(self):
        self.tmp.cleanup()

    def test_finished(self):
        self.assertEqual(run_script("pass", self.events)[-1]["type"], "run_finished")

    def test_failed(self):
        last = run_script("raise SystemExit('bad storyboard')", self.events)[-1]
        self.assertEqual((last["type"], last["error"]), ("run_failed", "bad storyboard"))

    def test_system_signal_is_an_interruption(self):
        last = run_script("time.sleep(30)", self.events, send=signal.SIGTERM)[-1]
        self.assertEqual((last["type"], last["reason"]), ("run_interrupted", "SIGTERM"))

    def test_tool_killed_by_signal_is_an_interruption(self):
        # logout signals every process: the tool (here `sleep`) may die before we do
        last = run_script("run(['sleep', '30'])", self.events, send=signal.SIGHUP)[-1]
        self.assertEqual(last["type"], "run_interrupted")

    def test_user_stop_is_not_resumable(self):
        last = run_script("run(['sleep', '30'])", self.events, send=signal.SIGTERM, marker=True)[-1]
        self.assertEqual((last["type"], last.get("stopped")), ("run_failed", True))

    def test_parent_can_choose_the_run_id(self):
        os.environ["AVE_RUN_ID"] = "20261127T100000Z-abcd"
        try:
            events = run_script("pass", self.events)
        finally:
            del os.environ["AVE_RUN_ID"]
        self.assertEqual({e["run"] for e in events}, {"20261127T100000Z-abcd"})


if __name__ == "__main__":
    unittest.main()


class DetachTests(unittest.TestCase):
    def test_detach_starts_its_own_session_and_returns(self):
        from types import SimpleNamespace
        from unittest import mock
        from ave.commands import render_video
        with tempfile.TemporaryDirectory() as d:
            job = SimpleNamespace(working_dir=Path(d), storyboard_path=Path(d) / "storyboard.json", name="reel")
            args = SimpleNamespace(out=None, resume_of="20261127T090301Z-cb10", test=True, shots="2-5", for_app=False)
            with mock.patch.object(render_video.subprocess, "Popen") as popen:
                run_id, log_path = render_video.detach(job, args)
            argv = popen.call_args.args[0]
            kwargs = popen.call_args.kwargs
            self.assertEqual(argv[1:5], ["-m", "ave", "render", str(job.storyboard_path)])
            pairs = dict(zip(argv, argv[1:]))
            self.assertEqual(pairs["--resume-of"], "20261127T090301Z-cb10")
            self.assertIn("--test", argv)                                     # a detached test stays a test
            self.assertEqual(pairs["--shots"], "2-5")
            self.assertTrue(kwargs["start_new_session"])
            self.assertEqual(kwargs["env"]["AVE_RUN_ID"], run_id)
            self.assertEqual(log_path, Path(d) / "logs" / f"render-{run_id}.log")
