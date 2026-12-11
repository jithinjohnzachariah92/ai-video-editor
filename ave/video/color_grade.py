"""Colour grade from a style sheet's (or shot's) "grade" block, as ffmpeg filters.

Keys (all optional; a missing key leaves the picture alone):
  exposure    stops, e.g. +0.3 brightens a dark shot, -0.2 tames a bright one (per-shot matching)
  black       0..0.15 black point: input level that becomes black (deepens lifted night skies)
  white       0..0.15 white point: how far below full input becomes white (more sparkle)
  balance     {"shadows", "midtones", "highlights"}: -1 (cooler) .. +1 (warmer) per tonal range,
              e.g. cool shadows with warm highlights keeps gold lights gold but cleans stone/sky casts
  warmth      -1 .. +1 overall (midtones + highlights), the original single control
  curve       0..1 S-curve strength (punch without crushing everything)
  saturation, contrast, brightness, gamma   ffmpeg eq
  vibrance    0..1 boosts muted colours more than already-strong ones (gold won't go orange)
  sharpen     unsharp amount

Order: exposure -> levels -> eq -> warmth -> balance -> curve -> vibrance -> sharpen: exposure and
range first so later steps see a sane input. eq before warmth is the original order, kept so
existing grades render (and cache) exactly as before.
"""

NEUTRAL = (1.0, 1.0, 0.0, 1.0)   # saturation, contrast, brightness, gamma
_BALANCE_STEP = 0.06             # colorbalance shift at balance/warmth = 1


def grade_filters(grade):
    grade = grade or {}
    filters = []
    exposure = float(grade.get("exposure", 0.0))
    if exposure:
        filters.append(f"exposure=exposure={exposure:.3f}")
    black, white = float(grade.get("black", 0.0)), float(grade.get("white", 0.0))
    if black or white:
        filters.append(f"colorlevels=rimin={black:.3f}:gimin={black:.3f}:bimin={black:.3f}:"
                       f"rimax={1 - white:.3f}:gimax={1 - white:.3f}:bimax={1 - white:.3f}")
    values = (grade.get("saturation", 1.0), grade.get("contrast", 1.0),
              grade.get("brightness", 0.0), grade.get("gamma", 1.0))
    if values != NEUTRAL:
        sat, con, bri, gam = values
        filters.append(f"eq=saturation={sat}:contrast={con}:brightness={bri}:gamma={gam}")
    warmth = float(grade.get("warmth", 0.0))          # -1 (cool) .. +1 (warm)
    if warmth:
        filters.append(f"colorbalance=rm={0.06*warmth:.3f}:bm={-0.06*warmth:.3f}:"
                       f"rh={0.04*warmth:.3f}:bh={-0.04*warmth:.3f}")
    balance = grade.get("balance") or {}
    shifts = {r[0]: float(balance.get(r, 0.0)) * _BALANCE_STEP for r in ("shadows", "midtones", "highlights")}
    if any(shifts.values()):
        filters.append("colorbalance=" + ":".join(
            f"r{r}={v:.3f}:b{r}={-v:.3f}" for r, v in shifts.items() if v))
    curve = float(grade.get("curve", 0.0))
    if curve:
        filters.append(f"curves=all='0/0 0.25/{0.25 - 0.04 * curve:.3f} 0.5/0.5 "
                       f"0.78/{0.78 + 0.05 * curve:.3f} 1/1'")
    vibrance = float(grade.get("vibrance", 0.0))
    if vibrance:
        filters.append(f"vibrance=intensity={vibrance:.3f}")
    if grade.get("sharpen"):
        filters.append(f"unsharp=5:5:{float(grade['sharpen']):.2f}")
    return filters
