"""Convert iPhone HDR (HLG) or PQ footage to standard SDR (BT.709) so colours look right everywhere."""
from ave.ffmpeg_capabilities import ffmpeg_has


def tonemap_filters(info):
    """ffmpeg filters that turn an HDR clip into SDR; empty list for SDR clips."""
    if not info.get("hdr"):
        return []
    transfer = "arib-std-b67" if info["transfer"] == "arib-std-b67" else "smpte2084"
    if ffmpeg_has("filters", "zscale"):
        return [f"zscale=tin={transfer}:min=bt2020nc:pin=bt2020:t=linear:npl=203", "format=gbrpf32le",
                "zscale=p=bt709", "tonemap=hable:desat=0", "zscale=t=bt709:m=bt709:r=tv"]
    # Fallback when ffmpeg lacks zscale: colour-space conversion only, no tone-mapping (looks flatter).
    return ["colorspace=all=bt709:iall=bt2020:fast=1"]
