"""Split a route video's storyboard into legs: each map shot ({"route": {"to": ...}}) plus the footage
shots that follow it, up to the next map shot. Shots before the first leg are the intro."""
from dataclasses import dataclass, field


@dataclass
class LegSegment:
    leg_index: int              # index into the storyboard's top-level "legs"
    origin: str
    destination: str
    title: str                  # destination place name
    mode: str                   # walk | boat | transit
    route_shot: dict
    scenes: list = field(default_factory=list)

    @property
    def footage_seconds(self):
        return sum(float(s.get("dur", 0)) for s in self.scenes)


def _place_name(storyboard, key):
    return ((storyboard.get("places") or {}).get(key) or {}).get("name", key)


def route_segments(storyboard):
    """(intro scenes, [LegSegment]) in storyboard order. Overview map shots belong to no leg."""
    legs = storyboard.get("legs") or []
    leg_by_destination = {leg["to"]: i for i, leg in enumerate(legs)}
    intro, segments, current = [], [], None
    for shot in storyboard.get("shots", []):
        route = shot.get("route")
        if route:
            destination = route.get("to")
            if route.get("overview") or destination not in leg_by_destination:
                continue
            index = leg_by_destination[destination]
            leg = legs[index]
            current = LegSegment(index, leg["from"], destination, _place_name(storyboard, destination),
                                 leg.get("mode", "walk"), shot)
            segments.append(current)
        elif current is None:
            intro.append(shot)
        else:
            current.scenes.append(shot)
    return intro, segments
