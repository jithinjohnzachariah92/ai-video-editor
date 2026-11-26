#!/usr/bin/env python3
"""ave - AI Video Editor toolkit.

Every render is exported in 4K by default:
  landscape 3840x2160, vertical 2160x3840, square 2160x2160.

Commands
  doctor                      check tools, encoders, models and fonts
  scan [folder] [--speech]    inventory clips, contact sheets, GPS, speech share
  style <ref videos> --name N measure reference videos, write a draft style sheet
  transcribe <clip> [--lang]  word-level transcript with whisper.cpp
  speech <clip>               speech intervals (Silero VAD)
  new <name> [--format F]     create a project with a storyboard template
  render <storyboard.json>    render the storyboard to export/<name>.mp4 in 4K
  check <video>               resolution, codec, loudness, frame sheet
"""
import argparse, glob, hashlib, json, math, os, platform, re, shutil, subprocess, sys
from pathlib import Path

# Code (this repo) and media workspace are separate: footage, renders, models and caches
# stay out of the repo, by default in ~/Movies/AI Video Editor (override with AVE_HOME).
CODE = Path(__file__).resolve().parent.parent
HOME = Path(os.environ.get("AVE_HOME", Path.home() / "Movies" / "AI Video Editor")).expanduser()
RAW, REF, EXPORT = HOME / "raw footage", HOME / "reference", HOME / "export"
PROJ, STYLES, MODELS, FONTS = HOME / "projects", HOME / "styles", HOME / "models", HOME / "fonts"
BUILTIN_STYLES = CODE / "styles"
LIB = PROJ / "_library"
VIDEO_EXT = {".mov", ".mp4", ".m4v", ".mkv", ".avi", ".mts", ".webm"}
SIZES = {"landscape": (3840, 2160), "vertical": (2160, 3840), "square": (2160, 2160)}
SR = 48000


# ----------------------------------------------------------------- helpers
def log(*a):
    print(*a, flush=True)


def run(cmd, capture=False, check=True, cwd=None, inp=None):
    r = subprocess.run([str(c) for c in cmd], cwd=cwd, input=inp,
                       stdout=subprocess.PIPE if capture else subprocess.DEVNULL,
                       stderr=subprocess.PIPE)
    if check and r.returncode:
        sys.stderr.write(r.stderr.decode(errors="ignore")[-4000:])
        raise SystemExit(f"command failed: {' '.join(map(str, cmd[:8]))} ...")
    return r


_ff_cache = {}


def ff_has(kind, name):
    key = (kind, name)
    if key not in _ff_cache:
        out = run(["ffmpeg", "-hide_banner", f"-{kind}"], capture=True, check=False).stdout.decode()
        _ff_cache[key] = re.search(rf"\s{re.escape(name)}\s", out) is not None
    return _ff_cache[key]


def encoder():
    forced = os.environ.get("AVE_ENCODER")
    if forced:
        return forced
    if platform.system() == "Darwin" and ff_has("encoders", "h264_videotoolbox"):
        return "h264_videotoolbox"
    return "libx264"


def venc_args(codec="h264"):
    enc = encoder()
    if codec == "hevc" and platform.system() == "Darwin" and ff_has("encoders", "hevc_videotoolbox"):
        a = ["-c:v", "hevc_videotoolbox", "-b:v", "35M", "-tag:v", "hvc1", "-allow_sw", "1"]
    elif enc == "h264_videotoolbox":
        a = ["-c:v", "h264_videotoolbox", "-b:v", "50M", "-maxrate", "65M", "-bufsize", "100M",
             "-profile:v", "high", "-allow_sw", "1"]
    else:
        a = ["-c:v", "libx264", "-preset", os.environ.get("AVE_PRESET", "medium"), "-crf", "18",
             "-maxrate", "60M", "-bufsize", "120M", "-profile:v", "high", "-level", "5.1"]
    return a + ["-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709",
                "-color_trc", "bt709", "-color_range", "tv"]


def rm(p):
    try:
        Path(p).unlink()
    except (FileNotFoundError, PermissionError, OSError):
        pass


def sha(obj):
    return hashlib.md5(json.dumps(obj, sort_keys=True, default=str).encode()).hexdigest()[:12]


def videos_in(folder):
    return sorted(p for p in Path(folder).rglob("*")
                  if p.suffix.lower() in VIDEO_EXT and not p.name.startswith("."))


def resolve_clip(name, sb_dir=None, source_dir=None):
    p = Path(name).expanduser()
    if p.is_absolute() and p.exists():
        return p
    for base in [source_dir, sb_dir, RAW, HOME]:
        if base and (Path(base) / name).exists():
            return Path(base) / name
    stem = Path(name).stem.lower()
    for base in [source_dir, RAW]:
        if base and Path(base).exists():
            for v in videos_in(base):
                if v.stem.lower() == stem:
                    return v
    raise SystemExit(f"clip not found: {name}")


# ------------------------------------------------------------------- probe
def probe(p):
    r = run(["ffprobe", "-v", "error", "-print_format", "json", "-show_streams", "-show_format", p],
            capture=True)
    j = json.loads(r.stdout)
    v = next((s for s in j["streams"] if s["codec_type"] == "video"), None)
    a = next((s for s in j["streams"] if s["codec_type"] == "audio"), None)
    fmt = j.get("format", {})
    tags = {k.lower(): val for k, val in (fmt.get("tags") or {}).items()}
    info = {"path": str(p), "name": Path(p).name, "duration": float(fmt.get("duration") or 0),
            "has_audio": a is not None}
    if v:
        w, h, rot = v["width"], v["height"], 0
        for sd in v.get("side_data_list") or []:
            if "rotation" in sd:
                rot = int(float(sd["rotation"]))
        if "rotate" in (v.get("tags") or {}):
            rot = int(v["tags"]["rotate"])
        if abs(rot) % 180 == 90:
            w, h = h, w
        num, den = (v.get("avg_frame_rate") or "30/1").split("/")
        fps = float(num) / float(den) if float(den) else 30.0
        info.update(width=w, height=h, fps=round(fps, 3), codec=v.get("codec_name"),
                    transfer=v.get("color_transfer"), primaries=v.get("color_primaries"),
                    orientation="vertical" if h > w else "landscape")
        info["hdr"] = info["transfer"] in ("arib-std-b67", "smpte2084")
    loc = tags.get("com.apple.quicktime.location.iso6709") or tags.get("location")
    if loc:
        m = re.match(r"([+-]\d+\.\d+)([+-]\d+\.\d+)", loc)
        if m:
            info["gps"] = [float(m.group(1)), float(m.group(2))]
    info["created"] = tags.get("com.apple.quicktime.creationdate") or tags.get("creation_time")
    return info


# ---------------------------------------------------------- video filters
def tonemap_chain(info):
    if not info.get("hdr"):
        return []
    tin = "arib-std-b67" if info["transfer"] == "arib-std-b67" else "smpte2084"
    if ff_has("filters", "zscale"):
        return [f"zscale=tin={tin}:min=bt2020nc:pin=bt2020:t=linear:npl=203", "format=gbrpf32le",
                "zscale=p=bt709", "tonemap=hable:desat=0", "zscale=t=bt709:m=bt709:r=tv"]
    return ["colorspace=all=bt709:iall=bt2020:fast=1"]   # fallback, no tone-mapping


def grade_chain(g):
    g = g or {}
    f = []
    sat, con = g.get("saturation", 1.0), g.get("contrast", 1.0)
    bri, gam = g.get("brightness", 0.0), g.get("gamma", 1.0)
    if (sat, con, bri, gam) != (1.0, 1.0, 0.0, 1.0):
        f.append(f"eq=saturation={sat}:contrast={con}:brightness={bri}:gamma={gam}")
    w = float(g.get("warmth", 0.0))
    if w:
        f.append(f"colorbalance=rm={0.06*w:.3f}:bm={-0.06*w:.3f}:rh={0.04*w:.3f}:bh={-0.04*w:.3f}")
    if g.get("sharpen"):
        f.append(f"unsharp=5:5:{float(g['sharpen']):.2f}")
    return f


def frame_graph(info, fmt, shot, grade):
    """Filtergraph (single in/out) that crops/fits the source to the 4K frame."""
    W, H = SIZES[fmt]
    sw, sh = info["width"], info["height"]
    tar, sar = W / H, sw / sh
    zoom = max(1.0, float(shot.get("zoom", 1.0)))
    fit = shot.get("fit", "fill")
    tm, gr = tonemap_chain(info), grade_chain(grade)
    if fit == "fill" or abs(sar - tar) < 0.01:
        if sar > tar:
            cw, ch = sh * tar / zoom, sh / zoom
        else:
            cw, ch = sw / zoom, sw / tar / zoom
        cw, ch = int(cw) // 2 * 2, int(ch) // 2 * 2
        x = int((sw - cw) * float(shot.get("crop_x", 0.5)))
        y = int((sh - ch) * float(shot.get("crop_y", 0.5)))
        chain = [] if (cw, ch) == (sw, sh) else [f"crop={cw}:{ch}:{x}:{y}"]
        chain += tm
        if (cw, ch) != (W, H):
            chain.append(f"scale={W}:{H}:flags=lanczos")
        return ",".join(chain + gr + ["format=yuv420p"])
    # fit: whole frame over a blurred, darkened copy
    pre = ",".join(tm + ["format=yuv420p"]) if tm else "format=yuv420p"
    return (f"{pre},split[a][b];"
            f"[a]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},"
            f"scale={W//8}:{H//8},boxblur=12:2,scale={W}:{H},eq=brightness=-0.08[bg];"
            f"[b]scale={W}:{H}:force_original_aspect_ratio=decrease:flags=lanczos[fg];"
            f"[bg][fg]overlay=(W-w)/2:(H-h)/2," + ",".join(gr + ["format=yuv420p"]))


def thumb(info, t, width, out):
    vf = f"scale={width}:-2," + ",".join(tonemap_chain(info) + ["format=yuvj420p"])
    run(["ffmpeg", "-y", "-v", "error", "-ss", f"{t:.2f}", "-i", info["path"], "-frames:v", "1",
         "-vf", vf, "-q:v", "3", out], check=False)
    return Path(out).exists()


# ------------------------------------------------------------------- audio
def decode_audio(path, start=0.0, dur=None, sr=SR, ch=2, tempo=1.0):
    import numpy as np
    cmd = ["ffmpeg", "-v", "error", "-ss", f"{start:.3f}"]
    if dur:
        cmd += ["-t", f"{dur:.3f}"]
    cmd += ["-i", path, "-vn", "-ac", str(ch), "-ar", str(sr)]
    if abs(tempo - 1.0) > 1e-3:
        parts, t = [], tempo
        while t > 2.0:
            parts.append("atempo=2.0"); t /= 2.0
        while t < 0.5:
            parts.append("atempo=0.5"); t /= 0.5
        parts.append(f"atempo={t:.4f}")
        cmd += ["-af", ",".join(parts)]
    cmd += ["-f", "f32le", "-"]
    r = run(cmd, capture=True, check=False)
    return np.frombuffer(r.stdout, dtype=np.float32).reshape(-1, ch).copy()


class VAD:
    """Silero VAD (ONNX). One probability per 32 ms of 16 kHz mono audio."""
    def __init__(self, model=None):
        import onnxruntime as ort
        o = ort.SessionOptions()
        o.intra_op_num_threads = o.inter_op_num_threads = 1
        o.log_severity_level = 3
        self.s = ort.InferenceSession(str(model or MODELS / "silero_vad.onnx"), sess_options=o,
                                      providers=["CPUExecutionProvider"])

    def probs(self, x16):
        import numpy as np
        state = np.zeros((2, 1, 128), np.float32)
        ctx = np.zeros(64, np.float32)
        sr = np.array(16000, dtype=np.int64)
        out = []
        for i in range(0, len(x16) - 511, 512):
            chunk = x16[i:i + 512].astype(np.float32)
            p, state = self.s.run(None, {"input": np.concatenate([ctx, chunk])[None, :],
                                         "state": state, "sr": sr})
            ctx = chunk[-64:]
            out.append(float(p.ravel()[0]))
        return np.array(out)

    def intervals(self, x16, thr=0.5, pad=0.25, join=0.5, min_len=0.25):
        p = self.probs(x16)
        hop = 512 / 16000
        segs, on = [], None
        for i, v in enumerate(p):
            if v > thr and on is None:
                on = i
            elif v <= thr and on is not None:
                segs.append([on * hop, i * hop]); on = None
        if on is not None:
            segs.append([on * hop, len(p) * hop])
        segs = [[max(0, a - pad), b + pad] for a, b in segs if b - a >= min_len]
        merged = []
        for a, b in segs:
            if merged and a - merged[-1][1] < join:
                merged[-1][1] = max(merged[-1][1], b)
            else:
                merged.append([a, b])
        return [[round(a, 2), round(b, 2)] for a, b in merged]


_vad = None


def speech_intervals(x48):
    """x48: (n,2) float32 at 48 kHz -> speech intervals in seconds."""
    global _vad
    import numpy as np
    if _vad is None:
        _vad = VAD()
    mono = x48.mean(axis=1)
    n = len(mono) // 3 * 3
    x16 = mono[:n].reshape(-1, 3).mean(axis=1)
    return _vad.intervals(x16)


def fill_speech(x, ivs, sr=SR):
    """Replace speech with the shot's own speech-free ambience (looped), RMS-matched."""
    import numpy as np
    if not ivs:
        return x
    mask = np.zeros(len(x), bool)
    for a, b in ivs:
        mask[int(a * sr):int(b * sr)] = True
    keep = x[~mask]
    y = x.copy()
    if len(keep) < int(0.8 * sr):          # not enough clean sound: duck instead
        g = np.where(mask, 0.03, 1.0).astype(np.float32)
        k = int(0.05 * sr)
        g = np.convolve(g, np.ones(k) / k, mode="same").astype(np.float32)
        return x * g[:, None]
    rms_keep = float(np.sqrt(np.mean(keep ** 2)) + 1e-9)
    pos = 0
    edges = np.flatnonzero(np.diff(np.r_[0, mask.astype(np.int8), 0]))
    for a, b in zip(edges[::2], edges[1::2]):
        n = b - a
        seg = keep[np.arange(pos, pos + n) % len(keep)].copy()
        pos += n
        f = min(int(0.06 * sr), n // 2)
        if f > 0:
            r = np.linspace(0, 1, f, dtype=np.float32)[:, None]
            seg[:f] = seg[:f] * r + y[a:a + f] * 0.15 * (1 - r)
            seg[-f:] = seg[-f:] * r[::-1] + y[b - f:b] * 0.15 * r
        y[a:b] = seg * (rms_keep / (float(np.sqrt(np.mean(seg ** 2))) + 1e-9))
    return y


def write_f32(x, path):
    path = Path(path)
    path.write_bytes(x.astype("float32").tobytes())
    return path


def loudnorm_to_aac(raw, out, target=-14.0):
    base = ["ffmpeg", "-v", "info", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", raw]
    r = run(base + ["-af", f"loudnorm=I={target}:TP=-1.0:LRA=11:print_format=json", "-f", "null", "-"],
            capture=True)
    txt = r.stderr.decode(errors="ignore")
    m = json.loads(txt[txt.rfind("{"):txt.rfind("}") + 1])
    if float(m["input_i"]) < -70:          # silence: just encode
        af = "anull"
    else:
        af = (f"loudnorm=I={target}:TP=-1.0:LRA=11:measured_I={m['input_i']}:measured_TP={m['input_tp']}:"
              f"measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:"
              f"offset={m['target_offset']}:linear=true")
    run(base[:2] + ["error"] + base[3:] + ["-af", af, "-ar", str(SR), "-c:a", "aac", "-b:a", "320k", "-y", out])


# --------------------------------------------------------------- captions
def ass_color(hexs, default="#FFFFFF"):
    h = (hexs or default).lstrip("#")
    r, g, b = h[0:2], h[2:4], h[4:6]
    a = int(h[6:8], 16) if len(h) == 8 else 255
    return f"&H{255 - a:02X}{b}{g}{r}".upper()


def ass_time(t):
    t = max(0.0, t)
    h, rem = divmod(t, 3600)
    m, s = divmod(rem, 60)
    return f"{int(h)}:{int(m):02d}:{s:05.2f}"


def ass_text(s):
    return str(s).replace("\\", "/").replace("{", "(").replace("}", ")").replace("\n", "\\N")


ROLES = ("title", "subtitle", "label", "caption")


def ass_header(style, fmt):
    W, H = SIZES[fmt]
    base = min(W, H)
    lines = ["[Script Info]", "ScriptType: v4.00+", f"PlayResX: {W}", f"PlayResY: {H}",
             "WrapStyle: 0", "ScaledBorderAndShadow: yes", "", "[V4+ Styles]",
             "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, "
             "Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, "
             "Shadow, Alignment, MarginL, MarginR, MarginV, Encoding"]
    for role in ROLES:
        s = style.get(role, {})
        size = base * float(s.get("size", 5)) / 100
        box = bool(s.get("box"))
        outline_col = s.get("box_color", "#000000B0") if box else s.get("outline_color", "#000000")
        outline = base * float(s.get("box_pad" if box else "outline", 1.2 if box else 0.35)) / 100
        margin = int(W * float(s.get("margin", 8)) / 100)
        lines.append(
            f"Style: {role},{s.get('font', 'Poppins')},{size:.0f},{ass_color(s.get('color'))},"
            f"{ass_color(s.get('highlight', '#FFD54A'))},{ass_color(outline_col)},"
            f"{ass_color(s.get('shadow_color', '#00000080'))},{-1 if s.get('bold', True) else 0},0,0,0,100,100,"
            f"{float(s.get('spacing', 0)):.1f},0,{3 if box else 1},{outline:.1f},"
            f"{base * float(s.get('shadow', 0.15)) / 100:.1f},5,{margin},{margin},0,1")
    lines += ["", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text"]
    return "\n".join(lines) + "\n"


def caption_events(words, style, fmt, t0=0.0):
    """words: [{w,s,e}] on the output timeline. Returns ASS events (start, end, role, text)."""
    W, H = SIZES[fmt]
    c = style.get("caption", {})
    per = int(c.get("words_per_chunk", 3))
    upper = c.get("uppercase", True)
    y = H * float(c.get("y", 70)) / 100
    hl = ass_color(c.get("highlight", "#FFD54A"))
    base_col = ass_color(c.get("color", "#FFFFFF"))
    chunks, cur = [], []
    for w in words:
        brk = cur and (len(cur) >= per or w["s"] - cur[-1]["e"] > 0.6 or cur[-1]["w"][-1:] in ".?!,")
        if brk:
            chunks.append(cur); cur = []
        cur.append(w)
    if cur:
        chunks.append(cur)
    ev = []
    for ci, ch in enumerate(chunks):
        end = ch[-1]["e"]
        if ci + 1 < len(chunks) and chunks[ci + 1][0]["s"] - end < 0.35:
            end = chunks[ci + 1][0]["s"]
        toks = [(w["w"].upper() if upper else w["w"]) for w in ch]
        pos = f"\\an5\\pos({W/2:.0f},{y:.0f})"
        if c.get("mode", "highlight") == "highlight":
            for wi, w in enumerate(ch):
                s = w["s"]
                e = ch[wi + 1]["s"] if wi + 1 < len(ch) else end
                txt = " ".join((f"{{\\c{hl}}}{ass_text(t)}{{\\c{base_col}}}" if j == wi else ass_text(t))
                               for j, t in enumerate(toks))
                pop = "\\fscx88\\fscy88\\t(0,90,\\fscx100\\fscy100)" if wi == 0 else ""
                ev.append((s + t0, e + t0, "caption", f"{{{pos}{pop}}}{txt}"))
        else:
            ev.append((ch[0]["s"] + t0, end + t0, "caption",
                       f"{{{pos}\\fad(80,80)}}" + ass_text(" ".join(toks))))
    return ev


def text_event(item, style, fmt, t_start, t_end):
    W, H = SIZES[fmt]
    role = item.get("style", "title")
    s = style.get(role, {})
    y = H * float(item.get("y", s.get("y", 20))) / 100
    txt = item.get("text", "")
    if s.get("uppercase"):
        txt = txt.upper()
    tags = f"\\an5\\pos({W/2:.0f},{y:.0f})\\fad({int(s.get('fade_ms', 200))},{int(s.get('fade_ms', 200))})"
    if item.get("color"):
        tags += f"\\c{ass_color(item['color'])}"
    return (t_start, t_end, role, f"{{{tags}}}{ass_text(txt)}")


def write_ass(path, header, events, s0, s1):
    out = [header]
    for a, b, role, txt in sorted(events):
        if b <= s0 or a >= s1:
            continue
        out.append(f"Dialogue: 0,{ass_time(max(a, s0) - s0)},{ass_time(min(b, s1) - s0)},{role},,0,0,0,,{txt}")
    Path(path).write_text("\n".join(out) + "\n", encoding="utf-8")
    return len(out) > 1


# ----------------------------------------------------------- transcription
def whisper_bin():
    for b in ("whisper-cli", "whisper-cpp", "whisper.cpp", "main"):
        p = shutil.which(b)
        if p:
            return p
    return None


def whisper_model():
    pref = os.environ.get("AVE_WHISPER_MODEL")
    if pref and Path(pref).exists():
        return Path(pref)
    for name in ("ggml-large-v3-turbo.bin", "ggml-medium.bin", "ggml-small.bin", "ggml-small.en.bin",
                 "ggml-base.bin", "ggml-base.en.bin"):
        if (MODELS / name).exists():
            return MODELS / name
    found = sorted(MODELS.glob("ggml-*.bin"))
    return found[0] if found else None


def transcribe(clip, cache_dir, lang="en"):
    clip = Path(clip)
    cache_dir = Path(cache_dir); cache_dir.mkdir(parents=True, exist_ok=True)
    out = cache_dir / f"{clip.stem}.{lang}.words.json"
    if out.exists():
        return json.loads(out.read_text())
    wb, wm = whisper_bin(), whisper_model()
    if not (wb and wm):
        raise SystemExit("whisper.cpp or a model is missing - run tools/setup.sh")
    wav = cache_dir / f"{clip.stem}.16k.wav"
    run(["ffmpeg", "-y", "-v", "error", "-i", clip, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav])
    base = cache_dir / f"{clip.stem}.{lang}.whisper"
    run([wb, "-m", wm, "-f", wav, "-l", lang, "-ml", "1", "-sow", "-oj", "-of", base, "-np"])
    j = json.loads(Path(f"{base}.json").read_text(errors="ignore"))
    words = []
    for seg in j.get("transcription", []):
        t = seg.get("text", "").strip()
        if not t or t.startswith("[") or t.startswith("("):
            continue
        words.append({"w": t, "s": seg["offsets"]["from"] / 1000, "e": seg["offsets"]["to"] / 1000})
    out.write_text(json.dumps(words))
    rm(wav)
    return words


# ----------------------------------------------------------------- styles
DEFAULT_STYLE = {
    "name": "default",
    "grade": {"saturation": 1.12, "contrast": 1.04, "warmth": 0.0},
    "pacing": {"avg_shot_sec": 2.0},
    "title": {"font": "Poppins", "bold": True, "size": 11.0, "color": "#FFFFFF", "outline": 0.35,
              "outline_color": "#000000", "shadow": 0.2, "y": 18, "uppercase": True, "fade_ms": 200},
    "subtitle": {"font": "Poppins", "bold": False, "size": 6.5, "color": "#FFFFFF", "outline": 0.3,
                 "y": 25, "fade_ms": 200},
    "label": {"font": "Poppins", "bold": True, "size": 6.0, "color": "#FFFFFF", "box": True,
              "box_color": "#000000A0", "box_pad": 1.0, "y": 85, "fade_ms": 150},
    "caption": {"font": "Poppins", "bold": True, "size": 9.5, "color": "#FFFFFF", "highlight": "#FFD54A",
                "outline": 0.45, "outline_color": "#000000", "shadow": 0.2, "y": 68, "uppercase": True,
                "words_per_chunk": 3, "mode": "highlight"},
    "audio": {"target_lufs": -14.0, "music_db": -18.0, "original_db": 0.0},
    "transitions": {"type": "cut", "dip_sec": 0.12},
}


def deep_merge(a, b):
    out = json.loads(json.dumps(a))
    for k, v in (b or {}).items():
        out[k] = deep_merge(out[k], v) if isinstance(v, dict) and isinstance(out.get(k), dict) else v
    return out


def load_style(name):
    if not name:
        return DEFAULT_STYLE
    p = Path(name)
    if not p.exists():
        fn = name if name.endswith(".json") else f"{name}.json"
        p = STYLES / fn if (STYLES / fn).exists() else BUILTIN_STYLES / fn
    if not p.exists():
        log(f"style '{name}' not found, using default")
        return DEFAULT_STYLE
    return deep_merge(DEFAULT_STYLE, json.loads(p.read_text()))


# ---------------------------------------------------------------- sheets
def contact_sheet(items, out, cols=6, tw=384, title=None):
    """items: [(image_path, label)]"""
    from PIL import Image, ImageDraw, ImageFont
    if not items:
        return None
    ims = []
    for p, lab in items:
        try:
            im = Image.open(p).convert("RGB")
            im.thumbnail((tw, tw))
        except Exception:
            im = Image.new("RGB", (tw, tw * 9 // 16), (40, 40, 40))
        ims.append((im, lab))
    th = max(i.height for i, _ in ims)
    rows = math.ceil(len(ims) / cols)
    head = 50 if title else 0
    sheet = Image.new("RGB", (cols * (tw + 8) + 8, head + rows * (th + 44) + 8), (18, 18, 18))
    d = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.truetype(str(FONTS / "Poppins-Medium.ttf"), 18)
        fbig = ImageFont.truetype(str(FONTS / "Poppins-Bold.ttf"), 28)
    except Exception:
        font = fbig = ImageFont.load_default()
    if title:
        d.text((12, 10), title, fill=(255, 255, 255), font=fbig)
    for k, (im, lab) in enumerate(ims):
        x, y = 8 + (k % cols) * (tw + 8), head + 8 + (k // cols) * (th + 44)
        sheet.paste(im, (x + (tw - im.width) // 2, y))
        d.text((x + 2, y + th + 6), lab[:44], fill=(230, 230, 230), font=font)
    sheet.save(out, quality=88)
    return out


# --------------------------------------------------------------- commands
def cmd_doctor(a):
    ok = lambda b: "OK " if b else "-- "
    ffv = run(["ffmpeg", "-version"], capture=True, check=False).stdout.decode().splitlines()[:1] \
        if shutil.which("ffmpeg") else ["missing"]
    log(f"{ok(shutil.which('ffmpeg'))}ffmpeg: {ffv[0] if ffv else '?'}")
    if shutil.which("ffmpeg"):
        log(f"{ok(True)}video encoder: {encoder()}  (4K exports)")
        log(f"{ok(ff_has('filters', 'zscale'))}zscale (HDR->SDR tone-mapping)")
        log(f"{ok(ff_has('filters', 'subtitles'))}libass subtitles (captions/titles)")
    log(f"{ok(whisper_bin())}whisper.cpp: {whisper_bin() or 'missing'}")
    log(f"{ok(whisper_model())}whisper model: {whisper_model() or 'missing (models/ggml-*.bin)'}")
    log(f"{ok((MODELS / 'silero_vad.onnx').exists())}Silero VAD model")
    for mod in ("numpy", "PIL", "onnxruntime"):
        try:
            __import__(mod); log(f"{ok(True)}python: {mod}")
        except Exception:
            log(f"{ok(False)}python: {mod} missing")
    log(f"{ok(shutil.which('yt-dlp'))}yt-dlp (your own uploads only)")
    log(f"{ok(list(FONTS.glob('*.ttf')))}fonts: {', '.join(sorted({p.stem.split('-')[0] for p in FONTS.glob('*.ttf')}))}")
    log(f"code: {CODE}")
    log(f"media workspace: {HOME}{'' if HOME.exists() else '  (missing - run tools/setup.sh)'}")


def cmd_scan(a):
    folder = Path(a.folder).expanduser() if a.folder else RAW
    clips = videos_in(folder)
    if not clips:
        raise SystemExit(f"no videos in {folder}")
    out = LIB / folder.name
    (out / "thumbs").mkdir(parents=True, exist_ok=True)
    index = {}
    if (out / "clips.json").exists():
        index = {c["path"]: c for c in json.loads((out / "clips.json").read_text())}
    result = []
    for i, c in enumerate(clips):
        info = index.get(str(c)) or probe(c)
        tp = out / "thumbs" / f"{c.stem}.jpg"
        if not tp.exists():
            thumb(info, max(0.0, info["duration"] * 0.5), 384, tp)
        if a.speech and "speech_share" not in info and info.get("has_audio"):
            x = decode_audio(str(c))
            ivs = speech_intervals(x)
            info["speech"] = ivs
            info["speech_share"] = round(sum(b - a_ for a_, b in ivs) / max(info["duration"], 0.01), 2)
        result.append(info)
        log(f"[{i+1}/{len(clips)}] {c.name} {info.get('width')}x{info.get('height')} "
            f"{info['duration']:.1f}s{' HDR' if info.get('hdr') else ''}"
            f"{' speech ' + str(int(info['speech_share']*100)) + '%' if 'speech_share' in info else ''}")
    (out / "clips.json").write_text(json.dumps(result, indent=1))
    sheets = []
    for k in range(0, len(result), 30):
        items = []
        for info in result[k:k + 30]:
            lab = f"{Path(info['path']).stem} {info['duration']:.0f}s"
            if "speech_share" in info:
                lab += f" talk {int(info['speech_share']*100)}%"
            items.append((out / "thumbs" / f"{Path(info['path']).stem}.jpg", lab))
        s = contact_sheet(items, out / f"sheet_{k//30+1:02d}.jpg", title=f"{folder.name} {k+1}-{k+len(items)}")
        sheets.append(str(s))
    tot = sum(i["duration"] for i in result)
    log(json.dumps({"clips": len(result), "total_min": round(tot / 60, 1), "index": str(out / "clips.json"),
                    "sheets": sheets}, indent=1))


def scene_cuts(path, thr=0.32):
    r = run(["ffmpeg", "-hide_banner", "-i", path, "-vf", f"scale=320:-2,select='gt(scene,{thr})',showinfo",
             "-an", "-f", "null", "-"], capture=True, check=False)
    return [float(m) for m in re.findall(r"pts_time:([\d.]+)", r.stderr.decode(errors="ignore"))]


def palette(images, k=6):
    import numpy as np
    from PIL import Image
    px = []
    for p in images:
        try:
            im = Image.open(p).convert("RGB").resize((64, 64))
            px.append(np.asarray(im).reshape(-1, 3))
        except Exception:
            pass
    if not px:
        return []
    X = np.concatenate(px).astype(np.float32)
    rng = np.random.default_rng(0)
    C = X[rng.choice(len(X), k, replace=False)]
    for _ in range(15):
        lab = ((X[:, None, :] - C[None]) ** 2).sum(-1).argmin(1)
        C = np.array([X[lab == j].mean(0) if (lab == j).any() else C[j] for j in range(k)])
    share = np.bincount(lab, minlength=k) / len(lab)
    order = np.argsort(-share)
    return [{"hex": "#%02X%02X%02X" % tuple(int(v) for v in C[j]), "share": round(float(share[j]), 3)}
            for j in order]


def cmd_style(a):
    import numpy as np
    from PIL import Image
    refs = [Path(p).expanduser() for p in a.refs] or videos_in(REF)
    stats, all_frames = [], []
    for r in refs:
        info = probe(r)
        cuts = scene_cuts(str(r))
        bounds = [0.0] + cuts + [info["duration"]]
        shots = [round(b - a_, 2) for a_, b in zip(bounds, bounds[1:]) if b - a_ > 0.05]
        fdir = REF / ".frames" / r.stem
        fdir.mkdir(parents=True, exist_ok=True)
        n = 24
        frames = []
        for j in range(n):
            t = info["duration"] * (j + 0.5) / n
            fp = fdir / f"{j:02d}.jpg"
            if fp.exists() or thumb(info, t, 384, fp):
                frames.append((fp, f"{t:5.1f}s"))
        all_frames += [f for f, _ in frames]
        sat, val = [], []
        for fp, _ in frames:
            hsv = np.asarray(Image.open(fp).convert("HSV")).reshape(-1, 3) / 255.0
            sat.append(hsv[:, 1].mean()); val.append(hsv[:, 2].mean())
        lr = run(["ffmpeg", "-hide_banner", "-i", r, "-vn", "-af", "ebur128", "-f", "null", "-"],
                 capture=True, check=False).stderr.decode(errors="ignore")
        li = re.findall(r"I:\s+(-?[\d.]+) LUFS", lr)
        s = {"file": r.name, "duration": round(info["duration"], 1),
             "aspect": f"{info.get('width')}x{info.get('height')}", "orientation": info.get("orientation"),
             "cuts": len(cuts), "avg_shot_sec": round(float(np.mean(shots)), 2) if shots else None,
             "median_shot_sec": round(float(np.median(shots)), 2) if shots else None,
             "cuts_per_min": round(len(cuts) / max(info["duration"], 1) * 60, 1),
             "mean_saturation": round(float(np.mean(sat)), 3), "mean_brightness": round(float(np.mean(val)), 3),
             "loudness_lufs": float(li[-1]) if li else None, "palette": palette([f for f, _ in frames]),
             "sheet": str(REF / f"{r.stem}.sheet.jpg")}
        contact_sheet(frames, REF / f"{r.stem}.sheet.jpg", cols=6, tw=256 if info.get("orientation") == "vertical" else 384,
                      title=f"{r.name}  avg shot {s['avg_shot_sec']}s  {s['cuts_per_min']} cuts/min")
        (REF / f"{r.stem}.style.json").write_text(json.dumps(s, indent=1))
        stats.append(s)
        log(json.dumps({k: v for k, v in s.items() if k != "palette"}))
    if a.name and stats:
        st = deep_merge(DEFAULT_STYLE, {})
        st["name"] = a.name
        shots = [s["avg_shot_sec"] for s in stats if s["avg_shot_sec"]]
        st["pacing"]["avg_shot_sec"] = round(float(np.median(shots)), 2) if shots else 2.0
        st["format"] = max(set(s["orientation"] for s in stats), key=[s["orientation"] for s in stats].count)
        st["reference_palette"] = palette(all_frames)
        msat = float(np.mean([s["mean_saturation"] for s in stats]))
        st["grade"]["saturation"] = round(min(1.35, max(0.9, 1.0 + (msat - 0.35) * 1.2)), 2)
        lu = [s["loudness_lufs"] for s in stats if s["loudness_lufs"]]
        if lu:
            st["audio"]["target_lufs"] = round(float(np.median(lu)), 1)
        st["_notes"] = ("Draft from measurements. Look at the reference sheets and set fonts, caption "
                        "colours, sizes, positions and transitions by eye before using it.")
        STYLES.mkdir(exist_ok=True)
        p = STYLES / f"{a.name}.json"
        p.write_text(json.dumps(st, indent=1))
        log(f"draft style sheet: {p}")


def cmd_transcribe(a):
    words = transcribe(resolve_clip(a.clip), LIB / "_transcripts", a.lang)
    log(" ".join(w["w"] for w in words))
    log(f"{len(words)} words")


def cmd_speech(a):
    c = resolve_clip(a.clip)
    ivs = speech_intervals(decode_audio(str(c)))
    log(json.dumps({"clip": c.name, "speech": ivs}))


TEMPLATE = {
    "name": "my_video",
    "format": "vertical",
    "fps": 30,
    "style": "default",
    "source_dir": "raw footage",
    "captions": "none",
    "captions_lang": "en",
    "audio": {"mode": "original", "mute_speech": False, "music": None},
    "fade_in": 0.0, "fade_out": 0.4,
    "shots": [
        {"clip": "IMG_0001.MOV", "in": 2.0, "dur": 2.5, "crop_x": 0.5,
         "text": [{"text": "Hook line here", "style": "title", "start": 0.0, "end": 2.5}]},
        {"clip": "IMG_0002.MOV", "in": 0.0, "dur": 2.0}
    ],
    "overlays": []
}


def cmd_new(a):
    d = PROJ / a.name
    d.mkdir(parents=True, exist_ok=True)
    sb = dict(TEMPLATE, name=a.name, format=a.format,
              style="default_reel" if a.format == "vertical" else "default_youtube")
    p = d / "storyboard.json"
    if p.exists() and not a.force:
        raise SystemExit(f"exists: {p} (use --force)")
    p.write_text(json.dumps(sb, indent=1))
    log(str(p))


def cmd_render(a):
    import numpy as np
    sbp = Path(a.storyboard).expanduser()
    if not sbp.exists():                       # allow a bare project name
        sbp = PROJ / a.storyboard / "storyboard.json" if (PROJ / a.storyboard).is_dir() else PROJ / a.storyboard
    sbp = sbp.resolve()
    sb = json.loads(sbp.read_text())
    proj = sbp.parent
    name = sb.get("name") or proj.name
    fmt = sb.get("format", "vertical")
    W, H = SIZES[fmt]
    fps = int(sb.get("fps", 30))
    style = load_style(sb.get("style"))
    src_dir = sb.get("source_dir")
    if src_dir and not Path(src_dir).is_absolute():
        src_dir = HOME / src_dir
    cache = proj / "cache"
    (cache / "seg").mkdir(parents=True, exist_ok=True)
    trans = style.get("transitions", {})
    dip = float(trans.get("dip_sec", 0.12)) if trans.get("type") == "dip" else 0.0

    # timeline
    shots, t = [], 0.0
    for i, s in enumerate(sb["shots"]):
        info = probe(resolve_clip(s["clip"], proj, src_dir))
        speed = float(s.get("speed", 1.0))
        dur = float(s.get("dur", info["duration"] - float(s.get("in", 0))))
        dur = min(dur, info["duration"] - float(s.get("in", 0)))
        nf = max(1, round(dur / speed * fps))
        shots.append({"i": i, "s": s, "info": info, "speed": speed, "dur": dur, "nf": nf, "t0": t,
                      "len": nf / fps})
        t += nf / fps
    total = t
    log(f"{name}: {len(shots)} shots, {total:.1f}s, {fmt} {W}x{H} @ {fps}fps, encoder {encoder()}")

    # text + captions events on the output timeline
    events = []
    for sh in shots:
        for item in (sh["s"].get("text") or []):
            a0 = sh["t0"] + float(item.get("start", 0))
            a1 = sh["t0"] + float(item.get("end", sh["len"]))
            events.append(text_event(item, style, fmt, a0, min(a1, total)))
    for item in sb.get("overlays") or []:
        events.append(text_event(item, style, fmt, float(item["start"]), float(item["end"])))
    if sb.get("captions") == "auto":
        lang = sb.get("captions_lang", "en")
        for sh in shots:
            if sh["s"].get("captions") is False:
                continue
            words = transcribe(sh["info"]["path"], LIB / "_transcripts", lang)
            s_in = float(sh["s"].get("in", 0))
            ws = [{"w": w["w"], "s": (w["s"] - s_in) / sh["speed"], "e": (w["e"] - s_in) / sh["speed"]}
                  for w in words if w["s"] >= s_in - 0.05 and w["e"] <= s_in + sh["dur"] + 0.05]
            ws = [dict(w, s=max(0, w["s"]), e=min(sh["len"], w["e"])) for w in ws if w["e"] > w["s"]]
            events += caption_events(ws, style, fmt, sh["t0"])
    header = ass_header(style, fmt)
    fontsdir = str(FONTS).replace("'", "")

    # video segments
    seg_paths = []
    for k, sh in enumerate(shots):
        s, info = sh["s"], sh["info"]
        graph = frame_graph(info, fmt, s, deep_merge(style.get("grade", {}), s.get("grade")))
        if abs(sh["speed"] - 1) > 1e-3:
            graph += f",setpts=PTS/{sh['speed']}"
        graph += f",fps={fps}"
        fi = float(s.get("fade_in", sb.get("fade_in", 0) if k == 0 else (dip if k else 0)))
        fo = float(s.get("fade_out", sb.get("fade_out", 0) if k == len(shots) - 1 else dip))
        if fi > 0:
            graph += f",fade=t=in:st=0:d={fi:.2f}"
        if fo > 0:
            graph += f",fade=t=out:st={max(0, sh['len'] - fo):.3f}:d={fo:.2f}"
        ass = cache / "seg" / f"s{k:03d}.ass"
        has_text = write_ass(ass, header, events, sh["t0"], sh["t0"] + sh["len"])
        text_key = ass.read_text() if has_text else ""
        if has_text:
            graph += f",subtitles=filename=s{k:03d}.ass:fontsdir='{fontsdir}'"
        key = sha([graph, text_key, s.get("in", 0), sh["nf"], info["path"], venc_args(sb.get("codec", "h264"))])
        out = cache / "seg" / f"{k:03d}_{key}.mp4"
        seg_paths.append(out)
        if out.exists():
            log(f"[{k+1}/{len(shots)}] cached {info['name']}")
            continue
        tmp = out.with_suffix(".tmp.mp4")
        cmd = ["ffmpeg", "-y", "-v", "error", "-ss", f"{float(s.get('in', 0)):.3f}",
               "-t", f"{sh['dur'] + 0.5:.3f}", "-i", info["path"], "-vf", graph,
               "-frames:v", str(sh["nf"]), "-an", "-map_metadata", "-1"] + venc_args(sb.get("codec", "h264")) + ["-r", str(fps), tmp.name]
        log(f"[{k+1}/{len(shots)}] {info['name']} in={s.get('in', 0)} {sh['len']:.2f}s")
        run(cmd, cwd=cache / "seg")
        tmp.rename(out)

    # audio
    am = sb.get("audio") or {}
    mode = am.get("mode", "original")
    audio_style = style.get("audio", {})
    n_total = int(round(total * SR))
    mix = np.zeros((n_total, 2), np.float32)
    if mode in ("original", "ambient", "mix"):
        for sh in shots:
            s, info = sh["s"], sh["info"]
            n = int(round(sh["len"] * SR))
            if not info.get("has_audio") or s.get("mute"):
                continue
            x = decode_audio(info["path"], float(s.get("in", 0)), sh["dur"], tempo=sh["speed"])
            x = np.pad(x, ((0, max(0, n - len(x))), (0, 0)))[:n]
            if am.get("mute_speech") or mode == "ambient" or s.get("mute_speech"):
                x = fill_speech(x, speech_intervals(x))
            g = 10 ** ((float(audio_style.get("original_db", 0)) + float(s.get("audio_db", 0))
                        + float(am.get("original_db", 0))) / 20)
            f = min(int(0.008 * SR), n // 2)
            if f:
                r = np.linspace(0, 1, f, dtype=np.float32)[:, None]
                x[:f] *= r; x[-f:] *= r[::-1]
            a0 = int(round(sh["t0"] * SR))
            mix[a0:a0 + n] += x[:len(mix) - a0] * g
    if mode in ("music", "mix") and am.get("music"):
        mp = Path(am["music"]).expanduser()
        if not mp.is_absolute():
            mp = next((b / am["music"] for b in (proj, HOME / "music", HOME) if (b / am["music"]).exists()), mp)
        m = decode_audio(str(mp), float(am.get("music_in", 0)))
        if len(m):
            reps = int(np.ceil(n_total / len(m)))
            m = np.tile(m, (reps, 1))[:n_total]
            mdb = float(am.get("music_db", audio_style.get("music_db", -18 if mode == "mix" else 0)))
            fo = min(int(2.0 * SR), n_total)
            m[-fo:] *= np.linspace(1, 0, fo, dtype=np.float32)[:, None]
            mix += m * (10 ** (mdb / 20))
    raw = write_f32(mix, cache / "mix.f32")
    aac = cache / "audio.m4a"
    loudnorm_to_aac(raw, aac, float(am.get("target_lufs", audio_style.get("target_lufs", -14))))
    rm(raw)

    # concat + mux
    lst = cache / "concat.txt"
    EXPORT.mkdir(exist_ok=True)
    out = Path(a.out).expanduser() if a.out else EXPORT / f"{name}.mp4"
    lst.write_text("".join(f"file 'seg/{p.name}'\n" for p in seg_paths))
    run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", lst, "-i", aac,
         "-map", "0:v", "-map", "1:a", "-map_metadata", "-1", "-c", "copy", "-shortest", "-movflags", "+faststart", out])
    keep = {p.name for p in seg_paths} | {p.with_suffix(".ass").name for p in seg_paths}
    for old in (cache / "seg").glob("*_*.mp4"):
        if old.name not in keep:
            rm(old)
    log(f"exported: {out}")
    cmd_check(argparse.Namespace(video=str(out), frames=8))


def cmd_check(a):
    p = Path(a.video).expanduser()
    if not p.exists() and (EXPORT / a.video).exists():
        p = EXPORT / a.video
    info = probe(p)
    r = run(["ffmpeg", "-hide_banner", "-i", p, "-vn", "-af", "ebur128=peak=true", "-f", "null", "-"],
            capture=True, check=False).stderr.decode(errors="ignore")
    li = re.findall(r"I:\s+(-?[\d.]+) LUFS", r)
    tp = re.findall(r"Peak:\s+(-?[\d.]+) dBFS", r)
    frames = []
    tmpd = p.parent / f".{p.stem}_check"
    tmpd.mkdir(exist_ok=True)
    n = int(getattr(a, "frames", 8) or 8)
    for j in range(n):
        t = info["duration"] * (j + 0.5) / n
        fp = tmpd / f"{j:02d}.jpg"
        thumb(info, t, 480, fp)
        frames.append((fp, f"{t:.1f}s"))
    sheet = p.with_name(f"{p.stem}.check.jpg")
    contact_sheet(frames, sheet, cols=4, tw=480 if info.get("orientation") == "landscape" else 270)
    shutil.rmtree(tmpd, ignore_errors=True)
    is4k = (info.get("width"), info.get("height")) in [tuple(v) for v in SIZES.values()]
    summary = {"file": str(p), "resolution": f"{info.get('width')}x{info.get('height')}", "is_4k": is4k,
               "codec": info.get("codec"), "fps": info.get("fps"), "duration": round(info["duration"], 2),
               "size_mb": round(p.stat().st_size / 1e6, 1),
               "mbps": round(p.stat().st_size * 8 / max(info["duration"], 0.01) / 1e6, 1),
               "loudness_lufs": float(li[-1]) if li else None, "true_peak_dbfs": float(tp[-1]) if tp else None,
               "frame_sheet": str(sheet)}
    log(json.dumps(summary, indent=1))


def main():
    ap = argparse.ArgumentParser(prog="ave", description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    sp = ap.add_subparsers(dest="cmd", required=True)
    sp.add_parser("doctor").set_defaults(fn=cmd_doctor)
    p = sp.add_parser("scan"); p.add_argument("folder", nargs="?"); p.add_argument("--speech", action="store_true")
    p.set_defaults(fn=cmd_scan)
    p = sp.add_parser("style"); p.add_argument("refs", nargs="*"); p.add_argument("--name")
    p.set_defaults(fn=cmd_style)
    p = sp.add_parser("transcribe"); p.add_argument("clip"); p.add_argument("--lang", default="en")
    p.set_defaults(fn=cmd_transcribe)
    p = sp.add_parser("speech"); p.add_argument("clip"); p.set_defaults(fn=cmd_speech)
    p = sp.add_parser("new"); p.add_argument("name")
    p.add_argument("--format", default="vertical", choices=list(SIZES)); p.add_argument("--force", action="store_true")
    p.set_defaults(fn=cmd_new)
    p = sp.add_parser("render"); p.add_argument("storyboard"); p.add_argument("--out")
    p.set_defaults(fn=cmd_render)
    p = sp.add_parser("check"); p.add_argument("video"); p.add_argument("--frames", type=int, default=8)
    p.set_defaults(fn=cmd_check)
    a = ap.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
