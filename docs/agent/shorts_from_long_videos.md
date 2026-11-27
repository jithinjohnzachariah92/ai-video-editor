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
     `crop_x` per scene so the subject (lights, shop front, people) is in the strip; check with the
     contact sheet in the scan or the frame check after rendering.
   - Keep `places` and `legs` as written (the link to the long video is in project.json, not here).
5. Render (`bin/ave render <short>`), check, and report all shorts together with their lengths.

## Quality note (tell the user once)
Vertical 4K from landscape 4K footage uses a ~1215 px wide strip scaled to 2160x3840: the file is 4K,
but the detail is that of the strip. Footage shot vertically gives true-4K shorts.

## Not route videos
`propose-shorts` needs a route (`legs`). For other long videos, propose shorts yourself from the
storyboard's chapters and the scan (strong moments, a complete mini-story each), then create each with
`bin/ave new <long>__<slug> --format vertical` and build it (ask the user before linking it: only
`ave make-short` writes the link today).
