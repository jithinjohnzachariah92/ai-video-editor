# Architecture

Local-first: footage, rendering and speech-to-text stay on the Mac.

```
Local storage (raw 4K footage)
  -> Media engine: ffmpeg, whisper.cpp, Silero VAD, scene detection   [ave/video, ave/audio, ave/text, ave/analysis]
  -> Orchestration agent: Claude Code + CLAUDE.md                      [done]
  -> Video editor: cuts, audio, captions, 4K render                    [ave/render]
  -> Metadata generator: title, description, chapters, thumbnail       [planned]
  -> Human approval gates: edit approval, then publish approval        [edit gate done]
  -> YouTube Data API: upload as private/scheduled                     [planned]
  -> Analytics: retention, CTR, search terms -> SQLite history -> agent [planned]
```

## Render pipeline (`ave/render/`)

| Stage | Module | Does |
|---|---|---|
| 1 | `storyboard_job.py` | loads storyboard.json + style into a `RenderJob` |
| 2 | `timeline.py` | probes clips, gives every shot a whole number of frames and a start time |
| 3 | `text_events.py` | titles, overlays and Whisper captions on the output timeline |
| 4 | `video_segments.py` | renders each shot to a cached 4K segment (crop, tone-map, grade, burn text) |
| 5 | `audio_track.py` | original / ambient / music mix, normalised to the target loudness |
| 6 | `export.py` | joins segments + audio without re-encoding, strips metadata |

`pipeline.py` runs the stages in that order.
