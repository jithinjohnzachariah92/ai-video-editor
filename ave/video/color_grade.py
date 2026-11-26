"""Colour grade from a style sheet's "grade" block: saturation, contrast, brightness, gamma, warmth, sharpen."""

NEUTRAL = (1.0, 1.0, 0.0, 1.0)   # saturation, contrast, brightness, gamma


def grade_filters(grade):
    grade = grade or {}
    filters = []
    values = (grade.get("saturation", 1.0), grade.get("contrast", 1.0),
              grade.get("brightness", 0.0), grade.get("gamma", 1.0))
    if values != NEUTRAL:
        sat, con, bri, gam = values
        filters.append(f"eq=saturation={sat}:contrast={con}:brightness={bri}:gamma={gam}")
    warmth = float(grade.get("warmth", 0.0))          # -1 (cool) .. +1 (warm)
    if warmth:
        filters.append(f"colorbalance=rm={0.06*warmth:.3f}:bm={-0.06*warmth:.3f}:"
                       f"rh={0.04*warmth:.3f}:bh={-0.04*warmth:.3f}")
    if grade.get("sharpen"):
        filters.append(f"unsharp=5:5:{float(grade['sharpen']):.2f}")
    return filters
