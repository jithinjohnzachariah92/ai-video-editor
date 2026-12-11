# Storyboard format

`projects/<name>/storyboard.json` describes one video. Comments below are explanations only (JSON has none).

```json
{
 "name": "reel_bond_street",            // output: export/<name>.mp4
 "format": "vertical",                  // vertical | landscape | square (all 4K)
 "fps": 30,
 "style": "default_reel",               // styles/<name>.json
 "source_dir": "~/Videos/trip",
 "captions": "none",                    // "auto" = whisper captions from clip speech
 "captions_lang": "en",
 "audio": {"mode": "original",          // original | ambient (speech replaced by ambience) | music | mix | none
           "mute_speech": false, "music": "music/track.mp3", "music_db": -18, "target_lufs": -14,
           "crossfade_sec": 0.16},            // sound crossfade at cuts (0 = hard cuts); never pulls in cut-out speech
 "fade_in": 0.0, "fade_out": 0.4,
 "codec": "h264",                       // or "hevc" (smaller files, Apple encoder)
 "shots": [
  {"clip": "IMG_8537.mov", "in": 1.0, "dur": 2.0,
   "crop_x": 0.5,                        // 0..1 horizontal position of the vertical crop
   "fit": "fill",                        // fill (crop) | fit (whole frame on blurred background)
   "zoom": 1.0, "speed": 1.0, "audio_db": 0, "mute": false, "captions": true,
   "music": true,                        // false = no bed (talking); "pauses" = bed only in speech pauses ≥ 2 s;
                                         // "duck" = bed stays, 10 dB lower under speech; ~0.8 s fades
   "j_cut": 0.0, "l_cut": 0.0,           // seconds this shot's sound starts before its picture / runs on after it (≤ 2)
   "grade": {"saturation": 1.15},
   "text": [{"text": "Bond Street", "style": "title", "start": 0, "end": 2.0, "y": 18}]}
 ],
 "overlays": [{"text": "Full route on my channel", "style": "label", "start": 20.0, "end": 24.0}]
}
```

- **Chapters (long videos):** `"chapters": [{"shot": 0, "title": "Intro"}, {"shot": 8, "title": "Westminster"}]`
  (`shot` = 0-based index where the chapter starts). Without it, every route shot that arrives somewhere
  starts a chapter named after the place. YouTube needs the first at 0:00, at least 3, each ≥ 10 s; shorter
  ones are merged. Code: `ave/render/chapters.py`.
- **Project identity is not in the storyboard.** Whether a project is a test, which idea it came from and
  which long video a short belongs to live in `projects/<name>/project.json`, written only by `ave new
  --idea`, `ave make-short` and `ave mark`. Rewrite storyboards freely; never write project.json by hand.
  Shorts: see `docs/agent/shorts_from_long_videos.md`.
- **Music cues:** `"audio": {..., "cues": [{"music": "happy_tune.wav", "start": 0, "end": 28, "db": -10,
  "fade_out": 1.5}, {"music": "happy_tune.wav", "start": -30, "end": "end", "in": 16.6, "db": -26,
  "gain": [[25, -26], [27, -11]]}]}` places a track over a stretch of the timeline on top of the music bed
  (intro/outro tunes). `start`/`end` in output seconds (`"end"` = the end, negative = before it), `in` =
  offset into the file, `gain` = dB keyframes from the cue start. Code: `ave/audio/music_cues.py`.
- **Signature:** `"signature": {"letters": "styles/branding/<name>_letters.png", "dots": ".../<name>_dots.png",
  "duration": 5.0, "x": 0.68, "y": 0.5, "height": 0.42, "end_card": 1.2}` animates the creator's signature
  (transparent PNG layers) over the last seconds, ending on it alone. Only the shots it overlaps are
  re-encoded. Code: `ave/video/signature_animation.py`. An original tune can be made with
  `scripts/make_happy_tune.py` (no samples, deterministic).
- **Keyframes (camera moves):** a shot's `"keyframes"` list animates zoom / pan / tilt:
  `[{"t": 0, "zoom": 1.0, "crop_x": 0.3}, {"t": 2.0, "zoom": 1.25, "crop_x": 0.6, "ease": "out"}]`.
  `t` = seconds from the shot start; missing values carry over; `ease` (`linear`|`in`|`out`|`in_out`,
  default `in_out`) shapes the move into that keyframe. Tilt = `crop_y` change with zoom > 1. Keep
  zoom ≤ 1.3 on 4K sources (more looks soft), `fit` must be `fill`. Code: `ave/video/keyframe_motion.py`.
- Text styles: `title`, `subtitle`, `label` (boxed), `caption`. `y` is percent from the top.
- Shot `text` times are relative to the shot; `overlays` times are relative to the whole video.
- Code: `ave/render/storyboard_job.py` (loading), `ave/render/timeline.py` (shot timing).

## Animated route maps

For trip / walking-route videos, a shot can be an animated map instead of a clip. Define the trip
once at the top level (`places`, `legs`, optionally `map_area` as `[south, west, north, east]`), then
use `route` shots that pick a leg by its destination, or show an overview:

```json
"places": {
  "borough":       {"name": "Borough Market", "at": [51.5055, -0.0908]},
  "london_bridge": {"name": "London Bridge",  "at": [51.5076, -0.0879]}
},
"legs": [
  {"from": "borough", "to": "london_bridge", "mode": "walk", "theme": "day", "note": "Best at sunset"}
],
"shots": [
  {"route": {"overview": true, "theme": "night", "title": "13 stops, one day"}, "dur": 8},
  {"route": {"to": "london_bridge"}, "dur": 5}
]
```

- Legs must chain (each `from` is the previous `to`). Because the trip is defined once, a cut-down
  storyboard (preview, 30 s short with only the overview) still shows the whole journey and "STOP n OF N".
- `mode`: `walk` (shortest walking route on OpenStreetMap streets), `boat` (along the river centre
  line), `transit` (dashed arc; give a `label` such as `"Tube · Jubilee line · 12 min"`).
- `theme`: `day` (light map, red route) or `night` (dark map, gold route). `via`: extra `[lat, lon]` waypoints.
- The card shows "STOP n OF N", the destination, walk time and distance (4.5 km/h), and the optional `note`.
- Overview shots draw the whole trip (or `"legs": [first, last]`, 0-based) stop by stop; `kicker`,
  `title`, `subtitle` override the card text.
- Map shots are silent: use `audio.mode` `music`/`mix`, or accept silence under them.
- Map data is downloaded once per area into `_working/_shared/map_data/`; frames carry the required
  "© OpenStreetMap contributors" credit. Code: `ave/maps/`, stage `ave/render/route_clips.py`.
- Place coordinates: take them from `clips.json` GPS (`ave scan`), then check the pin on a test frame.
