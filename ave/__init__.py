"""ave - AI Video Editor toolkit.

Every render is exported in 4K: landscape 3840x2160, vertical 2160x3840, square 2160x2160.

Package layout (one responsibility per module):
  workspace_paths       where code and media live, output sizes
  process_runner        running external commands, small file helpers
  ffmpeg_capabilities   which encoders/filters ffmpeg has, encoder settings
  clip_files            finding clips on disk
  media_probe           reading a clip's resolution, HDR, GPS, audio
  style_sheets          default style + loading style sheets
  video/                HDR tone-mapping, colour grade, framing to 4K, thumbnails
  audio/                decoding, loudness, speech detection, speech replacement
  text/                 ASS subtitle format, on-screen titles, captions, Whisper
  maps/                 OpenStreetMap data, walking routes, animated route-map shots
  analysis/             contact sheets, reference-video measurements
  render/               storyboard -> timeline -> text -> video -> audio -> export
  commands/             one file per CLI command
"""
__version__ = "0.2.0"
