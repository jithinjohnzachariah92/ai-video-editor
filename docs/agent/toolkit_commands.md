# Toolkit commands

```
bin/ave doctor                               # tools, encoders, models, fonts
bin/ave playbook [show|init|path]            # the user's playbook (read it first in a terminal session)
bin/ave scan "<folder>" [--speech]           # probe every clip, contact sheets, GPS, % talking
bin/ave style reference/*.mp4 --name <style> [--compare <project>]   # pacing profile, cuts on the music (vs chance), palette, loudness; --compare: a project next to them
bin/ave transcribe <clip> [--lang en]        # word timestamps (whisper.cpp)
bin/ave speech <clip>                        # speech intervals (VAD)
bin/ave tighten <name> --shots 3-9 [--dry-run] [--min-silence 0.6] [--no-punch-in]   # cut pauses and restarted takes from talking shots
bin/ave new <name> --format vertical|landscape|square [--idea <id>]
bin/ave storyboard <name> show [--shots 3-9] [--json]   # compact shot table (start, source, in, length, text, flags)
bin/ave storyboard <name> set <shots|top> key=value ... # e.g. set 4 dur=2.5 crop_x=0.4 text.0.y=20 ; set top audio.mode=ambient
bin/ave storyboard <name> unset|remove|move|insert|check ...   # check also flags text under the Shorts player or too small, before rendering
bin/ave frames <name> --shots 4,7            # one small sheet: 3 frames per shot, the kept crop marked (keyframes too)
bin/ave frames <clip|name.mp4|name> [--project p] [--at 1,3.5 | --every 30 | --count 8] [--test]
bin/ave eval list|check|freeze <name>|score <case> <name>   # approved videos as eval cases (see working_on_the_code.md)
bin/ave render <name> [--detach]             # final render to export/ (--detach for full renders)
bin/ave render <name> --test [--shots 3-17]  # preview to _working/<name>/tests/ (not a deliverable)
bin/ave render <short> --for-app             # the edit without music -> export/<short>.app.mp4 (trending sound added in the YouTube app)
bin/ave tempo <short> --bpm 104 [--beats 2] [--dry-run]  # snap shots to whole beats of the chosen song
bin/ave beats <name> [--dry-run] [--max-shift 0.25]   # move music-led cuts onto the music bed's beats (half-beats for slow songs)
bin/ave match <name> [--shots 3-9] [--no-shake] [--apply]   # shots that shake or don't match their neighbours' exposure/colour -> stabilize/grade suggestions
bin/ave poster <name>                        # a still of the final render for the studio (cached per render)
bin/ave mark <name> test|video               # what a project is for (studio: Tests & scratch vs videos)
bin/ave link <short> <long video>            # make a project a short of a long video (--unlink to undo)
bin/ave thumbnails <name> --at "48:TEXT" ...  # thumbnail options from the final render (clean frames)
bin/ave package <name> [--file - <<'PKG' ... PKG]   # show / save the YouTube package
bin/ave migrate-workspace [--dry-run]        # move caches from the old layout into _working/
bin/ave check <name>.mp4                     # resolution, bitrate, loudness, frame sheet + findings (text under the Shorts player, small text, black gaps, loudness, clipping)
bin/ave ideas --file - <<'IDEAS' ... IDEAS   # save video ideas (JSON on stdin) for the studio's Ideas page
bin/ave propose-shorts <long video> [--count 5]   # rank route shorts -> projects/<long>/shorts_proposals.json
bin/ave make-short <long video> <proposal id> [--name <name>]  # linked vertical short project
```

`render` refuses to start when the disk can't hold it (it says how much it needs); `doctor` shows free
space. Videos with chapters also get `export/<name>.chapters.txt` (YouTube description timestamps).

## Look and change with the toolkit, not with improvised scripts
Plan usage is the scarce resource: every improvised command costs a turn, a long command to write and often
an approval click from the creator. So:
- **Read a storyboard** with `bin/ave storyboard <name> show` (add `--shots` / `--json` for detail), not by
  reading or `cat`-ing `storyboard.json`.
- **Change a storyboard** with `bin/ave storyboard <name> set|unset|remove|move|insert`: it checks the result,
  writes it safely, keeps chapters on their shots and prints only what changed. Write the whole file only
  when creating a storyboard from scratch.
- **Look at footage or a render** with `bin/ave frames` (one small sheet), not ffmpeg frame grabs, tiles or
  `/tmp` images. For a vertical crop, `bin/ave frames <name> --shots N` already shows the kept area.
- **Field names and values** are in `storyboard_format.md`; don't search the toolkit's code for options.
- Use one-off Python or ffmpeg only for something no command covers, and say what it was, so it can become
  a command.

Renders are cached per shot, so re-running after a small storyboard change only re-renders changed shots.
Each command's code is in `ave/commands/<command>.py`.
