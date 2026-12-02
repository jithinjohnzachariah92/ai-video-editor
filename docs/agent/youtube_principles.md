# What works on YouTube: principles with sources

Use this with the channel's own numbers (`channel_insights`, `video_report`) and what works in the niche
(`niche_research`). When they disagree, the channel's numbers win once they are more than anecdotal;
until then, these principles are the default. Two kinds of point below, kept apart on purpose:
**YouTube says** (YouTube's own Help Center or blog, linked) and **common practice** (widely repeated by
creators and tools, not confirmed by YouTube: treat as a hypothesis to test).

## Clicks: thumbnails and titles
- **YouTube says:** about half of all channels and videos have an impressions CTR between 2% and 10%.
  It varies with the content, the audience and where the thumbnail was shown; new videos and videos
  under 100 views swing wider; small changes aren't cause for action. Judge CTR only after a substantial
  number of impressions. ([Impressions & CTR FAQ](https://support.google.com/youtube/answer/7628154))
  → Compare a video's CTR with the channel's own baseline from `channel_insights`, not with a target.
- **YouTube says:** titles must be accurate; ALL CAPS and emoji sparingly, for emphasis. Titles can be
  searchable (say plainly what's in the video) or intriguing (spark curiosity); thumbnail and title
  should work together. Thumbnails: rule of thirds, readable text. For general audiences, look at CTR
  on Home and Suggested in the first 24 hours. ([Thumbnail & title tips](https://support.google.com/youtube/answer/12340300))
- **YouTube says:** misleading thumbnails lead to poor engagement and hurt the channel over time.
  ([Thumbnails: your video's billboard](https://blog.youtube/news-and-events/thumbnails-your-videos-billboard-on/))
- **YouTube says:** for Shorts, the recommended thumbnail is 9:16; a 16:9 custom thumbnail on a vertical
  video is replaced by an automatic 4:5 crop on Home, Explore and Subscriptions. Custom Shorts thumbnails
  are set in YouTube Studio on a computer, and need a verified channel.
  ([Add custom thumbnails](https://support.google.com/youtube/answer/72431))
  → Keep a Short's thumbnail subject inside the central 4:5 area.

## Watching: the opening and retention
- **YouTube says:** the "intro" figure is the share of viewers still watching after 30 seconds. A high
  intro means the first 30 seconds matched what the thumbnail and title promised; a low one suggests
  changing the packaging to reflect the video better, or trying different openings. If the best moments
  come late, bring them earlier: audiences shrink across a video. Dips are skips or exits; spikes are
  rewatches or shares. Retention data takes 1–2 days to process.
  ([Key moments for audience retention](https://support.google.com/youtube/answer/1715160))
  → `video_report` gives `hook_hold` (still watching at 30 s) and the biggest drops placed on shots:
  cut or move the shot type that loses people; open on what the title promises.
- **YouTube says** (YouTube's Shorts guidance, via the YouTube Team): capture attention in the first few
  seconds so viewers don't scroll. ([coverage of YouTube's April 2025 Shorts guide](https://ppc.land/insider-tips-for-creating-viral-youtube-shorts-revealed/))
- **Common practice:** for Shorts, show the payoff in the first 1–3 seconds (no logo or slow intro);
  a Short that loops cleanly gets rewatched; link a Short to the long video it came from.
  ([vidIQ on Shorts](https://vidiq.com/blog/post/get-more-views-youtube-shorts/))
- **Common practice:** on long videos, many channels see 60–70% still watching at 30 s as strong; use the
  channel's own `hook_hold` baseline instead of a fixed number.

## How to use this
1. Before proposing, read `channel_insights` (and `video_report` for the related video).
2. For a new angle or format, run `niche_research` on the topic: learn the pattern (angle, title shape,
   thumbnail idea, length) from outliers; never copy titles, thumbnails or footage.
3. In your proposal, name the finding or principle behind each choice and its confidence
   ("anecdotal: 2 vs 2 videos"; "YouTube says").
4. Record what can't be read from files with `declare_traits` (the thumbnail's subject and text; where
   a short's music comes from), so the next comparison has the data.
