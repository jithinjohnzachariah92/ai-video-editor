"""Render pipeline, one stage per module, run in order by pipeline.py:

  storyboard_job   load storyboard.json + style into a RenderJob
  route_clips      render animated map shots ("route") into cached clips
  timeline         probe clips, work out each shot's frames and start time
  text_events      titles, overlays and captions on the output timeline
  video_segments   render each shot to a cached 4K segment (crop, tone-map, grade, text)
  audio_track      mix original/ambient/music audio, normalise loudness
  export           join segments + audio into export/<name>.mp4
"""
