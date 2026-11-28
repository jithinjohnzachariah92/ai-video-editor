# Creator studio: learning loop

How the agent learns what works on this channel, without fooling itself.

## Cycle

```mermaid
flowchart LR
    make["Make video<br/>techniques recorded"] --> publish["Publish"]
    publish --> measure["Measure<br/>daily analytics sync"]
    measure --> compare["Compare<br/>technique vs metrics"]
    compare --> insight["Insights<br/>with sample size"]
    insight --> plan["Next brief<br/>agent reads insights"]
    explore["Explore new tricks<br/>web research"] --> experiment["Experiment<br/>one change, clear hypothesis"]
    experiment --> make
    plan --> make
```

## What gets measured
Per published video, synced daily from the YouTube Analytics API: views, watch time, average view
duration and % viewed, the audience retention curve, impressions CTR, traffic sources, YouTube search
terms, subscribers gained. Shorts and long-form are compared only with their own kind.

## How insights are formed
- **Compare like with like:** same format, similar topic, same age since publishing (e.g. day 7 and day 28 values).
- **Show the evidence:** every insight states the metric, the videos it is based on, the date range and the sample size.
- **Confidence labels:** `anecdotal` (fewer than 5 videos per side), `emerging` (5-15), `consistent` (15+ and the same direction across periods). Early on almost everything is anecdotal, and the UI says so.
- **Retention-curve reading:** drops are mapped back to the storyboard shot at that timestamp, so "viewers leave at 0:22" becomes "viewers leave during the slow intro shot 4".
- **Thumbnails and titles from CTR:** each upload records which thumbnail and title went out (the
  `uploads` row keeps the exact metadata and the thumbnail file). Impressions CTR and the first 30 seconds of
  retention, compared like with like, become insights about thumbnail choices: subject (faces, landmark,
  lights), text (none, 2-4 words, wording), framing and colour. The YouTube chat reads them before proposing
  thumbnail moments, so its picks improve from the channel's own results instead of general advice.
- **Correlation, not proof:** the agent phrases findings as "videos with X did better on Y", never "X causes Y".

## Explore new tricks
- The agent researches current engagement techniques (web search, cited sources) and adds them to a backlog.
- Each one becomes an **experiment**: one change, a written hypothesis, the metric that decides it, and a minimum number of videos before judging.
- Thumbnail and title tests can also use YouTube Studio's own test feature where available; results are recorded against the experiment.
- Finished experiments become insights (kept or rejected), so the agent doesn't keep re-suggesting failed ideas.

## How the agent uses it
Before planning a new video the agent reads the current insights and open experiments, and states in
the storyboard which insight or experiment each choice follows.
