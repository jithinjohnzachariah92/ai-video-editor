# Toolkit commands

```
bin/ave doctor                               # tools, encoders, models, fonts
bin/ave playbook [show|init|path]            # the user's playbook (read it first in a terminal session)
bin/ave scan "<folder>" [--speech]           # probe every clip, contact sheets, GPS, % talking
bin/ave style reference/*.mp4 --name <style> # pacing, palette, loudness + draft style sheet
bin/ave transcribe <clip> [--lang en]        # word timestamps (whisper.cpp)
bin/ave speech <clip>                        # speech intervals (VAD)
bin/ave new <name> --format vertical|landscape|square [--idea <id>]
bin/ave render <name> [--detach]             # final render to export/ (--detach for full renders)
bin/ave render <name> --test [--shots 3-17]  # preview to _working/<name>/tests/ (not a deliverable)
bin/ave render <short> --for-app             # the edit without music -> export/<short>.app.mp4 (trending sound added in the YouTube app)
bin/ave tempo <short> --bpm 104 [--beats 2] [--dry-run]  # snap shots to whole beats of the chosen song
bin/ave poster <name>                        # a still of the final render for the studio (cached per render)
bin/ave mark <name> test|video               # what a project is for (studio: Tests & scratch vs videos)
bin/ave link <short> <long video>            # make a project a short of a long video (--unlink to undo)
bin/ave thumbnails <name> --at "48:TEXT" ...  # thumbnail options from the final render (clean frames)
bin/ave package <name> [--file - <<'PKG' ... PKG]   # show / save the YouTube package
bin/ave migrate-workspace [--dry-run]        # move caches from the old layout into _working/
bin/ave check <name>.mp4                     # file in export/ or any path: resolution, bitrate, loudness, frame sheet
bin/ave ideas --file - <<'IDEAS' ... IDEAS   # save video ideas (JSON on stdin) for the studio's Ideas page
bin/ave propose-shorts <long video> [--count 5]   # rank route shorts -> projects/<long>/shorts_proposals.json
bin/ave make-short <long video> <proposal id> [--name <name>]  # linked vertical short project
```

`render` refuses to start when the disk can't hold it (it says how much it needs); `doctor` shows free
space. Videos with chapters also get `export/<name>.chapters.txt` (YouTube description timestamps).

Renders are cached per shot, so re-running after a small storyboard change only re-renders changed shots.
Each command's code is in `ave/commands/<command>.py`.
