# Architecture

Local-first: footage, rendering and speech-to-text stay on the Mac. Dashed boxes are planned, not built.
Diagrams are [Mermaid](https://mermaid.js.org) and render on GitHub; in VS Code install the
"Markdown Preview Mermaid Support" extension to see them in the Markdown preview.

## 1. System overview

```mermaid
flowchart TB
    you(["You"])

    subgraph mac["Mac (local)"]
        direction TB
        agent["Claude Code agent<br/>CLAUDE.md + docs/agent/"]
        subgraph repo["Repo ~/Documents/ai-video-editor"]
            toolkit["ave toolkit<br/>bin/ave + ave/"]
            styles_builtin["Built-in styles"]
        end
        subgraph tools["Local tools (Homebrew)"]
            ffmpeg["ffmpeg<br/>VideoToolbox 4K encode"]
            whisper["whisper.cpp<br/>speech to text"]
            vad["Silero VAD<br/>speech detection"]
        end
        subgraph media["Media workspace ~/Movies/AI Video Editor"]
            raw[("raw footage")]
            ref[("reference")]
            proj[("projects<br/>storyboards")]
            working[("_working<br/>per-project caches")]
            export[("export<br/>4K MP4")]
        end
        history[("SQLite history<br/>edits + performance")]:::planned
        meta["Metadata generator<br/>title, chapters, thumbnail"]:::planned
    end

    subgraph cloud["Cloud services"]
        anthropic["Anthropic API<br/>Claude model"]
        ytapi["YouTube Data API<br/>upload private / scheduled"]:::planned
        analytics["YouTube Analytics<br/>or Windsor.ai / vidIQ"]:::planned
    end

    you -- "brief + approvals" --> agent
    agent -- "runs commands" --> toolkit
    toolkit --> ffmpeg & whisper & vad
    toolkit -- reads --> raw & ref
    toolkit -- "writes" --> proj & export & working
    agent -- "prompts, contact sheets,<br/>transcripts" --> anthropic
    agent --> meta
    export -- "publish approval" --> ytapi
    ytapi --> analytics
    analytics -. "performance feedback" .-> history
    history -. "insights" .-> agent

    classDef planned stroke-dasharray: 5 5,stroke:#888,color:#888
```

**Data boundary:** video files never leave the Mac. What reaches Anthropic is what the agent reads to
decide: prompts, contact-sheet and frame-check images, transcripts, file names and clip metadata.

## 2. Editing workflow with approval gates

```mermaid
sequenceDiagram
    actor J as You
    participant A as Claude Code agent
    participant T as ave toolkit
    participant M as Media workspace

    J->>A: Brief (video type, footage, length)
    A->>T: ave scan "folder" --speech
    T->>M: clips.json + contact sheets
    A->>A: Look at sheets, pick shots
    opt Reference videos present
        A->>T: ave style reference/* --name S
        A->>J: Style sheet
        J-->>A: OK (gate 1)
    end
    A->>T: ave new name
    A->>J: Storyboard table
    J-->>A: OK (gate 2)
    A->>T: ave render name
    T->>M: export/name.mp4 (4K) + check.jpg
    A->>A: Inspect frame sheet
    A->>J: File, loudness, title, description, chapters
    Note over J,A: Publishing stays manual until the YouTube API step exists (gate 3)
```

## 3. Render pipeline (`ave/render/`)

```mermaid
flowchart LR
    sb[/"storyboard.json<br/>+ style sheet"/] --> job["storyboard_job<br/>RenderJob"]
    job --> tl["timeline<br/>frames + start per shot"]
    tl --> txt["text_events<br/>titles, overlays, captions"]
    tl --> vid["video_segments<br/>crop, tone-map, grade,<br/>burn text, 4K encode"]
    txt --> vid
    tl --> aud["audio_track<br/>original / ambient / music,<br/>loudness -14 LUFS"]
    vid --> cache[("segment cache<br/>keyed by settings hash")]
    cache --> exp["export<br/>join, strip metadata"]
    aud --> exp
    exp --> out[/"export/name.mp4<br/>3840x2160 or 2160x3840"/]
```

| Stage | Module | Does |
|---|---|---|
| 1 | `storyboard_job.py` | loads storyboard.json + style into a `RenderJob` |
| 2 | `timeline.py` | probes clips, gives every shot a whole number of frames and a start time |
| 3 | `text_events.py` | titles, overlays and Whisper captions on the output timeline |
| 4 | `video_segments.py` | renders each shot to a cached 4K segment (crop, tone-map, grade, burn text) |
| 5 | `audio_track.py` | original / ambient / music mix, normalised to the target loudness |
| 6 | `export.py` | joins segments + audio without re-encoding, strips metadata |

`pipeline.py` runs the stages in that order. Shot lengths are whole frames and the audio uses the
same lengths, so picture and sound stay in sync on long videos.

## 4. Package layers (`ave/`)

Dependencies point downwards only: commands use the render pipeline and the media modules, which use
the core modules. Nothing in a lower layer imports from a higher one.

```mermaid
flowchart TB
    cli["cli.py"] --> commands

    subgraph commands["commands/ (one file per CLI command)"]
        c1["doctor"]
        c2["scan_clips"]
        c3["analyze_style"]
        c4["transcribe_clip / detect_speech"]
        c5["new_project"]
        c6["render_video / check_video"]
    end

    subgraph render["render/ (pipeline stages)"]
        r1["storyboard_job, timeline, text_events,<br/>video_segments, audio_track, export, pipeline"]
    end

    subgraph mediamods["Media modules"]
        v["video/<br/>hdr_tonemap, color_grade,<br/>frame_fitting, thumbnails"]
        a["audio/<br/>audio_io, loudness,<br/>speech_detection, speech_replacement"]
        t["text/<br/>ass_subtitle_format, on_screen_text,<br/>caption_chunking, whisper_transcription"]
        an["analysis/<br/>contact_sheets,<br/>reference_measurements"]
    end

    subgraph core["Core"]
        k["workspace_paths, process_runner, ffmpeg_capabilities,<br/>media_probe, clip_files, style_sheets"]
    end

    commands --> render
    commands --> mediamods
    render --> mediamods
    render --> core
    mediamods --> core
```
