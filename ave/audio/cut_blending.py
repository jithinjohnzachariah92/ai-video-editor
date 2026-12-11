"""How the sound joins at each cut, and how the music bed ducks under speech.

Joins. At a cut each side's sound can run past its picture, using the source clip beyond the edit:
the outgoing shot's tail (`post`, an L-cut when asked for) and the incoming shot's head (`pre`, a J-cut).
Both play together over [cut - pre, cut + post] with an equal-power crossfade. Without a J/L cut asked for,
each side runs CROSSFADE/2 past the cut, which smooths the jump in background sound between places,
unless that extra sound holds speech: a crossfade must never bring back words the edit cut out
(commands decide that with the voice detector, see audio_track). A side whose clip has no more sound
contributes nothing; with nothing on either side the join is a plain cut with a tiny anti-click fade.

Ducking. A shot with "music": "duck" keeps the bed under it, DUCK_DB lower while someone speaks:
it dips DUCK_ATTACK before a phrase starts and comes back over DUCK_RELEASE after it ends.

Pure: no audio decoding here.
"""
import math
from dataclasses import dataclass

CROSSFADE_SECONDS = 0.16
MAX_LEAD_SECONDS = 2.0          # longest J or L cut
DUCK_DB = -10.0
DUCK_ATTACK = 0.15
DUCK_RELEASE = 0.6


@dataclass
class ShotSound:
    start: float            # seconds on the timeline
    length: float           # seconds on the timeline
    speed: float
    before: float           # source seconds before the in-point
    after: float            # source seconds after the out-point
    j_cut: float = 0.0      # seconds this shot's sound should lead its picture
    l_cut: float = 0.0      # seconds this shot's sound should run on after it


@dataclass
class Join:
    cut: float              # timeline seconds
    pre: float              # incoming sound starts this long before the cut
    post: float             # outgoing sound runs this long after it
    asked_pre: bool         # a J-cut was asked for (not just the automatic crossfade)
    asked_post: bool


def plan_joins(shots, crossfade=CROSSFADE_SECONDS):
    """One Join per cut, limited by the sound each clip has beyond the edit and by the shots' own lengths."""
    joins = []
    for a, b in zip(shots, shots[1:]):
        j = min(max(0.0, b.j_cut), MAX_LEAD_SECONDS)
        l = min(max(0.0, a.l_cut), MAX_LEAD_SECONDS)
        pre = min(max(j, crossfade / 2), b.before / b.speed, a.length)
        post = min(max(l, crossfade / 2), a.after / a.speed, b.length)
        joins.append(Join(b.start, max(0.0, pre), max(0.0, post), j > 0, l > 0))
    _keep_windows_apart(shots, joins)
    return joins


def _keep_windows_apart(shots, joins):
    """A shot's fade-in window (the join before it) must end before its fade-out window (the join after) starts."""
    for k in range(1, len(shots) - 1):
        into, out_of = joins[k - 1], joins[k]
        room = shots[k].length
        used = into.post + out_of.pre
        if used > room and used > 0:
            scale = room / used
            into.post *= scale
            out_of.pre *= scale


def drop_side(join, side):
    """Take back an automatic extension (the voice detector heard speech in it); asked-for J/L cuts stay."""
    if side == "pre" and not join.asked_pre:
        join.pre = 0.0
    if side == "post" and not join.asked_post:
        join.post = 0.0


def shot_extent(index, joins):
    """(lead, tail): timeline seconds the shot's sound runs before its picture starts and after it ends."""
    lead = joins[index - 1].pre if index > 0 else 0.0
    tail = joins[index].post if index < len(joins) else 0.0
    return lead, tail


def join_gain(n, sample_rate, lead, fade_in, tail, fade_out, click_fade):
    """Gain for a shot's extended samples [picture start - lead, picture end + tail] (n samples in all).

    fade_in / fade_out: the join windows' lengths in seconds (0 = a plain cut, which gets click_fade)."""
    import numpy as np
    gain = np.ones(n, np.float32)
    a = int(round(fade_in * sample_rate)) if fade_in > 0 else min(int(click_fade * sample_rate), n // 2)
    if a:
        x = (np.arange(a, dtype=np.float32) + 0.5) / a
        gain[:a] = np.sin(x * math.pi / 2) if fade_in > 0 else x
    b = int(round(fade_out * sample_rate)) if fade_out > 0 else min(int(click_fade * sample_rate), n // 2)
    if b:
        x = (np.arange(b, dtype=np.float32) + 0.5) / b
        gain[n - b:] *= np.cos(x * math.pi / 2) if fade_out > 0 else x[::-1]
    return gain


def duck_envelope(total_samples, speech, sample_rate, depth_db=DUCK_DB, attack=DUCK_ATTACK, release=DUCK_RELEASE):
    """Music gain per sample: 1 away from speech, depth_db down during it. speech: [(start_s, end_s)] on the timeline."""
    import numpy as np
    dip = np.zeros(total_samples, np.float32)
    for start, end in speech:
        a0, a1 = int((start - attack) * sample_rate), int(start * sample_rate)
        r0, r1 = int(end * sample_rate), int((end + release) * sample_rate)
        lo, hi = max(0, a0), min(total_samples, r1)
        if hi <= lo:
            continue
        t = np.arange(lo, hi)
        shape = np.ones(hi - lo, np.float32)
        shape = np.where(t < a1, (t - a0) / max(1, a1 - a0), shape)
        shape = np.where(t >= r0, 1 - (t - r0) / max(1, r1 - r0), shape)
        dip[lo:hi] = np.maximum(dip[lo:hi], np.clip(shape, 0, 1))
    return (1 - (1 - 10 ** (depth_db / 20)) * dip).astype(np.float32)
