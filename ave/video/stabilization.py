"""Two-pass camera stabilisation with libvidstab, for handheld shots.

Pass 1 (vidstabdetect) measures the camera shake of exactly the frames a shot uses and writes a
small transforms file; pass 2 (vidstabtransform) smooths the camera path during the normal segment
render. Both passes run on the already framed 4K picture, so the analysis matches what is shown.
optzoom=1 picks one fixed zoom that hides the moving borders (a few percent; no black edges).

Storyboard: "stabilize": true (default smoothing) or a number (smoothing window, frames each side;
higher = steadier, more zoom). Blur from fast pans can't be removed: cut or trim those instead.
"""
DEFAULT_SMOOTHING = 12
SHAKINESS = 6          # 1..10, how shaky the input is assumed to be (analysis sensitivity)
ACCURACY = 15          # 1..15, analysis accuracy


def stabilize_settings(value):
    """None when off, else {"smoothing": int}. Accepts true/false or a smoothing number."""
    if value in (None, False, 0):
        return None
    if value is True:
        return {"smoothing": DEFAULT_SMOOTHING}
    smoothing = int(value)
    if not 1 <= smoothing <= 60:
        raise SystemExit(f"stabilize must be true or a smoothing of 1..60 frames (got {value})")
    return {"smoothing": smoothing}


def detect_filter(transforms_name):
    return f"vidstabdetect=shakiness={SHAKINESS}:accuracy={ACCURACY}:result={transforms_name}"


def transform_filter(transforms_name, settings):
    return (f"vidstabtransform=input={transforms_name}:smoothing={settings['smoothing']}:"
            f"optzoom=1:interpol=bicubic")
