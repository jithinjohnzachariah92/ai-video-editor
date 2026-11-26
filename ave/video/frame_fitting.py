"""Fit a source clip into the 4K output frame.

fill (default): crop to the output aspect ratio, positioned by crop_x / crop_y (0..1), optional zoom.
fit:            show the whole frame over a blurred, darkened copy of itself (e.g. landscape in a reel).
Returns one ffmpeg filtergraph with a single input and output.
"""
from ave.video.color_grade import grade_filters
from ave.video.hdr_tonemap import tonemap_filters
from ave.workspace_paths import OUTPUT_SIZES


def crop_box(src_w, src_h, out_w, out_h, zoom=1.0, crop_x=0.5, crop_y=0.5):
    """(width, height, x, y) of the source region with the output's aspect ratio. Even sizes only."""
    target_ratio, source_ratio = out_w / out_h, src_w / src_h
    zoom = max(1.0, zoom)
    if source_ratio > target_ratio:
        w, h = src_h * target_ratio / zoom, src_h / zoom
    else:
        w, h = src_w / zoom, src_w / target_ratio / zoom
    w, h = int(w) // 2 * 2, int(h) // 2 * 2
    return w, h, int((src_w - w) * crop_x), int((src_h - h) * crop_y)


def region_filtergraph(info, region, grade):
    """Crop to a source region and tone-map/grade it at source resolution, without scaling.
    Used for keyframed camera moves, which scale to 4K themselves after the move."""
    w, h, x, y = region
    chain = [] if (w, h) == (info["width"], info["height"]) else [f"crop={w}:{h}:{x}:{y}"]
    return ",".join(chain + tonemap_filters(info) + grade_filters(grade) + ["format=yuv420p"])


def frame_filtergraph(info, output_format, shot, grade):
    out_w, out_h = OUTPUT_SIZES[output_format]
    src_w, src_h = info["width"], info["height"]
    tonemap, color = tonemap_filters(info), grade_filters(grade)
    same_shape = abs(src_w / src_h - out_w / out_h) < 0.01

    if shot.get("fit", "fill") == "fill" or same_shape:
        w, h, x, y = crop_box(src_w, src_h, out_w, out_h, float(shot.get("zoom", 1.0)),
                              float(shot.get("crop_x", 0.5)), float(shot.get("crop_y", 0.5)))
        chain = [] if (w, h) == (src_w, src_h) else [f"crop={w}:{h}:{x}:{y}"]
        chain += tonemap                                   # after crop: less to process
        if (w, h) != (out_w, out_h):
            chain.append(f"scale={out_w}:{out_h}:flags=lanczos")
        return ",".join(chain + color + ["format=yuv420p"])

    pre = ",".join(tonemap + ["format=yuv420p"])
    return (f"{pre},split[a][b];"
            f"[a]scale={out_w}:{out_h}:force_original_aspect_ratio=increase,crop={out_w}:{out_h},"
            f"scale={out_w//8}:{out_h//8},boxblur=12:2,scale={out_w}:{out_h},eq=brightness=-0.08[bg];"
            f"[b]scale={out_w}:{out_h}:force_original_aspect_ratio=decrease:flags=lanczos[fg];"
            f"[bg][fg]overlay=(W-w)/2:(H-h)/2," + ",".join(color + ["format=yuv420p"]))
