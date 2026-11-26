# Editing workflow

1. **Brief** - what video (reel / long-form / ASMR / vlog), which footage, target length, audience, any analytics brief (see `channel_analytics_to_edits.md`).
2. **Scan** - `ave scan "<folder>" --speech`. Open the `sheet_XX.jpg` images and actually look at them. Note the strongest shots, HDR clips, talking clips, GPS order.
3. **Style** - if `reference/` has videos: `ave style reference/* --name <style>`, open the `*.sheet.jpg` files, then edit `styles/<style>.json` by eye: fonts (only those in `fonts/` or installed on the Mac), caption colours, size, position, words per chunk, pacing, grade. Show the user the style sheet and wait for OK.
4. **Storyboard** - `ave new <name>`, then write `storyboard.json` (see `storyboard_format.md`). Present it as a short table: # / clip / in / length / on-screen text / why. Wait for "OK".
5. **Render** - `ave render <name>`. Then open `export/<name>.check.jpg` in the media workspace and look at it: text inside the frame, no cut-off words, no black frames, faces not cropped, colours not washed out.
6. **Deliver** - file path, length, size, loudness, plus suggested title, description, chapters, tags and a thumbnail frame.
