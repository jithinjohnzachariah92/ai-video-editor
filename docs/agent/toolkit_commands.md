# Toolkit commands

```
bin/ave doctor                               # tools, encoders, models, fonts
bin/ave scan "<folder>" [--speech]           # probe every clip, contact sheets, GPS, % talking
bin/ave style reference/*.mp4 --name <style> # pacing, palette, loudness + draft style sheet
bin/ave transcribe <clip> [--lang en]        # word timestamps (whisper.cpp)
bin/ave speech <clip>                        # speech intervals (VAD)
bin/ave new <name> --format vertical|landscape|square
bin/ave render <name>                        # project name or path to storyboard.json
bin/ave migrate-workspace [--dry-run]        # move caches from the old layout into _working/
bin/ave check <name>.mp4                     # file in export/ or any path: resolution, bitrate, loudness, frame sheet
```

Renders are cached per shot, so re-running after a small storyboard change only re-renders changed shots.
Each command's code is in `ave/commands/<command>.py`.
