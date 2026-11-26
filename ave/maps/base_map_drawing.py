"""Draw the static map (land, water, parks, buildings, roads) for an area at a given scale.

Drawn at 2x and downsampled for antialiasing. Line widths grow sub-linearly with zoom so
roads read well both on a whole-city overview and on a close street view.
"""
from PIL import Image, ImageDraw

from ave.maps.map_themes import rgba

SUPERSAMPLE = 2
MAX_CANVAS_PIXELS = 160_000_000          # at supersampled size; keeps memory well under 1 GB
# Width in pixels at 1 projected metre per pixel; scaled by zoom ** WIDTH_ZOOM_EXPONENT.
ROAD_WIDTHS = {"major": 9.0, "medium": 7.0, "minor": 4.2, "path": 1.6}
RAIL_WIDTH = 2.0
WIDTH_ZOOM_EXPONENT = 0.75


def _visible(shape, extent):
    x0, y0, x1, y1 = extent
    bx0, by0, bx1, by1 = shape.bounds
    return bx1 >= x0 and bx0 <= x1 and by1 >= y0 and by0 <= y1


def draw_base_map(layers, palette, extent, units_per_px):
    """Image (RGB) of `extent` = (x0, y0, x1, y1) in projected metres at `units_per_px`."""
    x0, y0, x1, y1 = extent
    scale = SUPERSAMPLE
    width, height = int((x1 - x0) / units_per_px), int((y1 - y0) / units_per_px)
    while width * height * scale * scale > MAX_CANVAS_PIXELS and scale > 1:
        scale -= 1
    canvas = Image.new("RGB", (width * scale, height * scale), rgba(palette["land"])[:3])
    draw = ImageDraw.Draw(canvas)
    k = scale / units_per_px
    to_px = lambda pts: [((x - x0) * k, (y - y0) * k) for x, y in pts]
    zoom = (1.0 / units_per_px) ** WIDTH_ZOOM_EXPONENT
    width_px = lambda base: max(1, int(round(base * zoom * scale)))

    def polygons(shapes, colour):
        for shape in shapes:
            if _visible(shape, extent) and len(shape.points) >= 3:
                draw.polygon(to_px(shape.points), fill=colour)

    def lines(shapes, colour, line_width):
        for shape in shapes:
            if _visible(shape, extent):
                draw.line(to_px(shape.points), fill=colour, width=line_width, joint="curve")

    polygons(layers.green, rgba(palette["green"])[:3])
    polygons(layers.water, rgba(palette["water"])[:3])
    polygons(layers.water_holes, rgba(palette["land"])[:3])
    lines(layers.rail, rgba(palette["rail"])[:3], width_px(RAIL_WIDTH))
    polygons(layers.buildings, rgba(palette["building"])[:3])
    casing = rgba(palette["road_casing"])[:3]
    for road_class in ("path", "minor", "medium", "major"):
        if road_class in ("medium", "major"):
            lines(layers.roads[road_class], casing, width_px(ROAD_WIDTHS[road_class]) + 2 * scale)
        lines(layers.roads[road_class], rgba(palette["roads"][road_class])[:3], width_px(ROAD_WIDTHS[road_class]))
    if scale > 1:
        canvas = canvas.resize((width, height), Image.Resampling.LANCZOS)
    return canvas
