# Channel analytics -> edits

When an analytics connector is available (Windsor.ai or vidIQ in Claude, or a YouTube Analytics
export the user drops in `projects/_analytics/`):

1. Pull the last 28 and 90 days: views, watch time, average view duration and % viewed, audience
   retention curve per video, impressions CTR, traffic sources, YouTube search terms, shorts vs
   long-form, subscriber gain per video.
2. Write `projects/<name>/insights.md` with only real numbers and their date range, then 3-5 concrete
   edit decisions, e.g.:
   - retention drops at 0:20 on long videos -> shorter intro, preview montage in the first 15 s
   - "london christmas lights" is the top search term -> put it in the title, first spoken/on-screen line, and chapters
   - shorts with on-screen hook text outperform -> always use a title hook in the first 1.5 s
   - CTR below channel average -> propose 2-3 thumbnail frames from the scan sheets
3. Suggest the next videos/reels the footage library can support, ranked by what the data says works.
4. The user picks; you storyboard and render as usual.
