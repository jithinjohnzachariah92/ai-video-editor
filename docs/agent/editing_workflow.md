# Editing workflow

1. **Brief** - what video (reel / long-form / ASMR / vlog), which footage, target length, audience, any analytics brief (see `channel_analytics_to_edits.md`).
2. **Scan** - `ave scan "<folder>" --speech`. Open the `sheet_XX.jpg` images and actually look at them. Note the strongest shots, HDR clips, talking clips, GPS order.
3. **Style** - if `reference/` has videos (the creator's own uploads, or files they put there; never download other creators' videos): `ave style reference/* --name <style>`, open the `*.sheet.jpg` files, then edit `styles/<style>.json` by eye: fonts (only those in `fonts/` or installed on the Mac), caption colours, size, position, words per chunk, pacing, grade. Show the user the style sheet and wait for OK. Before rendering, `ave style reference/* --compare <name>` puts the storyboard's pacing next to the references' (typical shot, how fast it opens, pace by thirds, cuts on the music against chance): tell the creator where the edit is slower, faster or looser than the videos they want it to feel like. A range for "cuts on the music" means a reference's cut sounds and its beats couldn't be told apart; treat it as uncertain.
4. **Storyboard** - `ave new <name>`, then write `storyboard.json` (see `storyboard_format.md`). Present it as a short table: # / clip / in / length / on-screen text / why. Run `bin/ave storyboard <name> check` before showing it: it catches text under the Shorts player and text too small for a phone before any render. Wait for "OK". Every later change goes through `bin/ave storyboard <name> set|move|remove|insert` (see `toolkit_commands.md`). Once it is approved and has a music bed, run `bin/ave beats <name> --dry-run`, tell the creator the share of music-led cuts it puts on the beat and how much the length changes, and save it with `bin/ave beats <name>`: cuts that land on the music read as deliberate. It never moves a cut next to a talking shot. Then run `bin/ave match <name>`: it lists shots with real camera shake (phone footage is usually already steady; trust it when it says so) and shots whose exposure or colour doesn't match the shots on either side, with a grade it has rendered and measured. Show the creator `bin/ave frames <name> --shots <flagged>` and apply with `--apply` only after they agree. A shot that differs from its neighbours on purpose (night after day, a mood) is the creator's call, not an error.
5. **Render** - previews: `bin/ave render <name> --test [--shots 3-17]` and wait. They go to the project's
   working files (`_working/<name>/tests/`), never to `export/`, and never need a separate project: don't
   create "<name>_test" projects. The final render: `bin/ave render <name> --detach` (see "Long renders"). Then read the check's findings (the render prints them, and `bin/ave check <name>.mp4`
   repeats them): text under the Shorts player, text too small for a phone, black gaps, loudness and clipping.
   Fix every FIX before calling the video ready (each says the `bin/ave storyboard` change), and mention the
   WARNs. Then open `export/<name>.check.jpg` for what code can't judge yet: faces not cropped, colours not
   washed out, the right moments chosen.
6. **Deliver** - file path, length, size, loudness, plus suggested title, description, chapters, tags and a thumbnail frame.
   Then ask the user to watch it and, if they're happy, click **Approve for YouTube** in the studio. Only the
   user approves: never say a video is approved or ready to publish unless the studio shows it approved.
7. **Package** - once approved: thumbnails and the YouTube package (`packaging_for_youtube.md`). The studio
   uploads it, as private, after the user approves the package.

## Status updates

- **When any processing finishes** (render, scan, style analysis, transcription, map download), tell the
  user straight away, without waiting to be asked: done or failed, and the full path of every output
  (e.g. `~/Movies/AI Video Editor/export/<name>.mp4`, `export/<name>.check.jpg`). On failure, give the
  error and what you'll do next.
- **Long renders: `bin/ave render <name> --detach`**, never a background shell or `&`. The render then
  runs as its own process: it survives the studio, your session ending and the Mac sleeping; if a logout or
  restart cuts it off, the studio resumes it (cached shots are kept). Say roughly how long it will take
  and end your turn: the studio shows the progress, and when the render ends it either asks you to check
  it (the user is watching) or shows the user a button to ask you. Don't wait, poll or sleep for it.
- If the user asks before a job finishes, say what's done and what's left, and that the files in
  `export/` are still the old versions until the job completes.
- **Call `bin/ave` directly** (you already start in the repo root): no `cd ... ;` or `&&` chains in front
  of it, so the command is pre-approved and the user isn't asked for every step.
- **Never call a video ready until the render has finished and you've checked its frame sheet.**
