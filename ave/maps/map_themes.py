"""Day and night palettes for the route maps. Colours are "#RRGGBB" or "#RRGGBBAA"."""

THEMES = {
    "night": {
        "land": "#0E1322", "water": "#13314F", "green": "#112A20", "building": "#1B2335",
        "rail": "#2C3244", "road_casing": "#0A0E19",
        "roads": {"major": "#46506A", "medium": "#384158", "minor": "#2A3247", "path": "#232B3E"},
        "route": "#FFC94A", "route_glow": "#FFAA1E", "route_done": "#FFC94A80",
        "pin_ring": "#FFFFFF", "upcoming": "#FFFFFF55",
        "text": "#FFFFFF", "muted": "#AEB6C8", "card": "#0A0E19D8", "card_accent": "#FFC94A",
        "credit": "#FFFFFF80",
    },
    "day": {
        "land": "#F1EEE8", "water": "#A6CBE6", "green": "#CFE3C3", "building": "#E1DCD2",
        "rail": "#C8C2B6", "road_casing": "#D3CCBE",
        "roads": {"major": "#FFFFFF", "medium": "#FFFFFF", "minor": "#FFFFFF", "path": "#D9D2C4"},
        "route": "#E23B4A", "route_glow": "#FF6B6B", "route_done": "#E23B4A80",
        "pin_ring": "#FFFFFF", "upcoming": "#1D243355",
        "text": "#1D2433", "muted": "#5F6676", "card": "#FFFFFFE8", "card_accent": "#E23B4A",
        "credit": "#1D243399",
    },
}


def theme(name):
    if name not in THEMES:
        raise SystemExit(f"map theme must be one of {', '.join(THEMES)} (got '{name}')")
    return THEMES[name]


def rgba(colour, alpha_scale=1.0):
    """'#RRGGBB[AA]' -> (r, g, b, a), alpha optionally scaled (for fades)."""
    c = colour.lstrip("#")
    r, g, b = int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16)
    a = int(c[6:8], 16) if len(c) == 8 else 255
    return r, g, b, int(round(a * max(0.0, min(1.0, alpha_scale))))
