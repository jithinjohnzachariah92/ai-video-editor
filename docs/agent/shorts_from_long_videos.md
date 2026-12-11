# Shorts from a long video

Shorts promote a long video. Each short is its **own project**, linked to the long one by `"parent"`,
and **re-cut from the original clips** (never cropped from the rendered long video), so maps are drawn
for the vertical frame and text is laid out for it.

## When the user asks for shorts from a long route video
1. `bin/ave propose-shorts <long>`: ranks candidates on different parts of the route. Default mix:
   **reels ~30 s** (one stop) and **stories 45-60 s** (two to four stops with an overview map).
2. Show the proposals as a numbered list: title, kind and length, stops covered, and *why* (footage
   depth, variety). Say which you would pick and why. **Wait for the user's pick.** Don't make shorts
   they didn't choose.
3. For each pick: `bin/ave make-short <long> <id>`. It creates `projects/<long>__<id>/storyboard.json`
   and grows the map area if the vertical camera needs it (the first render may download map data once).
4. Review each storyboard before rendering:
   - **Hook** (shot 1 title/subtitle): short, specific, readable in 1.5 s. Rewrite the generated one.
   - **Vertical framing**: the source is usually landscape, so each scene shows a 9:16 strip. Set
     `crop_x` per scene so the subject (lights, shop front, people) is in the strip: look with
     `bin/ave frames <short> --shots all` (the kept strip is marked, keyframed moves included), then
     `bin/ave storyboard <short> set <shot> crop_x=0.35`, and look again at just that shot.
   - Keep `places` and `legs` as written (the link to the long video is in project.json, not here).
   - **On the beat**: with studio music, `bin/ave beats <short>` puts the cuts on the music (do it last:
     any later change to a shot's length takes its cut off the beat). With a trending sound, use `tempo`.
5. Render (`bin/ave render <short>`), check, and report all shorts together with their lengths.

## Music: a trending sound, or studio music
Before choosing, check `channel_insights` for how the channel's shorts did with each kind of music.
- **Trending sound (often best for reach):** YouTube's trending sounds can only be added in the YouTube app
  when posting; the upload API can't attach them, and songs must never be downloaded or edited into the
  video. Pick one with `trending_music` plus web research (what's trending on Shorts now, the song's BPM,
  that it's in the app's sound library), record it with `save_sound_plan` (song, BPM, the part to use, why),
  cut to its tempo with `bin/ave tempo <short> --bpm N --beats 2`, and render the version without music:
  `bin/ave render <short> --for-app` (export/<short>.app.mp4). The user posts it from the YouTube app (the
  short's YouTube page walks them through it) and links it back so its numbers count.
- **Studio-composed or licensed music:** as before; the short uploads from the studio. Record the choice:
  `declare_traits` with `music_source`.

## Quality note (tell the user once)
Vertical 4K from landscape 4K footage uses a ~1215 px wide strip scaled to 2160x3840: the file is 4K,
but the detail is that of the strip. Footage shot vertically gives true-4K shorts.

## Not route videos
`propose-shorts` needs a route (`legs`). For other long videos, propose shorts yourself from the
storyboard's chapters and the scan (strong moments, a complete mini-story each), then create each with
`bin/ave new <long>__<slug> --format vertical`, build it, and link it: `bin/ave link <short> <long>`.
