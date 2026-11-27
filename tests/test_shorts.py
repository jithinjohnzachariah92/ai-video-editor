import unittest

from ave.shorts.proposals import propose_shorts
from ave.shorts.route_segments import route_segments
from ave.shorts.short_storyboard import build_short_storyboard

PLACES = {k: {"name": k.title(), "at": [51.5, -0.1]} for k in "abcdef"}
LEGS = [{"from": "a", "to": "b", "mode": "boat"}, {"from": "b", "to": "c"}, {"from": "c", "to": "d"},
        {"from": "d", "to": "e"}, {"from": "e", "to": "f"}]


def clips(prefix, n, dur=4.0):
    return [{"clip": f"{prefix}{i}.mov", "in": 1.0, "dur": dur, "text": [{"text": "landscape label"}],
             "crop_x": 0.2, "stabilize": True} for i in range(n)]


def parent():
    shots = clips("intro", 2) + [{"route": {"overview": True}, "dur": 8}]
    for leg, n in zip(LEGS, (4, 5, 1, 6, 3)):
        shots += [{"route": {"to": leg["to"]}, "dur": 6}] + clips(leg["to"], n)
    return {"name": "trip", "format": "landscape", "fps": 30, "style": "trip", "source_dir": "raw footage/trip",
            "audio": {"mode": "mix", "music": "bed.wav"}, "places": PLACES, "legs": LEGS,
            "map_area": [51.4, -0.2, 51.6, 0.0], "shots": shots}


class RouteSegmentTests(unittest.TestCase):
    def test_legs_own_the_scenes_after_their_map_shot(self):
        intro, segments = route_segments(parent())
        self.assertEqual(len(intro), 2)
        self.assertEqual([s.destination for s in segments], ["b", "c", "d", "e", "f"])
        self.assertEqual([len(s.scenes) for s in segments], [4, 5, 1, 6, 3])
        self.assertEqual(segments[0].mode, "boat")
        self.assertEqual(segments[1].leg_index, 1)


class ProposalTests(unittest.TestCase):
    def test_mix_of_kinds_on_different_legs(self):
        proposals = propose_shorts(parent(), 5)
        kinds = {p.kind for p in proposals}
        self.assertEqual(kinds, {"story", "reel"})
        used = [leg for p in proposals for leg in p.legs]
        self.assertEqual(len(used), len(set(used)), "proposals overlap")
        for p in proposals:
            low, high = (25, 35) if p.kind == "reel" else (45, 60)
            self.assertTrue(low <= p.target_seconds <= high, p)
            self.assertEqual(p.legs, sorted(p.legs))

    def test_thin_legs_are_not_reels(self):
        reels = [p for p in propose_shorts(parent(), 10) if p.kind == "reel"]
        self.assertNotIn([2], [p.legs for p in reels])      # leg to "d" has a single scene

    def test_deterministic(self):
        self.assertEqual(propose_shorts(parent()), propose_shorts(parent()))


class ShortStoryboardTests(unittest.TestCase):
    def build(self, kind, legs, target):
        proposal = {"id": f"{kind}_x", "kind": kind, "legs": legs, "title": "T", "hook": "B → C",
                    "target_seconds": target}
        return build_short_storyboard(parent(), "trip", proposal, "trip__x", "trip_short")

    def test_linked_vertical_storyboard(self):
        sb = self.build("reel", [1], 30)
        self.assertEqual((sb["format"], sb["style"]), ("vertical", "trip_short"))
        self.assertNotIn("parent", sb)                          # identity lives in project.json, not the storyboard
        self.assertEqual(sb["legs"], LEGS)                     # full route: "stop n of N" stays right
        self.assertEqual(sb["places"], PLACES)
        self.assertEqual(sb["map_area"], [51.4, -0.2, 51.6, 0.0])
        from ave.shorts.short_storyboard import short_identity
        identity = short_identity("trip", {"id": "reel_x", "kind": "reel", "legs": [1], "title": "T"})
        self.assertEqual((identity["parent"], identity["short"]["proposal"], identity["short"]["legs"]), ("trip", "reel_x", [1]))

    def test_reel_layout_and_length(self):
        sb = self.build("reel", [1], 30)
        shots = sb["shots"]
        self.assertEqual(shots[0]["text"][0]["style"], "title")          # hook first
        self.assertEqual(shots[1], {"route": {"to": "c"}, "dur": 4.0})
        total = sum(s["dur"] for s in shots)
        available = 2.5 + 4.0 + 4 * 4.0          # hook + map + the leg's other 4 scenes
        self.assertAlmostEqual(total, min(30, available), delta=1.0)   # never padded past the footage
        self.assertIn("Full route", shots[-1]["text"][-1]["text"])
        scene = shots[2]
        self.assertNotIn("crop_x", scene)                                 # landscape framing dropped
        self.assertTrue(scene["stabilize"])
        self.assertTrue(all(len(s.get("text", [])) == 0 for s in shots[2:-1]))

    def test_story_has_overview_of_its_legs(self):
        sb = self.build("story", [0, 1], 50)
        overview = sb["shots"][1]["route"]
        self.assertEqual((overview["overview"], overview["legs"]), (True, [0, 1]))
        self.assertEqual([s["route"].get("to") for s in sb["shots"] if s.get("route") and not s["route"].get("overview")],
                         ["b", "c"])
        clips_used = [s["clip"] for s in sb["shots"] if "clip" in s]
        self.assertEqual(len(clips_used), len(set(clips_used)), "a scene is used twice")

    def test_unknown_legs_fail_clearly(self):
        with self.assertRaises(SystemExit):
            self.build("reel", [42], 30)


if __name__ == "__main__":
    unittest.main()
