# Storyboard format

`projects/<name>/storyboard.json` describes one video. Comments below are explanations only (JSON has none).

```json
{
 "name": "reel_bond_street",            // output: export/<name>.mp4
 "format": "vertical",                  // vertical | landscape | square (all 4K)
 "fps": 30,
 "style": "default_reel",               // styles/<name>.json
 "source_dir": "/Users/jz/Downloads/videos1/lights",
 "captions": "none",                    // "auto" = whisper captions from clip speech
 "captions_lang": "en",
 "audio": {"mode": "original",          // original | ambient (speech replaced by ambience) | music | mix | none
           "mute_speech": false, "music": "music/track.mp3", "music_db": -18, "target_lufs": -14},
 "fade_in": 0.0, "fade_out": 0.4,
 "codec": "h264",                       // or "hevc" (smaller files, Apple encoder)
 "shots": [
  {"clip": "IMG_8537.mov", "in": 1.0, "dur": 2.0,
   "crop_x": 0.5,                        // 0..1 horizontal position of the vertical crop
   "fit": "fill",                        // fill (crop) | fit (whole frame on blurred background)
   "zoom": 1.0, "speed": 1.0, "audio_db": 0, "mute": false, "captions": true,
   "grade": {"saturation": 1.15},
   "text": [{"text": "Bond Street", "style": "title", "start": 0, "end": 2.0, "y": 18}]}
 ],
 "overlays": [{"text": "Full route on my channel", "style": "label", "start": 20.0, "end": 24.0}]
}
```

- Text styles: `title`, `subtitle`, `label` (boxed), `caption`. `y` is percent from the top.
- Shot `text` times are relative to the shot; `overlays` times are relative to the whole video.
- Code: `ave/render/storyboard_job.py` (loading), `ave/render/timeline.py` (shot timing).
