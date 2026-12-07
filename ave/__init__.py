"""ave - AI Video Editor toolkit.

Every render is exported in 4K: landscape 3840x2160, vertical 2160x3840, square 2160x2160.

Package layout (one responsibility per module):
  workspace_paths       where code and media live, output sizes
  process_runner        running external commands, small file helpers
  ffmpeg_capabilities   which encoders/filters ffmpeg has, encoder settings
  clip_files            finding clips on disk
  media_probe           reading a clip's resolution, HDR, GPS, audio
  style_sheets          default style + loading style sheets
  disk_space            free-space check before renders
  playbook              the creator's playbook (how they like videos made), in the media workspace
  project_meta          a project's identity (project.json), apart from its storyboard
  storyboard_edits      checked edits to a storyboard (select shots, set fields, move/remove/insert, check)
  talking/             talking shots: tighten (pauses, restarted takes), caption checks (script, missing words)
  evals                 eval cases from approved videos: toolkit snapshots and agent-storyboard scores
  video/                HDR tone-mapping, colour grade, framing to 4K, thumbnails
  audio/                decoding, loudness, speech detection, speech replacement
  text/                 ASS subtitle format, on-screen titles, captions, Whisper
  maps/                 OpenStreetMap data, walking routes, animated route-map shots, map-area fitting
  ideas/                video ideas from raw footage, validated for the studio
  shorts/               route legs -> ranked short proposals -> linked vertical storyboards
  analysis/             contact sheets, reference-video measurements, render checks (text placement and size, black, loudness)
  render/               storyboard -> timeline -> text -> video -> audio -> export; chapters, manifest
  commands/             one file per CLI command
"""
__version__ = "0.3.0"
