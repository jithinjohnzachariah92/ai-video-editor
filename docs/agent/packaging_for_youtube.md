# Packaging a video for YouTube

A package is everything a video is uploaded with: title, description, tags, category, languages,
YouTube's required answers, and the chosen thumbnail. You write it; the user reviews it on the video's
YouTube page in the studio, picks a thumbnail and approves it; the studio uploads it as **private**.
You never upload.

## When
After the user approves the final render (the studio shows it approved), or when they ask. Packaging
never needs a re-render. Upload order matters: the long video first, so its shorts can link to it.

## Steps
In the studio you work in the video's **YouTube chat**, with three studio tools (they are the only way to
write there, and they act on that video only): `make_thumbnails`, `save_package` and `choose_thumbnail`.
In a terminal, the same work is `bin/ave thumbnails` and `bin/ave package` (both shown below).

1. Read the playbook (title and thumbnail style live there once known), the storyboard, the chapters
   (`export/<name>.chapters.txt`) and, for a short, its long video.
2. **Thumbnails**: choose about three moments: faces and emotion for family videos, the payoff shot, the
   most striking light. Studio: `make_thumbnails` with moments such as `{seconds: 48, text: "FAMILY DAY OUT"}`.
   Terminal: `bin/ave thumbnails <name> --at "48:FAMILY DAY OUT" --at "212:WORTH IT?:top" --at 305`.
   Frames come without the video's own titles. Text: at most ~4 words, on two even lines, adding to the
   title rather than repeating it, and true to the video; some options without text are fine. Look at
   every image before offering it.
3. **Write the package** (format in `ave/youtube/package.py`). Studio: `save_package` with the fields
   below; the studio fills in which render it's for. Terminal (JSON on stdin, any text is safe):
   ```
   bin/ave package <name> --file - <<'PKG'
   {"title": "...", "description": "...", "tags": [...], "category": "19", "language": "en",
    "audio_language": "ml", "made_for_kids": false, "synthetic_media": false,
    "thumbnail": "thumbnails/thumb_2.jpg", "for_render": "<the approved final render's run id>"}
   PKG
   ```
   `bin/ave package <name>` shows it with any problems. `for_render` = the newest manifest in
   `projects/<name>/renders/` (the approved render). To switch thumbnails, use `choose_thumbnail` (or save
   the package again); never edit `package.json` by hand.
   Before writing, read `channel_insights` (what titles and thumbnails got clicked on this channel),
   `video_report` for the video (its YouTube search terms) and `docs/agent/youtube_principles.md`;
   `niche_research` shows what's working on the topic. When saving, pass the chosen thumbnail's
   `traits` (thumb_subject, thumb_text, thumb_faces, thumb_style) so the studio learns what gets clicked.
4. Tell the user it's ready: the title, the description's first two lines, the thumbnail options, and
   any question you couldn't settle. They review and approve it next to the chat. Any change you save
   after they approved needs approving again.

## Writing for search (and for people)
- **Title**: at most 100 characters; aim for ~60-70 so it isn't cut. The phrase people search for first
  (place, event, year), then the hook. Promise only what the video delivers.
- **Description**: the first two lines show in search: the hook and the main search phrase in plain
  sentences. Then what's in the video, `{{chapters}}` for long videos (YouTube needs chapters at 0:00 and
  in the description to show them), links (`{{link:<long video>}}` in a short's description), and 3 relevant
  hashtags at the end (#shorts on shorts). No keyword lists.
- **Tags**: 8-15 specific phrases (places, event, year, "family vlog"), under 500 characters. They matter
  little for ranking: don't stuff them.
- **Category**: 19 Travel & Events for places and trips, 22 People & Blogs for family vlogs, 26 Howto &
  Style for guides, unless the playbook says otherwise.
- **Languages**: `language` = the title and description's language; `audio_language` = what's spoken
  (e.g. `ml` for Malayalam); leave it out for videos without speech.
- **made_for_kids**: false unless the user says the video is made for children (family content isn't).
- **synthetic_media**: true only if the video shows realistic altered or AI-generated people, places or
  events. A generated music bed or the animated signature isn't that. If unsure, ask.
