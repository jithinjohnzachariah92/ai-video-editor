import json
import os
import tempfile
import unittest
from pathlib import Path

from ave import run_events


def read(path):
    return [json.loads(line) for line in Path(path).read_text().splitlines()]


class RunEventsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        os.environ.pop("AVE_EVENTS_FILE", None)

    def tearDown(self):
        os.environ.pop("AVE_EVENTS_FILE", None)
        self.tmp.cleanup()

    def test_successful_run_writes_ordered_events(self):
        with run_events.run("render", events_dir=self.dir, project="p") as log:
            with run_events.stage("video", shots=2):
                run_events.emit("shot_finished", index=0, cached=True)
        events = read(log.path)
        self.assertEqual([e["type"] for e in events],
                         ["run_started", "stage_started", "shot_finished", "stage_finished", "run_finished"])
        self.assertEqual([e["seq"] for e in events], [1, 2, 3, 4, 5])
        self.assertTrue(all(e["run"] == log.run_id for e in events))
        self.assertEqual(events[0]["project"], "p")
        self.assertEqual(events[-1]["status"], "ok")
        self.assertTrue(log.path.name.endswith(".events.jsonl"))

    def test_failure_is_recorded_and_reraised(self):
        with self.assertRaises(SystemExit):
            with run_events.run("render", events_dir=self.dir) as log:
                with run_events.stage("timeline"):
                    raise SystemExit("clip not found: IMG_1.mov")
        events = read(log.path)
        self.assertEqual([e["type"] for e in events][-2:], ["stage_failed", "run_failed"])
        last = events[-1]
        self.assertEqual(last["type"], "run_failed")
        self.assertEqual(last["error"], "clip not found: IMG_1.mov")

    def test_env_var_overrides_location(self):
        target = self.dir / "custom" / "live.jsonl"
        os.environ["AVE_EVENTS_FILE"] = str(target)
        with run_events.run("scan", events_dir=self.dir / "ignored"):
            run_events.emit("clip_scanned", index=0)
        self.assertEqual(read(target)[1]["type"], "clip_scanned")

    def test_emit_without_run_is_a_no_op(self):
        run_events.emit("output", path="x")          # must not raise
        self.assertIsNone(run_events.active_run_id())


if __name__ == "__main__":
    unittest.main()
